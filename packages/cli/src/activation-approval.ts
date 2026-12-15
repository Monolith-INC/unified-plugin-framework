import { sha256 } from "@agent-plugins/compiler";
import {
  ACTIVITY_CHECKPOINT_KIND, fail, hasTrackerActivity, isArtifact, isKind, object, ok, route, text, trackerCapabilities,
  type Kind, type ProjectIO, type Result, type Settings, type WorkItem,
} from "@agent-plugins/project";
import { recheckStoryReadyForStart, verifyStartBranch } from "./story-readiness.js";

export const activationGrantEnv = "UPF_CWP_ACTIVATION_GRANT";
type ActivationState = "backlog" | "ready" | "in_progress";

export type ActivationStep = {
  readonly id: string;
  readonly key: string;
  readonly kind: Kind;
  readonly state: ActivationState;
  readonly parentId: string | null;
  readonly revision: string;
};

export type ActivationPlan = {
  readonly planId: string;
  readonly originId: string;
  readonly items: readonly ActivationStep[];
};

export type ActivationIntent =
  | { readonly kind: "status"; readonly ref: string; readonly reconcile: boolean }
  | { readonly kind: "start"; readonly ref: string; readonly key: string; readonly branch: string; readonly readyDigest: string };

export type ActivationGrant = {
  readonly destination: string;
  readonly intent: ActivationIntent;
  readonly plan: ActivationPlan;
};

export const activationBlocked = (message:string):Result<never> => fail(
  "activation-conflict",message,"Read the same ticket and preview the current activation plan before retrying.",
);

const digest = (value:unknown):string => `sha256:${sha256(JSON.stringify(value))}`;
export const activationRow = ({parent,...row}:WorkItem,key=row.id) => ({...row,key,parentId:parent||null});
type ActivationRow = ReturnType<typeof activationRow>;

// CWP v0.5.30 hashes the flat provider row with sorted keys and Python's ASCII JSON escaping.
export const activationRowRevision = (row:ActivationRow):string => sha256(JSON.stringify(
  Object.fromEntries(Object.keys(row).sort().map((key)=>[key,row[key as keyof ActivationRow]])),
).replace(/[\u007f-\u{10ffff}]/gu,(character)=>character.split("").map((unit)=>`\\u${unit.charCodeAt(0).toString(16).padStart(4,"0")}`).join("")));
const revision = (value:unknown):value is string => typeof value==="string" && /^[a-f0-9]{64}$/u.test(value);
const step = (value:unknown):value is ActivationStep => object(value) && text(value.id) && text(value.key) && isKind(value.kind)
  && (value.state==="backlog" || value.state==="ready" || value.state==="in_progress")
  && (value.parentId===null || text(value.parentId)) && revision(value.revision);

export const parseActivationPlan = (value:unknown,ref:string):Result<ActivationPlan> => {
  if (!object(value) || !revision(value.planId) || !text(value.originId) || !Array.isArray(value.items)
    || value.items.length===0 || !value.items.every(step))
    return activationBlocked("CWP did not return a complete activation plan.");
  const items=value.items;
  const [target]=items;
  return target?.id===value.originId && (target.id===ref || target.key===ref)
    && new Set(items.map(({id})=>id)).size===items.length
    && items.every((item,index)=>item.parentId===(items[index+1]?.id??null))
    ? ok({planId:value.planId,originId:value.originId,items})
    : activationBlocked("CWP's plan does not match the selected item and its direct parent chain.");
};

export const activationDestination = (project:string,settings:Settings):string => digest({project,tracker:settings.tracker});

export const activationApproval = (grant:ActivationGrant):string => digest(grant);

