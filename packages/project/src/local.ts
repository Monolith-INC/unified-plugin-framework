import { ancestry, deliveryDenied, fixtureLanding, fixtureRef, type DeliveryGit, type DeliveryInput, type DeliveryLanding } from "./delivery.js";
import { fail, flatMap, isArtifact, isKind, isState, object, ok, page, publication, READY_CHECKPOINT_KIND, readyCheckpointKey, sameArtifactSet, type ReadyGuard, type CheckpointTransition, type Artifact, type Request, type Result, type TrackerReply, type WorkItem } from "./model.js";

type CreateReceipt = { readonly key: string; readonly digest: string };
export interface LocalItem extends WorkItem {
  readonly artifacts: readonly Artifact[];
  readonly creation?: CreateReceipt;
  /** Only returned by the native CWP keyed lookup, never persisted in the legacy store. */
  readonly nativeCreation?: true;
}
export interface LocalChange {
  readonly items: readonly LocalItem[];
  readonly reply: TrackerReply;
  readonly changed: boolean;
}

const isItem = (value: unknown): value is LocalItem => object(value) && typeof value.id === "string"
  && typeof value.title === "string" && typeof value.description === "string" && isKind(value.kind) && isState(value.state)
  && typeof value.parent === "string" && typeof value.url === "string" && Array.isArray(value.artifacts) && value.artifacts.every(isArtifact)
  && (value.creation === undefined || object(value.creation) && isDigest(value.creation.key) && isDigest(value.creation.digest));
const isDigest = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/u.test(value);

export const parseLocal = (value: unknown): Result<readonly LocalItem[]> => value === null ? ok([])
  : Array.isArray(value) && value.every(isItem) ? ok(value)
  : fail("invalid-local-store", "The local work items could not be read.", "Restore the local store from a readable copy before resuming; existing records were preserved.");

const view = ({ id, title, description, kind, state, parent, url }: LocalItem): WorkItem => ({ id, title, description, kind, state, parent, url });
const read = (items: readonly LocalItem[], reply: TrackerReply): Result<LocalChange> => ok({ items, reply, changed: false });
const replace = (items: readonly LocalItem[], item: LocalItem): Result<LocalChange> =>
  ok({ items: items.map((entry) => entry.id === item.id ? item : entry), reply: view(item), changed: true });
const withItem = (items: readonly LocalItem[], ref: string, use: (item: LocalItem) => Result<LocalChange>): Result<LocalChange> => {
  const item = items.find(({ id }) => id === ref);
  return item === undefined ? fail("not-found", `Work item ${ref} was not found.`, "Search for the existing item and repeat the operation with its id.") : use(item);
};
const parentValid = (items: readonly LocalItem[], id: string, parent: string): boolean => parent === ""
  || parent !== id && items.some((item) => item.id === parent) && !ancestors(items, parent).includes(id);
const ancestors = (items: readonly LocalItem[], ref: string, visited: readonly string[] = []): readonly string[] => {
  const item = items.find(({ id }) => id === ref);
  return item === undefined || visited.includes(ref) ? visited : ancestors(items, item.parent, [...visited, ref]);
};
const badParent = (): Result<never> => fail("invalid-parent", "The parent is missing or would create a cycle.", "Select an existing parent outside this item's descendants.");
const newItem = (request: Extract<Request, { readonly operation: "create_work_item" }>, id: string): LocalItem => ({
  id, title: request.title, description: request.description, kind: request.kind, state: "backlog", parent: request.parent ?? "", url: "", artifacts: [],
});
const append = (items: readonly LocalItem[], item: LocalItem): Result<LocalChange> => ok({ items: items.concat(item), reply: view(item), changed: true });

const activeKey = (item:LocalItem):string|undefined =>
  readyCheckpointKey(item.artifacts.filter((entry)=>entry.kind===READY_CHECKPOINT_KIND).at(-1));
const canBindKey = (items:readonly LocalItem[],item:LocalItem,artifact:Artifact):boolean => {
  if (artifact.kind!==READY_CHECKPOINT_KIND) return true;
  const key=readyCheckpointKey(artifact);
  const existing=activeKey(item);
  return (existing===undefined || existing===key) && (key===undefined ||
    !items.some((other)=>other.id!==item.id && (other.id.toLowerCase()===key.toLowerCase() || activeKey(other)?.toLowerCase()===key.toLowerCase())));
};
const publish = (items: readonly LocalItem[], item: LocalItem, artifact: Artifact): Result<LocalChange> =>
  flatMap(publication(item.artifacts, artifact), (decision) => decision.status === "existing" ? read(items, artifact)
    : !canBindKey(items,item,artifact) ? fail("state-conflict","The Ready ticket key is already bound or changes the existing key.",
      "Keep the existing Story and reconcile the canonical ticket key before retrying.")
      : flatMap(replace(items, { ...item, artifacts: item.artifacts.concat(artifact) }), (change) => ok({ ...change, reply: artifact })));

