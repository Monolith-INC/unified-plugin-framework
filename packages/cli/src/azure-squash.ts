import { azurePullRequest, fail, object, ok, type Result, type TrackerSettings } from "@agent-plugins/project";
import { command } from "./tooling-process.js";

export type SquashInput = {readonly pullRequestId:string;readonly sourceRef:string;readonly destination:string;
  readonly id:string;readonly reviewedSha:string;readonly baseSha:string;readonly landedSha:string};
export type SquashProof = {readonly pullRequestId:string;readonly sourceRef:string;readonly targetRef:string;
  readonly repositoryId:string;readonly targetSha:string;readonly sourceSha:string;readonly landedSha:string};

const reject = (message:string):Result<never> => fail("invalid-request",message,
  "Keep the Story open. Use the exact reviewed revision and completed Azure squash PR from the configured repository.");
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu;
const gitPath = /^(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+$/u;
const safeGitPath=(path:string):boolean=>gitPath.test(path)&&path.split("/").every(part=>part!=="."&&part!==".."&&part.toLowerCase()!==".git");
const equalName=(a:unknown,b:string|undefined):boolean=>typeof a==="string"&&a.toLowerCase()===b?.toLowerCase();
const commit=(value:unknown):unknown=>object(value)?value.commitId:undefined;

// The pinned Microsoft MCP emits numeric SDK enums; accept the equivalent spelled values.
const enumIs=(value:unknown,id:number,label:string):boolean=>value===id||value===String(id)
  ||(typeof value==="string"&&value.toLowerCase()===label);

export const squashProof = (raw:unknown, input:SquashInput, repository:string, project:string|undefined):Result<SquashProof>=>{
  if (!object(raw)|| !object(raw.repository)|| !object(raw.repository.project)
      || !equalName(raw.repository.name,repository)|| !equalName(raw.repository.project.name,project)
      || typeof raw.repository.id!=="string"|| !uuid.test(raw.repository.id))
    return reject("Azure did not confirm the configured project and repository.");
  if (String(raw.pullRequestId)!==input.pullRequestId|| !enumIs(raw.status,3,"completed")
      || !enumIs(raw.mergeStatus,3,"succeeded")
      || !object(raw.completionOptions)|| !enumIs(raw.completionOptions.mergeStrategy,2,"squash"))
    return reject("Azure did not report the exact PR as a successfully completed squash.");
  if (raw.sourceRefName!==input.sourceRef||raw.targetRefName!==input.destination
      ||!Array.isArray(raw.workItemRefs)||!raw.workItemRefs.some(item=>object(item)&&String(item.id)===input.id))
    return reject("Azure did not confirm the exact Story link and approved PR branches.");
  const sourceSha=commit(raw.lastMergeSourceCommit);
  if (typeof sourceSha!=="string"|| !/^[a-f0-9]{40}$/u.test(sourceSha)||commit(raw.lastMergeTargetCommit)!==input.baseSha
      ||commit(raw.lastMergeCommit)!==input.landedSha)
    return reject("Azure did not confirm the exact source, target and landed commits.");
  return ok({pullRequestId:input.pullRequestId,sourceRef:input.sourceRef,targetRef:input.destination,repositoryId:raw.repository.id,
    sourceSha,targetSha:input.baseSha,landedSha:input.landedSha});
};

// Only the target's committed policy can authorize removing draft-only files.
const approvedCleanups = async(root:string,input:SquashInput,sourceSha:string):Promise<boolean>=>{
  if (input.reviewedSha===sourceSha) return true;
  const ancestor=await command("git",["--no-replace-objects","merge-base","--is-ancestor",input.reviewedSha,sourceSha],root,10_000);
  if (!ancestor.ok) return false;
  const policy=await command("git",["--no-replace-objects","show",`${input.baseSha}:.ci/framework-paths`],root,10_000);
  if (!policy.ok) return false;
  const paths=policy.value.split(/\r?\n/u).map(line=>line.trim()).filter(line=>line!==""&&!line.startsWith("#"));
  if (paths.length===0||paths.some(path=>!path.endsWith("/")||!safeGitPath(path.slice(0,-1)))) return false;
  const change=await command("git",["--no-replace-objects","diff","--no-ext-diff","--no-textconv","--name-status","--no-renames","-z",input.reviewedSha,sourceSha,"--"],root,10_000);
  const fields=change.ok?change.value.split("\0"):[];
  const entries=fields.slice(0,-1);
  const deletes=entries.filter((_,index)=>index%2===1);
  if (entries.length===0||fields.at(-1)!==""||entries.length%2!==0||entries.some((value,index)=>index%2===0&&value!=="D")
      ||deletes.some(path=>!safeGitPath(path)||!paths.some(prefix=>path.startsWith(prefix)))) return false;
  const prior=await command("git",["--no-replace-objects","ls-tree","-r","-z","--name-only",input.baseSha,"--",...deletes],root,10_000);
  return prior.ok&&prior.value.length===0;
};

export const verifyAzureSquash = async(root:string,tracker:TrackerSettings,repository:string,input:SquashInput):Promise<Result<SquashProof>>=>{
  const loaded=await azurePullRequest(tracker,repository,input.pullRequestId)();
  if (!loaded.ok) return loaded;
  const proof=squashProof(loaded.value,input,repository,tracker.values.project);
  if (!proof.ok) return proof;
  const {sourceSha}=proof.value;
  const ancestry=await command("git",["--no-replace-objects","rev-list","--parents","-n","1",input.landedSha],root,10_000);
  if (!ancestry.ok||ancestry.value.trim()!==`${input.landedSha} ${input.baseSha}`)
    return reject("The local squash commit does not have Azure’s confirmed target parent as its single parent.");
  if (!await approvedCleanups(root,input,sourceSha))
    return reject("The Azure PR source differs from review by more than approved framework-draft cleanup.");
  const [sourceTree,landedTree]=await Promise.all([sourceSha,input.landedSha].map(revision=>
    command("git",["--no-replace-objects","rev-parse","--verify",revision+"^{tree}"],root,10_000)));
  return sourceTree?.ok&&landedTree?.ok&&sourceTree.value.trim()===landedTree.value.trim()?proof:reject("The landed Azure tree differs from the verified PR source tree.");
};