const parseIntent = (raw:unknown):ActivationIntent|null => {
  if (!object(raw) || !text(raw.ref)) return null;
  switch (raw.kind) {
    case "status": return typeof raw.reconcile==="boolean" ? {kind:raw.kind,ref:raw.ref,reconcile:raw.reconcile} : null;
    case "start": return text(raw.key)&&text(raw.branch)&&text(raw.readyDigest)
      ? {kind:raw.kind,ref:raw.ref,key:raw.key,branch:raw.branch,readyDigest:raw.readyDigest} : null;
    default: return null;
  }
};

export const parseActivationGrant = (value:unknown):Result<ActivationGrant> => {
  if (!object(value) || !text(value.destination)) return activationBlocked("No scoped CWP write grant was supplied.");
  const intent=parseIntent(value.intent);
  if (intent===null) return activationBlocked("The CWP write grant does not identify an approved operation.");
  const plan=parseActivationPlan(value.plan,intent.ref);
  return plan.ok ? ok({destination:value.destination,intent,plan:plan.value}) : plan;
};

export const verifyActivationStart = async (project:string,intent:ActivationIntent):Promise<Result<true>> => {
  if (intent.kind==="status") return ok(true);
  const branch=await verifyStartBranch(project,intent.branch);
  if (!branch.ok) return branch;
  const ready=await recheckStoryReadyForStart(project,intent.ref,intent.readyDigest);
  return ready.ok ? ok(true) : ready;
};

export const writeActivationCheckpoint = async (io:ProjectIO,settings:Settings,project:string,
  grant:ActivationGrant,item:WorkItem,row:ActivationRow,alreadyActive=false) => {
  const approved=grant.plan.items.find(({id})=>id===item.id);
  const stateMatches=alreadyActive ? approved?.state==="in_progress" && item.state==="in_progress"
    : approved?.state===item.state && item.state!=="in_progress";
  if (grant.destination!==activationDestination(project,settings) || approved===undefined || !stateMatches
    || approved.kind!==item.kind || (approved.parentId??"")!==item.parent || approved.revision!==activationRowRevision(row)
    || (settings.tracker.adapter==="azure_devops"&&item.providerRevision===undefined))
    return activationBlocked("The write target does not match the approved CWP plan and tracker scope.");
  const authorized=await verifyActivationStart(project,grant.intent);
  if (!authorized.ok) return authorized;
  if (item.id!==grant.plan.originId) {
    const origin=await route(io,settings,{operation:"get_work_item",ref:grant.plan.originId})();
    if (!origin.ok || !("id" in origin.value) || origin.value.id!==grant.plan.originId || origin.value.state!=="in_progress")
      return activationBlocked("The selected ticket must be verified Active before its approved ancestor.");
  }
  const listed=await route(io,settings,{operation:"list_artifacts",ref:item.id})();
  if (!listed.ok) return listed;
  if (!("items" in listed.value) || listed.value.hasMore)
    return activationBlocked("The ticket's activation history could not be verified.");
  if (alreadyActive && hasTrackerActivity(listed.value.items,item.id)) return ok(item);
  const existing=listed.value.items.filter((entry)=>isArtifact(entry)&&entry.kind===ACTIVITY_CHECKPOINT_KIND).at(-1);
  const expectedScope=trackerCapabilities(settings.tracker.adapter).checkpointScope?.(settings.tracker);
  const checkpoint={kind:ACTIVITY_CHECKPOINT_KIND,title:"CWP tracker activation",
    revision:`sha256:${grant.plan.planId}`,content:JSON.stringify({id:item.id,originId:grant.plan.originId})};
  return route(io,settings,{operation:"commit_checkpoint",ref:item.id,from:item.state,to:"in_progress",
    expectedKind:item.kind,checkpoint,evidence:[],activeKind:ACTIVITY_CHECKPOINT_KIND,
    ...(item.providerRevision===undefined?{}:{expectedProviderRevision:item.providerRevision}),
    ...(isArtifact(existing)?{activeRevision:existing.revision}:{}),...(expectedScope===undefined?{}:{expectedScope}),
    title:item.title,parent:item.parent,descriptionRevision:`sha256:${sha256(item.description)}`})();
};