type Create = Extract<Request, { readonly operation: "create_work_item" }>;
const createConflict = (): Result<never> => fail("create-request-conflict",
  "The create key cannot be reconciled with exactly one unchanged work item and its original input.",
  "Read the saved publication evidence and reconcile the current work item. Do not retry with a new key to work around the conflict.");
const matchesCreate = (item: LocalItem, request: Create): boolean => item.kind === request.kind
  && item.title === request.title && item.description === request.description && item.parent === (request.parent ?? "");
export const matchesLocalCreation = (item: LocalItem, request: Create, digest: string): boolean =>
  item.creation !== undefined && item.creation.key === request.requestKey && item.creation.digest === digest && matchesCreate(item, request);
/** Native find_create_request proves its own keyed creation; compare exact author-approved fields. */
export const matchesLookupCreation = (item:LocalItem,request:Create,digest:string):boolean => item.nativeCreation===true
  ?item.creation?.key===request.requestKey&&matchesCreate(item,request):matchesLocalCreation(item,request,digest);

const create = (items: readonly LocalItem[], request: Create, freshId: string, digest?: string): Result<LocalChange> => {
  if (request.requestKey === undefined) return parentValid(items, freshId, request.parent ?? "")
    ? append(items, newItem(request, freshId)) : badParent();
  const matches = items.filter((item) => item.creation?.key === request.requestKey);
  const [existing] = matches;
  switch (true) {
    case !isDigest(request.requestKey) || !isDigest(digest): return createConflict();
    case matches.length > 1: return createConflict();
    case existing !== undefined: return digest !== undefined && matchesLocalCreation(existing, request, digest)
      ? read(items, view(existing)) : createConflict();
    case !parentValid(items, freshId, request.parent ?? ""): return badParent();
    default: return append(items, { ...newItem(request, freshId), creation: { key: request.requestKey, digest } });
  }
};

const sameArtifact = (left:Artifact|undefined, right:Artifact):boolean => left?.kind===right.kind
  && left.revision===right.revision && left.title===right.title && left.content===right.content;
const readyStillMatches = (items:readonly LocalItem[], item:LocalItem, expected:ReadyGuard, descriptionRevision?:string):boolean => {
  const active=item.artifacts.filter((artifact)=>artifact.kind===expected.receipt.kind).at(-1);
  const children=items.filter((entry)=>entry.parent===item.id);
  return (expected.expectedKind===undefined || item.kind===expected.expectedKind) && sameArtifact(active,expected.receipt)
    && !item.artifacts.some(({kind,revision})=>kind===expected.marker.kind && revision===expected.marker.revision)
    && item.title===expected.title && item.parent===expected.parent && descriptionRevision===expected.descriptionRevision
    && expected.artifacts.every((artifact)=>item.artifacts.filter((row)=>sameArtifact(row,artifact)).length===1)
    && expected.artifactSets.every(({kind,artifacts})=>sameArtifactSet(item.artifacts.filter((row)=>row.kind===kind),artifacts))
    && children.length===expected.taskIds.length && children.every((child)=>expected.taskIds.includes(child.id));
};

const transitioned = (item:LocalItem, request:Extract<Request,{operation:"transition_work_item"}>):LocalItem => {
  const guard=request.expectedReady;
  return guard===undefined ? {...item,state:request.state}
    : {...item,state:request.state,artifacts:[...item.artifacts,guard.marker]};
};

