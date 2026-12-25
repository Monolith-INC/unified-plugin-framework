import { isDeepStrictEqual } from "node:util";
import { readFile } from "node:fs/promises";
import { sha256 } from "@agent-plugins/compiler";
import { isAbsolute,join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fail,object,ok,parseJson,type Result } from "@agent-plugins/project";
import type { AcceptedPlan,WorkflowsRetirementApproval } from "./tooling-input.js";
import type { HostName } from "./host-names.js";
import { readConfinedText, safePath } from "./tooling-files.js";
import { command,selectEnvironment } from "./tooling-process.js";
import { parseStrictJson,parseToml } from "./tooling-registration-sources.js";
import { nativeOwnerConfiguration,ownerNativeCodex,prepareWorkflowRuntime,resolveWorkflowPython,readWorkflowOwnerRegistration,verifiedWorkflowArchive,workflowEnvironment,verifyWorkflowServices } from "./tooling-native-codex.js";
import { captureOwnerMigrationIntent,recoverOwnerMigration } from "./tooling-owner-migration.js";
import { readBoundOwnerIntents,releaseIdentity,type OwnerMigrationIntent,type UpgradeJournal } from "./tooling-upgrade-journal.js";

const installer=fileURLToPath(new URL("../scripts/native-codex-bootstrap.py",import.meta.url));
const oldRoot=".upf-tools/native-codex-workflows/0.5.33";
const oldGateway=oldRoot+"/upf-gateway.py";
const oldConfig=oldRoot+"/upf-integrations.json";
const oldPython=oldRoot+"/upf-python.json";
const oldArchive=".upf-tools/distributions/0.14.10/native-dependencies/codex-workflows-plugin-0.5.33.zip";
const oldArchiveSha="f8491d632337ddcebf97e347c07e900c77d75356c9a76f33c253fa2b963654d2";
const registryFor=(host:HostName)=>host==="codex"?".codex/config.toml":".mcp.json";
const receiptFor=(host:HostName)=>`.codex-workflows/mcp-${host}.json`;
const conflict=():Result<never>=>fail("owner-migration-conflict","The approved Workflows retirement, old gateway provenance, or selected binding no longer matches.","Preserve and reconcile the exact legacy Workflows registration and tracker/SCM binding.");
const candidate=async(project:string,host:HostName,python:string)=>{
  const [gateway,config,interpreter,registry,receipt]=await Promise.all([oldGateway,oldConfig,oldPython,registryFor(host),receiptFor(host)].map(path=>readConfinedText(project,join(project,path),python)));
  if(!gateway?.ok||!config?.ok||!interpreter?.ok||!registry?.ok||!receipt?.ok||
    gateway.value===null||config.value===null||interpreter.value===null||registry.value===null||receipt.value!==null||
    releaseIdentity(gateway.value)!=="2dd5f2f2258e5cec748a1eecb3ad6402dc8b2a81a57126df14d458d41f542f46")return null;
  const parsed=await parseStrictJson(python,config.value).catch(()=>null);
  const prior=await parseStrictJson(python,interpreter.value).catch(()=>null);
  if(!isDeepStrictEqual(parsed,nativeOwnerConfiguration(project))||!object(prior)||typeof prior.python!=="string"||!isAbsolute(prior.python))return null;
  const oldPath=join(project,oldArchive);
  const resolved=await resolveWorkflowPython(project,python);
  if(!resolved.ok||resolved.value!==prior.python||!await safePath(project,oldPath))return null;
  const bytes=await readFile(oldPath).catch(()=>null);
  if(bytes===null||sha256(bytes)!==oldArchiveSha)return null;
  const verified=await command(python,["-B","-I",installer,"--verify-developer",oldPath,join(project,oldRoot)],project,30000);
  if(!verified.ok)return null;
  const archive=await verifiedWorkflowArchive();
  if(!archive.ok)return null;
  const result=await command(python,["-B","-I",installer,"--legacy-preview",archive.value,project,host,prior.python],project,20000);
  const preview=result.ok?parseJson(result.value):null;
  return preview?.ok===true&&object(preview.value)&&preview.value.before===registry.value&&typeof preview.value.retired==="string"
    ?{before:registry.value,retired:preview.value.retired,python:prior.python}:null;
};
export const previewWorkflowsRetirement=async(project:string,host:HostName,python:string)=>{
  const observed=await candidate(project,host,python);
  return observed===null?null:{host,beforeDigest:releaseIdentity(observed.before),retiredDigest:releaseIdentity(observed.retired)};
};
export const workflowsApprovalMatchesIntent=(intent:OwnerMigrationIntent,approval:WorkflowsRetirementApproval)=>
  intent.owner==="workflows"&&intent.path===registryFor(approval.host)&&intent.bridgeDigest===approval.beforeDigest&&releaseIdentity(intent.retired)===approval.retiredDigest;
