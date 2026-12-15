import { realpath } from "node:fs/promises";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { trackerCapabilities, trackerRecovery, fail, flatMap, isArtifact, nodeProjectIO, object, ok, parseJson, parseSettings, text, type Result, type Settings } from "@agent-plugins/project";
import { nativeCodexInvocation } from "./tooling-native-codex.js";
import { bridgeActivationRow } from "./local-tracker-reader.js";
import { applyScopedStoryStart, recheckStoryReadyForStart, recoverStoryStart } from "./story-readiness.js";
import { readConfinedText, withSetupStage, writeText } from "./tooling-files.js";
import { activationApproval, activationBlocked, activationDestination, activationGrantEnv,
  parseActivationPlan, verifyActivationStart, writeActivationCheckpoint, type ActivationGrant, type ActivationIntent } from "./activation-approval.js";

const block = (message:string):Result<never>=>fail("invalid-request",message,
  "Reconcile the native gateway’s ticket, named artifacts and approved branch. Keep the original Story; do not replay an unknown transition.");
const nativeFailure=(payload:unknown):Result<never>=>{
  const recovery=object(payload)&&text(payload.code)?trackerRecovery(payload.code):undefined;
  if (recovery!==undefined&&object(payload)&&text(payload.code))
    return fail(payload.code,"Tracker access was not confirmed. Verify the same Story before retrying.",recovery);
  if (object(payload)&&payload.code==="authentication-needed")
    return fail("authentication-needed","The tracker rejected the credential for this native operation.",
      "Verify access through the project’s configured tracker. Check the same Story before retrying.");
  if (object(payload)&&text(payload.code)&&[
    "activation_hierarchy","activation_terminal","activation_plan_changed",
    "activation_reconcile_inactive","activation_incomplete",
  ].includes(payload.code))
    return fail(payload.code,"CWP could not verify the selected ticket's activation plan.",
      "Check the exact ticket and ancestor states through the configured tracker before requesting a new preview.");
  if (object(payload)&&payload.code==="state-conflict")
    return fail("state-conflict","The tracker rejected the approved revision or state change.","Read the same item, check process mappings and preview again.");
  return block("The stock native gateway or orchestrator did not confirm the requested action.");
};
const tool = async(project:string, python:string, args:readonly string[], name:string, parameters:Readonly<Record<string,unknown>>,grant?:ActivationGrant):Promise<Result<unknown>>=>{
  const client=new Client({name:"upf-native-start",version:"1"});
  const transport=new StdioClientTransport({command:python,args:[...args],cwd:project,stderr:"pipe",
    ...(grant===undefined?{}:{env:{[activationGrantEnv]:JSON.stringify(grant)}})});
  try {
    await client.connect(transport);
    const value=await client.callTool({name,arguments:parameters},undefined,{timeout:name==="tracker_activate_work_item"?90_000:15_000});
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

const checkNative = async (root:string,native:NativeInvocation,id:string,key:string,readyDigest:string):Promise<Result<true>>=>{
  const evidence=await recheckStoryReadyForStart(root,id,readyDigest);
  if (!evidence.ok) return evidence;
  {
    const found=await tool(root,native.python,native.gateway,"tracker_get_work_item",{ref:id});
    if (!found.ok || !same(found.value,id,key,evidence.value.expectedState??"ready")) return block("The native gateway does not see the same canonical Ready item.");
    const byKey=id===key?found:await tool(root,native.python,native.gateway,"tracker_get_work_item",{ref:key});
    if (!byKey.ok || !same(byKey.value,id,key,evidence.value.expectedState??"ready")) return block("The canonical key is ambiguous or identifies a different Story.");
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

const scopedConfig = async (root:string,native:NativeInvocation):Promise<Result<unknown>>=>{
  const raw=await readConfinedText(root,native.config,native.python);
  if (!raw.ok || raw.value===null) return block("The installed read-only native binding is unavailable.");
  const config=parseJson(raw.value);
  if (!config.ok || !object(config.value) || !object(config.value.tracker)) return block("The installed native binding is not readable.");
  const tracker=config.value.tracker;
  const connection=tracker.connection;
  if (!object(connection) || connection.command!==join(root,".upf-tools","bin","agent-plugin")
    || JSON.stringify(connection.args)!==JSON.stringify(["project","serve-local-tracker-reads","--project",root])
    || !object(tracker.bindings))
    return block("The installed tracker binding is not the exact read-only UPF connection.");
  return ok({...config.value,tracker:{...tracker,bindings:{...tracker.bindings,transition_work_item:"transition_work_item"},
    connection:{...connection,args:["project","serve-native-activation","--project",root]}}});
};

const completeStart = async(root:string,settings:Settings,intent:Extract<ActivationIntent,{kind:"start"}>)=>{
  const changed=await applyScopedStoryStart(nodeProjectIO(root),settings,root,intent.ref,intent.readyDigest,intent.branch);
  const recovered=await recoverStoryStart(root,{id:intent.ref,readyDigest:intent.readyDigest,branch:intent.branch});
  return recovered.ok ? ok({kind:"native-start-confirmed",id:intent.ref,key:intent.key,branch:intent.branch,readyDigest:intent.readyDigest})
    : changed.ok ? recovered : changed;
};

const completeStatus = async(root:string,settings:Settings,grant:ActivationGrant,applied:unknown):Promise<Result<unknown>>=>{
  const target=grant.plan.items[0];
  if (target?.state!=="in_progress") return ok(applied);
  const io=nodeProjectIO(root);
  const read=await (settings.tracker.adapter==="local" ? io.local({operation:"get_work_item",ref:target.id}) : io.remote(settings.tracker,{operation:"get_work_item",ref:target.id}))();
  if (!read.ok || !("id" in read.value)) return activationBlocked("The reconciled target could not be read back.");
  const row=await bridgeActivationRow(io,settings,root,read.value);
  const recorded=await writeActivationCheckpoint(io,settings,root,grant,read.value,row,true);
  return recorded.ok?ok(applied):recorded;
};

const activation = async(project:string,intent:ActivationIntent,approved?:string):Promise<Result<unknown>>=>{
  const root=await realpath(project).catch(()=>undefined);
  if (root===undefined) return block("The project checkout is unavailable.");
  const native=await nativeCodexInvocation(root);
  if (!native.ok) return native;
  const io=nodeProjectIO(root);
  const configured=flatMap(await io.readSettings(),parseSettings);
  if (!configured.ok) return configured;
  const settings=configured.value;
  const capability=trackerCapabilities(settings.tracker.adapter);
  if (capability.nativeStart===undefined) return block("The configured adapter does not support the protected CWP activation bridge.");
  if (intent.kind==="start") {
    const canonical=capability.canonicalStartKey?.(intent.ref,intent.key)??ok(intent.key);
    if (!canonical.ok) return canonical;
    const ready=await checkNative(root,native.value,intent.ref,intent.key,intent.readyDigest);
    if (!ready.ok) return ready;
  }
  const config=await scopedConfig(root,native.value);
  if (!config.ok) return config;
  return withSetupStage(root,native.value.python,async(work)=>{
    const path=join(work,"native-activation.json");
    const saved=await writeText(root,path,JSON.stringify(config.value),null,native.value.python);
    if (!saved.ok) return saved;
    const args=[...native.value.gateway.slice(0,-1),path];
    const request={ref:intent.ref,reconcile:intent.kind==="status"&&intent.reconcile};
    const preview=await tool(root,native.value.python,args,"tracker_activate_work_item",request);
    if (!preview.ok) return preview;
    const plan=flatMap(preview,value=>parseActivationPlan(value,intent.ref));
    if (!plan.ok) return plan;
    const grant={destination:activationDestination(root,settings),intent,plan:plan.value};
    const approvalDigest=activationApproval(grant);
    if (approved===undefined) return intent.kind==="start"
      ? ok({kind:"native-start-preview",id:intent.ref,key:intent.key,branch:intent.branch,readyDigest:intent.readyDigest,approvalDigest,activation:plan.value})
      : ok({kind:"native-activation-preview",ref:intent.ref,approvalDigest,activation:plan.value});
    if (approved!==approvalDigest) return activationBlocked("Approval does not match the exact ticket, tracker and current CWP plan.");
    const allowed=await verifyActivationStart(root,intent);
    if (!allowed.ok) return allowed;
    const applied=await tool(root,native.value.python,args,"tracker_activate_work_item",{...request,expectedPlan:plan.value.planId},grant);
    if (!applied.ok) return applied;
    if (!object(applied.value) || applied.value.status!=="activated" || applied.value.planId!==plan.value.planId
      || !Array.isArray(applied.value.confirmedIds) || JSON.stringify(applied.value.confirmedIds)!==JSON.stringify(plan.value.items.map(({id})=>id)))
      return fail("activation-incomplete","CWP could not confirm the entire activation plan.",
        "Read the same ticket, preview the remaining transitions, and approve the revised plan. Implementation has not been started.",applied.value);
    return intent.kind==="start" ? completeStart(root,settings,intent) : completeStatus(root,settings,grant,applied.value);
  });
};

export const startNativeStory = async(project:string, input:unknown, approved?:string):Promise<Result<unknown>>=>{
  if (!object(input) || !text(input.id) || !text(input.key) || !/^[A-Za-z0-9][A-Za-z0-9-]*$/u.test(input.key)
    || !text(input.branch) || !input.branch.includes(`/${input.key}-`) || !text(input.readyDigest))
    return block("Supply the existing tracker ID, canonical key, chosen issue branch and exact Ready digest.");
  return activation(project,{kind:"start",ref:input.id,key:input.key,branch:input.branch,readyDigest:input.readyDigest},approved);
};

export const activateNativeTicket = (project:string,input:unknown,approved?:string):Promise<Result<unknown>> =>
  object(input)&&text(input.ref)&&(input.reconcile===undefined||typeof input.reconcile==="boolean")
    ? activation(project,{kind:"status",ref:input.ref,reconcile:input.reconcile===true},approved)
    : Promise.resolve(activationBlocked("Supply the exact tracker reference and optional reconciliation intent."));