const commitCheckpoint = (items:readonly LocalItem[],item:LocalItem,request:CheckpointTransition,descriptionRevision?:string):Result<LocalChange> => {
  const active=request.activeKind===undefined?undefined:item.artifacts.filter((a)=>a.kind===request.activeKind).at(-1);
  const children=items.filter((row)=>row.parent===item.id);
  const valid=(request.expectedKind===undefined || item.kind===request.expectedKind) && item.state===request.from
    && (request.activeKind===undefined || active?.revision===request.activeRevision)
    && (request.title===undefined || item.title===request.title)
    && (request.parent===undefined || item.parent===request.parent)
    && (request.descriptionRevision===undefined || request.descriptionRevision===descriptionRevision)
    && (request.childIds===undefined || children.length===request.childIds.length
      && children.every((child)=>request.childIds?.includes(child.id)===true))
    && (request.childStates===undefined || children.length===request.childStates.length
      && children.every((child)=>request.childStates?.some((expected)=>expected.id===child.id&&expected.state===child.state)===true))
    && (request.artifactSets===undefined || request.artifactSets.every(({kind,artifacts})=>
      sameArtifactSet(item.artifacts.filter((row)=>row.kind===kind),artifacts)))
    && request.evidence.every((artifact)=>item.artifacts.filter((row)=>sameArtifact(row,artifact)).length===1);
  if (!valid) return fail("state-conflict","The active checkpoint or its prerequisites changed before the transition.","Recheck the same Story and its latest accepted evidence.");
  const checked=publication(item.artifacts,request.checkpoint);
  if (!checked.ok) return checked;
  if (checked.value.status==="existing" && request.activeKind===request.checkpoint.kind && active?.revision!==request.checkpoint.revision)
    return fail("state-conflict","The requested checkpoint was superseded.","Keep its audit history and use the current accepted checkpoint.");
  if (checked.value.status==="existing" && item.state===request.to) return read(items,view(item));
  return canBindKey(items,item,request.checkpoint)
    ? replace(items,{...item,state:request.to,artifacts:checked.value.status==="existing"?item.artifacts:[...item.artifacts,request.checkpoint]})
    : fail("state-conflict","The canonical key is already bound or differs from this Story.","Reconcile the Story key without creating another item.");
};

/** One pure operation path; the storage boundary supplies the snapshot and a fresh id. */
export const applyLocal = (items: readonly LocalItem[], request: Request, freshId: string, createDigest?: string, descriptionRevision?:string): Result<LocalChange> => {
  switch (request.operation) {
    case "get_work_item": return withItem(items, request.ref, (item) => read(items, view(item)));
    case "search_work_items": return read(items, page(items.filter((item) => `${item.title}\n${item.description}`.toLowerCase().includes(request.query.toLowerCase())).map(view)));
    case "list_children": return withItem(items, request.ref, () => read(items, page(items.filter(({ parent }) => parent === request.ref).map(view))));
    case "list_artifacts": return withItem(items, request.ref, ({ artifacts }) => read(items, page(artifacts)));
    case "create_work_item": return create(items, request, freshId, createDigest);
    case "update_work_item": return withItem(items, request.ref, (item) => parentValid(items, item.id, request.changes.parent ?? item.parent)
      ? replace(items, { ...item, ...request.changes }) : badParent());
    case "transition_work_item": return withItem(items, request.ref, (item) =>
      (request.expectedState === undefined || item.state === request.expectedState)
      && (request.expectedTask === undefined || item.kind === "task" && request.expectedTask.parent === item.parent
        && request.expectedTask.title === item.title && request.expectedTask.description === item.description)
      && (request.expectedReady === undefined || readyStillMatches(items,item,request.expectedReady,descriptionRevision))
        ? replace(items, transitioned(item,request))
        : fail("state-conflict", request.expectedTask === undefined ? "The ticket is no longer ready to start." : "The approved Task identity or state changed before reconciliation.", "Read its current state before requesting another transition."));
    case "commit_checkpoint": return withItem(items,request.ref,(item)=>commitCheckpoint(items,item,request,descriptionRevision));
    case "publish_artifact": return withItem(items, request.ref, (item) =>
      request.expectedArtifacts === undefined || sameArtifactSet(item.artifacts, request.expectedArtifacts)
        ? publish(items, item, request.artifact)
        : fail("artifact-conflict", "The Story artifact set changed before publication.", "Reconcile the same accepted revision; do not overwrite concurrent artifacts."));
  }
};

export const verifyLocalDelivery = async(input:DeliveryInput,git:DeliveryGit):Promise<Result<DeliveryLanding>> => {
  if (!fixtureRef(input.destination)||input.pullRequest!==undefined)
    return deliveryDenied("Local closeout requires the approved local fixture delivery ref.");
  if (!await ancestry(git,input)) return deliveryDenied("The delivered revision does not contain the reviewed source and approved base.");
  return fixtureLanding(git,input);
};
