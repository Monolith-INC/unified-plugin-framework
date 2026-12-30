import { LOCK_FILE, parseLock } from "@agent-plugins/workflows";
import { FRAMEWORK_ROOT } from "./tooling-host.js";
import { NODE_PLUGIN_FACTS_IO } from "./plugin-reader.js";
import { inspectCodexWorkflowPublication } from "./codex-workflow-publication.js";
import { isDeepStrictEqual } from "node:util";
import { realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { sha256 } from "@agent-plugins/compiler";
import { trackerCapabilities, route, collect, fail, flatMap, isArtifact, keyedCreationDigest, matchesLookupCreation, nodeProjectIO, object, ok, parseJson, parseSettings, readLocalCreates, nativeBoardIdentity, nativeLocalBinding, text,
  type Artifact, type Kind, type ProjectIO, type PublicationDestination, type Request, type Result, type Settings, type WorkItem } from "@agent-plugins/project";
import { readSavedDiscovery, verifiedRequirements, type PublicationProof, type PublicationRef, publicationTrackerScope, publicationFeature, publicationConsent } from "./question-session.js";
import { discoveryState, draftTreeRequest } from "./question-command.js";
import { callNativeWorkflow } from "./native-workflow-client.js";
import { command, selectEnvironment } from "./tooling-process.js";
import { directory, readConfinedText, safePath, writeText } from "./tooling-files.js";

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
  readonly rawBody: string;
  readonly evidence: Readonly<Record<string, unknown>>;
};
type Plan = {
  readonly destination: PublicationDestination;
  readonly approval: { readonly session: string; readonly instance: string };
  readonly revision: string;
  readonly items: readonly PlannedItem[];
  readonly split?: { readonly material: string; readonly approvalInstance: string };
  readonly instruction?:string;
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
const readNode = async (project: string, artifacts: string, revision: string, node: DraftNode, source: unknown, review: unknown, legacy = false, capture = false, native = false): Promise<Result<PlannedItem>> => {
  if (!native && !legacy && (!object(review) || !text(review.rawBody) || !object(review.evidence) || !capture && (!object(review.evidence.validation)
    || !text(review.evidence.validation.checker) || !text(review.evidence.validation.version)
    || !text(review.evidence.validation.input) || typeof review.evidence.validation.output !== 'string')
    || node.kind === 'story' && (!text(review.evidence.sizing) || !text(review.evidence.coverage))))
    return invalid("Supply the full raw draft and distinct validation, sizing and coverage evidence for review.");
  const rawBody = object(review) && text(review.rawBody) ? review.rawBody : '';
  const evidence = object(review) && object(review.evidence) ? structuredClone(review.evidence) : {};
  const pair = paths(source);
  if (!pair.ok) return pair;
  const reads = collect(await Promise.all([readArtifact(project, artifacts, pair.value.draft), readArtifact(project, artifacts, pair.value.spec)]));
  return flatMap(reads, ([body, spec]) => body !== undefined && spec !== undefined && (native || verifyDraft(body, node) && (!capture || evidence.validation !== undefined || verifyDraft(rawBody, node)) && spec.includes(revision))
    ? ok({ ref: node.ref, parent: node.parent?.ref ?? null, kind: workKind(node.kind), title: node.title, body,
      artifact: { kind: "draft-spec", title: pair.value.spec, revision: digest(spec), content: spec }, files: pair.value, rawBody, evidence })
    : invalid("A draft title or specification’s Discovery revision differs from the checked proposal."));
};

const prepare = async (io: ProjectIO, project: string, raw: unknown, legacy = false, capture = false, native = false): Promise<Result<Plan>> => {
  const tree = draftTreeRequest(project, raw);
  if (tree.kind !== "draft-tree-checked" || tree.nodes === undefined || tree.approval === undefined || tree.revision === undefined || !object(raw) || !object(raw.files) || !native && !legacy && !object(raw.review))
    return invalid("A verified Discovery approval, checked draft tree and draft/spec files are required.");
  const rawSettings = await io.readSettings();
  const settings = flatMap(rawSettings, parseSettings);
  if (!settings.ok) return settings;
  const tracker = settings.value.tracker;
  const capability=trackerCapabilities(tracker.adapter);
  const baseDestination = capability.destination?.(tracker,project);
  const nativeBoard = tracker.adapter==="local" ? await nativeBoardIdentity(project) : ok(null);
  if(!nativeBoard.ok)return nativeBoard;
  const destination = baseDestination === undefined ? undefined : {...baseDestination,...(nativeBoard.value===null?{}:{nativeBoard:nativeBoard.value})};
  if (destination === undefined) return fail("unsupported-operation", "This tracker has no configured draft publication route.",
    "Retain the checked drafts and use the configured tracker; do not create a Local copy.");
  const artifacts = resolve(project, settings.value.artifactsPath);
  if (artifacts !== project && !contained(project, artifacts)) return invalid("The accepted artifacts folder must be inside the project.");
  const files = raw.files;
  const review = object(raw.review) ? raw.review : {};
  const { nodes,revision,approval } = tree;
  if (Object.keys(files).length !== nodes.length) return invalid("Each checked draft needs exactly one draft/spec file pair.");
  const items = collect(await Promise.all(nodes.map((node) => readNode(project, artifacts, revision, node, files[node.ref], review[node.ref], legacy, capture, native))));
  const references = new Set(nodes.map((node) => node.ref));
  if (!native && !legacy && Object.entries(review).some(([ref, entry]) => object(entry) && object(entry.evidence) && entry.evidence.dependencies !== undefined
    && (!Array.isArray(entry.evidence.dependencies) || new Set(entry.evidence.dependencies).size !== entry.evidence.dependencies.length
      || entry.evidence.dependencies.some((dependency: unknown) => typeof dependency !== 'string' || dependency === ref || !references.has(dependency as `draft:${string}`)))))
    return invalid('Story dependencies must name distinct existing draft references.');
  if (!native && !legacy && Object.keys(review).length !== nodes.length) return invalid("Each checked draft needs its own complete review evidence.");
  const split = raw.split;
  const decision = readSavedDiscovery(project, approval.session, discoveryState)?.record.state;
  const visit = decision?.phase === 'paused' ? decision.previous : decision;
  const splitValid = object(split) && text(split.material) && text(split.approvalInstance)
    && visit?.decisions?.some((entry) => entry.instance === split.approvalInstance && entry.question.kind === 'confirm'
      && entry.question.explanation === `Approve Story split:\n${split.material as string}` && entry.answer.consent === 'accepted');
  if (!native && !legacy && nodes.some((node) => node.kind === 'story' && node.parent !== null) && !splitValid) return invalid("Show and obtain approval for the complete Story split before Story publication.");
  return flatMap(items, (items) => new Set(items.flatMap(({files}) => [resolve(project,files.draft),resolve(project,files.spec)])).size === items.length * 2
    ? ok({ destination, approval, revision, items, ...(splitValid && object(split) ? { split: { material: split.material as string, approvalInstance: split.approvalInstance as string } } : {}), ...(capability.publicationInstruction===undefined?{}:{instruction:capability.publicationInstruction}) })
    : invalid("A draft or spec file was reused across multiple proposal items."));
};
const planDigest = ({instruction:_instruction,...plan}: Plan): string => digest(JSON.stringify(plan));
const legacyPlanDigest = ({ instruction: _instruction, split: _split, items, ...plan }: Plan): string =>
  digest(JSON.stringify({ ...plan, items: items.map(({ rawBody: _raw, evidence: _evidence, ...item }) => item) }));
const priorPlan = (plan: Plan, prior: PublicationRef | undefined, replay = false): Result<readonly Bound[]> => {
  const ids = prior?.published ?? {};
  const proofs = prior?.proof?.filter((row) => ids[row.ref] !== undefined) ?? [];
  const prefix = publicationProof(plan).slice(0, proofs.length);
  const added = plan.items.slice(proofs.length);
  // The native parent policy permits an approved Feature under an Epic. Preserve
  // precisely that already verified prefix, just as for a root Feature.
  const first = plan.items[0];
  const feature = publicationFeature(plan.items);
  const parsedSplit = plan.split === undefined ? undefined : parseJson(plan.split.material);
  const splitBody = parsedSplit?.ok && object(parsedSplit.value) ? parsedSplit.value : undefined;
  const stories = Array.isArray(splitBody?.stories) ? splitBody.stories : [];
  const singleton = plan.items.length === 1 && first?.parent === null && (first.kind === 'epic' || first.kind === 'user_story');
  const generic = (singleton || plan.items.length === 2 && first?.kind === 'epic' && feature !== undefined)
    && (proofs.length === 0 || replay && added.length === 0);
  const safe = (generic || feature !== undefined && (replay && added.length === 0 || added.length === 1
    && (proofs.length === 0 ? first?.kind === 'feature' && added[0]?.ref === feature.ref : added[0]?.kind === 'user_story' && added[0].parent === feature.ref))
    && (replay || proofs.length === 0 || splitBody !== undefined && splitBody.featureId === ids[feature.ref]
      && stories.length > 0 && stories.every((story: unknown) => object(story) && text(story.ref) && text(story.title))
      && new Set(stories.map((story: unknown) => object(story) ? story.ref : null)).size === stories.length
      && proofs.filter((row) => row.kind === 'user_story').every((row) => stories.some((story: unknown) => object(story) && story.ref === row.ref && story.title === row.title))
      && stories.some((story: unknown) => object(story) && story.ref === added[0]?.ref && story.title === added[0]?.title)))
    && Object.keys(ids).length === proofs.length && proofs.every((row) => text(row.review)) && isDeepStrictEqual(prefix, proofs)
    && (prior === undefined || publicationTrackerScope(prior) === plan.destination.scope);
  return !safe ? conflict('The proposal must retain the verified Feature and Stories unchanged and add exactly one approved item.')
    : ok(proofs.map((row) => ({ ref: row.ref, id: ids[row.ref] as string, kind: row.kind,
      parent: row.parent === null ? '' : ids[row.parent] as string })));
};
const verifyPrior = async (io: ProjectIO, plan: Plan, prior: readonly Bound[]): Promise<Result<true>> => {
  const checks = await Promise.all(prior.map(async (bound) => {
    const node = plan.items.find((item) => item.ref === bound.ref);
    if (node === undefined) return false;
    const actual = await operateExact(io, { operation: 'get_work_item', ref: bound.id });
    const artifacts = await operateExact(io, { operation: 'list_artifacts', ref: bound.id });
    return actual.ok && identity(actual.value, node, bound.parent) && artifacts.ok && object(artifacts.value)
      && Array.isArray(artifacts.value.items) && artifacts.value.items.some((item: unknown) => isArtifact(item)
        && item.kind === node.artifact.kind && item.title === node.artifact.title && item.revision === node.artifact.revision && item.content === node.artifact.content);
  }));
  return checks.every(Boolean) ? ok(true) : conflict('A previously published item or its specification no longer matches the verified receipt.');
};
const pendingCreates = async (project: string, plan: Plan, prior: PublicationRef | undefined, bound: readonly Bound[]): Promise<Result<Readonly<Record<string, string>>>> => {
  if (prior?.pending !== true) return ok({});
  if (prior.digest !== planDigest(plan) || prior.approval !== plan.approval.instance || prior.revision !== plan.revision
    || !isDeepStrictEqual(prior.proof, publicationProof(plan))) return conflict('The pending publication no longer matches its saved approval and proof.');
  const nodes = plan.items.slice(bound.length);
  const found = await readLocalCreates(project, nodes.map((node) => creationKey(plan, node)));
  if (!found.ok) return found;
  return nodes.reduce<Result<Readonly<Record<string, string>>>>((previous, node) => flatMap(previous, (ids) => {
    const matches = found.value.filter((item) => item.creation?.key === creationKey(plan, node));
    if (matches.length === 0) return ok(ids);
    const parent = node.parent === null ? '' : bound.find((entry) => entry.ref === node.parent)?.id ?? ids[node.parent];
    const [item] = matches;
    if (matches.length !== 1 || item === undefined || parent === undefined) return conflict('The pending create or parent cannot be reconciled.');
    const request = keyedCreate(plan, node, parent);
    const keyDigest = keyedCreationDigest(request);
    return keyDigest !== undefined && matchesLookupCreation(item, request, keyDigest) && identity(item, node, parent)
      ? ok({ ...ids, [node.ref]: item.id }) : conflict('The pending create key does not match the approved item. Reconcile the existing record.');
  }), ok({}));
};
const duplicateSearch = async (io: ProjectIO, settings: Settings, node: PlannedItem, prior: readonly Bound[], pendingId?: string): Promise<Result<true>> => {
  const walk = async (cursor?: string, seen: readonly string[] = []): Promise<Result<true>> => {
    const result = await route(io, settings, { operation: 'search_work_items', query: node.title, ...(cursor === undefined ? {} : { cursor }) })();
    if (!result.ok) return result;
    if (!object(result.value) || !Array.isArray(result.value.items) || typeof result.value.hasMore !== 'boolean'
      || result.value.items.some((item: unknown) => !object(item) || !text(item.id) || !text(item.title))) return conflict('Duplicate search returned an incomplete page.');
    if (result.value.items.some((item: unknown) => object(item) && typeof item.title === 'string' && item.title.trim().toLowerCase() === node.title.trim().toLowerCase()
      && item.id !== pendingId && !prior.some((entry) => entry.id === item.id))) return conflict('A possible duplicate exists. Resolve it before publishing.');
    if (!result.value.hasMore) return ok(true);
    const next = result.value.cursor;
    if (!text(next) || seen.includes(next)) return conflict('Duplicate search did not complete or repeated a cursor.');
    return walk(next, [...seen, next]);
  };
  return walk();
};
// The verified destination is local. Keep these reads and writes bound to it even if settings change mid-call.
const operateExact = (io: ProjectIO, request: Request): Promise<Result<unknown>> => io.local(request)();

type NativeValidator = { readonly launcher: string; readonly version: string };
const nativeValidator = async (project: string): Promise<Result<NativeValidator>> => {
  const base = resolve(project, ".upf-tools/plugins/agile-backlog-toolkit");
  const launcher = resolve(base, "source/bin/agile-backlog-toolkit");
  const lockRaw = NODE_PLUGIN_FACTS_IO.readJson(resolve(FRAMEWORK_ROOT, LOCK_FILE));
  const lock = lockRaw.kind === 'value' ? parseLock(lockRaw.value) : undefined;
  const version = lock?.ok ? lock.lock.plugins.find((pin) => pin.plugin === 'agile-backlog-toolkit')?.version : undefined;
  const markerText = await readConfinedText(project, resolve(base, 'upf-source.json'), 'python3');
  const manifestText = await readConfinedText(project, resolve(base, 'source/.plugin/plugin.json'), 'python3');
  const marker = markerText.ok && markerText.value !== null ? parseJson(markerText.value) : undefined;
  const manifest = manifestText.ok && manifestText.value !== null ? parseJson(manifestText.value) : undefined;
  switch (true) {
    case !text(version) || !marker?.ok || !object(marker.value) || marker.value.version !== version
      || !manifest?.ok || !object(manifest.value) || manifest.value.name !== 'agile-backlog-toolkit' || manifest.value.version !== version:
      return invalid('The staged Agile Backlog Toolkit and review evidence must match the framework pin.');
    case !await safePath(project, launcher):
      return invalid("The native backlog validator is unavailable or follows a symbolic link.");
    default: return ok({ launcher, version });
  }
};
const nativeValidation = async (project: string, validator: NativeValidator, item: PlannedItem) => {
  const env = selectEnvironment(process.env, ["PATH","HOME","SYSTEMROOT","WINDIR","TMP","TEMP","TMPDIR"]);
  const native = await command(validator.launcher, ["validate", "--file", item.files.draft], project, 30_000,
    { ...env, PYTHONDONTWRITEBYTECODE: "1" });
  return native.ok ? ok({ checker: 'agile-backlog-toolkit', version: validator.version, input: digest(item.body), output: native.value })
    : invalid(`Native draft validation failed for ${item.ref}. ${native.error.message} Follow the pinned validator and correct only the reported issue. No tracker items were written.`);
};
const verifyNative = async (project: string, plan: Plan): Promise<Result<true>> => {
  const validator = await nativeValidator(project);
  if (!validator.ok) return validator;
  return plan.items.reduce<Promise<Result<true>>>((pending, item) => pending.then(async (result) => {
    if (!result.ok) return result;
    const current = await nativeValidation(project, validator.value, item);
    const evidence = item.evidence.validation;
    return current.ok && object(evidence) && evidence.checker === current.value.checker && evidence.version === current.value.version
      && evidence.input === current.value.input && evidence.output === current.value.output
      ? ok(true) : invalid(`Native draft validation or its exact recorded input/output failed for ${item.ref}. No tracker items were written.`);
  }), Promise.resolve(ok(true)));
};

/** The raw draft is an exact, separate snapshot. Semantic coverage and sizing remain native Agile evidence. */
const captureRaw = async (project: string, review: unknown): Promise<Result<unknown>> => {
  if (!object(review) || !object(review.evidence)) return invalid("Provide each native raw snapshot and its review evidence.");
  if (text(review.rawBody) && object(review.evidence.validation)) return ok(review);
  if (!artifactPath(review.rawDraft) || review.evidence.validation !== undefined)
    return invalid("Provide rawDraft as a preserved Markdown snapshot under .upf-tools/staging; omit validator fields.");
  const raw = await readArtifact(project, resolve(project, ".upf-tools/staging"), review.rawDraft);
  return flatMap(raw, rawBody => ok({ rawBody, evidence: review.evidence }));
};
const nativePublicationBinding = async (project:string) => {
  const settings=flatMap(await nodeProjectIO(project).readSettings(),parseSettings);
  return !settings.ok?settings:settings.value.tracker.adapter==="local"?nativeLocalBinding(project):ok(null);
};
const captureReviews = async (project: string, raw: unknown): Promise<Result<Readonly<Record<string, unknown>>>> => {
  if (!object(raw) || !object(raw.review)) return invalid("Provide review entries for the checked native drafts.");
  const reviews = collect(await Promise.all(Object.entries(raw.review).map(async ([ref, review]) =>
    flatMap(await captureRaw(project, review), value => ok([ref, value] as const)))));
  return flatMap(reviews, entries => ok({ ...raw, review: Object.fromEntries(entries) }));
};
const captureNative = async (project: string, plan: Plan): Promise<Result<Readonly<Record<string, unknown>>>> => {
  const validator = await nativeValidator(project);
  if (!validator.ok) return validator;
  const reviews = collect(await Promise.all(plan.items.map(async item => {
    const validation = item.evidence.validation === undefined
      ? await nativeValidation(project, validator.value, item) : ok(item.evidence.validation);
    return flatMap(validation, value => ok([item.ref, { rawBody: item.rawBody, evidence: { ...item.evidence, validation: value } }] as const));
  })));
  return flatMap(reviews, entries => ok(Object.fromEntries(entries)));
};
const saveCapturedProposal = async (project: string, input: Readonly<Record<string, unknown>>): Promise<Result<{ readonly file: string; readonly input: unknown }>> => {
  const bytes = JSON.stringify(input, null, 2) + "\n";
  const file = `.upf-tools/staging/publication-${sha256(bytes)}.json`;
  const target = resolve(project, file);
  const parent = await directory(project, resolve(project, ".upf-tools/staging"));
  if (!parent.ok) return parent;
  const existing = await readConfinedText(project, target, "python3");
  if (!existing.ok) return existing;
  const saved = existing.value === bytes ? ok(target) : await writeText(project, target, bytes, null);
  return flatMap(saved, () => ok({ file, input }));
};

/** Construct the existing publication contract from native results, without granting tracker authority. */
export const capturePublicationEvidence = async (project: string, raw: unknown): Promise<Result<{ readonly file: string; readonly input: unknown }>> => {
  const binding = await nativePublicationBinding(project);
  if (!binding.ok) return binding;
  // The native owner needs only the final artifacts. Historical raw snapshots
  // and native review evidence remain untouched, not publication prerequisites.
  if (binding.value !== null) return object(raw) ? saveCapturedProposal(project,raw) : invalid("Supply the existing native draft proposal.");
  const captured = await captureReviews(project, raw);
  if (!captured.ok) return captured;
  const plan = await prepare(nodeProjectIO(project), project, captured.value, false, true);
  if (!plan.ok) return plan;
  const review = await captureNative(project, plan.value);
  return review.ok ? saveCapturedProposal(project, { ...captured.value, review: review.value }) : review;
};

/** The actual reviewed files and exact revisions are authoritative; do not echo raw documents or stdout into every turn. */
export const compactPublicationPreview = (preview: Readonly<Record<string, unknown>>) => ({
  ...preview,
  items: Array.isArray(preview.items) ? preview.items.map(item => {
    if (!object(item)) return item;
    const { rawBody: _raw, refinedBody: _refined, spec: _spec, evidence, ...summary } = item;
    return { ...summary, ...(object(evidence) ? { evidence: { sizing: evidence.sizing, coverage: evidence.coverage,
      dependencies: evidence.dependencies, validation: object(evidence.validation) ? {
        checker: evidence.validation.checker, version: evidence.validation.version, input: evidence.validation.input, status: 'verified',
      } : undefined } } : {}) };
  }) : preview.items,
});

const rawDescription = (actual:string,expected:string):boolean=>actual===expected;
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
  const existing = await operateExact(io,{ operation:"list_artifacts", ref:id });
  if (!existing.ok) return existing;
  if (!object(existing.value) || !Array.isArray(existing.value.items)) return conflict('The existing specifications could not be read.');
  const specs = existing.value.items.filter((artifact: unknown) => isArtifact(artifact) && artifact.kind === node.artifact.kind && artifact.title === node.artifact.title);
  if (specs.some((artifact: Artifact) => artifact.revision !== node.artifact.revision || artifact.content !== node.artifact.content))
    return conflict('The existing specification differs from the approved specification.');
  if (specs.length > 0) return ok({ref:node.ref,id,kind:node.kind,parent});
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

const applyPlan = (io: ProjectIO, project: string, raw: unknown, plan: Plan, accepted: string, liveInput: () => Promise<boolean>, prior: readonly Bound[], pendingIds: Readonly<Record<string, string>>): Promise<Result<readonly Bound[]>> =>
  plan.items.slice(prior.length).reduce<Promise<Result<readonly Bound[]>>>((pending,node) => pending.then(async (result) => {
    if (!result.ok) return result;
    const parent = node.parent === null ? "" : result.value.find((entry)=>entry.ref === node.parent)?.id;
    if (parent === undefined)
      return partial(conflict("The parent does not yet have a verified real provider ID."),result.value,node.ref,false);
    const approvedNow = async () => {
      const verified = await prepare(io,project,raw);
      return verified.ok && planDigest(verified.value) === accepted && await liveInput();
    };
    const currentSettings = flatMap(await io.readSettings(), parseSettings);
    if (!currentSettings.ok) return partial(currentSettings,result.value,node.ref,false);
    const searched = await duplicateSearch(io,currentSettings.value,node,prior,pendingIds[node.ref]);
    if (!searched.ok) return partial(searched,result.value,node.ref,false);
    const next=await finishItem(io,node,parent,plan,approvedNow);
    return next.ok ? ok([...result.value,next.value]) : partial(next,result.value,node.ref,true);
  }),Promise.resolve(ok(prior)));

// Transport BMad's exact approved-source reference and Agile's scoped
// requirements output to the native publisher; no UPF requirements authoring.
async function nativeRequirements(root:string, plan:Plan, raw:unknown):Promise<Result<Readonly<Record<string,Artifact>>>> {
  const stories=plan.items.filter(node=>node.kind==='user_story');
  if(stories.length===0)return ok({});
  const record=readSavedDiscovery(root,plan.approval.session,discoveryState)?.record;
  const source=record===undefined?undefined:verifiedRequirements(root,record);
  if(source===undefined)return invalid("Complete and record the native BMad requirements for the same approved design before publishing Stories.");
  const files=object(raw)&&object(raw.files)?raw.files:{};
  const values=collect(await Promise.all(stories.map(async node=>{
    const file=files[node.ref];
    const scoped=object(file)?file.requirements:undefined;
    const standalone=stories.length===1&&node.parent===null;
    if(standalone&&scoped!==undefined&&scoped!==source.path)
      return invalid("A standalone Story must use the complete approved BMad requirements source, not a substitute.");
    const path=standalone?source.path:scoped;
    if(!artifactPath(path))return invalid("Supply Agile's exact scoped requirements path for each Story, preserving the BMad requirement IDs.");
    const content=await readArtifact(root,root,path);
    return flatMap(content,body=>path===source.path&&digest(body)!==source.revision
      ? invalid("The approved requirements source changed. Reconcile it before publishing.")
      : ok([node.ref,{kind:"requirements",title:path,content:body,revision:digest(body)}] as const));
  })));
  return flatMap(values,entries=>ok(Object.fromEntries(entries)));
}

/** A native CWP board has exactly one publication writer. UPF binds the
 * approved workflow input and stores the returned receipt; the native gateway
 * owns preview, duplicate detection, keyed creation, artifacts and read-back. */
const nativePublication = async (root:string, raw:unknown, accepted:string|undefined,
    beforeApply: ((digest:string,proof:PublicationProof,scope?:string)=>Promise<boolean>)|undefined,
    liveInput: (()=>Promise<boolean>)|undefined):Promise<Result<unknown>>=>{
  const prepared=await prepare(nodeProjectIO(root),root,raw,false,false,true);
  if (!prepared.ok) return prepared;
  const plan=prepared.value;
  const requirements=await nativeRequirements(root,plan,raw);
  if(!requirements.ok)return requirements;
  const items=plan.items.map(node=>({ref:node.ref,requestKey:creationKey(plan,node),kind:node.kind,
    title:node.title,description:node.body,parent:node.parent,artifact:node.artifact,
    ...(requirements.value[node.ref]===undefined?{}:{additionalArtifacts:[requirements.value[node.ref]]})}));
  const preview=await callNativeWorkflow(root,"tracker_preview_work_item_publication",{items});
  if (!preview.ok) return preview;
  const value=preview.value;
  if (!object(value)||value.kind!=="publication-preview"||!text(value.approvalDigest)) return conflict("Native CWP did not return a publication preview.");
  const approvalDigest=value.approvalDigest;
  if (accepted===undefined) return ok({kind:"publication-preview",approvalDigest,destination:plan.destination,revision:plan.revision,
    items:plan.items.map(({body,artifact,...node})=>({...node,refinedBody:body,spec:artifact.content,draftRevision:digest(body),specRevision:artifact.revision,...(requirements.value[node.ref]===undefined?{}:{requirements:{title:requirements.value[node.ref]?.title,revision:requirements.value[node.ref]?.revision}})}))});
  if(accepted!==approvalDigest)return conflict("Native CWP preview changed. Review the exact current batch.");
  const state=readSavedDiscovery(root,plan.approval.session,discoveryState)?.record.state;
  if(publicationConsent(state,approvalDigest)===undefined)return conflict("Show the exact native publication preview and record its separate approval.");
  if(beforeApply===undefined||liveInput===undefined||!await liveInput()||!await beforeApply(approvalDigest,publicationProof(plan),plan.destination.scope))
    return conflict("The exact publication recovery reference could not be saved. No tracker writes were made.");
  const currentRequirements=await nativeRequirements(root,plan,raw);
  if(!currentRequirements.ok||!isDeepStrictEqual(currentRequirements.value,requirements.value))
    return conflict("The exact requirements artifact changed after preview. Reconcile the approved source before publication.");
  const result=await callNativeWorkflow(root,"tracker_commit_work_item_publication",{items,approvalDigest});
  if(!result.ok)return result;
  const receipt=result.value;
  return object(receipt)&&receipt.kind==="publication-read-back"&&receipt.approvalDigest===approvalDigest&&Array.isArray(receipt.items)
    && receipt.items.length===items.length && receipt.items.every((entry:unknown,index:number)=>object(entry)&&entry.ref===items[index]?.ref&&text(entry.id))
    ? result:conflict("Native CWP did not confirm every published work-item reference. Reconcile the same batch.");
};

/** Dry run by default; effects use the existing scoped project adapter and durable create keys. */
export const draftPublication = async (project: string, raw: unknown, accepted?: string,
    beforeApply?: (digest: string, proof: PublicationProof, trackerScope?: string) => Promise<boolean>, liveInput?: () => Promise<boolean>): Promise<Result<unknown>> => {
  const root = await realpath(project).catch(() => undefined);
  if (root === undefined) return invalid("The publication project is unavailable.");
  const binding=await nativePublicationBinding(root);
  if(!binding.ok)return binding;
  if(binding.value!==null)return nativePublication(root,raw,accepted,beforeApply,liveInput);
  const io = nodeProjectIO(root);
  const prepared = await prepare(io,root,raw);
  if (!prepared.ok) return prepared;
  const plan = prepared.value;
  const approvalDigest = planDigest(plan);
  const prior = readSavedDiscovery(root, plan.approval.session, discoveryState)?.record.publication;
  const replay = prior?.pending !== true && prior?.stories !== undefined && prior.digest === approvalDigest;
  const previous = priorPlan(plan, prior, replay);
  if (!previous.ok) return previous;
  if (prior?.pending === true && prior.digest !== approvalDigest) return conflict('Reconcile the pending publication before preparing another item.');
  const settings = flatMap(await io.readSettings(), parseSettings);
  if (!settings.ok) return settings;
  if (plan.destination.scope !== undefined) return fail('unsupported-operation', 'The configured destination has no qualified duplicate search for publication.', 'Use a supported scoped search before publication.');
  const priorVerified = await verifyPrior(io, plan, previous.value);
  if (!priorVerified.ok) return priorVerified;
  if (replay) return accepted === approvalDigest ? ok({ kind: 'publication-read-back', approvalDigest, items: previous.value })
    : conflict('This exact proposal was already published. Resume its verified receipt.');
  const pending = await pendingCreates(root, plan, prior, previous.value);
  if (!pending.ok) return pending;
  const searched = await plan.items.slice(previous.value.length).reduce<Promise<Result<true>>>((ongoing, node) =>
    ongoing.then((result) => result.ok ? duplicateSearch(io, settings.value, node, previous.value, pending.value[node.ref]) : result), Promise.resolve(ok(true)));
  if (!searched.ok) return searched;
  if (accepted !== undefined && accepted !== approvalDigest) return invalid("Publication approval does not match this exact proposal and destination.");
  const native = await verifyNative(root,plan);
  if (!native.ok) return native;
  const verified = await prepare(io,root,raw);
  if (!verified.ok || planDigest(verified.value) !== approvalDigest) return conflict("The proposal changed during native verification.");
  if (accepted === undefined) return ok({kind:"publication-preview",approvalDigest,destination:plan.destination,revision:plan.revision,
    items:plan.items.map(({body,artifact,...node})=>({...node,refinedBody:body,spec:artifact.content,draftRevision:digest(body),specRevision:artifact.revision})), ...(plan.split === undefined ? {} : { split: plan.split }), codexWorkflowQualification: await inspectCodexWorkflowPublication(root, plan.destination.adapter)});
  const session = readSavedDiscovery(root, plan.approval.session, discoveryState)?.record.state;
  const consent = publicationConsent(session, approvalDigest);
  const authority = object(raw) && consent !== undefined && (raw.publicationApprovalInstance === undefined
    ? prior?.digest === approvalDigest : raw.publicationApprovalInstance === consent);
  if (!authority) return conflict('Show the exact publication preview and record its separate matched approval before writing.');
  if (beforeApply === undefined || liveInput === undefined || !await beforeApply(accepted, publicationProof(plan), plan.destination.scope))
    return conflict("The exact publication recovery reference could not be saved. No tracker writes were made.");
  return flatMap(await applyPlan(io,root,raw,plan,accepted,liveInput,previous.value,pending.value),(items)=>ok({kind:"publication-read-back",approvalDigest,items}));
};

const publicationProof = (plan: Plan): PublicationProof => plan.items.map((node) => ({
  ref: node.ref, key: creationKey(plan, node), kind: node.kind, parent: node.parent, title: node.title,
  body: digest(node.body), spec: { title: node.artifact.title, revision: node.artifact.revision },
  review: digest(JSON.stringify({ rawBody: node.rawBody, evidence: node.evidence })),
  ...(Array.isArray(node.evidence.dependencies) ? { dependencies: node.evidence.dependencies as readonly string[] } : {}),
}));

/** Reconstruct evidence only when the original proposal still has the recorded digest. */
export const restorePublicationProof = async (root: string, raw: unknown, expected: string): Promise<PublicationProof | undefined> => {
  const io = nodeProjectIO(root);
  const modern = await prepare(io, root, raw);
  if (modern.ok && planDigest(modern.value) === expected) return publicationProof(modern.value);
  const legacy = await prepare(io, root, raw, true);
  return legacy.ok && legacyPlanDigest(legacy.value) === expected ? publicationProof(legacy.value) : undefined;
};

const checkNativeItem = async (io:ProjectIO,settings:Settings,node:PlannedItem,id:string,parent:string,publicationRef:string,recorded:boolean):Promise<Result<Bound>>=>{
  const verify=trackerCapabilities(settings.tracker.adapter).publicationReceipt;
  if (verify===undefined) return conflict("The configured adapter cannot verify a publication receipt.");
  const found=await route(io,settings,{operation:"get_work_item",ref:id})();
  if (!found.ok) return found;
  const checked=await route(io,settings,{operation:"list_artifacts",ref:id})();
  if (!checked.ok) return checked;
  return flatMap(verify(found.value,checked.value,{id,kind:node.kind,title:node.title,body:node.body,artifact:node.artifact,parent,publicationRef,recorded}),
    ()=>ok({ref:node.ref,id,kind:node.kind,parent}));
};

/** Verify IDs returned by the existing project connector; this command never creates a work item. */
export const verifyNativePublication = async (root: string, raw: unknown, receipt: unknown,
    io: ProjectIO = nodeProjectIO(root)): Promise<Result<unknown>> => {
  const modern = await prepare(io,root,raw);
  const expected = object(receipt) && text(receipt.approvalDigest) ? receipt.approvalDigest : undefined;
  const legacy = !modern.ok || planDigest(modern.value) !== expected;
  const prepared = legacy ? await prepare(io,root,raw,true) : modern;
  if (!prepared.ok) return prepared;
  const plan = prepared.value;
  const approvalDigest = legacy ? legacyPlanDigest(plan) : planDigest(plan);
  const saved = readSavedDiscovery(root, plan.approval.session, discoveryState)?.record.publication;
  if (plan.destination.scope === undefined || saved === undefined || publicationTrackerScope(saved) !== plan.destination.scope || saved.digest !== approvalDigest
    || !object(receipt) || !object(receipt.items) || receipt.approvalDigest !== approvalDigest)
    return conflict("The native receipt does not match the recorded publication approval.");
  const ids = receipt.items;
  const recorded = saved.published !== undefined;
  if (recorded ? !isDeepStrictEqual(saved.published,ids) : saved.pending !== true)
    return conflict("This proposal is already bound to different tracker IDs or lacks an active approval.");
  const settings=flatMap(await io.readSettings(),parseSettings);
  if (!settings.ok) return settings;
  const capability=trackerCapabilities(settings.value.tracker.adapter);
  const validId=capability.publicationId;
  if (capability.destination?.(settings.value.tracker,root)?.scope!==plan.destination.scope || validId===undefined)
    return conflict("The configured publication destination changed after approval.");
  if (Object.keys(ids).length !== plan.items.length || new Set(Object.values(ids)).size !== plan.items.length
    || plan.items.some(({ref})=>!validId(ids[ref])))
    return invalid("Supply exactly one distinct canonical tracker ID for each approved draft reference.");
  const verified = await plan.items.reduce<Promise<Result<readonly Bound[]>>>((prior,node) => prior.then(async (result) => {
    if (!result.ok) return result;
    const id = ids[node.ref];
    const parent = node.parent === null ? "" : result.value.find((item) => item.ref === node.parent)?.id;
    if (!validId(id) || parent === undefined) return invalid("A verified tracker ID or parent is missing.");
    const next = await checkNativeItem(io,settings.value,node,id,parent,creationKey(plan,node),recorded);
    return next.ok ? ok([...result.value,next.value]) : next;
  }),Promise.resolve(ok([])));
  if (!verified.ok) return verified;
  const confirmed = await prepare(io,root,raw,legacy);
  return confirmed.ok && (legacy ? legacyPlanDigest(confirmed.value) : planDigest(confirmed.value)) === approvalDigest
    ? ok({kind:"publication-read-back",approvalDigest,items:verified.value})
    : conflict("The approved proposal or tracker destination changed while reading back the receipt.");
};

/** Reconcile an interrupted approved publication from the frozen metadata and existing tracker records. */
export const recoverDraftPublication = async (root: string, raw: unknown, expected: string,
    captured?: PublicationProof): Promise<Result<readonly Bound[]>> => {
  const io = nodeProjectIO(root);
  const settings = flatMap(await io.readSettings(), parseSettings);
  if (!settings.ok || trackerCapabilities(settings.value.tracker.adapter).directPublication !== true) return conflict("Recover publication on the originally approved local tracker.");
  const proof = captured ?? await prepare(io, root, raw).then(async (prepared) => {
    if (prepared.ok && planDigest(prepared.value) === expected) return publicationProof(prepared.value);
    const legacy = await prepare(io, root, raw, true);
    return legacy.ok && legacyPlanDigest(legacy.value) === expected ? publicationProof(legacy.value) : undefined;
  });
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
    return keyDigest !== undefined && matchesLookupCreation(item, request, keyDigest)
      && item.artifacts.some((artifact) => artifact.kind === "draft-spec" && artifact.revision === node.spec.revision
        && artifact.title === node.spec.title && digest(artifact.content) === node.spec.revision)
      ? ok([...confirmed, { ref: node.ref, id: item.id, kind: node.kind, parent }])
      : conflict("Publication has not been fully verified. Inspect existing items before retrying the same approved digest.");
  }), ok([]));
};
