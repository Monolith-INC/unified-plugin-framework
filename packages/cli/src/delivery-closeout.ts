import { realpath } from "node:fs/promises";
import { sha256 } from "@agent-plugins/compiler";
import { fail, flatMap, isArtifact, nodeProjectIO, object, ok, parseJson, parseSettings, text,
  type Artifact, type ProjectIO, type Result } from "@agent-plugins/project";
import { command } from "./tooling-process.js";

type Proven = {
  readonly id:string;
  readonly state:"in_progress"|"done";
  readonly review:string;
  readonly verification:string;
  readonly reviewedSha:string;
  readonly landedSha:string;
  readonly destination:string;
  readonly baseSha:string;
  readonly activeReview:Artifact;
  readonly tested:Artifact;
  readonly project:string;
};
const denied = (message:string):Result<never> => fail("invalid-request",message,
  "Keep the Story open. Reconcile verification, exact review and the actual authorized delivery before closing it.");
const sha = (value:unknown):value is string => typeof value==="string" && /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/u.test(value);
const rev = (value:unknown):value is string => typeof value==="string" && /^sha256:[a-f0-9]{64}$/u.test(value);
const digest = (value:string):string => `sha256:${sha256(value)}`;
const document = (artifacts:readonly unknown[],kind:string,value:string):Result<unknown>=>{
  const matches=artifacts.filter((a):a is Artifact=>isArtifact(a) && a.kind===kind && a.revision===value && digest(a.content)===value);
  const [exact]=matches;
  return matches.length===1 && exact!==undefined ? parseJson(exact.content) : denied("The requested verification or review revision is missing or ambiguous.");
};

const inspect = async(io:ProjectIO,root:string,raw:unknown):Promise<Result<Proven>>=>{
  if (!object(raw) || !text(raw.id) || !rev(raw.review) || !rev(raw.verification) || !sha(raw.reviewedSha)
    || !sha(raw.landedSha) || !sha(raw.baseSha) || !text(raw.destination) || !/^refs\/upf-fixture-delivery\/[A-Za-z0-9][A-Za-z0-9/_-]*$/u.test(raw.destination))
    return denied("Supply the Story, exact verification and review revisions, and approved local Git ref and landed SHA.");
  const {id,review,verification,reviewedSha,landedSha,destination,baseSha}=raw;
  const settings=flatMap(await io.readSettings(),parseSettings);
  if (!settings.ok) return settings;
  if (settings.value.tracker.adapter!=="local") return denied("Local closeout requires the configured UPF local tracker.");
  const story=await io.local({operation:"get_work_item",ref:id})();
  if (!story.ok) return story;
  const item=story.value;
  if (!("id" in item) || item.id!==id || item.kind!=="user_story" || (item.state!=="in_progress" && item.state!=="done"))
    return denied("The exact item must be an In Progress Story or a previously closed Story.");
  const listed=await io.local({operation:"list_artifacts",ref:id})();
  if (!listed.ok) return listed;
  if (!("items" in listed.value) || listed.value.hasMore) return denied("The complete Story artifact list is unavailable.");
  const activeReview=listed.value.items.filter((item)=>isArtifact(item)&&item.kind==="requirements-review").at(-1);
  if (!isArtifact(activeReview) || activeReview.revision!==review) return denied("The supplied review has been superseded.");
  const tested=listed.value.items.find((item):item is Artifact=>isArtifact(item)&&item.kind==="implementation-verification"&&item.revision===verification);
  if (tested===undefined) return denied("The exact implementation verification is unavailable.");
  const testEvidence=document(listed.value.items,"implementation-verification",verification);
  const reviewEvidence=document(listed.value.items,"requirements-review",review);
  if (!testEvidence.ok) return testEvidence;
  if (!reviewEvidence.ok) return reviewEvidence;
  const tests=testEvidence.value;
  const verdict=reviewEvidence.value;
  if (!object(tests) || tests.id!==id || tests.revision!==reviewedSha || tests.result!=="passed"
    || !object(verdict) || verdict.id!==id || verdict.revision!==reviewedSha || verdict.verification!==verification || verdict.decision!=="accepted")
    return denied("This exact revision does not have passing verification and accepted requirements review.");
  const actual=await command("git",["rev-parse","--verify",destination],root,10_000);
  if (!actual.ok || actual.value.trim()!==landedSha) return denied("The approved local delivery ref does not contain the claimed landed revision.");
  const ancestry=await command("git",["merge-base","--is-ancestor",reviewedSha,landedSha],root,10_000);
  if (!ancestry.ok) return denied("The delivered revision does not contain the reviewed source; use the separate provider proof for a squash merge.");
  const baseline=await command("git",["merge-base","--is-ancestor",baseSha,reviewedSha],root,10_000);
  const event=await command("git",["reflog","show","-2","--format=%H|%gs",destination],root,10_000);
  const [landed,prior]=event.ok ? event.value.trim().split("\n") : [];
  if (baseSha===landedSha || !baseline.ok || landed!==`${landedSha}|upf-delivery:${review}` || !prior?.startsWith(`${baseSha}|`))
    return denied("The configured local delivery ref has no matching approved delivery event.");
  return ok({id,state:item.state,review,verification,reviewedSha,landedSha,destination,baseSha,activeReview,tested,project:root});
};

