import type { NativePublicationEvidence } from "../../tracker-adapters.js";
import { ancestor, ancestry, deliveryDenied, deliverySha, fixtureLanding, fixtureRef, type DeliveryGit, type DeliveryInput, type DeliveryLanding } from "../../delivery.js";
import { azureArtifacts, azureChildIds, azureFailure, azureMarker, azureParent, azureReadyInCurrentState, azureScopeKey, digestAzureText,
  type AzureEffects } from "./azure-evidence.js";
import { canonicalAzureDiscoveryRef, validAzureItem, validAzureOrganization, validAzureProject } from "./azure-scope.js";
import { ACTIVITY_CHECKPOINT_KIND, hasTrackerActivity, collect, fail, flatMap, isArtifact, parseJson, isKind, isState, object, ok, page, DELIVERY_CHECKPOINT_KIND, READY_CHECKPOINT_KIND, START_CHECKPOINT_KIND, text,
  type Artifact, type CheckpointTransition, type DiscoverySubject, type JsonObject, type Request, type Result, type State, type Task, type TrackerReply, type WorkItem } from "../../model.js";
import type { TrackerSettings } from "../../settings.js";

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

const responseOrganization = (value:unknown):string|undefined => {
  const url=typeof value==="string" ? URL.parse(value) : null;
  if (url?.protocol!=="https:" || url.username!=="" || url.password!=="") return undefined;
  const host=url.hostname.toLowerCase();
  return host==="dev.azure.com" ? url.pathname.split("/")[1]?.toLowerCase()
    : host.endsWith(".visualstudio.com") ? host.slice(0,-".visualstudio.com".length) : undefined;
};
const rawItem = (settings: TrackerSettings, ref: string, value: unknown, verifyOrganization=false) => {
  if (!object(value) || !object(value.fields) || String(value.id)!==ref)
    return failed("invalid-reply", "Azure Boards did not return the exact requested work-item ID.");
  if (verifyOrganization && responseOrganization(value.url)!==settings.values.organization?.toLowerCase())
    return failed("outside-project", "The returned work item is outside the confirmed Azure Boards organization.");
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
    ...(typeof raw.rev==="number"&&Number.isSafeInteger(raw.rev)&&raw.rev>0?{providerRevision:raw.rev}:{}),
    parent,url:`https://dev.azure.com/${encodeURIComponent(settings.values.organization??"")}/${encodeURIComponent(settings.values.project??"")}/_workitems/edit/${ref}`}))
    : failed("invalid-reply","Azure Boards did not return a readable title.");
};
type AzureItem={readonly raw:JsonObject;readonly item:WorkItem};
type ReadPort=(ref:string)=>Task<unknown>;
const readScoped = async(settings:TrackerSettings,ref:string,port:ReadPort, verifyOrganization=false)=>{
  const scope=azureReadUrl(settings,ref);
  if (!scope.ok) return scope;
  return flatMap(await port(ref)(),value=>rawItem(settings,ref,value,verifyOrganization));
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
  return ok({id:ref,title,provider:"azure_devops",sourceKind,sourceState,state:isState(state)?state:null,
    description:typeof fields["System.Description"]==="string"?fields["System.Description"]:"",
    deliveryKind:isKind(kind)?kind:null,
    deliveryLimit:"Keep the same Azure ID through Ready, Start and delivery. Publishing and closeout require their own approval, supported project bindings and verified evidence."});
};
export const readAzureDiscoverySubject = (settings:TrackerSettings,ref:string,port:ReadPort,verifyOrganization=false):Task<DiscoverySubject> =>
  async()=>{
    const id=canonicalAzureDiscoveryRef(ref,settings.values)??ref;
    return flatMap(await readScoped(settings,id,port,verifyOrganization),({fields})=>discoverySubject(settings,id,fields));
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
  readonly from:State;readonly to:State;readonly marker:Artifact;readonly kind?:WorkItem["kind"];readonly evidence:readonly Artifact[];
  readonly expectedProviderRevision?:number;
  readonly activeKind:string;readonly revision?:string;readonly children?:readonly string[];readonly title:string;readonly parent:string;readonly descriptionRevision:string;
};
const validBranch = (branch:unknown):branch is string=>typeof branch==="string"
  && /^(?:feature|user-story|bugfix|hotfix|refactor|chore|task|spike)\/[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)+$/u.test(branch);
