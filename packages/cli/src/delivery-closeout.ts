import { realpath } from "node:fs/promises";
import { sha256 } from "@agent-plugins/compiler";
import { azureScopeKey, DELIVERY_CHECKPOINT_KIND, fail, flatMap, isArtifact, nodeProjectIO, object, ok, parseJson, parseSettings, route, text,
  validAzureItem, withAzureBrowserSession, type Artifact, type ProjectIO, type Request, type Result, type Settings, type TrackerSettings, type WorkItem } from "@agent-plugins/project";
import { verifyAzureSquash, type SquashProof } from "./azure-squash.js";
import { command } from "./tooling-process.js";

type Input = {
  readonly id:string;
  readonly review:string;
  readonly verification:string;
  readonly reviewedSha:string;
  readonly landedSha:string;
  readonly destination:string;
  readonly baseSha:string;
  readonly pullRequest?: {readonly id:string;readonly sourceRef:string};
};
type AzureTarget = { readonly scope:string; readonly repository:string | null; readonly squash?:SquashProof; readonly title:string;
  readonly parent:string; readonly descriptionRevision:string };
type Proven = Input & {
  readonly state:"in_progress"|"done";
  readonly activeReview:Artifact;
  readonly tested:Artifact;
  readonly project:string;
  readonly azure?:AzureTarget;
};
const denied = (message:string):Result<never> => fail("invalid-request",message,
  "Keep the Story open. Reconcile verification, exact review and the actual authorized delivery before closing it.");
const sha = (value:unknown):value is string => typeof value==="string" && /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/u.test(value);
const rev = (value:unknown):value is string => typeof value==="string" && /^sha256:[a-f0-9]{64}$/u.test(value);
const digest = (value:string):string => `sha256:${sha256(value)}`;
const fixtureRef = (ref:string):boolean => /^refs\/upf-fixture-delivery\/[A-Za-z0-9][A-Za-z0-9/_-]*$/u.test(ref);
const originRef = (ref:string):boolean => /^refs\/heads\/(main|master|develop)$/u.test(ref);
const prBranch = (ref:unknown):ref is string => typeof ref==="string" && /^refs\/heads\/[A-Za-z0-9][A-Za-z0-9/_-]*$/u.test(ref)
  && !ref.includes("//") && !ref.endsWith("/");
const featureRef = (ref:string):boolean => /^refs\/heads\/feature\/[A-Za-z0-9][A-Za-z0-9_-]*$/u.test(ref);
const pullRequest = (value:unknown):value is NonNullable<Input["pullRequest"]> =>
  object(value)&&validAzureItem(value.id)&&prBranch(value.sourceRef);
const decode = (raw:unknown):Result<Input> =>
  object(raw) && text(raw.id) && rev(raw.review) && rev(raw.verification) && sha(raw.reviewedSha) && sha(raw.landedSha)
    && sha(raw.baseSha) && text(raw.destination) && (raw.pullRequest===undefined
      ? fixtureRef(raw.destination)||originRef(raw.destination)
      : pullRequest(raw.pullRequest)&&(originRef(raw.destination)||featureRef(raw.destination)))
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

const ancestor = async(root:string,older:string,newer:string):Promise<boolean> =>
  (await command("git",["--no-replace-objects","merge-base","--is-ancestor",older,newer],root,10_000)).ok;

const ancestry = async(root:string,{baseSha,reviewedSha,landedSha}:Input):Promise<boolean> =>
  baseSha!==landedSha && await ancestor(root,baseSha,reviewedSha) && await ancestor(root,reviewedSha,landedSha);

const fixtureLanding = async(root:string,input:Input):Promise<Result<null>>=>{
  const {destination,landedSha,baseSha,review}=input;
  const actual=await command("git",["rev-parse","--verify",destination],root,10_000);
  if (!actual.ok || actual.value.trim()!==landedSha) return denied("The approved local delivery ref does not contain the claimed landed revision.");
  const event=await command("git",["reflog","show","-2","--format=%H|%gs",destination],root,10_000);
  const [landed,prior]=event.ok ? event.value.trim().split("\n") : [];
  return landed===`${landedSha}|upf-delivery:${review}` && prior?.startsWith(`${baseSha}|`) ? ok(null)
    : denied("The configured local delivery ref has no matching approved delivery event.");
};

