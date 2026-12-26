import { isDeepStrictEqual } from "node:util";
import { lstat, readFile, realpath, rename } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";
import { sha256 } from "@agent-plugins/compiler";
import { ACTIVITY_CHECKPOINT_KIND, DELIVERY_CHECKPOINT_KIND, READY_CHECKPOINT_KIND, START_CHECKPOINT_KIND, fail, flatMap, KINDS, nativeCodexRuntimeRoot, nodeProjectIO, object, ok, parseJson, parseSettings, STATES, type Result } from "@agent-plugins/project";
import { NATIVE_CODEX_RELEASE } from "./native-codex-pin.js";
import { directory, readConfinedText, safePath, withSetupStage, writeText } from "./tooling-files.js";
import type { BootstrapInput } from "./tooling-input.js";
import type { HostName } from "./host-names.js";
import { command, selectEnvironment } from "./tooling-process.js";
import { parseStrictJson } from "./tooling-registration-sources.js";
import { OWNER_CAPABILITIES, planOwnerLifecycle, type OwnerState, type OwnerOperation } from "./tooling-owner-lifecycle.js";

const source = fileURLToPath(new URL(`../../../native-dependencies/${NATIVE_CODEX_RELEASE.file}`, import.meta.url));
const installer = fileURLToPath(new URL("../scripts/native-codex-bootstrap.py", import.meta.url));
export const workflowRuntime = (project:string):string => join(nativeCodexRuntimeRoot(project),NATIVE_CODEX_RELEASE.version);
const runtime=workflowRuntime;
const interpreterPath = (project:string):string => join(runtime(project),"upf-python.json");
const configPath = (project:string):string => join(project,".codex-workflows/integrations.json");
const runner = (project:string,leaf:string):string => join(runtime(project),"scripts",leaf);
const gated = (message:string):Result<never>=>fail("host-configuration-conflict",message,
  "Preserve the existing Codex Workflows or host configuration and reconcile it before rerunning UPF setup.");
const unavailable = ():Result<never>=>fail("distribution-incomplete","The verified Codex Workflows release asset is unavailable.",
  "Use a full UPF distribution containing the pinned native release.");
