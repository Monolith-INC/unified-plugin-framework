import { azureArtifacts, azureChildIds, azureFailure, azureMarker, azureParent, azureScopeKey, digestAzureText,
  type AzureEffects, type AzurePatch } from "./azure-evidence.js";
import { validAzureItem, validAzureOrganization, validAzureProject } from "./azure-scope.js";
import { collect, fail, flatMap, isKind, isState, object, ok, page, READY_CHECKPOINT_KIND, START_CHECKPOINT_KIND, text,
  type Artifact, type CheckpointTransition, type JsonObject, type Request, type Result, type State, type Task, type TrackerReply, type WorkItem } from "./model.js";
import type { TrackerSettings } from "./settings.js";

const kinds = Object.freeze({epic:"Epic",feature:"Feature",user_story:"User Story",task:"Task",bug:"Bug"});
const states = Object.freeze({backlog:"New",ready:"Approved",in_progress:"Active",done:"Closed",canceled:"Removed"});
const azureState=(settings:TrackerSettings,state:State):string=>settings.values[`state.${state}`]??states[state];
const mapped = (labels:readonly (readonly [string,string])[],actual:unknown):string|undefined=>{
  const keys=labels.filter(([,label])=>label===actual);
  return keys.length===1 ? keys[0]?.[0] : undefined;
};
const failed = azureFailure;

export const azureReadUrl = (settings: TrackerSettings, ref: string): Result<URL> => {
  if (!validAzureItem(ref) || !validAzureOrganization(settings.values.organization) || !validAzureProject(settings.values.project))
    return failed("invalid-request", "Azure Boards needs an exact numeric work-item ID and the accepted organization and project.");
  const url = new URL(`https://dev.azure.com/${encodeURIComponent(settings.values.organization)}/${encodeURIComponent(settings.values.project)}/_apis/wit/workitems/${ref}`);
  url.searchParams.set("api-version","7.1");
  url.searchParams.set("$expand","relations");
  return ok(url);
};

const rawItem = (settings: TrackerSettings, ref: string, value: unknown) => {
  if (!object(value) || !object(value.fields) || String(value.id)!==ref)
    return failed("invalid-reply", "Azure Boards did not return the exact requested work-item ID.");
  const name=value.fields["System.TeamProject"];
  return typeof name==="string" && name.toLowerCase()===settings.values.project?.toLowerCase()
    ? ok({raw:value,fields:value.fields}) : failed("outside-project", "The returned work item is outside the confirmed Azure Boards project.");
};
const mappedItem = (settings:TrackerSettings,ref:string,raw:JsonObject,fields:JsonObject):Result<WorkItem> => {
  const kind=mapped(Object.entries(kinds).map(([key,label])=>[key,settings.values[`kind.${key}`]??label]),fields["System.WorkItemType"]);
  const state=mapped(Object.entries(states).map(([key])=>[key,azureState(settings,key as State)]),fields["System.State"]);
  if (!isKind(kind)) return fail("unmapped-kind","The Azure Boards work-item type has no unique project mapping.",
    "Set the matching kind.<key> label in tracker.values and retry the same item.");
  if (!isState(state)) return fail("unmapped-state","The Azure Boards state has no unique project mapping.",
    "Set the matching state.<key> label in tracker.values and retry the same item.");
  const title=fields["System.Title"];
  return text(title) ? flatMap(azureParent(settings,raw),parent=>ok({id:ref,kind,state,title,
    description:typeof fields["System.Description"]==="string"?fields["System.Description"]:"",
    parent,url:`https://dev.azure.com/${encodeURIComponent(settings.values.organization??"")}/${encodeURIComponent(settings.values.project??"")}/_workitems/edit/${ref}`}))
    : failed("invalid-reply","Azure Boards did not return a readable title.");
};
type AzureItem={readonly raw:JsonObject;readonly item:WorkItem;readonly url:URL};
type ReadPort=(url:URL)=>Task<unknown>;
const readItem = async(settings:TrackerSettings,ref:string,port:ReadPort):Promise<Result<AzureItem>>=>{
  const url=azureReadUrl(settings,ref);
  if (!url.ok) return url;
  const result=await port(url.value)();
  return flatMap(flatMap(result,value=>rawItem(settings,ref,value)),({raw,fields})=>
    flatMap(mappedItem(settings,ref,raw,fields),item=>ok({raw,item,url:url.value})));
};
const readChildren = async(settings:TrackerSettings,target:AzureItem,effects:AzureEffects)=>{
  const children=azureChildIds(settings,target.raw);
  if (!children.ok) return children;
  if (children.value.length>100 || new Set(children.value).size!==children.value.length)
    return failed("invalid-reply","The Azure item has duplicate child links or exceeds the supported child count.");
  const rows=await Promise.all(children.value.map(id=>readItem(settings,id,effects.read)));
  return flatMap(collect(rows),values=>ok(page(values.map(({item})=>item))));
};
const same = (a:Artifact,b:Artifact)=>a.kind===b.kind&&a.title===b.title&&a.revision===b.revision&&a.content===b.content;
type Write=Extract<Request,{operation:"transition_work_item"}>|CheckpointTransition;
type Guarded = {
  readonly from:State;readonly to:State;readonly marker:Artifact;readonly evidence:readonly Artifact[];
  readonly revision?:string;readonly children:readonly string[];readonly title:string;readonly parent:string;readonly descriptionRevision:string;
};
const validBranch = (branch:unknown):branch is string=>typeof branch==="string"
  && /^(?:feature|user-story|bugfix|hotfix|refactor|chore|task|spike)\/[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)+$/u.test(branch);