/** Only the repository in the selected Azure Boards organization and project may prove remote delivery. */
export const azureDeliveryRepository = (tracker:TrackerSettings,remote:string):string | undefined => {
  const ssh=/^(?:git@ssh\.dev\.azure\.com:|ssh:\/\/git@ssh\.dev\.azure\.com\/)v3\/([^/]+)\/([^/]+)\/([^/?#]+)\/?$/u.exec(remote);
  const https=/^https:\/\/dev\.azure\.com\/([^/]+)\/([^/]+)\/_git\/([^/?#]+)\/?$/u.exec(remote);
  const matched=ssh??https;
  if (matched?.[1]===undefined || matched[2]===undefined || matched[3]===undefined) return undefined;
  try {
    const [org,project,repo]=matched.slice(1).map(decodeURIComponent);
    return org?.toLowerCase()===tracker.values.organization?.toLowerCase()
      && project?.toLowerCase()===tracker.values.project?.toLowerCase() && repo!==undefined && /^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u.test(repo)
      ? JSON.stringify([org,project,repo]) : undefined;
  } catch { return undefined; }
};

type Landing = {readonly repository:string|null;readonly squash?:SquashProof};
const originLanding = async(root:string,input:Input,tracker:TrackerSettings):Promise<Result<Landing>>=>{
  const remote=await command("git",["remote","get-url","origin"],root,10_000);
  const url=remote.ok?remote.value.trim():"";
  const repository=azureDeliveryRepository(tracker,url);
  if (repository===undefined) return denied("Origin does not match the configured Azure Boards organization and project.");
  const result=await command("git",["ls-remote","--exit-code",url,input.destination],root,45_000);
  const [head,ref,...extra]=result.ok ? result.value.trim().split(/\s+/u) : [];
  if (!sha(head)||ref!==input.destination||extra.length!==0) return denied("The approved Azure origin branch could not be verified.");
  if (head!==input.landedSha && !await ancestor(root,input.landedSha,head))
    return denied("The approved Azure origin branch does not contain the claimed landed commit, or its current tip is not available locally.");
  if (input.pullRequest===undefined) return ok({repository});
  const scope=parseJson(repository);
  if (!scope.ok||!Array.isArray(scope.value)||!text(scope.value[2])) return denied("The Azure repository scope cannot be recovered.");
  const proof=await verifyAzureSquash(root,tracker,scope.value[2],{...input,
    pullRequestId:input.pullRequest.id,sourceRef:input.pullRequest.sourceRef});
  return flatMap(proof,squash=>ok({repository,squash}));
};
const landing = async(root:string,input:Input,tracker:TrackerSettings):Promise<Result<Landing>>=>{
  if (input.pullRequest!==undefined) return tracker.adapter==="azure_devops" ? originLanding(root,input,tracker)
    : denied("Squash evidence requires the configured Azure Repos connector.");
  if (!await ancestry(root,input)) return denied("The delivered revision does not contain the reviewed source and approved base; squash delivery needs separate provider proof.");
  if (tracker.adapter==="azure_devops") {
    if (fixtureRef(input.destination) && tracker.values["delivery.fixtureRef"]!==input.destination)
      return denied("Azure fixture closeout requires the exact configured local delivery ref.");
    const same=await command("git",["diff","--quiet",input.reviewedSha,input.landedSha,"--"],root,10_000);
    if (!same.ok) return denied("The delivered tree differs from the reviewed tree. Verify the actual landed change before closing Azure.");
  }
  if (fixtureRef(input.destination)) return flatMap(await fixtureLanding(root,input),()=>ok({repository:null}));
  return tracker.adapter==="azure_devops" ? originLanding(root,input,tracker)
    : denied("Local closeout requires the approved local fixture delivery ref.");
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
  if ((localOnly && tracker.adapter!=="local") || tracker.adapter==="linear")
    return denied(localOnly ? "Local closeout requires the configured UPF local tracker." : "Closeout requires a supported configured tracker.");
  if (tracker.adapter==="azure_devops" && !validAzureItem(input.id)) return denied("Supply the exact numeric Azure Story ID.");
  if (tracker.adapter==="local" && !fixtureRef(input.destination)) return denied("Local closeout requires the approved local fixture delivery ref.");
  const item=await readStory(io,settings.value,input.id);
  if (!item.ok) return item;
  const listed=await route(io,settings.value,{operation:"list_artifacts",ref:input.id})();
  if (!listed.ok) return listed;
  if (!("items" in listed.value) || listed.value.hasMore) return denied("The complete Story artifact list is unavailable.");
  const linked=linkedEvidence(listed.value.items,input);
  if (!linked.ok) return linked;
  const landed=await landing(root,input,tracker);
  if (!landed.ok) return landed;
  const azure=tracker.adapter==="azure_devops" ? {scope:azureScopeKey(tracker),repository:landed.value.repository,...(landed.value.squash===undefined?{}:{squash:landed.value.squash}),
    title:item.value.title,parent:item.value.parent,descriptionRevision:digest(item.value.description)} : undefined;
  const {id,review,verification,reviewedSha,landedSha,destination,baseSha,pullRequest:request}=input;
  return ok({settings:settings.value,record:{id,state:item.value.state,review,verification,reviewedSha,landedSha,destination,baseSha,...(request===undefined?{}:{pullRequest:request}),
    ...linked.value,project:root,...(azure===undefined?{}:{azure})}});
};

const pin = ({state: _state, ...fixed}:Proven):string=>digest(JSON.stringify(fixed));
const evidence = (record:Proven):Artifact=>({
  kind:DELIVERY_CHECKPOINT_KIND,title:record.azure===undefined?"Verified UPF local delivery":"Verified UPF Azure delivery",revision:pin(record),
  content:JSON.stringify({id:record.id,review:record.review,verification:record.verification,reviewedSha:record.reviewedSha,landedSha:record.landedSha,destination:record.destination,baseSha:record.baseSha,...(record.pullRequest===undefined?{}:{pullRequest:record.pullRequest})}),
});
const transition = (record:Proven,checkpoint:Artifact):Request=>({
  operation:"commit_checkpoint",ref:record.id,from:"in_progress",to:"done",checkpoint,
  evidence:[record.activeReview,record.tested],activeKind:"requirements-review",activeRevision:record.review,
  ...(record.azure===undefined?{}:{expectedScope:record.azure.scope,title:record.azure.title,parent:record.azure.parent,
    descriptionRevision:record.azure.descriptionRevision}),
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
  const name=record.azure===undefined?"local":"azure";
  if (approved===undefined) return ok({kind:`${name}-delivery-preview`,approvalDigest,id,reviewedSha,landedSha,destination,
    ...(record.azure===undefined?{}:{scope:record.azure.scope,repository:record.azure.repository,...(record.azure.squash===undefined?{}:{squash:record.azure.squash})})});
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
  withAzureBrowserSession(()=>verifyClosed(root,id,receipt,false));
export const verifyClosedLocalDelivery = (root:string,id:string,receipt:Artifact):Promise<boolean> => verifyClosed(root,id,receipt,true);
