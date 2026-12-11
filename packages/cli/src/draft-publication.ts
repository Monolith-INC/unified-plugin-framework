import { isDeepStrictEqual } from "node:util";
import { realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { sha256 } from "@agent-plugins/compiler";
import { azureScopeKey, validAzureItem, collect, fail, flatMap, isArtifact, keyedCreationDigest, matchesLocalCreation, nodeProjectIO, object, ok, parseJson, parseSettings, readLocalCreates, text,
  type Artifact, type Kind, type ProjectIO, type Request, type Result, type TrackerSettings, type WorkItem } from "@agent-plugins/project";
import { readSavedDiscovery, type PublicationProof } from "./question-session.js";
import { discoveryState, draftTreeRequest } from "./question-command.js";
import { command, selectEnvironment } from "./tooling-process.js";
import { readConfinedText, safePath } from "./tooling-files.js";

type CheckedTree = Extract<ReturnType<typeof draftTreeRequest>, { nodes: unknown }>;
type DraftNode = CheckedTree["nodes"][number];
type Source = { readonly draft: string; readonly spec: string };
type PlannedItem = {
  readonly ref: string;
  readonly parent: string | null;
  readonly kind: Kind;
  readonly title: string;
  readonly body: string;
  readonly artifact: Artifact;
  readonly files: Source;
};
type Destination = { readonly adapter: "local"; readonly project: string } | {
  readonly adapter: "azure_devops"; readonly project: string; readonly organization: string; readonly scope: string;
};
type Plan = {
  readonly destination: Destination;
  readonly approval: { readonly session: string; readonly instance: string };
  readonly revision: string;
  readonly items: readonly PlannedItem[];
};
type Bound = { readonly ref: string; readonly id: string; readonly kind: Kind; readonly parent: string };
const invalid = (message: string): Result<never> => fail("invalid-request", message,
  "Review the draft proposal and exact file references, then prepare the publication again.");
const conflict = (message: string): Result<never> => fail("create-request-conflict", message,
  "Read the saved tracker state and reconcile it before retrying. Do not use a new key to bypass a conflict.");
const digest = (value: string): string => `sha256:${sha256(value)}`;
const contained = (root: string, path: string): boolean => {
  const child = relative(root, path);
  return child !== "" && child !== ".." && !child.startsWith(`..${sep}`) && !isAbsolute(child);
};
const artifactPath = (value: unknown): value is string => text(value) && value.endsWith(".md") && !isAbsolute(value)
  && !value.split(/[\\/]/u).includes("..");
const paths = (value: unknown): Result<Source> => object(value) && artifactPath(value.draft) && artifactPath(value.spec) && value.draft !== value.spec
  ? ok({ draft: value.draft, spec: value.spec }) : invalid("Supply distinct project-relative Markdown draft and spec paths for every draft ref.");

const readArtifact = async (project: string, artifacts: string, name: string): Promise<Result<string>> => {
  const path = resolve(project, name);
  if (!contained(artifacts, path) || !await safePath(project, path)) return invalid("A draft or spec is outside the accepted artifacts folder.");
  const output = await readConfinedText(project, path, "python3");
  return !output.ok ? output : text(output.value) ? ok(output.value) : invalid("A draft or spec is missing or empty.");
};
const workKind = (kind: DraftNode["kind"]): Kind => kind === "story" ? "user_story" : kind;
const nativeKinds = { epic:"Epic", feature:"Feature", user_story:"User Story", task:"Task", bug:"Bug" } as const;
const verifyDraft = (body: string, node: DraftNode): boolean => {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(body)?.[1];
  const fields = frontmatter?.split(/\r?\n/u) ?? [];
  const types = fields.filter((line) => /^work_item_type\s*:/u.test(line));
  return types.length === 1 && types[0] === `work_item_type: ${nativeKinds[workKind(node.kind)]}`
    && !fields.some((line) => /^(?:provider_id|parent_id)\s*:/u.test(line) && line.split(":").slice(1).join(":").trim().replace(/^(['"])\1$/u,"") !== "")
    && body.split(/\r?\n/u).find((line) => line.startsWith("# ")) === `# ${node.title}`;
};
const readNode = async (project: string, artifacts: string, revision: string, node: DraftNode, source: unknown): Promise<Result<PlannedItem>> => {
  const pair = paths(source);
  if (!pair.ok) return pair;
  const reads = collect(await Promise.all([readArtifact(project, artifacts, pair.value.draft), readArtifact(project, artifacts, pair.value.spec)]));
  return flatMap(reads, ([body, spec]) => body !== undefined && spec !== undefined && verifyDraft(body, node) && spec.includes(revision)
    ? ok({ ref: node.ref, parent: node.parent?.ref ?? null, kind: workKind(node.kind), title: node.title, body,
      artifact: { kind: "draft-spec", title: pair.value.spec, revision: digest(spec), content: spec }, files: pair.value })
    : invalid("A draft title or specification’s Discovery revision differs from the checked proposal."));
};

const prepare = async (io: ProjectIO, project: string, raw: unknown): Promise<Result<Plan>> => {
  const tree = draftTreeRequest(project, raw);
  if (tree.kind !== "draft-tree-checked" || tree.nodes === undefined || tree.approval === undefined || tree.revision === undefined || !object(raw) || !object(raw.files))
    return invalid("A verified Discovery approval, checked draft tree and draft/spec files are required.");
  const rawSettings = await io.readSettings();
  const settings = flatMap(rawSettings, parseSettings);
  if (!settings.ok) return settings;
  const tracker = settings.value.tracker;
  const destination: Destination | undefined = tracker.adapter === "local" ? { adapter: "local", project }
    : tracker.adapter === "azure_devops" && text(tracker.values.organization) && text(tracker.values.project)
      ? { adapter: "azure_devops", organization: tracker.values.organization, project: tracker.values.project, scope: azureScopeKey(tracker) }
      : undefined;
  if (destination === undefined) return fail("unsupported-operation", "This tracker has no configured draft publication route.",
    "Retain the checked drafts and use the configured tracker; do not create a Local copy.");
  const artifacts = resolve(project, settings.value.artifactsPath);
  if (artifacts !== project && !contained(project, artifacts)) return invalid("The accepted artifacts folder must be inside the project.");
  const files = raw.files;
  const { nodes,revision,approval } = tree;
  if (Object.keys(files).length !== nodes.length) return invalid("Each checked draft needs exactly one draft/spec file pair.");
  const items = collect(await Promise.all(nodes.map((node) => readNode(project, artifacts, revision, node, files[node.ref]))));
  return flatMap(items, (items) => new Set(items.flatMap(({files}) => [resolve(project,files.draft),resolve(project,files.spec)])).size === items.length * 2
    ? ok({ destination, approval, revision, items })
    : invalid("A draft or spec file was reused across multiple proposal items."));
};
const planDigest = (plan: Plan): string => digest(JSON.stringify(plan));
// The verified destination is local. Keep these reads and writes bound to it even if settings change mid-call.
const operateExact = (io: ProjectIO, request: Request): Promise<Result<unknown>> => io.local(request)();

const verifyNative = async (project: string, plan: Plan): Promise<Result<true>> => {
  const launcher = resolve(project, ".upf-tools/plugins/agile-backlog-toolkit/source/bin/agile-backlog-toolkit");
  if (!await safePath(project, launcher)) return invalid("The native backlog validator is unavailable or follows a symbolic link.");
  const env = selectEnvironment(process.env, ["PATH","HOME","SYSTEMROOT","WINDIR","TMP","TEMP","TMPDIR"]);
  const checked = await plan.items.reduce<Promise<Result<true>>>((pending,item) => pending.then(async (result) => {
    if (!result.ok) return result;
    const native = await command(launcher,["validate","--file",item.files.draft],project,30_000,
      { ...env, PYTHONDONTWRITEBYTECODE:"1" });
    return native.ok ? ok(true) : invalid(`Native draft validation failed for ${item.ref}. No tracker items were written.`);
  }),Promise.resolve(ok(true)));
  return checked;
};
const rawDescription = (actual:string,expected:string):boolean=>actual===expected;
/** Azure stores Markdown with some characters escaped. Allow only a corresponding
 * literal, not decoded markup or an entity that would change the approved draft. */
const azureDescription = (actual:string,expected:string):boolean => [...expected].reduce((offset,char)=>{
  if (offset < 0) return offset;
  if (actual.startsWith(char,offset)) return offset+char.length;
  const point=char.codePointAt(0);
  const escaped=char==="<"?"&lt;":char===">"?"&gt;":point!==undefined&&point>127?`&#${point};`:undefined;
  return escaped!==undefined&&actual.startsWith(escaped,offset)?offset+escaped.length:-1;
},0)===actual.length;
const identity = (item: unknown, plan: PlannedItem, parent: string, description=rawDescription): item is WorkItem => object(item) && text(item.id)
  && item.kind === plan.kind && item.parent === parent && item.title === plan.title && typeof item.description==="string"
  && description(item.description,plan.body);
const creationKey = (plan: Plan, node: Pick<PlannedItem,"ref">): string => sha256(JSON.stringify([plan.destination,plan.approval.session,node.ref]));
const keyedCreate = (plan: Plan, node: PlannedItem, parent: string): Extract<Request,{operation:"create_work_item"}> =>
  ({ operation:"create_work_item", kind:node.kind, title:node.title, description:node.body,
    ...(parent === "" ? {} : { parent }), requestKey:creationKey(plan,node) });
const finishItem = async (io: ProjectIO, node: PlannedItem, parent: string, plan: Plan, approvedNow: () => Promise<boolean>): Promise<Result<Bound>> => {
  if (!await approvedNow()) return conflict("The approved proposal changed before item creation.");
  const created = await operateExact(io, keyedCreate(plan, node, parent));
  if (!created.ok) return created;
  if (!identity(created.value,node,parent)) return conflict("The create response did not match the approved item or real parent.");
  const id = created.value.id;
  const actual = await operateExact(io,{ operation:"get_work_item", ref:id });
  if (!actual.ok) return actual;
  if (!identity(actual.value,node,parent) || actual.value.id !== id) return conflict("The published item could not be verified by its real ID.");
  if (!await approvedNow()) return conflict("The approved proposal changed before spec attachment. Reconcile the existing item.");
  const attached = await operateExact(io,{ operation:"publish_artifact", ref:id, artifact:node.artifact });
  if (!attached.ok) return attached;
  const checked = await operateExact(io,{ operation:"list_artifacts", ref:id });
  return flatMap(checked, (value) => object(value) && Array.isArray(value.items) && value.items.some((artifact: unknown) =>
    isArtifact(artifact) && artifact.kind === node.artifact.kind && artifact.revision === node.artifact.revision
    && artifact.title === node.artifact.title && artifact.content === node.artifact.content)
    ? ok({ref:node.ref,id,kind:node.kind,parent}) : conflict("The approved spec could not be read back from the new item."));
};

const partial = (failure:Result<unknown>,confirmed:readonly Bound[],failedRef:string,needsReconciliation:boolean):Result<never> =>
  failure.ok ? conflict("The publication stopped without a failure diagnostic.")
    : {ok:false,error:{...failure.error, details:{kind:"publication-incomplete",confirmed,failedRef,needsReconciliation}}};

const applyPlan = (io: ProjectIO, project: string, raw: unknown, plan: Plan, accepted: string, liveInput: () => Promise<boolean>): Promise<Result<readonly Bound[]>> =>
  plan.items.reduce<Promise<Result<readonly Bound[]>>>((pending,node) => pending.then(async (result) => {
    if (!result.ok) return result;
    const parent = node.parent === null ? "" : result.value.find((entry)=>entry.ref === node.parent)?.id;
    if (parent === undefined)
      return partial(conflict("The parent does not yet have a verified real provider ID."),result.value,node.ref,false);
    const approvedNow = async () => {
      const verified = await prepare(io,project,raw);
      return verified.ok && planDigest(verified.value) === accepted && await liveInput();
    };
    const next=await finishItem(io,node,parent,plan,approvedNow);
    return next.ok ? ok([...result.value,next.value]) : partial(next,result.value,node.ref,true);
  }),Promise.resolve(ok([])));

/** Dry run by default; effects use the existing scoped project adapter and durable create keys. */
export const draftPublication = async (project: string, raw: unknown, accepted?: string,
    beforeApply?: (digest: string, proof: PublicationProof, azureScope?: string) => Promise<boolean>, liveInput?: () => Promise<boolean>): Promise<Result<unknown>> => {
  const root = await realpath(project).catch(() => undefined);
  if (root === undefined) return invalid("The publication project is unavailable.");
  const io = nodeProjectIO(root);
  const prepared = await prepare(io,root,raw);
  if (!prepared.ok) return prepared;
  const plan = prepared.value;
  const approvalDigest = planDigest(plan);
  const prior = readSavedDiscovery(root, plan.approval.session, discoveryState)?.record.publication;
  if ((prior?.stories !== undefined || prior?.pending === true) && prior.revision === plan.revision && prior.approval === plan.approval.instance && prior.digest !== approvalDigest)
    return conflict("This design already has verified publication. Reconcile the existing items instead of publishing a changed batch.");
  if (accepted !== undefined && accepted !== approvalDigest) return invalid("Publication approval does not match this exact proposal and destination.");
  const native = await verifyNative(root,plan);
  if (!native.ok) return native;
  const verified = await prepare(io,root,raw);
  if (!verified.ok || planDigest(verified.value) !== approvalDigest) return conflict("The proposal changed during native verification.");
  if (accepted === undefined) return ok({kind:"publication-preview",approvalDigest,destination:plan.destination,revision:plan.revision,
    items:plan.items.map(({body,artifact,...node})=>({...node,draftRevision:digest(body),specRevision:artifact.revision}))});
  if (beforeApply === undefined || liveInput === undefined || !await beforeApply(accepted, publicationProof(plan), plan.destination.adapter === "azure_devops" ? plan.destination.scope : undefined))
    return conflict("The exact publication recovery reference could not be saved. No tracker writes were made.");
  if (plan.destination.adapter === "azure_devops") return ok({
    kind: "publication-native-handoff", approvalDigest, destination: plan.destination, items: plan.items.map(({body,artifact,...node}) =>
      ({...node, draftRevision: digest(body), specRevision: artifact.revision, attachmentName: "draft-spec.md", publicationRef: creationKey(plan,node)})),
    instruction: "Use the project’s existing Azure Boards connector and the approved draft files. Create only these items, parents first. Use the real parent ID for children. Write the exact draft as the Markdown description and attach the exact specification as draft-spec.md. Record each returned Azure ID immediately. Attach upf-publication.json with exactly the publicationRef from this item and its returned id (both strings). If an outcome is uncertain, locate the existing item before proceeding; never replay a create. Verify the resulting IDs with project publication-receipt.",
  });
  return flatMap(await applyPlan(io,root,raw,plan,accepted,liveInput),(items)=>ok({kind:"publication-read-back",approvalDigest,items}));
};

const publicationProof = (plan: Plan): PublicationProof => plan.items.map((node) => ({
  ref: node.ref, key: creationKey(plan, node), kind: node.kind, parent: node.parent, title: node.title,
  body: digest(node.body), spec: { title: node.artifact.title, revision: node.artifact.revision },
}));

const checkNativeItem = async (io: ProjectIO, tracker: TrackerSettings, node: PlannedItem, id: string, parent: string, publicationRef:string, recorded:boolean): Promise<Result<Bound>> => {
  const found = await io.remote(tracker, {operation:"get_work_item",ref:id})();
  if (!found.ok) return found;
  if (!identity(found.value,node,parent,azureDescription) || found.value.id !== id || (!recorded && found.value.state !== "backlog"))
    return conflict("Azure did not return the exact approved unpublished-to-Backlog item and verified parent.");
  const checked = await io.remote(tracker,{operation:"list_artifacts",ref:id})();
  const linked = (candidate:unknown):boolean => {
    if (!isArtifact(candidate) || candidate.kind!=="upf-publication") return false;
    const value=parseJson(candidate.content);
    return value.ok&&object(value.value)&&value.value.publicationRef===publicationRef&&value.value.id===id;
  };
  return flatMap(checked, (value) => object(value) && value.hasMore === false && Array.isArray(value.items)
    && value.items.filter(linked).length===1
    && value.items.filter((artifact: unknown) => isArtifact(artifact) && artifact.kind === "draft-spec"
      && artifact.revision === node.artifact.revision && artifact.content === node.artifact.content).length === 1
    ? ok({ref:node.ref,id,kind:node.kind,parent}) : conflict("Azure did not return the exact draft spec and approval-linked publication receipt."));
};

/** Verify IDs returned by the existing project connector; this command never creates a work item. */
export const verifyNativePublication = async (root: string, raw: unknown, receipt: unknown,
    io: ProjectIO = nodeProjectIO(root)): Promise<Result<unknown>> => {
  const prepared = await prepare(io,root,raw);
  if (!prepared.ok) return prepared;
  const plan = prepared.value;
  const approvalDigest = planDigest(plan);
  const saved = readSavedDiscovery(root, plan.approval.session, discoveryState)?.record.publication;
  if (plan.destination.adapter !== "azure_devops" || saved === undefined || saved.azureScope !== plan.destination.scope || saved.digest !== approvalDigest
    || !object(receipt) || !object(receipt.items) || receipt.approvalDigest !== approvalDigest)
    return conflict("The native receipt does not match the recorded Azure publication approval.");
  const ids = receipt.items;
  const recorded = saved.published !== undefined;
  if (recorded ? !isDeepStrictEqual(saved.published,ids) : saved.pending !== true)
    return conflict("This proposal is already bound to different Azure IDs or lacks an active approval.");
  if (Object.keys(ids).length !== plan.items.length || new Set(Object.values(ids)).size !== plan.items.length
    || plan.items.some(({ref}) => !validAzureItem(ids[ref])))
    return invalid("Supply exactly one distinct canonical Azure ID for each approved draft reference.");
  const settings = flatMap(await io.readSettings(),parseSettings);
  if (!settings.ok || settings.value.tracker.adapter !== "azure_devops" || azureScopeKey(settings.value.tracker) !== plan.destination.scope)
    return conflict("The configured Azure destination changed after approval.");
  const tracker = settings.value.tracker;
  const verified = await plan.items.reduce<Promise<Result<readonly Bound[]>>>((prior,node) => prior.then(async (result) => {
    if (!result.ok) return result;
    const id = ids[node.ref];
    const parent = node.parent === null ? "" : result.value.find((item) => item.ref === node.parent)?.id;
    if (!validAzureItem(id) || parent === undefined) return invalid("A verified Azure ID or parent is missing.");
    const next = await checkNativeItem(io,tracker,node,id,parent,creationKey(plan,node),recorded);
    return next.ok ? ok([...result.value,next.value]) : next;
  }),Promise.resolve(ok([])));
  if (!verified.ok) return verified;
  const confirmed = await prepare(io,root,raw);
  return confirmed.ok && planDigest(confirmed.value) === approvalDigest
    ? ok({kind:"publication-read-back",approvalDigest,items:verified.value})
    : conflict("The approved proposal or Azure destination changed while reading back the receipt.");
};

/** Reconcile an interrupted approved publication from the frozen metadata and existing tracker records. */
export const recoverDraftPublication = async (root: string, raw: unknown, expected: string,
    captured?: PublicationProof): Promise<Result<readonly Bound[]>> => {
  const io = nodeProjectIO(root);
  const settings = flatMap(await io.readSettings(), parseSettings);
  if (!settings.ok || settings.value.tracker.adapter !== "local") return conflict("Recover publication on the originally approved local tracker.");
  const proof = captured ?? await prepare(io, root, raw).then((prepared) =>
    prepared.ok && planDigest(prepared.value) === expected ? publicationProof(prepared.value) : undefined);
  if (proof === undefined) return conflict("The original publication proposal changed.");
  const found = await readLocalCreates(root, proof.map(({ key }) => key));
  if (!found.ok) return found;
  return proof.reduce<Result<readonly Bound[]>>((previous, node) => flatMap(previous, (confirmed) => {
    const parent = node.parent === null ? "" : confirmed.find((entry) => entry.ref === node.parent)?.id;
    const matches = found.value.filter((entry) => entry.creation?.key === node.key);
    const [item] = matches;
    if (matches.length !== 1 || item === undefined || parent === undefined || digest(item.description) !== node.body)
      return conflict("Publication has not been fully verified. Inspect existing items before retrying the same approved digest.");
    const request = { operation: "create_work_item" as const, kind: node.kind, title: node.title,
      description: item.description, parent, requestKey: node.key };
    const keyDigest = keyedCreationDigest(request);
    return keyDigest !== undefined && matchesLocalCreation(item, request, keyDigest)
      && item.artifacts.some((artifact) => artifact.kind === "draft-spec" && artifact.revision === node.spec.revision
        && artifact.title === node.spec.title && digest(artifact.content) === node.spec.revision)
      ? ok([...confirmed, { ref: node.ref, id: item.id, kind: node.kind, parent }])
      : conflict("Publication has not been fully verified. Inspect existing items before retrying the same approved digest.");
  }), ok([]));
};