const writePlan = (settings:TrackerSettings,request:Write):Guarded|undefined=>{
  const scope=azureScopeKey(settings);
  if (request.operation==="commit_checkpoint" && request.to==="ready" && (request.from==="backlog"||request.from==="ready")
    && request.expectedScope===scope && request.activeKind===READY_CHECKPOINT_KIND && request.checkpoint.kind===READY_CHECKPOINT_KIND
    && request.evidence.length>0 && request.childIds!==undefined && request.childIds.length>0 && request.title!==undefined
    && request.parent!==undefined && request.descriptionRevision!==undefined)
    return {from:request.from,to:"ready",marker:request.checkpoint,evidence:request.evidence,children:request.childIds,
      title:request.title,parent:request.parent,descriptionRevision:request.descriptionRevision,
      ...(request.activeRevision===undefined?{}:{revision:request.activeRevision})};
  if (request.operation==="transition_work_item" && request.state==="in_progress" && request.expectedState==="ready"
    && request.expectedReady?.expectedScope===scope && validBranch(request.expectedReady.branch)) {
    const guard=request.expectedReady;
    return {from:"ready",to:"in_progress",evidence:[...guard.artifacts,guard.receipt],revision:guard.receipt.revision,children:guard.taskIds,
      title:guard.title,parent:guard.parent,descriptionRevision:guard.descriptionRevision,
      marker:{kind:START_CHECKPOINT_KIND,title:"UPF implementation start evidence",revision:guard.receipt.revision,
        content:JSON.stringify({id:request.ref,branch:guard.branch,readyRevision:guard.receipt.revision})}};
  }
  return undefined;
};
const patchState = async(settings:TrackerSettings,target:AzureItem,plan:Guarded,effects:AzureEffects):Promise<Result<WorkItem>>=>{
  const {raw,item,url}=target;
  const rev=raw.rev;
  if (typeof rev!=="number"||!Number.isSafeInteger(rev)||rev<1)
    return failed("invalid-reply","Azure did not supply a work-item revision for the guarded update.");
  const update=new URL(url);
  update.search="?api-version=7.1";
  const patched=await effects.patch(update,[
    {op:"test",path:"/rev",value:rev},
    {op:"add",path:"/fields/System.State",value:azureState(settings,plan.to)},
    {op:"add",path:"/fields/System.History",value:azureMarker(plan.marker)},
  ])();
  if (!patched.ok) return patched;
  return flatMap(rawItem(settings,item.id,patched.value),({raw:updated,fields})=>
    flatMap(mappedItem(settings,item.id,updated,fields),next=>next.state===plan.to && updated.rev===rev+1
      ? ok(next) : failed("invalid-reply","Azure did not confirm the exact next work-item revision and state.")));
};
const guardedWrite = async(settings:TrackerSettings,target:AzureItem,plan:Guarded,effects:AzureEffects):Promise<Result<WorkItem>>=>{
  const item=target.item;
  const conflict=()=>failed("state-conflict","The exact Azure Story, active checkpoint or its prerequisites changed.");
  if (item.kind!=="user_story"||item.state!==plan.from||item.title!==plan.title||item.parent!==plan.parent
    || digestAzureText(item.description)!==plan.descriptionRevision) return conflict();
  const [children,artifacts]=await Promise.all([readChildren(settings,target,effects),azureArtifacts(settings,target.url,target.raw,effects,true)]);
  if (!children.ok) return children;
  if (!artifacts.ok) return artifacts;
  const active=artifacts.value.items.filter(({kind})=>kind===READY_CHECKPOINT_KIND).at(-1);
  const tasks=children.value.items;
  if (active?.revision!==plan.revision || tasks.length!==plan.children.length || new Set(tasks.map(({id})=>id)).size!==tasks.length
    || tasks.some(({id,kind,parent})=>kind!=="task"||parent!==item.id||!plan.children.includes(id))
    || plan.evidence.some((expected)=>artifacts.value.items.filter((actual)=>same(actual,expected)).length!==1)) return conflict();
  if (plan.from===plan.to && active!==undefined && same(active,plan.marker)) return ok(item);
  if (artifacts.value.items.some((entry)=>entry.kind===plan.marker.kind&&entry.revision===plan.marker.revision)) return conflict();
  return patchState(settings,target,plan,effects);
};
const unsupported=(request:Request)=>fail("unsupported-operation",`Azure Boards ${request.operation} is not supported outside the approved Ready and Start workflow.`,
  "Keep using the same Azure Boards item; do not create a Local copy.");

