import { fail, ok, type JsonObject, type Result } from "./model.js";

export type DeliveryInput = {
  readonly id:string;
  readonly review:string;
  readonly verification:string;
  readonly reviewedSha:string;
  readonly landedSha:string;
  readonly destination:string;
  readonly baseSha:string;
  readonly pullRequest?: {readonly id:string;readonly sourceRef:string};
};

/** Read-only Git effects are supplied by the application edge. */
export type DeliveryGit = (args:readonly string[], timeout:number)=>Promise<Result<string>>;
export type DeliveryLanding = {readonly repository:string|null;readonly scope?:string;readonly squash?:JsonObject};
export const deliveryDenied = (message:string):Result<never> => fail("invalid-request",message,
  "Keep the Story open. Reconcile verification, exact review and the actual authorized delivery before closing it.");
export const deliverySha = (value:unknown):value is string => typeof value==="string" && /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/u.test(value);
export const fixtureRef = (ref:string):boolean => /^refs\/upf-fixture-delivery\/[A-Za-z0-9][A-Za-z0-9/_-]*$/u.test(ref);

export const ancestor = async(git:DeliveryGit,older:string,newer:string):Promise<boolean> =>
  (await git(["--no-replace-objects","merge-base","--is-ancestor",older,newer],10_000)).ok;

export const ancestry = async(git:DeliveryGit,{baseSha,reviewedSha,landedSha}:DeliveryInput):Promise<boolean> =>
  baseSha!==landedSha && await ancestor(git,baseSha,reviewedSha) && await ancestor(git,reviewedSha,landedSha);

export const fixtureLanding = async(git:DeliveryGit,input:DeliveryInput):Promise<Result<DeliveryLanding>>=>{
  const {destination,landedSha,baseSha,review}=input;
  const actual=await git(["rev-parse","--verify",destination],10_000);
  if (!actual.ok || actual.value.trim()!==landedSha) return deliveryDenied("The approved local delivery ref does not contain the claimed landed revision.");
  const event=await git(["reflog","show","-2","--format=%H|%gs",destination],10_000);
  const [landed,prior]=event.ok ? event.value.trim().split("\n") : [];
  return landed===`${landedSha}|upf-delivery:${review}` && prior?.startsWith(`${baseSha}|`) ? ok({repository:null})
    : deliveryDenied("The configured local delivery ref has no matching approved delivery event.");
};