export const workflowsMigrationIntents=async(project:string,state:string,plan:AcceptedPlan,release:string):Promise<Result<readonly OwnerMigrationIntent[]>>=>{
  const bound=await readBoundOwnerIntents(project,state,plan,release);
  if(!bound.ok)return bound;
  const results=await Promise.all((plan.workflowsRetirements??[]).map(async approval=>{
    const prior=bound.value.find(intent=>workflowsApprovalMatchesIntent(intent,approval));
    if(prior!==undefined)return ok(prior);
    const observed=await candidate(project,approval.host,plan.python);
    return observed!==null&&releaseIdentity(observed.before)===approval.beforeDigest&&releaseIdentity(observed.retired)===approval.retiredDigest
      ?captureOwnerMigrationIntent(project,plan.python,{owner:"workflows",path:registryFor(approval.host),beforeDigest:approval.beforeDigest,retired:observed.retired,retiredDigest:approval.retiredDigest,receiptPaths:[receiptFor(approval.host),oldGateway,oldConfig,oldPython]})
      :conflict();
  }));
  const failed=results.find(result=>!result.ok);
  return failed!==undefined&&!failed.ok?failed:ok(results.flatMap(result=>result.ok?[result.value]:[]));
};
type Definition={readonly command:string;readonly args:readonly string[];readonly env:Record<string,string>};
const readItem=async(project:string,definition:Definition,ref:string):Promise<Result<readonly unknown[]>>=>{
  const client=new Client({name:"upf-workflows-retirement-readback",version:"1"});
  const transport=new StdioClientTransport({command:definition.command,args:[...definition.args],env:workflowEnvironment(definition),cwd:project,stderr:"pipe"});
  try {
    await client.connect(transport,{timeout:8000});
    const results=await Promise.all(["tracker_get_work_item","tracker_list_children"].map(async name=>{
      const response=await client.callTool({name,arguments:{ref}},undefined,{timeout:8000});
      const entry=Array.isArray(response.content)?response.content.find(part=>object(part)&&part.type==="text"):undefined;
      return response.isError===true||!object(entry)||typeof entry.text!=="string"?conflict():parseJson(entry.text);
    }));
    return results.every(result=>result.ok)?ok(results.flatMap(result=>result.ok?[result.value]:[])):conflict();
  }catch{return conflict();}finally{await client.close().catch(()=>undefined);}
};
const proveEquivalent=async(project:string,python:string,approval:WorkflowsRetirementApproval,intent:OwnerMigrationIntent):Promise<Result<unknown>>=>{
  const before=await candidate(project,approval.host,python);
  if(before===null||before.before!==intent.bridge||before.retired!==intent.retired)return conflict();
  const current=await readWorkflowOwnerRegistration(project,python,approval.host);
  if(!current.ok)return current;
  const [oldRead,newRead]=await Promise.all([
    readItem(project,{command:before.python,args:["-I",join(project,oldGateway),join(project,oldRoot,"scripts/integrations/run_gateway.py"),project,join(project,oldConfig)],env:{}},approval.ref),
    readItem(project,current.value.definitions["workflow-integrations"],approval.ref),
  ]);
  return oldRead.ok&&newRead.ok&&isDeepStrictEqual(oldRead.value,newRead.value)?ok(true):conflict();
};
const neutral=async(python:string,host:HostName,text:string):Promise<unknown>=>{
  const parsed=await (host==="codex"?parseToml(python,text):parseStrictJson(python,text)).catch(()=>null);
  if(!object(parsed))return null;
  const key=host==="codex"?"mcp_servers":"mcpServers";
  const servers=object(parsed[key])?parsed[key]:{};
  return {...parsed,[key]:Object.fromEntries(Object.entries(servers).filter(([name])=>!["agentic-orchestrator","workflow-integrations"].includes(name)))};
};
export const workflowsMigrationPort=(project:string,python:string,host:HostName,intent:OwnerMigrationIntent,journal?:UpgradeJournal)=>({
  id:"workflows",
  verify:async()=>{
    const [registry,receipt]=await Promise.all([readConfinedText(project,join(project,intent.path),python),readConfinedText(project,join(project,receiptFor(host)),python)]);
    if(!registry.ok)return registry;if(!receipt.ok)return receipt;
    if(registry.value===intent.bridge||registry.value===intent.retired)return ok(receipt.value===null?"absent" as const:"conflict" as const);
    if(registry.value===null)return ok("conflict" as const);
    const state=await readWorkflowOwnerRegistration(project,python,host);
    if(!state.ok)return state;
    if(journal!==undefined){
      const saved=await journal.owner(intent);
      if(!saved.ok)return saved;
      if(saved.value?.phase==="installing"){
        const [expected,actual]=await Promise.all([neutral(python,host,intent.retired),neutral(python,host,registry.value)]);
        if(expected===null||!isDeepStrictEqual(expected,actual))return ok("conflict" as const);
        const states=Object.values(state.value.states);
        // Native adopt is supported for an exact unreceipted successful install.
        if(states.every(item=>item==="adoptable"||item==="verified")&&states.includes("adoptable")){
          const adopted=await ownerNativeCodex(project,python,host,true);
          return adopted.ok&&adopted.value?ok("verified" as const):adopted.ok?ok("conflict" as const):adopted;
        }
      }
    }
    const current=await ownerNativeCodex(project,python,host,false);
    return current.ok?ok(current.value?"verified" as const:"conflict" as const):current;
  },
  install:()=>ownerNativeCodex(project,python,host,true),
});
export const migrateWorkflowsOwner=async(project:string,selected:string,approval:WorkflowsRetirementApproval,intent:OwnerMigrationIntent,journal:UpgradeJournal)=>{
  const runtime=await prepareWorkflowRuntime(project,selected,true);
  if(!runtime.ok||runtime.value===false)return runtime.ok?conflict():runtime;
  const saved=await journal.owner(intent);
  if(!saved.ok)return saved;
  if(saved.value===null||saved.value.phase==="prepared"){
    const live=await readConfinedText(project,join(project,intent.path),runtime.value);
    if(live.ok&&live.value===intent.bridge){
      const equivalent=await proveEquivalent(project,runtime.value,approval,intent);
      if(!equivalent.ok)return equivalent;
    }
  }
  return recoverOwnerMigration({project,python:runtime.value,intent,adapter:workflowsMigrationPort(project,runtime.value,approval.host,intent,journal),journal});
};
export const workflowsIntentForHost=(intents:readonly OwnerMigrationIntent[],host:HostName)=>intents.find(intent=>intent.owner==="workflows"&&intent.path===registryFor(host));