const writePlan = (settings:TrackerSettings,request:Write):Guarded|undefined=>{
  const scope=azureScopeKey(settings);
  if (request.operation==="commit_checkpoint" && ((request.to==="ready" && (request.from==="backlog"||request.from==="ready")) || (request.to==="in_progress" && request.from==="in_progress"))
    && request.expectedScope===scope && request.activeKind===READY_CHECKPOINT_KIND && request.checkpoint.kind===READY_CHECKPOINT_KIND
    && request.evidence.length>0 && request.childIds!==undefined && request.childIds.length>0 && request.title!==undefined
    && request.parent!==undefined && request.descriptionRevision!==undefined)
    return {from:request.from,to:request.to,activeKind:READY_CHECKPOINT_KIND,marker:request.checkpoint,evidence:request.evidence,children:request.childIds,
      title:request.title,parent:request.parent,descriptionRevision:request.descriptionRevision,
      ...(request.activeRevision===undefined?{}:{revision:request.activeRevision})};
  if (request.operation==="transition_work_item" && request.state==="in_progress" && (request.expectedState==="ready"||request.expectedState==="in_progress")
    && request.expectedReady?.expectedScope===scope && validBranch(request.expectedReady.branch)) {
    const guard=request.expectedReady;
    return {from:request.expectedState,to:"in_progress",activeKind:READY_CHECKPOINT_KIND,evidence:[...guard.artifacts,guard.receipt],revision:guard.receipt.revision,children:guard.taskIds,
      title:guard.title,parent:guard.parent,descriptionRevision:guard.descriptionRevision,
      marker:{kind:START_CHECKPOINT_KIND,title:"UPF implementation start evidence",revision:guard.receipt.revision,
        content:JSON.stringify({id:request.ref,branch:guard.branch,readyRevision:guard.receipt.revision})}};
  }
  if (request.operation==="commit_checkpoint" && request.to==="in_progress"
    && request.expectedScope===scope && request.checkpoint.kind===ACTIVITY_CHECKPOINT_KIND
    && request.expectedKind!==undefined && request.expectedProviderRevision!==undefined && request.evidence.length===0
    && (request.from==="backlog"||request.from==="ready"||request.from==="in_progress")
    && request.title!==undefined && request.parent!==undefined && request.descriptionRevision!==undefined)
    return {from:request.from,to:request.to,kind:request.expectedKind,activeKind:ACTIVITY_CHECKPOINT_KIND,
      expectedProviderRevision:request.expectedProviderRevision,
      marker:request.checkpoint,evidence:[],title:request.title,parent:request.parent,descriptionRevision:request.descriptionRevision,
      ...(request.activeRevision===undefined?{}:{revision:request.activeRevision})};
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
  if (item.kind!==(plan.kind??"user_story")||item.state!==plan.from||item.title!==plan.title||item.parent!==plan.parent
    || (plan.expectedProviderRevision!==undefined && item.providerRevision!==plan.expectedProviderRevision)
    || digestAzureText(item.description)!==plan.descriptionRevision) return conflict();
  const [children,artifacts]=await Promise.all([plan.children===undefined ? ok(page<WorkItem>([])) : readChildren(settings,target,effects),
    azureArtifacts(settings,target.item.id,target.raw,effects,plan.activeKind!==ACTIVITY_CHECKPOINT_KIND)]);
  if (!children.ok) return children;
  if (!artifacts.ok) return artifacts;
  const active=artifacts.value.items.filter(({kind})=>kind===plan.activeKind).at(-1);
  if (plan.from==="in_progress" && plan.activeKind===READY_CHECKPOINT_KIND
    && !hasTrackerActivity(artifacts.value.items,item.id)) return conflict();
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

// Azure owns the completed-PR proof and the repository scope; callers never interpret provider replies.
const originRef = (ref:string):boolean => /^refs\/heads\/(main|master|develop)$/u.test(ref);
const prBranch = (ref:unknown):ref is string => typeof ref==="string" && /^refs\/heads\/[A-Za-z0-9][A-Za-z0-9/_-]*$/u.test(ref)
  && !ref.includes("//") && !ref.endsWith("/");
const featureRef = (ref:string):boolean => /^refs\/heads\/feature\/[A-Za-z0-9][A-Za-z0-9_-]*$/u.test(ref);
type PullRequestPort = (repository:string,id:string)=>Task<unknown>;
/** Only the repository in the selected Azure Boards organization and project may prove remote delivery. */
const azureDeliveryRepository = (tracker:TrackerSettings,remote:string) => {
  const ssh=/^(?:git@ssh\.dev\.azure\.com:|ssh:\/\/git@ssh\.dev\.azure\.com\/)v3\/([^/]+)\/([^/]+)\/([^/?#]+)\/?$/u.exec(remote);
  const https=/^https:\/\/dev\.azure\.com\/([^/]+)\/([^/]+)\/_git\/([^/?#]+)\/?$/u.exec(remote);
  const matched=ssh??https;
  if (matched?.[1]===undefined || matched[2]===undefined || matched[3]===undefined) return undefined;
  try {
    const [org,project,repo]=matched.slice(1).map(decodeURIComponent);
    return org?.toLowerCase()===tracker.values.organization?.toLowerCase()
      && project?.toLowerCase()===tracker.values.project?.toLowerCase() && repo!==undefined && /^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u.test(repo)
      ? [org,project,repo] as const : undefined;
  } catch { return undefined; }
};

type SquashInput = {readonly pullRequestId:string;readonly sourceRef:string;readonly destination:string;
  readonly id:string;readonly reviewedSha:string;readonly baseSha:string;readonly landedSha:string};
type SquashProof = {readonly cleanupPolicy?:string;readonly pullRequestId:string;readonly sourceRef:string;readonly targetRef:string;
  readonly repositoryId:string;readonly targetSha:string;readonly sourceSha:string;readonly landedSha:string};

const reject = (message:string):Result<never> => fail("invalid-request",message,
  "Keep the Story open. Use the exact reviewed revision and completed Azure squash PR from the configured repository.");
const repoUuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu;
const gitPath = /^(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+$/u;
const safeGitPath=(path:string):boolean=>gitPath.test(path)&&path.split("/").every(part=>part!=="."&&part!==".."&&part.toLowerCase()!==".git");
const equalName=(a:unknown,b:string|undefined):boolean=>typeof a==="string"&&a.toLowerCase()===b?.toLowerCase();
const prCommit=(value:unknown):unknown=>object(value)?value.commitId:undefined;

// The pinned Microsoft MCP emits numeric SDK enums; accept the equivalent spelled values.
const enumIs=(value:unknown,id:number,label:string):boolean=>value===id||value===String(id)
  ||(typeof value==="string"&&value.toLowerCase()===label);

const squashProof = (raw:unknown, input:SquashInput, repository:string, project:string|undefined):Result<SquashProof>=>{
  if (!object(raw)|| !object(raw.repository)|| !object(raw.repository.project)
      || !equalName(raw.repository.name,repository)|| !equalName(raw.repository.project.name,project)
      || typeof raw.repository.id!=="string"|| !repoUuid.test(raw.repository.id))
    return reject("Azure did not confirm the configured project and repository.");
  if (String(raw.pullRequestId)!==input.pullRequestId|| !enumIs(raw.status,3,"completed")
      || !enumIs(raw.mergeStatus,3,"succeeded")
      || !object(raw.completionOptions)|| !enumIs(raw.completionOptions.mergeStrategy,2,"squash"))
    return reject("Azure did not report the exact PR as a successfully completed squash.");
  if (raw.sourceRefName!==input.sourceRef||raw.targetRefName!==input.destination
      ||!Array.isArray(raw.workItemRefs)||!raw.workItemRefs.some(item=>object(item)&&String(item.id)===input.id))
    return reject("Azure did not confirm the exact Story link and approved PR branches.");
  const sourceSha=prCommit(raw.lastMergeSourceCommit);
  if (typeof sourceSha!=="string"|| !/^[a-f0-9]{40}$/u.test(sourceSha)||prCommit(raw.lastMergeTargetCommit)!==input.baseSha
      ||prCommit(raw.lastMergeCommit)!==input.landedSha)
    return reject("Azure did not confirm the exact source, target and landed commits.");
  return ok({pullRequestId:input.pullRequestId,sourceRef:input.sourceRef,targetRef:input.destination,repositoryId:raw.repository.id,
    sourceSha,targetSha:input.baseSha,landedSha:input.landedSha});
};

// Only the target's committed policy can authorize removing draft-only files.
const approvedCleanups = async(git:DeliveryGit,input:SquashInput,sourceSha:string,policyPath:string|undefined):Promise<boolean>=>{
  if (policyPath===undefined||!safeGitPath(policyPath)) return false;
  if (!await ancestor(git,input.reviewedSha,sourceSha)) return false;
  const policy=await git(["--no-replace-objects","show",`${input.baseSha}:${policyPath}`],10_000);
  if (!policy.ok) return false;
  const paths=policy.value.split(/\r?\n/u).map(line=>line.trim()).filter(line=>line!==""&&!line.startsWith("#"));
  if (paths.length===0||paths.some(path=>!path.endsWith("/")||!safeGitPath(path.slice(0,-1)))) return false;
  const change=await git(["--no-replace-objects","diff","--no-ext-diff","--no-textconv","--name-status","--no-renames","-z",input.reviewedSha,sourceSha,"--"],10_000);
  const fields=change.ok?change.value.split("\0"):[];
  const entries=fields.slice(0,-1);
  const deletes=entries.filter((_,index)=>index%2===1);
  if (entries.length===0||fields.at(-1)!==""||entries.length%2!==0||entries.some((value,index)=>index%2===0&&value!=="D")
      ||deletes.some(path=>!safeGitPath(path)||!paths.some(prefix=>path.startsWith(prefix)))) return false;
  const prior=await git(["--no-replace-objects","ls-tree","-r","-z","--name-only",input.baseSha,"--",...deletes],10_000);
  return prior.ok&&prior.value.length===0;
};

const verifyAzureSquash = async(git:DeliveryGit,tracker:TrackerSettings,repository:string,input:SquashInput,read:PullRequestPort):Promise<Result<SquashProof>>=>{
  const loaded=await read(repository,input.pullRequestId)();
  if (!loaded.ok) return loaded;
  const proof=squashProof(loaded.value,input,repository,tracker.values.project);
  if (!proof.ok) return proof;
  const {sourceSha}=proof.value;
  const ancestry=await git(["--no-replace-objects","rev-list","--parents","-n","1",input.landedSha],10_000);
  if (!ancestry.ok||ancestry.value.trim()!==`${input.landedSha} ${input.baseSha}`)
    return reject("The local squash commit does not have Azure’s confirmed target parent as its single parent.");
  const cleanupPolicy=input.reviewedSha===sourceSha?undefined:tracker.values["delivery.cleanupPolicyPath"];
  if (input.reviewedSha!==sourceSha&&!await approvedCleanups(git,input,sourceSha,cleanupPolicy))
    return reject("The Azure PR source differs from review by more than approved framework-draft cleanup.");
  const [sourceTree,landedTree]=await Promise.all([sourceSha,input.landedSha].map(revision=>
    git(["--no-replace-objects","rev-parse","--verify",revision+"^{tree}"],10_000)));
  return sourceTree?.ok&&landedTree?.ok&&sourceTree.value.trim()===landedTree.value.trim()?ok({...proof.value,...(cleanupPolicy===undefined?{}:{cleanupPolicy})}):reject("The landed Azure tree differs from the verified PR source tree.");
};

const originLanding = async(input:DeliveryInput,tracker:TrackerSettings,git:DeliveryGit,read:PullRequestPort):Promise<Result<DeliveryLanding>>=>{
  const remote=await git(["remote","get-url","origin"],10_000);
  const url=remote.ok?remote.value.trim():"";
  const repository=azureDeliveryRepository(tracker,url);
  if (repository===undefined) return deliveryDenied("Origin does not match the configured Azure Boards organization and project.");
  const result=await git(["ls-remote","--exit-code",url,input.destination],45_000);
  const [head,ref,...extra]=result.ok ? result.value.trim().split(/\s+/u) : [];
  if (!deliverySha(head)||ref!==input.destination||extra.length!==0) return deliveryDenied("The approved Azure origin branch could not be verified.");
  if (head!==input.landedSha && !await ancestor(git,input.landedSha,head))
    return deliveryDenied("The approved Azure origin branch does not contain the claimed landed commit, or its current tip is not available locally.");
  const scope=azureScopeKey(tracker);
  const binding={repository:JSON.stringify(repository),scope};
  if (input.pullRequest===undefined) return ok(binding);
  const proof=await verifyAzureSquash(git,tracker,repository[2],{...input,
    pullRequestId:input.pullRequest.id,sourceRef:input.pullRequest.sourceRef},read);
  return flatMap(proof,squash=>ok({...binding,squash}));
};

export const verifyAzureDelivery = async(tracker:TrackerSettings,input:DeliveryInput,git:DeliveryGit,read:PullRequestPort):Promise<Result<DeliveryLanding>> => {
  if (!validAzureItem(input.id)) return deliveryDenied("Supply the exact numeric Azure Story ID.");
  if (input.pullRequest!==undefined) return validAzureItem(input.pullRequest.id) && prBranch(input.pullRequest.sourceRef)
    && (originRef(input.destination) || featureRef(input.destination))
    ? originLanding(input,tracker,git,read)
    : deliveryDenied("Supply the exact numeric Azure PR ID and the approved source and destination branches.");
  if (!fixtureRef(input.destination) && !originRef(input.destination))
    return deliveryDenied("Use an approved Azure origin branch or the configured local fixture ref.");
  if (!await ancestry(git,input)) return deliveryDenied("The delivered revision does not contain the reviewed source and approved base; squash delivery needs separate provider proof.");
  if (fixtureRef(input.destination) && tracker.values["delivery.fixtureRef"]!==input.destination)
    return deliveryDenied("Azure fixture closeout requires the exact configured local delivery ref.");
  const same=await git(["--no-replace-objects","diff","--quiet",input.reviewedSha,input.landedSha,"--"],10_000);
  if (!same.ok) return deliveryDenied("The delivered tree differs from the reviewed tree. Verify the actual landed change before closing Azure.");
  return fixtureRef(input.destination)
    ? flatMap(await fixtureLanding(git,input),result=>ok({...result,scope:azureScopeKey(tracker)}))
    : originLanding(input,tracker,git,read);
};

/** Azure stores Markdown with some characters escaped. Allow only a corresponding
 * literal, not decoded markup or an entity that would change the approved draft. */
const azureDescription = (actual:string,expected:string):boolean => [...expected].reduce((offset,char)=>{
  if (offset < 0) return offset;
  if (actual.startsWith(char,offset)) return offset+char.length;
  const point=char.codePointAt(0);
  const escaped=char==="<"?"&lt;":char===">"?"&gt;":point!==undefined&&point>127?`&#${point};`:undefined;
  return escaped!==undefined&&actual.startsWith(escaped,offset)?offset+escaped.length:-1;
},0)===actual.length;

/** Provider normalization stays on the adapter side of the publication checkpoint. */
export const nativePublicationReceipt = (raw:unknown, artifacts:unknown, expected:NativePublicationEvidence):Result<true>=>{
  if (!object(raw)||raw.id!==expected.id||raw.kind!==expected.kind||raw.parent!==expected.parent||raw.title!==expected.title
    ||typeof raw.description!=="string"||!azureDescription(raw.description,expected.body)||(!expected.recorded&&raw.state!=="backlog"))
    return fail("create-request-conflict","The adapter could not verify the exact approved Story and parent.","Read the existing item before retrying.");
  const linked=(candidate:unknown):boolean=>{
    if (!isArtifact(candidate)||candidate.kind!=="upf-publication") return false;
    const value=parseJson(candidate.content);
    return value.ok&&object(value.value)&&value.value.publicationRef===expected.publicationRef&&value.value.id===expected.id;
  };
  return object(artifacts)&&artifacts.hasMore===false&&Array.isArray(artifacts.items)&&artifacts.items.filter(linked).length===1
    && artifacts.items.filter(candidate=>isArtifact(candidate)&&candidate.kind==="draft-spec"&&candidate.revision===expected.artifact.revision
      && candidate.content===expected.artifact.content).length===1
    ? ok(true):fail("create-request-conflict","The adapter could not verify the draft spec and approved receipt.","Reconcile the existing item before retrying.");
};
export const nativePublicationInstruction = "Use the project’s existing configured tracker connector and the approved draft files. Create only these items, parents first. Use the real parent ID for children. Write the exact draft as the Markdown description and attach the exact specification as draft-spec.md. Record each returned Azure ID immediately. Attach upf-publication.json with exactly the publicationRef from this item and its returned id (both strings). If an outcome is uncertain, locate the existing item before proceeding; never replay a create. Verify the resulting IDs with project publication-receipt.";