const pairs = (values: readonly string[])=>Object.fromEntries(values.map((value)=>[value,value]));
export const requestsNativeWorkflows = (input:BootstrapInput):boolean => input.workflows.includes("project-tracking") && input.workflows.includes("implementation");
export const needsNativeCodex = (input:BootstrapInput):boolean => process.platform==="linux" && requestsNativeWorkflows(input);
export const nativeOwnerApplicable=async(project:string,input:BootstrapInput):Promise<Result<boolean>>=>{
  if(!needsNativeCodex(input))return ok(false);
  const settings=flatMap(await nodeProjectIO(project).readSettings(),parseSettings);
  return settings.ok?ok(settings.value.tracker.adapter==="local"):settings;
};
export const nativeOwnerConfiguration = (project:string,artifactPublication=true,digestGrant=true)=>({
  schemaVersion:1,branchTemplate:"{category}/{key}-{slug}",
  tracker:{adapter:"local_tracker",root:".unified-plugin-framework",storagePolicy:"ignored",
    connection:{command:join(project,".upf-tools","bin","agent-plugin"),args:["project","serve-local-tracker-reads","--project",project]},
    checkpointConnection:{command:join(project,".upf-tools","bin","agent-plugin"),args:["project","serve-native-checkpoint","--project",project],grantEnv:"UPF_CWP_CHECKPOINT_GRANT",tool:"commit_checkpoint",...(digestGrant?{grantMode:"requestDigest"}:{})},
    checkpointKinds:{activation:ACTIVITY_CHECKPOINT_KIND,ready:READY_CHECKPOINT_KIND,start:START_CHECKPOINT_KIND,delivery:DELIVERY_CHECKPOINT_KIND,readyTitle:"UPF Story Ready evidence",startTitle:"UPF implementation start evidence"},
    bindings:pairs(["get_work_item","list_children","list_artifacts","checkpoint_scope","verify_delivery",...(artifactPublication?["publish_artifact"]:[])]),
    mappings:{kinds:pairs(KINDS),states:pairs(STATES)}},
  scm:{adapter:"github",bindings:{}},tracking:{mode:"enforced"},
});
export const verifiedWorkflowArchive=async():Promise<Result<string>>=>{
  const override=process.env.UPF_NATIVE_CODEX_ARCHIVE;
  const rootMarker=fileURLToPath(new URL("../../../pnpm-workspace.yaml",import.meta.url));
  const development=await lstat(rootMarker).then(value=>value.isFile()).catch(()=>false);
  const archive=development&&override?override:source;
  const bytes=await readFile(archive).catch(()=>undefined);
  return bytes!==undefined&&sha256(bytes)===NATIVE_CODEX_RELEASE.sha256?ok(archive):unavailable();
};
export const resolveWorkflowPython=async(project:string,python:string):Promise<Result<string>>=>{
  const result=await command(python,["-I","-c","import sys,tomllib; assert sys.version_info >= (3, 11); print(sys.executable)"],project,10_000);
  return result.ok&&isAbsolute(result.value.trim())?ok(result.value.trim()):gated("The selected installer Python must provide TOML support.");
};
const proveRuntime=async(project:string,python:string):Promise<Result<boolean>>=>{
  const archive=await verifiedWorkflowArchive();
  if(!archive.ok)return archive;
  const checked=await command(python,["-B","-I",installer,"--verify-developer",archive.value,runtime(project)],project,30_000);
  return checked.ok?ok(true):gated("Installed native runtime differs from its pinned archive.");
};
const ownerRuntimeInstalled=async(project:string,python:string):Promise<Result<boolean>>=>{
  const manifest=await readConfinedText(project,join(runtime(project),"codex-workflows-plugin.json"),python);
  if(!manifest.ok||manifest.value===null)return manifest.ok?ok(false):manifest;
  const parsed=await parseStrictJson(python,manifest.value).catch(()=>null);
  return object(parsed)&&parsed.name==="codex-workflows-plugin"&&parsed.version===NATIVE_CODEX_RELEASE.version
    ?proveRuntime(project,python):gated("The staged owner runtime differs from its pinned version.");
};
const stageNative=async(project:string,python:string):Promise<Result<boolean>>=>{
  const archive=await verifiedWorkflowArchive();
  if(!archive.ok)return archive;
  const target=runtime(project);
  if(!await safePath(project,target))return gated("The native runtime destination is linked or outside this project.");
  const occupied=await lstat(target).then(()=>true).catch((error:unknown)=>!object(error)||error.code!=="ENOENT");
  if(occupied)return gated("An unmanaged native runtime already exists; preserve it before retrying.");
  return withSetupStage(project,python,async work=>{
    const staged=await command(python,["-B","-I",installer,archive.value,work,project],project,80_000);
    if(!staged.ok)return staged;
    const checked=await command(python,["-B","-I",installer,"--verify-developer",archive.value,join(work,"runtime")],project,30_000);
    if(!checked.ok)return checked;
    const parent=await directory(project,nativeCodexRuntimeRoot(project));
    return parent.ok?rename(join(work,"runtime"),target).then(()=>ok(true)).catch(()=>gated("A native runtime already exists; preserve it before retrying.")):parent;
  });
};
const bindInterpreter=async(project:string,python:string,apply:boolean):Promise<Result<boolean>>=>{
  const path=interpreterPath(project);
  const raw=await readConfinedText(project,path,python);
  if(!raw.ok)return raw;
  const expected=JSON.stringify({python})+"\n";
  if(raw.value===expected)return ok(true);
  if(raw.value!==null)return gated("The recorded native installer interpreter differs from the selected interpreter.");
  if(!apply)return ok(false);
  const saved=await writeText(project,path,expected,null,python,true);
  return saved.ok?ok(true):saved;
};
export const verifyOwnerBinding=(project:string,raw:string|null):Result<boolean>=>{
  if(raw===null)return gated("The owner Workflows tracker configuration is missing.");
  const parsed=parseJson(raw);
  return parsed.ok&&isDeepStrictEqual(parsed.value,nativeOwnerConfiguration(project))?ok(true):gated("The owner Workflows tracker configuration differs from the accepted UPF binding.");
};
const ownerBinding=async(project:string,python:string,apply:boolean):Promise<Result<boolean>>=>{
  const path=configPath(project);
  const raw=await readConfinedText(project,path,python);
  if(!raw.ok)return raw;
  if(raw.value!==null){
    const strict=await parseStrictJson(python,raw.value).catch(()=>null);
    if(isDeepStrictEqual(strict,nativeOwnerConfiguration(project)))return ok(true);
    const previous=[nativeOwnerConfiguration(project,false,false),nativeOwnerConfiguration(project,true,false)].find(candidate=>isDeepStrictEqual(strict,candidate));
    if(previous===undefined)return gated("The owner Workflows tracker configuration differs from the accepted UPF binding.");
    if(!apply)return ok(false);
    const verified=await ownerRuntimeInstalled(project,python);
    if(!verified.ok||!verified.value)return verified.ok?gated("The verified native runtime is unavailable."):verified;
    const result=await command(python,["-B","-I",installer,"--owner-binding",runtime(project),project,JSON.stringify(nativeOwnerConfiguration(project)),JSON.stringify(previous)],project,20_000);
    if(!result.ok)return result;
    const saved=await readConfinedText(project,path,python);
    return saved.ok?verifyOwnerBinding(project,saved.value):saved;
  }
  if(!apply)return ok(false);
  const verified=await ownerRuntimeInstalled(project,python);
  if(!verified.ok||!verified.value)return verified.ok?gated("The verified native runtime is unavailable."):verified;
  const result=await command(python,["-B","-I",installer,"--owner-binding",runtime(project),project,JSON.stringify(nativeOwnerConfiguration(project))],project,20_000);
  if(!result.ok)return result;
  const saved=await readConfinedText(project,path,python);
  return saved.ok?verifyOwnerBinding(project,saved.value):saved;
};
export const WORKFLOW_SERVERS=["agentic-orchestrator","workflow-integrations"] as const;
type ServerName=typeof WORKFLOW_SERVERS[number];
type Definition={readonly command:string;readonly args:readonly string[];readonly env:Record<string,string>};
type Registration={readonly states:Readonly<Record<ServerName,OwnerState>>;readonly definitions:Readonly<Record<ServerName,Definition>>};
const ownerCommand=async(project:string,python:string,host:HostName,operation:string,names:readonly ServerName[]):Promise<Result<string>> => {
  const verified=await ownerRuntimeInstalled(project,python);
  if(!verified.ok||!verified.value)return verified.ok?gated("The verified native runtime is unavailable."):verified;
  return command(python,["-B","-I",installer,"--owner",runtime(project),operation,"--dest",project,"--host",host,...names.flatMap(name=>["--server",name]),...(operation==="install"||operation==="adopt"?["--runtime-dir",runtime(project)]:[])],project,30_000);
};
const ownerState=async(project:string,python:string,host:HostName):Promise<Result<Registration>>=>{
  const verified=await ownerRuntimeInstalled(project,python);
  if(!verified.ok||!verified.value)return verified.ok?gated("The verified native runtime is unavailable."):verified;
  const raw=await command(python,["-B","-I",installer,"--owner-state",runtime(project),project,host],project,20_000);
  if(!raw.ok)return raw;
  const parsed=parseJson(raw.value);
  const value=parsed.ok&&object(parsed.value)?parsed.value:{};
  const states=object(value.states)?value.states:{};
  const definitions=object(value.definitions)?value.definitions:{};
  const valid=WORKFLOW_SERVERS.every(name=>{
    const definition=definitions[name];
    return ["absent","adoptable","repairable","verified","conflict"].includes(String(states[name]))&&object(definition)&&definition.command==="python3"&&
      Array.isArray(definition.args)&&definition.args.length===1&&typeof definition.args[0]==="string"&&object(definition.env)&&Object.values(definition.env).every(v=>typeof v==="string");
  });
  return valid?ok(value as unknown as Registration):gated("The native owner registration state is unrecognized.");
};
export const workflowEnvironment=(definition:Definition):Record<string,string>=>({
  ...Object.fromEntries(Object.entries(selectEnvironment(process.env,["PATH","HOME","USERPROFILE","SYSTEMROOT","SystemRoot","TMP","TEMP","TMPDIR","LANG","LC_ALL","GH_TOKEN","GITHUB_TOKEN","SSH_AUTH_SOCK"])).filter((entry):entry is [string,string]=>typeof entry[1]==="string")),
  ...definition.env,PYTHONDONTWRITEBYTECODE:"1",
});
const probe=async(project:string,definition:Definition,name:ServerName):Promise<boolean>=>{
  const client=new Client({name:"upf-owner-bootstrap",version:"1"});
  const transport=new StdioClientTransport({command:definition.command,args:[...definition.args],cwd:project,env:workflowEnvironment(definition),stderr:"pipe"});
  try{
    await client.connect(transport,{timeout:8000});
    const tools=(await client.listTools(undefined,{timeout:8000})).tools.map(tool=>tool.name);
    if(name==="agentic-orchestrator")return tools.includes("start-ticket");
    if(!["tracker_get_work_item","tracker_list_children","tracker_list_artifacts","tracker_resume_story"].every(tool=>tools.includes(tool)))return false;
    const response=await client.callTool({name:"tracker_get_work_item",arguments:{ref:"upf-bootstrap-readiness-probe"}},undefined,{timeout:8000});
    return response.isError===true&&Array.isArray(response.content)&&response.content.some(part=>{
      const decoded=object(part)&&part.type==="text"&&typeof part.text==="string"?parseJson(part.text):null;
      return decoded?.ok===true&&object(decoded.value)&&decoded.value.code==="work_item_not_found";
    });
  }catch{return false;}finally{await client.close().catch(()=>undefined);}
};
const ownerServices=async(project:string,observed:Registration):Promise<boolean>=>
  (await Promise.all(WORKFLOW_SERVERS.map(name=>probe(project,observed.definitions[name],name)))).every(Boolean);