export const azureWorkItem = (settings:TrackerSettings,request:Request,port:ReadPort|AzureEffects):Task<TrackerReply>=>async()=>{
  const read=typeof port==="function"?port:port.read;
  if (request.operation==="get_work_item") return flatMap(await readItem(settings,request.ref,read),({item})=>ok(item));
  if (typeof port==="function") return unsupported(request);
  switch (request.operation) {
    case "list_children":
    case "list_artifacts": {
      const result=await readItem(settings,request.ref,read);
      if (!result.ok) return result;
      return request.operation==="list_children" ? readChildren(settings,result.value,port)
        : azureArtifacts(settings,result.value.url,result.value.raw,port);
    }
    case "commit_checkpoint":
    case "transition_work_item": {
      const plan=writePlan(settings,request);
      if (plan===undefined) return unsupported(request);
      const result=await readItem(settings,request.ref,read);
      return result.ok?guardedWrite(settings,result.value,plan,port):result;
    }
    default:return unsupported(request);
  }
};
const httpFailure = (status:number,write:boolean) => {
  if (status===401||status===403) return failed("authentication-needed",write
    ? "Azure Boards rejected the write credential or scope. Work Items Read & write is required for Ready and Start."
    : "Azure Boards rejected the read credential or scope.");
  if (status===404) return failed("not-found","Azure Boards did not find the requested resource in the configured project.");
  if (write && [400,409,412,422].includes(status)) return failed("state-conflict","Azure rejected the revision, state mapping, or project process rule.");
  return failed("tracker-error",write?"Azure Boards did not confirm the update. Check the history before considering another attempt.":"Azure Boards did not complete the read.");
};
const requestAzure = (token:string,request:typeof fetch,url:URL,changes?:AzurePatch):Task<Response>=>async()=>{
  if (!token) return failed("authentication-needed","Set AZURE_DEVOPS_PAT with read access in the connector environment.");
  if (url.origin!=="https://dev.azure.com" || url.username || url.password)
    return failed("invalid-request","The Azure Boards URL is outside the permitted provider.");
  const auth={Accept:changes===undefined?"*/*":"application/json",Authorization:`Basic ${Buffer.from(`:${token}`).toString("base64")}`};
  try {
    const response=await request(url,{redirect:"error",signal:AbortSignal.timeout(10000),
      ...(changes===undefined ? {method:"GET",headers:auth} : {method:"PATCH",headers:{...auth,"Content-Type":"application/json-patch+json"},body:JSON.stringify(changes)})});
    return response.ok ? ok(response) : httpFailure(response.status,changes!==undefined);
  } catch {
    return failed("connection-unavailable",changes===undefined?"The Azure Boards read timed out or could not reach the provider."
      :"Azure did not confirm the update. Check the item history before another attempt.");
  }
};
const json = async(result:Result<Response>):Promise<Result<unknown>>=>{
  if (!result.ok) return result;
  if (!result.value.headers.get("content-type")?.includes("application/json")) return failed("invalid-reply","Azure Boards returned a non-JSON reply.");
  return result.value.json().then(ok).catch(()=>failed("invalid-reply","Azure Boards returned malformed JSON."));
};
const maxSpecBytes=256*1024;
const spec = async(result:Result<Response>):Promise<Result<string>>=>{
  if (!result.ok) return result;
  const contentType=result.value.headers.get("content-type")?.split(";")[0]?.trim();
  if (contentType!==undefined && !["application/octet-stream","text/plain","text/markdown"].includes(contentType))
    return failed("invalid-reply","Azure did not return a supported Markdown attachment response.");
  const stream=result.value.body;
  if (stream===null) return failed("invalid-reply","Azure returned no attachment body.");
  const reader=stream.getReader();
  const decode=new TextDecoder("utf-8",{fatal:true});
  const read=async(size:number,previous:string):Promise<Result<string>>=>{
    const row=await reader.read();
    if (row.done) return ok(previous+decode.decode());
    const next=size+row.value.byteLength;
    if (next>maxSpecBytes) {
      await reader.cancel();
      return failed("invalid-reply","An Azure specification attachment exceeded the size limit.");
    }
    return read(next,previous+decode.decode(row.value,{stream:true}));
  };
  return read(0,"").catch(()=>failed("invalid-reply","Azure did not return a readable UTF-8 specification.")).finally(()=>reader.releaseLock());
};
export const azureHttps = (token:string,request:typeof fetch=fetch):AzureEffects=>({
  read:url=>()=>requestAzure(token,request,url)().then(json),
  attachment:url=>()=>requestAzure(token,request,url)().then(spec),
  patch:(url,changes)=>()=>requestAzure(token,request,url,changes)().then(json),
});
export const azureHttpsRead = (token:string,request:typeof fetch=fetch):ReadPort=>azureHttps(token,request).read;
