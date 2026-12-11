import { realpath } from "node:fs/promises";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { sha256 } from "@agent-plugins/compiler";
import { trackerCapabilities, trackerRecovery, fail, flatMap, isArtifact, nodeProjectIO, object, ok, parseJson, parseSettings, text, type Result } from "@agent-plugins/project";
import { nativeCodexInvocation } from "./tooling-native-codex.js";
import { applyScopedStoryStart, recheckStoryReadyForStart, recoverStoryStart, verifyStartBranch } from "./story-readiness.js";
import { readConfinedText, withSetupStage, writeText } from "./tooling-files.js";

const block = (message:string):Result<never>=>fail("invalid-request",message,
  "Reconcile the native gateway’s ticket, named artifacts and approved branch. Keep the original Story; do not replay an unknown transition.");
const nativeFailure=(payload:unknown):Result<never>=>{
  const recovery=object(payload)&&text(payload.code)?trackerRecovery(payload.code):undefined;
  if (recovery!==undefined&&object(payload)&&text(payload.code))
    return fail(payload.code,"Tracker access was not confirmed. Verify the same Story before retrying.",recovery);
  if (object(payload)&&payload.code==="authentication-needed")
    return fail("authentication-needed","The tracker rejected the credential for this native operation.",
      "Verify access through the project’s configured tracker. Check the same Story before retrying.");
  if (object(payload)&&payload.code==="state-conflict")
    return fail("state-conflict","The tracker rejected the approved revision or state change.","Read the same item, check process mappings and preview again.");
  return block("The stock native gateway or orchestrator did not confirm the requested action.");
};
const tool = async(project:string, python:string, args:readonly string[], name:string, parameters:Readonly<Record<string,unknown>>):Promise<Result<unknown>>=>{
  const client=new Client({name:"upf-native-start",version:"1"});
  const transport=new StdioClientTransport({command:python,args:[...args],cwd:project,stderr:"pipe"});
  try {
    await client.connect(transport);
    const value=await client.callTool({name,arguments:parameters},undefined,{timeout:15_000});
    const content=Array.isArray(value.content)?value.content.find((item)=>object(item)&&item.type==="text"):undefined;
    const decoded=object(content)&&text(content.text)?parseJson(content.text):nativeFailure(null);
    return value.isError===true ? nativeFailure(decoded.ok?decoded.value:null) : decoded;
  } catch { return block("The stock native gateway or orchestrator could not be reached."); }
  finally { await client.close().catch(()=>undefined); }
};
const same = (value:unknown,id:string,key:string,state:string):boolean=>object(value)
  && value.id===id && value.key===key && value.state===state;
const isMatchingArtifact = (native:unknown,artifact:unknown):boolean=>object(native) && isArtifact(artifact)
  && native.kind===artifact.kind && native.title===artifact.title && native.revision===artifact.revision
  && (native.content===artifact.content || object(native.provider_data) && native.provider_data.content===artifact.content);

type NativeInvocation = Extract<Awaited<ReturnType<typeof nativeCodexInvocation>>, {ok:true}>["value"];

const checkNative = async (root:string,native:NativeInvocation,id:string,key:string,readyDigest:string,viaGateway:boolean):Promise<Result<true>>=>{
  const evidence=await recheckStoryReadyForStart(root,id,readyDigest);
  if (!evidence.ok) return evidence;
  if (viaGateway) {
    const found=await tool(root,native.python,native.gateway,"tracker_get_work_item",{ref:id});
    if (!found.ok || !same(found.value,id,key,"ready")) return block("The native gateway does not see the same canonical Ready item.");
    const byKey=id===key?found:await tool(root,native.python,native.gateway,"tracker_get_work_item",{ref:key});
    if (!byKey.ok || !same(byKey.value,id,key,"ready")) return block("The canonical key is ambiguous or identifies a different Story.");
    const artifacts=await tool(root,native.python,native.gateway,"tracker_list_artifacts",{ref:id});
    if (!artifacts.ok || !Array.isArray(artifacts.value)) return block("The native gateway did not return the approved named artifacts.");
    const available=artifacts.value as readonly unknown[];
    if (!evidence.value.artifacts.every((artifact)=>available.some((row)=>isMatchingArtifact(row,artifact))))
      return block("The native gateway’s artifacts differ from the Ready evidence.");
  }
  const planned=await tool(root,native.python,["-I",native.orchestrator],"start-ticket",{ticket_id:id,existing_artifacts:evidence.value.artifacts.map(({kind})=>kind)});
  return planned.ok && object(planned.value) && planned.value.status==="completed" && object(planned.value.output)
    && planned.value.output.ticket_id===id && planned.value.output.transition_required==="in_progress"
    ? ok(true) : block("The native start plan did not confirm the intended existing Story.");
};

