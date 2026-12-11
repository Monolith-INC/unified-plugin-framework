import { realpath } from "node:fs/promises";
import { sha256 } from "@agent-plugins/compiler";
import { deliveryDenied as denied, deliverySha as sha, DELIVERY_CHECKPOINT_KIND, fail, flatMap, isArtifact, nodeProjectIO, object, ok, parseJson, parseSettings, route, routeDelivery, text, trackerCapabilities,
  withProjectTrackerSession, type DeliveryInput as Input, type JsonObject, type Artifact, type ProjectIO, type Request, type Result, type Settings, type WorkItem } from "@agent-plugins/project";
import { command } from "./tooling-process.js";

type ScopedTarget = { readonly scope:string; readonly repository:string | null; readonly squash?:JsonObject; readonly title:string;
  readonly parent:string; readonly descriptionRevision:string };
type Proven = Input & {
  readonly state:"in_progress"|"done";
  readonly activeReview:Artifact;
  readonly tested:Artifact;
  readonly project:string;
  readonly binding?:ScopedTarget;
  readonly receipt:{readonly digestKey:string;readonly label:string;readonly kind:string};
};
const rev = (value:unknown):value is string => typeof value==="string" && /^sha256:[a-f0-9]{64}$/u.test(value);
const digest = (value:string):string => `sha256:${sha256(value)}`;
const pullRequest = (value:unknown):value is NonNullable<Input["pullRequest"]> =>
  object(value)&&text(value.id)&&text(value.sourceRef);
const decode = (raw:unknown):Result<Input> =>
  object(raw) && text(raw.id) && rev(raw.review) && rev(raw.verification) && sha(raw.reviewedSha) && sha(raw.landedSha)
    && sha(raw.baseSha) && text(raw.destination) && (raw.pullRequest===undefined || pullRequest(raw.pullRequest))
  ? ok({id:raw.id,review:raw.review,verification:raw.verification,reviewedSha:raw.reviewedSha,landedSha:raw.landedSha,
      destination:raw.destination,baseSha:raw.baseSha,...(pullRequest(raw.pullRequest)?{pullRequest:raw.pullRequest}:{})})
  : denied("Supply the Story, exact verification and review revisions, and approved delivery ref and landed SHA.");
const document = (artifacts:readonly unknown[],kind:string,value:string):Result<unknown>=>{
  const matches=artifacts.filter((a):a is Artifact=>isArtifact(a) && a.kind===kind && a.revision===value && digest(a.content)===value);
  const [exact]=matches;
  return matches.length===1 && exact!==undefined ? parseJson(exact.content) : denied("The requested verification or review revision is missing or ambiguous.");
};

const linkedEvidence = (listed: readonly unknown[],input: Input):Result<{ readonly activeReview:Artifact; readonly tested:Artifact }>=>{
  const {id,review,verification,reviewedSha}=input;
  const activeReview=listed.filter((item)=>isArtifact(item)&&item.kind==="requirements-review").at(-1);
  if (!isArtifact(activeReview) || activeReview.revision!==review) return denied("The supplied review has been superseded.");
  const tested=listed.find((item):item is Artifact=>isArtifact(item)&&item.kind==="implementation-verification"&&item.revision===verification);
  if (tested===undefined) return denied("The exact implementation verification is unavailable.");
  const testEvidence=document(listed,"implementation-verification",verification);
  const reviewEvidence=document(listed,"requirements-review",review);
  if (!testEvidence.ok) return testEvidence;
  if (!reviewEvidence.ok) return reviewEvidence;
  const tests=testEvidence.value;
  const verdict=reviewEvidence.value;
  return object(tests) && tests.id===id && tests.revision===reviewedSha && tests.result==="passed"
    && object(verdict) && verdict.id===id && verdict.revision===reviewedSha && verdict.verification===verification && verdict.decision==="accepted"
    ? ok({activeReview,tested}) : denied("This exact revision does not have passing verification and accepted requirements review.");
};

const readStory = async(io:ProjectIO,settings:Settings,id:string):Promise<Result<WorkItem & {readonly state:"in_progress"|"done"}>>=>{
  const story=await route(io,settings,{operation:"get_work_item",ref:id})();
  if (!story.ok) return story;
  const item=story.value;
  return "id" in item && item.id===id && item.kind==="user_story" && (item.state==="in_progress" || item.state==="done")
    ? ok({...item,state:item.state}) : denied("The exact item must be an In Progress Story or a previously closed Story.");
};
const inspect = async(io:ProjectIO,root:string,raw:unknown,localOnly:boolean):Promise<Result<{readonly record:Proven;readonly settings:Settings}>>=>{
  const decoded=decode(raw);
  if (!decoded.ok) return decoded;
  const input=decoded.value;
  const settings=flatMap(await io.readSettings(),parseSettings);
  if (!settings.ok) return settings;
  const {tracker}=settings.value;
  const receipt=trackerCapabilities(tracker.adapter).deliveryReceipt;
  if ((localOnly && receipt?.kind!=="local") || receipt===undefined)
    return denied(localOnly ? "Local closeout requires the configured UPF local tracker." : "Closeout requires a supported configured tracker.");
  const item=await readStory(io,settings.value,input.id);
  if (!item.ok) return item;
  const listed=await route(io,settings.value,{operation:"list_artifacts",ref:input.id})();
  if (!listed.ok) return listed;
  if (!("items" in listed.value) || listed.value.hasMore) return denied("The complete Story artifact list is unavailable.");
  const linked=linkedEvidence(listed.value.items,input);
  if (!linked.ok) return linked;
  const landed=await routeDelivery(io,settings.value,input,(args,timeout)=>command("git",args,root,timeout));
  if (!landed.ok) return landed;
  const binding=landed.value.scope!==undefined ? {scope:landed.value.scope,repository:landed.value.repository,...(landed.value.squash===undefined?{}:{squash:landed.value.squash}),
    title:item.value.title,parent:item.value.parent,descriptionRevision:digest(item.value.description)} : undefined;
  const {id,review,verification,reviewedSha,landedSha,destination,baseSha,pullRequest:request}=input;
  return ok({settings:settings.value,record:{id,state:item.value.state,review,verification,reviewedSha,landedSha,destination,baseSha,...(request===undefined?{}:{pullRequest:request}),
    ...linked.value,project:root,receipt,...(binding===undefined?{}:{binding})}});
};

