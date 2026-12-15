import { realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { sha256 } from "@agent-plugins/compiler";
import { trackerCapabilities, hasTrackerActivity, fail, flatMap, route, isArtifact, nodeProjectIO, object, ok, parseJson, parseSettings, text, isTicketKey, READY_CHECKPOINT_KIND, START_CHECKPOINT_KIND, type ReadyGuard, type Artifact,
  type ProjectIO, type Request, type Result, type Settings } from "@agent-plugins/project";
import { command } from "./tooling-process.js";
import { safePath } from "./tooling-files.js";

const needed = ["requirements","implementation-plan","tech-spec"] as const;
type Need = (typeof needed)[number];
type File = { readonly path:string; readonly action:"create"|"modify"|"delete" };
type Link = { readonly requirement:string; readonly task:string };
type Snapshot = {
  readonly destination:string;
  readonly id:string;
  readonly key?:string;
  readonly title:string;
  readonly descriptionDigest:string;
  readonly parent:string;
  readonly readyCycle?:number;
  readonly artifacts:readonly Artifact[];
  readonly files:readonly File[];
  readonly coverage:readonly Link[];
};
const hash = (input: string): string => `sha256:${sha256(input)}`;
const revision = (item: unknown): item is string => typeof item === "string" && /^sha256:[a-f0-9]{64}$/u.test(item);
const linked = (value: unknown): value is Link => object(value) && typeof value.requirement === "string" && /^[A-Z][A-Z0-9-]+-[0-9]+$/u.test(value.requirement) && text(value.task);
const file = (value: unknown): value is File => object(value) && text(value.path) && !isAbsolute(value.path)
  && !value.path.split(/[\\/]/u).some((part)=>["..",".",".git"].includes(part)) && !/[\r\n\0]/u.test(value.path)
  && (value.action==="create" || value.action==="modify" || value.action==="delete");

const rejected = (message: string): Result<never> => fail("invalid-request",message,
  "Reconcile the exact Story, requirements, native specifications, Task links and file inventory before requesting Ready approval.");
const contained = (project:string,path:string):boolean => {
  const fragment=relative(project,path);
  return fragment!=="" && fragment!==".." && !fragment.startsWith(`..${sep}`) && !isAbsolute(fragment);
};
const select = (artifacts: readonly unknown[], kind: Need, expected: string): readonly Artifact[] =>
  artifacts.filter((candidate): candidate is Artifact => isArtifact(candidate) && candidate.kind===kind
    && candidate.revision===expected && hash(candidate.content)===expected);
export const supportsNativeTracker=(adapter:Settings["tracker"]["adapter"]):boolean=>trackerCapabilities(adapter).nativeStart!==undefined;
const nativeSettings=async(io:ProjectIO):Promise<Result<Settings>>=>flatMap(flatMap(await io.readSettings(),parseSettings),settings=>
  supportsNativeTracker(settings.tracker.adapter) ? ok(settings) : rejected("This tracker does not support durable Ready and Start checkpoints."));
const scopeOf=(settings:Settings):string|undefined=>trackerCapabilities(settings.tracker.adapter).checkpointScope?.(settings.tracker);
const persist=(io:ProjectIO,settings:Settings,request:Request)=>route(io,settings,request)();
export const latestReady = (items:readonly unknown[]):Artifact|undefined =>
  items.filter((item):item is Artifact=>isArtifact(item)&&item.kind===READY_CHECKPOINT_KIND).at(-1);
const hasStartFor = (items:readonly unknown[],revision:string|undefined):boolean =>
  items.some((item)=>isArtifact(item)&&item.kind===START_CHECKPOINT_KIND&&item.revision===revision);

const proposal = async (io: ProjectIO, project:string, settings:Settings, raw:unknown, recovering=false): Promise<Result<{ readonly snapshot:Snapshot;readonly state:"backlog"|"ready"|"in_progress";readonly activeRevision?:string }>> => {
  if (!object(raw) || !text(raw.id) || (raw.key!==undefined && !isTicketKey(raw.key)) || !object(raw.artifacts) || !Array.isArray(raw.files) || raw.files.length===0
    || !raw.files.every(file) || !Array.isArray(raw.coverage) || raw.coverage.length===0 || !raw.coverage.every(linked))
    return rejected("Supply an exact Story ID, all three artifact revisions, file inventory and requirement-to-Task coverage.");
  const {id,key,artifacts,coverage,files}=raw;
  if (!needed.every((kind)=>revision(artifacts[kind]))) return rejected("The required named artifact revisions are missing or invalid.");
  const absolute=files.map(({path})=>resolve(project,path));
  if (new Set(absolute).size!==files.length || !(await Promise.all(absolute.map(async (path)=>contained(project,path) && await safePath(project,path)))).every(Boolean))
    return rejected("The file inventory is duplicated, linked, or outside the project.");
  const found=await persist(io,settings,{operation:"get_work_item",ref:id});
  const specs=await persist(io,settings,{operation:"list_artifacts",ref:id});
  const tasks=await persist(io,settings,{operation:"list_children",ref:id});
  if (!found.ok) return found;
  if (!specs.ok) return specs;
  if (!tasks.ok) return tasks;
  const item=found.value;
  const activity="items" in specs.value && hasTrackerActivity(specs.value.items,id)
    && !hasStartFor(specs.value.items,latestReady(specs.value.items)?.revision);
  if (!("id" in item) || item.id!==id || item.kind!=="user_story"
    || (item.state!=="backlog" && item.state!=="ready" && !(item.state==="in_progress"&&(recovering||activity))))
    return rejected("The same Story must be Backlog, Ready, or Active with separate activation evidence.");
  if (!("items" in specs.value) || !("items" in tasks.value) || specs.value.hasMore || tasks.value.hasMore)
    return rejected("The Story’s artifacts and child Tasks could not be read completely.");
  const available=specs.value.items;
  const matches=needed.map((kind)=>select(available,kind,artifacts[kind] as string));
  if (matches.some((match)=>match.length!==1)) return rejected("A named specification is missing, ambiguous or has a different content digest.");
  const children=tasks.value.items;
  if (children.length===0 || children.some((task)=>!("id" in task) || task.kind!=="task" || task.parent!==id
    || !coverage.some((edge)=>edge.task===task.id)) || coverage.some((edge)=>!children.some((task)=>"id" in task && task.id===edge.task)))
    return rejected("Coverage must use the exact Story’s child Tasks and include every child.");
  const verified=matches.flat();
  const requirements=verified.find((artifact)=>artifact.kind==="requirements")?.content ?? "";
  const ids=requirements.split(/\r?\n/u).flatMap((line)=>/^\s*(?:[-*]\s+)?([A-Z][A-Z0-9-]+-[0-9]+)\s*:/u.exec(line)?.[1] ?? []);
  if (ids.length===0 || new Set(ids).size!==ids.length || ids.some((req)=>!coverage.some((edge)=>edge.requirement===req))
    || coverage.some((edge)=>!ids.includes(edge.requirement)))
    return rejected("List each stable requirement ID followed by a colon, and map all those IDs to the verified Tasks.");
  const active=latestReady(available);
  const scope=scopeOf(settings);
  const keyCheck=trackerCapabilities(settings.tracker.adapter).canonicalStartKey?.(id,key)??ok(key);
  if (!keyCheck.ok) return keyCheck;
  const canonicalKey=keyCheck.value;
  const readyCycle=item.state==="in_progress"&&(recovering||activity)&&scope!==undefined&&typeof raw.readyCycle==="number"
    ? raw.readyCycle : item.readyCycle;
  return ok({snapshot:{destination:scope===undefined?project:JSON.stringify([project,scope]),id,...(canonicalKey===undefined?{}:{key:canonicalKey}),title:item.title,descriptionDigest:hash(item.description),
    parent:item.parent,...(readyCycle===undefined?{}:{readyCycle}),artifacts:verified,files,coverage},state:item.state,
    ...(active===undefined?{}:{activeRevision:active.revision})});
};

const readyArtifact = (snapshot:Snapshot, accepted:string): Artifact => ({
  kind:READY_CHECKPOINT_KIND,title:"UPF Story Ready evidence",revision:accepted,
  content:JSON.stringify({id:snapshot.id,...(snapshot.key===undefined?{}:{key:snapshot.key}),...(snapshot.readyCycle===undefined?{}:{readyCycle:snapshot.readyCycle}),files:snapshot.files,coverage:snapshot.coverage,
    artifacts:snapshot.artifacts.map(({kind,revision})=>({kind,revision}))}),
});

export const verifyStoryReadiness = async (project:string, raw:unknown, approved?:string):Promise<Result<unknown>> => {
  const root=await realpath(project).catch(()=>undefined);
  if (root===undefined) return rejected("The project is unavailable.");
  const io=nodeProjectIO(root);
  const configured=await nativeSettings(io);
  if (!configured.ok) return configured;
  const settings=configured.value;
  const checked=await proposal(io,root,settings,raw);
  if (!checked.ok) return checked;
  const {snapshot,state}=checked.value;
  const approvalDigest=hash(JSON.stringify(snapshot));
  if (approved===undefined) return ok({kind:"story-ready-preview",id:snapshot.id,state,approvalDigest,files:snapshot.files,
    artifacts:snapshot.artifacts.map(({kind,revision})=>({kind,revision})),coverage:snapshot.coverage});
  if (approved!==approvalDigest) return rejected("Ready approval does not match this Story and exact prerequisites.");
  const artifact=readyArtifact(snapshot,approved);
  const expectedScope=scopeOf(settings);
  const destination=state==="in_progress"?"in_progress":"ready";
  const written=await persist(io,settings,{operation:"commit_checkpoint",ref:snapshot.id,from:state,to:destination,checkpoint:artifact,
    ...(expectedScope===undefined?{}:{expectedScope}),
    evidence:snapshot.artifacts,activeKind:READY_CHECKPOINT_KIND,
    ...(checked.value.activeRevision===undefined?{}:{activeRevision:checked.value.activeRevision}),
    childIds:[...new Set(snapshot.coverage.map(({task})=>task))],title:snapshot.title,parent:snapshot.parent,
    descriptionRevision:snapshot.descriptionDigest});
  if (!written.ok) return written;
  const read=await persist(io,settings,{operation:"list_artifacts",ref:snapshot.id});
  if (!read.ok) return read;
  const active="items" in read.value && !read.value.hasMore
    ? read.value.items.filter((item)=>isArtifact(item)&&item.kind===READY_CHECKPOINT_KIND).at(-1) : undefined;
  if (!isArtifact(active) || active.revision!==artifact.revision || active.content!==artifact.content)
    return rejected("The Ready evidence did not survive as the current receipt on read-back.");
  const actual=await persist(io,settings,{operation:"get_work_item",ref:snapshot.id});
  return flatMap(actual,(item)=>"id" in item && item.id===snapshot.id && item.state===destination
    ? ok({kind:"story-ready-confirmed",id:item.id,approvalDigest})
    : rejected("The exact Story could not be read back in Ready."));
};


/** Reconcile the durable Ready receipt before issuing the separate scoped start effect. */
const checkStartEvidence = async (project:string, id:string, expected:string, stateForCheck:"ready"|"in_progress"):Promise<Result<ReadyGuard>> => {
  if (!revision(expected)) return rejected("Supply the exact Ready evidence digest.");
  const root=await realpath(project).catch(()=>undefined);
  if (root===undefined) return rejected("The project is unavailable.");
  const io=nodeProjectIO(root);
  const configured=await nativeSettings(io);
  if (!configured.ok) return configured;
  const settings=configured.value;
  const expectedScope=scopeOf(settings);
  const listed=await persist(io,settings,{operation:"list_artifacts",ref:id});
  if (!listed.ok) return listed;
  if (!("items" in listed.value) || listed.value.hasMore) return rejected("Could not read the Story’s complete Ready evidence.");
  const active=latestReady(listed.value.items);
  if (active===undefined || active.revision!==expected) return rejected("The requested Ready evidence is missing or superseded.");
  const result=parseReady(active.content,id);
  if (!result.ok) return result;
  const checked=await proposal(io,root,settings,result.value,stateForCheck==="in_progress");
  const activatedForStart=hasTrackerActivity(listed.value.items,id) && !hasStartFor(listed.value.items,expected);
  return flatMap(checked,({snapshot,state})=>(state===stateForCheck || stateForCheck==="ready"&&state==="in_progress"&&activatedForStart)
    && hash(JSON.stringify(snapshot))===expected && readyArtifact(snapshot,expected).content===active.content
    ? ok({receipt:active,artifacts:snapshot.artifacts,...(expectedScope===undefined?{}:{expectedScope}),title:snapshot.title,parent:snapshot.parent,
      expectedState:state==="in_progress"?"in_progress":"ready",
      descriptionRevision:snapshot.descriptionDigest,taskIds:[...new Set(snapshot.coverage.map(({task})=>task))]})
    : rejected("The Story is not Ready at the approved evidence revision."));
};

const parseReady = (content:string,id:string):Result<unknown> => {
  const record=parseJson(content);
  return flatMap(record,(value)=>{
    if (!object(value) || value.id!==id || !Array.isArray(value.artifacts) || value.artifacts.length!==needed.length
      || !value.artifacts.every((entry)=>object(entry) && text(entry.kind) && revision(entry.revision)))
      return rejected("The stored Ready evidence does not match the requested Story.");
    return ok({...value,artifacts:Object.fromEntries(value.artifacts.map(({kind,revision})=>[kind,revision]))});
  });
};


export const recheckStoryReadyForStart = (project:string,id:string,digest:string):Promise<Result<ReadyGuard>> =>
  checkStartEvidence(project,id,digest,"ready");

export const verifyStartBranch = async (project:string,branch:string):Promise<Result<true>> => {
  if (!/^(?:feature|user-story|bugfix|hotfix|refactor|chore|task|spike)\/[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)+$/u.test(branch))
    return rejected("Supply the approved issue branch.");
  const head=await command("git",["symbolic-ref","--short","HEAD"],project,10_000);
  return head.ok && head.value.trim()===branch ? ok(true) : rejected("The checkout does not match the approved issue branch.");
};

export const recoverStoryStart = async (project:string,raw:unknown):Promise<Result<unknown>> => {
  if (!object(raw) || !text(raw.id) || !revision(raw.readyDigest) || !text(raw.branch))
    return rejected("Supply the exact Story ID, original Ready revision, and approved issue branch.");
  const {id,readyDigest,branch}=raw;
  const branchCheck=await verifyStartBranch(project,branch);
  if (!branchCheck.ok) return branchCheck;
  const checked=await checkStartEvidence(project,id,readyDigest,"in_progress");
  if (!checked.ok) return checked;
  const io=nodeProjectIO(project);
  const settings=await nativeSettings(io);
  if (!settings.ok) return settings;
  if (scopeOf(settings.value)!==checked.value.expectedScope) return rejected("The tracker scope changed during Start recovery.");
  const listed=await persist(io,settings.value,{operation:"list_artifacts",ref:id});
  return flatMap(listed,(result)=>{
    const proofs="items" in result && !result.hasMore ? result.items.filter((item)=>isArtifact(item)&& item.kind===START_CHECKPOINT_KIND
      && item.revision===readyDigest && item.content===JSON.stringify({id,branch,readyRevision:readyDigest})) : [];
    return proofs.length===1 ? ok({kind:"story-start-recovered",id,branch,readyDigest,state:"in_progress"})
      : rejected("In Progress is not sufficient: the matching durable start receipt is missing or ambiguous.");
  });
};

export const applyScopedStoryStart=async(
  io:ProjectIO,settings:Settings,project:string,id:string,digest:string,branchName:string,
)=>{
  const ready=await recheckStoryReadyForStart(project,id,digest);
  if (!ready.ok) return {...ready,error:{...ready.error,code:"readiness_not_verified"}};
  const scope=scopeOf(settings);
  if (ready.value.expectedScope!==scope) return fail("settings-changed","The approved tracker scope changed.","Preview and approve the same item again.");
  const branch=await verifyStartBranch(project,branchName);
  if (!branch.ok) return {...branch,error:{...branch.error,code:"branch_not_verified"}};
  return route(io,settings,{operation:"transition_work_item",ref:id,state:"in_progress",expectedState:ready.value.expectedState??"ready",
    expectedReady:{...ready.value,branch:branchName}})();
};