const pin = ({state: _state, ...fixed}:Proven):string=>digest(JSON.stringify(fixed));
const evidence = (record:Proven):Artifact=>({
  kind:"upf-delivery-checkpoint",title:"Verified UPF local delivery",revision:pin(record),
  content:JSON.stringify({id:record.id,review:record.review,verification:record.verification,reviewedSha:record.reviewedSha,landedSha:record.landedSha,destination:record.destination,baseSha:record.baseSha}),
});

export const closeoutLocalDelivery = async(project:string,raw:unknown,approved?:string):Promise<Result<unknown>>=>{
  const root=await realpath(project).catch(()=>undefined);
  if (root===undefined) return denied("The delivery checkout is unavailable.");
  const io=nodeProjectIO(root);
  const checked=await inspect(io,root,raw);
  if (!checked.ok) return checked;
  const record=checked.value;
  const approvalDigest=pin(record);
  if (approved===undefined) return ok({kind:"local-delivery-preview",approvalDigest,
    id:record.id,reviewedSha:record.reviewedSha,landedSha:record.landedSha,destination:record.destination});
  if (approved!==approvalDigest) return denied("Approval does not match the exact review and landed delivery evidence.");
  const artifact=evidence(record);
  if (record.state==="in_progress") {
    const confirmed=await inspect(io,root,raw);
    if (!confirmed.ok || pin(confirmed.value)!==approvalDigest) return denied("Delivery evidence changed before closeout.");
    const changed=await io.local({operation:"commit_checkpoint",ref:record.id,from:"in_progress",to:"done",checkpoint:artifact,
      evidence:[record.activeReview,record.tested],activeKind:"requirements-review",activeRevision:record.review})();
    if (!changed.ok) return changed;
  }
  const actual=await io.local({operation:"get_work_item",ref:record.id})();
  const linked=await io.local({operation:"list_artifacts",ref:record.id})();
  return actual.ok && "id" in actual.value && actual.value.id===record.id && actual.value.state==="done"
    && linked.ok && "items" in linked.value && linked.value.items.some((item)=>isArtifact(item)
      && item.kind===artifact.kind && item.revision===artifact.revision && item.content===artifact.content)
    ? ok({kind:"local-delivery-closed",approvalDigest,id:record.id,landedSha:record.landedSha})
    : denied("Could not read back the closed Story and matching delivery receipt.");
};

/** Read-only recovery for the exact delivery receipt, with the same checks as closeout. */
export const verifyClosedLocalDelivery = async (root: string, id: string, receipt: Artifact): Promise<boolean> => {
  const decoded = parseJson(receipt.content);
  if (!decoded.ok || !object(decoded.value) || decoded.value.id !== id) return false;
  const record = await inspect(nodeProjectIO(root), root, decoded.value);
  if (!record.ok || record.value.state !== "done") return false;
  const expected = evidence(record.value);
  return receipt.kind === expected.kind && receipt.revision === expected.revision && receipt.content === expected.content;
};