const pin = ({state: _state, receipt, binding, ...fixed}:Proven):string=>
  digest(JSON.stringify(binding===undefined?fixed:{...fixed,[receipt.digestKey]:binding}));
const evidence = (record:Proven):Artifact=>({
  kind:DELIVERY_CHECKPOINT_KIND,title:record.receipt.label,revision:pin(record),
  content:JSON.stringify({id:record.id,review:record.review,verification:record.verification,reviewedSha:record.reviewedSha,landedSha:record.landedSha,destination:record.destination,baseSha:record.baseSha,...(record.pullRequest===undefined?{}:{pullRequest:record.pullRequest})}),
});
const transition = (record:Proven,checkpoint:Artifact):Request=>({
  operation:"commit_checkpoint",ref:record.id,from:"in_progress",to:"done",checkpoint,
  evidence:[record.activeReview,record.tested],activeKind:"requirements-review",activeRevision:record.review,
  ...(record.binding===undefined?{}:{expectedScope:record.binding.scope,title:record.binding.title,parent:record.binding.parent,
    descriptionRevision:record.binding.descriptionRevision}),
});
const sameEvidence = (actual:unknown,expected:Artifact):boolean => isArtifact(actual) && actual.kind===expected.kind
  && actual.title===expected.title && actual.revision===expected.revision && actual.content===expected.content;
const readClosed = async(io:ProjectIO,settings:Settings,record:Proven,artifact:Artifact):Promise<boolean>=>{
  const actual=await route(io,settings,{operation:"get_work_item",ref:record.id})();
  if (!actual.ok || !("id" in actual.value) || actual.value.id!==record.id || actual.value.kind!=="user_story" || actual.value.state!=="done") return false;
  const linked=await route(io,settings,{operation:"list_artifacts",ref:record.id})();
  return linked.ok && "items" in linked.value && !linked.value.hasMore
    && linked.value.items.filter((item)=>sameEvidence(item,artifact)).length===1;
};

const closeout = async(project:string,raw:unknown,approved:string|undefined,localOnly:boolean):Promise<Result<unknown>>=>{
  const root=await realpath(project).catch(()=>undefined);
  if (root===undefined) return denied("The delivery checkout is unavailable.");
  const io=nodeProjectIO(root);
  const checked=await inspect(io,root,raw,localOnly);
  if (!checked.ok) return checked;
  const {record,settings}=checked.value;
  const {id,reviewedSha,landedSha,destination}=record;
  const approvalDigest=pin(record);
  const name=record.receipt.kind;
  if (approved===undefined) return ok({kind:`${name}-delivery-preview`,approvalDigest,id,reviewedSha,landedSha,destination,
    ...(record.binding===undefined?{}:{scope:record.binding.scope,repository:record.binding.repository,...(record.binding.squash===undefined?{}:{squash:record.binding.squash})})});
  if (approved!==approvalDigest) return denied("Approval does not match the exact review and landed delivery evidence.");
  const artifact=evidence(record);
  if (record.state==="in_progress") {
    const confirmed=await inspect(io,root,raw,localOnly);
    if (!confirmed.ok || confirmed.value.record.state!=="in_progress" || pin(confirmed.value.record)!==approvalDigest)
      return denied("Delivery evidence changed before closeout.");
    const changed=await route(io,confirmed.value.settings,transition(confirmed.value.record,artifact))();
    if (!changed.ok) return changed;
  }
  return await readClosed(io,settings,record,artifact)
    ? ok({kind:`${name}-delivery-closed`,approvalDigest,id,landedSha})
    : fail("outcome-unknown","Could not read back the closed Story and matching delivery receipt.",
      "Read the same Story and its revision history before considering another write. Do not repeat delivery or mark another item Done.");
};

/** Verify an exact delivery before closing the same Story through its configured adapter. */
export const closeoutDelivery = (project:string,raw:unknown,approved?:string):Promise<Result<unknown>> =>
  closeout(project,raw,approved,false);
/** Preserve the local-only command for existing fixture callers. */
export const closeoutLocalDelivery = (project:string,raw:unknown,approved?:string):Promise<Result<unknown>> =>
  closeout(project,raw,approved,true);

const verifyClosed = async(root:string,id:string,receipt:Artifact,localOnly:boolean):Promise<boolean> => {
  const decoded=parseJson(receipt.content);
  if (!decoded.ok || !object(decoded.value) || decoded.value.id!==id) return false;
  const record=await inspect(nodeProjectIO(root),root,decoded.value,localOnly);
  return record.ok && record.value.record.state==="done" && sameEvidence(receipt,evidence(record.value.record));
};
/** Read-only recovery for the exact delivery receipt, with the same checks as closeout. */
export const verifyClosedDelivery = (root:string,id:string,receipt:Artifact):Promise<boolean> =>
  withProjectTrackerSession(root,()=>verifyClosed(root,id,receipt,false));
export const verifyClosedLocalDelivery = (root:string,id:string,receipt:Artifact):Promise<boolean> => verifyClosed(root,id,receipt,true);