type OwnerEffects={
  readonly state:()=>Promise<Result<Registration>>;
  readonly services:(state:Registration)=>Promise<boolean>;
  readonly invoke:(operation:string,names:readonly ServerName[])=>Promise<Result<string>>;
};
/** Both services are independently classified by the actual owner's planner before any mutation. */
export const ownerRegistrationFlow=async(effects:OwnerEffects,apply:boolean,remove=false):Promise<Result<boolean>>=>{
  const before=await effects.state();
  if(!before.ok)return before;
  const plans=WORKFLOW_SERVERS.map(name=>{
    const state=before.value.states[name];
    const operation:OwnerOperation=remove?"remove":state==="adoptable"?"adopt":state==="repairable"?"repair":"install";
    return {name,decision:planOwnerLifecycle(OWNER_CAPABILITIES.workflows,operation,{state,evidence:`Native owner inspection of ${name}`},apply)};
  });
  if(WORKFLOW_SERVERS.some(name=>before.value.states[name]==="conflict"))return gated("The owner Workflows service registrations contain an unproven or edited entry.");
  if(!remove&&!await effects.services(before.value))return gated("The verified Workflows services could not initialize or prove the scoped tracker binding.");
  if(!apply)return ok(WORKFLOW_SERVERS.every(name=>before.value.states[name]===(remove?"absent":"verified")));
  if(plans.some(plan=>plan.decision.status==="blocked"))return gated("The native owner lifecycle operation is blocked.");
  const operations=["install","adopt","repair","remove"] as const;
  const outcomes=await operations.reduce<Promise<Result<unknown>>>(async(previous,operation)=>{
    const result=await previous;
    if(!result.ok)return result;
    const names=plans.flatMap(plan=>plan.decision.status==="invoke"&&plan.decision.operation===operation?[plan.name]:[]);
    return names.length?effects.invoke(operation==="remove"?"uninstall":operation,names):ok(null);
  },Promise.resolve(ok(null)));
  if(!outcomes.ok)return outcomes;
  const after=await effects.state();
  if(!after.ok)return after;
  if(!WORKFLOW_SERVERS.every(name=>after.value.states[name]===(remove?"absent":"verified")))return gated("Native Workflows owner readback does not match the requested final state.");
  if(remove)return ok(true);
  const checked=await effects.invoke("verify",WORKFLOW_SERVERS);
  return checked.ok&&await effects.services(after.value)?ok(true):gated("Native Workflows services did not verify after the owner operation.");
};
const ownerEffects=(project:string,python:string,host:HostName):OwnerEffects=>({
  state:()=>ownerState(project,python,host),services:observed=>ownerServices(project,observed),invoke:(operation,names)=>ownerCommand(project,python,host,operation,names),
});
export const prepareWorkflowRuntime=async(project:string,selected:string,apply:boolean):Promise<Result<string|false>>=>{
  if(process.env.CODEX_WORKFLOWS_CONFIG?.trim())return gated("CODEX_WORKFLOWS_CONFIG overrides the owner Workflows tracker configuration.");
  const active=flatMap(await nodeProjectIO(project).readSettings(),parseSettings);
  if(!active.ok)return active;
  if(active.value.tracker.adapter!=="local")return gated("Owner Workflows verification is not available for this selected tracker adapter.");
  const resolved=await resolveWorkflowPython(project,selected);
  if(!resolved.ok)return resolved;
  const python=resolved.value;
  const runtimeReady=await ownerRuntimeInstalled(project,python);
  if(!runtimeReady.ok||!runtimeReady.value&&!apply)return runtimeReady.ok?ok(false):runtimeReady;
  const staged=runtimeReady.value?runtimeReady:await stageNative(project,python);
  if(!staged.ok)return staged;
  const bound=await ownerBinding(project,python,apply);
  if(!bound.ok||!bound.value)return bound.ok?ok(false):bound;
  const interpreter=await bindInterpreter(project,python,apply);
  return interpreter.ok?(interpreter.value?ok(python):ok(false)):interpreter;
};
export const ownerNativeCodex=async(project:string,selected:string,host:HostName,apply:boolean,remove=false):Promise<Result<boolean>>=>{
  const prepared=await prepareWorkflowRuntime(project,selected,apply&&!remove);
  if(!prepared.ok||prepared.value===false)return prepared.ok?ok(false):prepared;
  return ownerRegistrationFlow(ownerEffects(project,prepared.value,host),apply,remove);
};
export const readWorkflowOwnerRegistration=async(project:string,python:string,host:HostName)=>ownerState(project,python,host);
export const verifyWorkflowServices=async(project:string,python:string,host:HostName):Promise<Result<boolean>>=>{
  const state=await ownerState(project,python,host);
  return state.ok?ok(await ownerServices(project,state.value)):state;
};
/** Internal workflow calls use the same owner's public stdio executable and environment, not a UPF gateway. */
export const nativeCodexInvocation=async(project:string,service:ServerName="workflow-integrations")=>{
  if(process.env.CODEX_WORKFLOWS_CONFIG?.trim())return gated("CODEX_WORKFLOWS_CONFIG overrides the owner Workflows tracker configuration.");
  if(!await safePath(project,interpreterPath(project)))return gated("The recorded native installer interpreter path is unsafe.");
  const record=await readFile(interpreterPath(project),"utf8").then(parseJson).catch(()=>gated("Rerun UPF setup to record the selected native installer interpreter."));
  if(!record.ok||!object(record.value)||typeof record.value.python!=="string"||!isAbsolute(record.value.python))return gated("The native installer interpreter record is missing or invalid.");
  const python=record.value.python;
  const installed=await ownerRuntimeInstalled(project,python);
  if(!installed.ok||!installed.value)return installed.ok?gated("The verified native runtime is unavailable."):installed;
  const configuration=await ownerBinding(project,python,false);
  if(!configuration.ok||!configuration.value)return configuration.ok?gated("The owner Workflows binding is missing."):configuration;
  const registrations=await Promise.all((["codex","claude"] as const).map(host=>ownerState(project,python,host)));
  const configured=registrations.find(result=>result.ok&&result.value.states[service]==="verified");
  if(configured?.ok!==true)return gated("No verified native workflow server is registered for the project.");
  const definition=configured.value.definitions[service];
  return ok({python,gateway:definition.args,command:definition.command,env:workflowEnvironment(definition),orchestrator:runner(project,"orchestrator/run_mcp_server.py"),config:configPath(project)});
};
