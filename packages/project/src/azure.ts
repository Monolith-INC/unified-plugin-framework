import { azureArtifacts, azureChildIds, azureFailure, azureMarker, azureParent, azureReadyInCurrentState, azureScopeKey, digestAzureText,
  type AzureEffects } from "./azure-evidence.js";
import { canonicalAzureDiscoveryRef, validAzureItem, validAzureOrganization, validAzureProject } from "./azure-scope.js";
import { collect, fail, flatMap, isKind, isState, object, ok, page, DELIVERY_CHECKPOINT_KIND, READY_CHECKPOINT_KIND, START_CHECKPOINT_KIND, text,
  type Artifact, type CheckpointTransition, type DiscoverySubject, type JsonObject, type Request, type Result, type State, type Task, type TrackerReply, type WorkItem } from "./model.js";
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
const azureKind = (settings: TrackerSettings, actual: unknown) =>
  mapped(Object.entries(kinds).map(([key,label])=>[key,settings.values[`kind.${key}`]??label]),actual);
const mappedState = (settings: TrackerSettings, actual: unknown) =>
  mapped(Object.entries(states).map(([key])=>[key,azureState(settings,key as State)]),actual);
const mappedItem = (settings:TrackerSettings,ref:string,raw:JsonObject,fields:JsonObject):Result<WorkItem> => {
  const kind=azureKind(settings,fields["System.WorkItemType"]);
  const state=mappedState(settings,fields["System.State"]);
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
type AzureItem={readonly raw:JsonObject;readonly item:WorkItem};
type ReadPort=(ref:string)=>Task<unknown>;
const readScoped = async(settings:TrackerSettings,ref:string,port:ReadPort)=>{
  const scope=azureReadUrl(settings,ref);
  if (!scope.ok) return scope;
  return flatMap(await port(ref)(),value=>rawItem(settings,ref,value));
};
const readItem = async(settings:TrackerSettings,ref:string,port:ReadPort):Promise<Result<AzureItem>> =>
  flatMap(await readScoped(settings,ref,port),({raw,fields})=>
    flatMap(mappedItem(settings,ref,raw,fields),item=>ok({raw,item})));
const logicalReady = (settings:TrackerSettings):boolean=>settings.values["state.ready"]===undefined;
const readLogicalItem = async(settings:TrackerSettings,ref:string,port:ReadPort|AzureEffects):Promise<Result<AzureItem>> => {
  const result=await readItem(settings,ref,typeof port==="function"?port:port.read);
  if (!result.ok || typeof port==="function" || !logicalReady(settings)
    || result.value.item.kind!=="user_story" || result.value.item.state!=="backlog") return result;
  const {raw,item}=result.value;
  return flatMap(await azureReadyInCurrentState(settings,ref,raw,port),({ready,cycle})=>ok({raw,item:{...item,state:ready?"ready":item.state,...(cycle===undefined?{}:{readyCycle:cycle})}}));
};
const discoverySubject = (settings:TrackerSettings,ref:string,fields:JsonObject):Result<DiscoverySubject>=>{
  const sourceKind=fields["System.WorkItemType"];
  const sourceState=fields["System.State"];
  const title=fields["System.Title"];
  const kind=azureKind(settings,sourceKind);
  const state=mappedState(settings,sourceState);
  if (!text(sourceKind)||!text(sourceState)||!text(title))
    return failed("invalid-reply","Azure Boards did not return a readable title, source type and state.");
  return isState(state) ? ok({id:ref,title,provider:"azure_devops",sourceKind,sourceState,state,
    description:typeof fields["System.Description"]==="string"?fields["System.Description"]:"",
    deliveryKind:isKind(kind)?kind:null,
    deliveryLimit:"Keep the same Azure ID through Ready, Start and delivery. Publishing and closeout require their own approval, supported project bindings and verified evidence."})
    : fail("unmapped-state","The Azure Boards state has no unique project mapping.","Check the state mapping and retry the same source item.");
};
export const readAzureDiscoverySubject = (settings:TrackerSettings,ref:string,port:ReadPort):Task<DiscoverySubject> =>
  async()=>{
    const id=canonicalAzureDiscoveryRef(ref)??ref;
    return flatMap(await readScoped(settings,id,port),({fields})=>discoverySubject(settings,id,fields));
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
  readonly activeKind:string;readonly revision?:string;readonly children?:readonly string[];readonly title:string;readonly parent:string;readonly descriptionRevision:string;
};
const validBranch = (branch:unknown):branch is string=>typeof branch==="string"
  && /^(?:feature|user-story|bugfix|hotfix|refactor|chore|task|spike)\/[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)+$/u.test(branch);
const writePlan = (settings:TrackerSettings,request:Write):Guarded|undefined=>{
  const scope=azureScopeKey(settings);
  if (request.operation==="commit_checkpoint" && request.to==="ready" && (request.from==="backlog"||request.from==="ready")
    && request.expectedScope===scope && request.activeKind===READY_CHECKPOINT_KIND && request.checkpoint.kind===READY_CHECKPOINT_KIND
    && request.evidence.length>0 && request.childIds!==undefined && request.childIds.length>0 && request.title!==undefined
    && request.parent!==undefined && request.descriptionRevision!==undefined)
    return {from:request.from,to:"ready",activeKind:READY_CHECKPOINT_KIND,marker:request.checkpoint,evidence:request.evidence,children:request.childIds,
      title:request.title,parent:request.parent,descriptionRevision:request.descriptionRevision,
      ...(request.activeRevision===undefined?{}:{revision:request.activeRevision})};
  if (request.operation==="transition_work_item" && request.state==="in_progress" && request.expectedState==="ready"
    && request.expectedReady?.expectedScope===scope && validBranch(request.expectedReady.branch)) {
    const guard=request.expectedReady;
    return {from:"ready",to:"in_progress",activeKind:READY_CHECKPOINT_KIND,evidence:[...guard.artifacts,guard.receipt],revision:guard.receipt.revision,children:guard.taskIds,
      title:guard.title,parent:guard.parent,descriptionRevision:guard.descriptionRevision,
      marker:{kind:START_CHECKPOINT_KIND,title:"UPF implementation start evidence",revision:guard.receipt.revision,
        content:JSON.stringify({id:request.ref,branch:guard.branch,readyRevision:guard.receipt.revision})}};
  }
  if (request.operation==="commit_checkpoint" && request.from==="in_progress" && request.to==="done"
    && request.expectedScope===scope && request.activeKind==="requirements-review" && text(request.activeRevision)
    && request.checkpoint.kind===DELIVERY_CHECKPOINT_KIND && request.evidence.length===2
    && request.evidence.some(({kind,revision})=>kind==="requirements-review"&&revision===request.activeRevision)
    && request.evidence.some(({kind})=>kind==="implementation-verification") && request.title!==undefined
    && request.parent!==undefined && request.descriptionRevision!==undefined)
    return {from:"in_progress",to:"done",activeKind:request.activeKind,revision:request.activeRevision,marker:request.checkpoint,
      evidence:request.evidence,title:request.title,parent:request.parent,descriptionRevision:request.descriptionRevision};
  return undefined;
};
const patchState = async(settings:TrackerSettings,target:AzureItem,plan:Guarded,effects:AzureEffects):Promise<Result<WorkItem>>=>{
  const {raw,item}=target;
  const rev=raw.rev;
  if (typeof rev!=="number"||!Number.isSafeInteger(rev)||rev<1)
    return failed("invalid-reply","Azure did not supply a work-item revision for the guarded update.");
  const state=object(raw.fields)?raw.fields["System.State"]:undefined;
  const nextState=plan.to==="ready"&&logicalReady(settings)&&state===azureState(settings,"backlog")?state:azureState(settings,plan.to);
  const patched=await effects.patch(item.id,[
    {op:"test",path:"/rev",value:rev},
    ...(state===nextState?[]:[{op:"add" as const,path:"/fields/System.State",value:nextState}]),
    {op:"add",path:"/fields/System.History",value:azureMarker(plan.marker)},
  ])();
  if (!patched.ok) return patched;
  return flatMap(rawItem(settings,item.id,patched.value),({raw:updated,fields})=>
    flatMap(mappedItem(settings,item.id,updated,fields),next=>fields["System.State"]===nextState && updated.rev===rev+1
      ? ok({...next,state:plan.to}) : failed("invalid-reply","Azure did not confirm the exact next work-item revision and state.")));
};
const matchesChildTasks = (parent:string,expected:readonly string[],actual:readonly WorkItem[]):boolean =>
  actual.length===expected.length && new Set(actual.map(({id})=>id)).size===actual.length
    && actual.every(({id,kind,parent:actualParent})=>kind==="task"&&actualParent===parent&&expected.includes(id));
const guardedWrite = async(settings:TrackerSettings,target:AzureItem,plan:Guarded,effects:AzureEffects):Promise<Result<WorkItem>>=>{
  const item=target.item;
  const conflict=()=>failed("state-conflict","The exact Azure Story, active checkpoint or its prerequisites changed.");
  if (item.kind!=="user_story"||item.state!==plan.from||item.title!==plan.title||item.parent!==plan.parent
    || digestAzureText(item.description)!==plan.descriptionRevision) return conflict();
  const [children,artifacts]=await Promise.all([plan.children===undefined ? ok(page<WorkItem>([])) : readChildren(settings,target,effects),
    azureArtifacts(settings,target.item.id,target.raw,effects,true)]);
  if (!children.ok) return children;
  if (!artifacts.ok) return artifacts;
  const active=artifacts.value.items.filter(({kind})=>kind===plan.activeKind).at(-1);
  if (active?.revision!==plan.revision || (plan.children!==undefined && !matchesChildTasks(item.id,plan.children,children.value.items))
    || plan.evidence.some((expected)=>artifacts.value.items.filter((actual)=>same(actual,expected)).length!==1)) return conflict();
  if (plan.from===plan.to && active!==undefined && same(active,plan.marker)) return ok(item);
  if (artifacts.value.items.some((entry)=>entry.kind===plan.marker.kind&&entry.revision===plan.marker.revision)) return conflict();
  return patchState(settings,target,plan,effects);
};
const unsupported=(request:Request)=>fail("unsupported-operation",`Azure Boards ${request.operation} is not supported outside the approved Ready, Start and delivery closeout workflow.`,
  "Keep using the same Azure Boards item; do not create a Local copy.");

export const azureWorkItem = (settings:TrackerSettings,request:Request,port:ReadPort|AzureEffects):Task<TrackerReply>=>async()=>{
  const read=typeof port==="function"?port:port.read;
  if (request.operation==="get_work_item") return flatMap(await readLogicalItem(settings,request.ref,port),({item})=>ok(item));
  if (typeof port==="function") return unsupported(request);
  switch (request.operation) {
    case "list_children": {
      const result=await readItem(settings,request.ref,read);
      return result.ok ? readChildren(settings,result.value,port) : result;
    }
    case "list_artifacts": {
      // Reading evidence needs the exact scoped source, not a delivery-kind translation.
      const result=await readScoped(settings,request.ref,read);
      return result.ok ? azureArtifacts(settings,request.ref,result.value.raw,port) : result;
    }
    case "commit_checkpoint":
    case "transition_work_item": {
      const plan=writePlan(settings,request);
      if (plan===undefined) return unsupported(request);
      const result=await readLogicalItem(settings,request.ref,port);
      return result.ok?guardedWrite(settings,result.value,plan,port):result;
    }
    default:return unsupported(request);
  }
};