const transition = async(root:string,native:NativeInvocation,id:string,key:string,branch:string,readyDigest:string):Promise<Result<unknown>>=>{
  const raw=await readConfinedText(root,native.config,native.python);
  if (!raw.ok || raw.value===null) return block("The installed read-only native binding is unavailable.");
  const config=parseJson(raw.value);
  if (!config.ok || !object(config.value) || !object(config.value.tracker)) return block("The installed native binding is not readable.");
  const base=config.value;
  const tracker=config.value.tracker;
  const connection=tracker.connection;
  if (!object(connection) || connection.command!==join(root,".upf-tools","bin","agent-plugin") || !Array.isArray(connection.args)
    || JSON.stringify(connection.args)!==JSON.stringify(["project","serve-local-tracker-reads","--project",root]) || !object(tracker.bindings))
    return block("The installed tracker binding is not the exact read-only UPF connection.");
  const scoped={...base,tracker:{...tracker,bindings:{...tracker.bindings,transition_work_item:"transition_work_item"},
    connection:{...connection,args:[...connection.args,"--approved-start",id,"--ready-digest",readyDigest,"--expected-branch",branch]}}};
  const changed=await withSetupStage(root,native.python,async(work)=>{
    const path=join(work,"approved-native-start.json");
    const saved=await writeText(root,path,JSON.stringify(scoped),null,native.python);
    return saved.ok ? tool(root,native.python,[...native.gateway.slice(0,-1),path],"tracker_transition_work_item",{ref:id,state:"in_progress"}) : saved;
  });
  // A lost reply is safe to reconcile, but never automatically starts the item again.
  const recovered=await recoverStoryStart(root,{id,readyDigest,branch});
  if (!recovered.ok) return changed.ok ? recovered : changed;
  const confirmed=await tool(root,native.python,native.gateway,"tracker_get_work_item",{ref:id});
  return confirmed.ok && same(confirmed.value,id,key,"in_progress")
    ? ok({kind:"native-start-confirmed",id,key,branch,readyDigest}) : block("The native gateway did not read back the started Story.");
};

export const startNativeStory = async(project:string, input:unknown, approved?:string):Promise<Result<unknown>>=>{
  if (!object(input) || !text(input.id) || !text(input.key) || !/^[A-Za-z0-9][A-Za-z0-9-]*$/u.test(input.key)
    || !text(input.branch) || !input.branch.includes(`/${input.key}-`) || !text(input.readyDigest))
    return block("Supply the existing tracker ID, canonical key, chosen issue branch and exact Ready digest.");
  const {id,key,branch,readyDigest}=input;
  const root=await realpath(project).catch(()=>undefined);
  if (root===undefined) return block("The project checkout is unavailable.");
  const approvalDigest=`sha256:${sha256(JSON.stringify({root,id,key,branch,readyDigest}))}`;
  if (approved!==undefined && approved!==approvalDigest) return block("Start approval does not match the exact Story and branch.");
  const native=await nativeCodexInvocation(root);
  if (!native.ok) return native;
  const io=nodeProjectIO(root);
  const configured=flatMap(await io.readSettings(),parseSettings);
  if (!configured.ok) return configured;
  const capability=trackerCapabilities(configured.value.tracker.adapter);
  if (capability.nativeStart===undefined) return block("The configured adapter does not support native Start.");
  const canonical=capability.canonicalStartKey?.(id,key)??ok(key);
  if (!canonical.ok) return canonical;
  const ready=await checkNative(root,native.value,id,key,readyDigest,capability.nativeStart==="gateway");
  if (!ready.ok) return ready;
  if (approved===undefined) return ok({kind:"native-start-preview",id,key,branch,readyDigest,approvalDigest});
  // A scoped adapter does not need a temporary gateway round-trip.
  if (capability.nativeStart==="scoped") {
    const changed=await applyScopedStoryStart(io,configured.value,root,id,readyDigest,branch);
    const recovered=await recoverStoryStart(root,{id,readyDigest,branch});
    return recovered.ok?ok({kind:"native-start-confirmed",id,key,branch,readyDigest}):changed.ok?recovered:changed;
  }
  const matches=await verifyStartBranch(root,branch);
  return matches.ok ? transition(root,native.value,id,key,branch,readyDigest) : matches;
};
