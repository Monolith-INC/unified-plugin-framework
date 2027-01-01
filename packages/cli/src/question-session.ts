import { ok, collect, type Result, matchesDiscoveryTracker, type TrackerSettings } from "@agent-plugins/project";
import { randomUUID } from "node:crypto";
import { linkSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { sha256 } from "@agent-plugins/compiler";
import { AGILE_STAGE_HANDOFF, agileSkillPath, nativeAgileSkills, DESIGN_DRAFT_HANDOFF, nextDiscovery, resolveDraftTree, type DiscoveryState, type PendingChoice, type PublicationChoice, type ConfirmQuestion } from "@agent-plugins/workflows";

import { isDiscoveryEntry, type DiscoveryEntry } from "./discovery-entry-state.js";
import { deliveryFailure, isDeliveryCheckpoint, type DeliveryCheckpoint } from "./delivery-state.js";

type Recovery = { readonly kind: "recovery"; readonly state: DiscoveryState | undefined; readonly instruction: string };
export type PublicationProof = readonly {
  readonly ref: string; readonly key: string; readonly kind: 'epic' | 'feature' | 'user_story' | 'task' | 'bug';
  readonly parent: string | null; readonly title: string; readonly body: string;
  readonly review?: string;
  readonly dependencies?: readonly string[];
  readonly spec: { readonly title: string; readonly revision: string };
}[];
/** One approved Feature, optionally under an Epic, followed only by its own Stories. */
export const publicationFeature = <T extends { readonly kind: string; readonly parent: string | null; readonly ref: string }>(items: readonly T[]): T | undefined => {
  const first = items[0];
  const offset = first?.kind === 'epic' ? 1 : 0;
  const feature = items[offset];
  return feature?.kind === 'feature' && (offset === 0 ? feature.parent === null : first?.parent === null && feature.parent === first.ref)
    && items.slice(offset + 1).every(item => item.kind === 'user_story' && item.parent === feature.ref) ? feature : undefined;
};

/** Native Agile progress, separate from completed Discovery. The same record owns the
 * plan revision, choice and verified task receipt; selection alone cannot authorize tracker writes. */
export type RefinementReceipt = {
  readonly story: string; readonly planPath: string; readonly planRevision: string;
  readonly choice: PendingChoice; readonly selected?: readonly string[];
  readonly drafts?: Readonly<Record<string, { readonly path: string; readonly revision: string }>>;
  readonly publication?: { readonly digest: string; readonly choice: PendingChoice; readonly consent?: 'accepted' | 'declined' };
  readonly tasks?: Readonly<Record<string, string>>;
};
export type PublicationRef = {
  readonly session: string; readonly revision: string; readonly approval: string;
  readonly proposal: string; readonly digest: string; readonly stories?: readonly string[]; readonly selectedStory?: string; readonly pending?: true; readonly trackerScope?: string; readonly azureScope?: string; readonly proof?: PublicationProof;
  readonly published?: Readonly<Record<string, string>>;
  readonly scope?: readonly { readonly id: string; readonly kind: 'feature' | 'epic' }[];
  readonly planning?: { readonly identity: string; readonly choice: PendingChoice; readonly selected?: readonly string[]; readonly refinement?: RefinementReceipt };
};
type DraftTreeRef = { readonly proposal: string; readonly digest: string; readonly revision: string; readonly approval: string };
export type RequirementsRef = Readonly<{ path: string; revision: string; designRevision: string }>;
export type NativeBacklogPublication = Readonly<{ approvalDigest:string; sourceRevision:string; items:readonly Readonly<{ref:string; id:string; kind:string; parent:string}>[]; plans:Readonly<Record<string,string>>; selectedStory?:string }>;
export const decodeNativeBacklogPublication = (value:unknown):value is NativeBacklogPublication => object(value)
  && sha(value.approvalDigest) && sha(value.sourceRevision) && Array.isArray(value.items) && value.items.length>0
  && value.items.every(item=>object(item)&&typeof item.ref==='string'&&item.ref.length>0&&typeof item.id==='string'&&item.id.length>0
    &&['epic','feature','user_story','task'].includes(String(item.kind))&&typeof item.parent==='string')
  && new Set(value.items.map(item=>item.id)).size===value.items.length
  && new Set(value.items.map(item=>item.ref)).size===value.items.length
  && object(value.plans)&&Object.values(value.plans).every(path=>typeof path==="string")
  && (value.selectedStory===undefined||typeof value.selectedStory==="string"&&value.items.some(item=>item.id===value.selectedStory&&item.kind==="user_story"));
type SessionRecord = { readonly requirements?: RequirementsRef; readonly state: DiscoveryState; readonly design?: SavedDesign; readonly entry?: DiscoveryEntry; readonly publication?: PublicationRef; readonly nativeBacklog?: NativeBacklogPublication; readonly nativePublicationAttempt?: { readonly digest: string }; readonly draftTree?: DraftTreeRef; readonly delivery?: DeliveryCheckpoint };
export type OpenSession = { readonly path: string; readonly version: number; readonly record: SessionRecord };
type SavedDesign = { readonly designPath: string; readonly revision: string; readonly material: string };
type DecodeState = (value: unknown) => value is DiscoveryState;

const object = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null;
const missing = (error: unknown): boolean => object(error) && error.code === "ENOENT";
const fileName = (version: number): string => `${String(version).padStart(12, "0")}.json`;
const stateOf = (state: DiscoveryState) => state.phase === "paused" ? state.previous : state;

const publicationQuestion = (digest: string) => `Approve publication:\n${digest}`;
export const publicationApprovalEvent = (digest: string, publication?: PublicationChoice) => ({
  kind: 'ask-choice', scope: 'delegated', question: { kind: 'confirm',
    explanation: publication === undefined ? publicationQuestion(digest) : [
      `Publish ${publication.items.length} work items to local board.`,
      `Destination: ${publication.destination.project} / ${publication.destination.board}`,
      ...publication.items.map(item => `${item.parent === null ? '' : '  '}${item.kind}: ${item.title}${item.parent === null ? '' : ` (parent: ${publication.items.find(parent => parent.ref === item.parent)?.title ?? item.parent})`}`),
      `Approval digest: ${digest}`,
    ].join('\n'),
    acceptLabel: publication === undefined ? 'Publish reviewed work items' : `Publish ${publication.items.length} work items to local board`,
    declineLabel: 'Keep drafts locally', safeDefault: 'decline', ...(publication === undefined ? {} : { publication }) },
} as const);

/** Only the latest decision for this exact owner preview is authoritative. */
export const publicationDecision = (state: DiscoveryState | undefined, digest: string, expected?: ConfirmQuestion) =>
  state === undefined ? undefined : stateOf(state).decisions?.filter(entry =>
    entry.question.kind === "confirm" && (entry.question.publication === undefined && entry.question.explanation === publicationQuestion(digest)
      || expected?.publication?.approvalDigest === digest && isDeepStrictEqual(entry.question, expected))).at(-1);
export const publicationConsent = (state: DiscoveryState | undefined, digest: string, expected?: ConfirmQuestion): string | undefined => {
  const decision = publicationDecision(state,digest,expected);
  return decision?.answer.consent === 'accepted' ? decision.instance : undefined;
};
const initialState = (session: string) => ({ session, node: "context", occurrence: 0, phase: "active" } as const);
export const discoveryRecovery = (state: DiscoveryState | undefined, instruction: string): Recovery => ({ kind: "recovery", state, instruction });
const stale = (state: DiscoveryState) =>
  discoveryRecovery(state, "Resume from the recorded Discovery state. Submit a valid event for its current step.");

const regularDirectory = (path: string): string => {
  try { mkdirSync(path, { mode: 0o700 }); }
  catch (error) { if (!(object(error) && error.code === "EEXIST")) throw error; }
  if (!lstatSync(path).isDirectory()) throw new Error("Discovery storage requires a local directory.");
  return path;
};
const sessionDirectory = (project: string, session: string): string =>
  [".upf-tools", "discovery-sessions", sha256(session)]
    .reduce((parent, directory) => regularDirectory(join(parent, directory)), realpathSync(project));

const decodeDesign = (value: unknown): value is SavedDesign => object(value)
  && typeof value.designPath === "string" && typeof value.material === "string" && typeof value.revision === "string";
const sha = (value: unknown): boolean => typeof value === 'string' && /^sha256:[a-f0-9]{64}$/u.test(value);
const decodeDraftTree = (value: unknown): value is DraftTreeRef => object(value)
  && typeof value.proposal === "string" && sha(value.digest) && sha(value.revision) && typeof value.approval === "string";
const decodeProof = (value: unknown): boolean => Array.isArray(value) && value.length > 0 && value.length <= 256 && value.every((entry) =>
  object(entry) && typeof entry.ref === 'string' && typeof entry.key === 'string' && /^[a-f0-9]{64}$/u.test(entry.key)
  && ['epic', 'feature', 'user_story', 'task', 'bug'].some((kind) => kind === entry.kind)
  && (entry.parent === null || typeof entry.parent === 'string') && typeof entry.title === 'string' && sha(entry.body)
  && (entry.review === undefined || sha(entry.review))
  && (entry.dependencies === undefined || Array.isArray(entry.dependencies) && entry.dependencies.every((ref) => typeof ref === 'string'))
  && object(entry.spec) && typeof entry.spec.title === 'string' && sha(entry.spec.revision));
const decodeRefinement = (value: unknown): boolean => object(value) && typeof value.story === 'string'
  && typeof value.planPath === 'string' && sha(value.planRevision)
  && object(value.choice) && typeof value.choice.instance === 'string' && object(value.choice.question)
  && value.choice.question.kind === 'several' && object(value.choice.continuation)
  && Array.isArray(value.choice.displayedKeys) && Array.isArray(value.choice.answerForms)
  && (value.selected === undefined || Array.isArray(value.selected) && value.selected.every(key => typeof key === 'string')
    && new Set(value.selected).size === value.selected.length && value.selected.every(key => (value.choice as PendingChoice).displayedKeys.includes(key)))
  && (value.drafts === undefined || Array.isArray(value.selected) && object(value.drafts)
    && Object.keys(value.drafts).length === value.selected.length && value.selected.every(key => Object.hasOwn(value.drafts as object,key))
    && Object.values(value.drafts).every(draft => object(draft) && typeof draft.path === 'string' && sha(draft.revision)))
  && (value.publication === undefined || value.drafts !== undefined && object(value.publication)
    && sha(value.publication.digest) && object(value.publication.choice) && typeof value.publication.choice.instance === 'string'
    && object(value.publication.choice.question) && value.publication.choice.question.kind === 'confirm'
    && object(value.publication.choice.continuation)
    && (value.publication.consent === undefined || value.publication.consent === 'accepted' || value.publication.consent === 'declined'))
  && (value.tasks === undefined || Array.isArray(value.selected) && object(value.tasks)
    && Object.keys(value.tasks).length === value.selected.length && value.selected.every(key => Object.hasOwn(value.tasks as object,key))
    && Object.values(value.tasks).every(id => typeof id === 'string') && new Set(Object.values(value.tasks)).size === value.selected.length);
const decodePublication = (value: unknown): value is PublicationRef => object(value)
  && typeof value.session === "string" && typeof value.revision === "string" && typeof value.approval === "string"
  && typeof value.proposal === "string" && typeof value.digest === "string"
  && (value.published === undefined || object(value.published) && Object.values(value.published).every((id)=>typeof id==="string"))
  && (value.stories === undefined || Array.isArray(value.stories) && value.stories.every((id) => typeof id === "string"))
  && (value.pending === undefined || value.pending === true) && (value.trackerScope === undefined || typeof value.trackerScope === "string")
  && (value.azureScope === undefined || typeof value.azureScope === "string")
  && (value.trackerScope === undefined || value.azureScope === undefined || value.trackerScope === value.azureScope) && (value.proof === undefined || decodeProof(value.proof))
  && (value.scope === undefined || Array.isArray(value.scope) && value.scope.every((item) => object(item)
    && typeof item.id === 'string' && (item.kind === 'feature' || item.kind === 'epic')))
  && (value.planning === undefined || object(value.planning) && typeof value.planning.identity === 'string'
    && object(value.planning.choice) && typeof value.planning.choice.instance === 'string'
    && object(value.planning.choice.question) && object(value.planning.choice.continuation)
    && Array.isArray(value.planning.choice.displayedKeys) && Array.isArray(value.planning.choice.answerForms)
    && (value.planning.selected === undefined || Array.isArray(value.planning.selected) && value.planning.selected.every((id) => typeof id === 'string'))
    && (value.planning.refinement === undefined || decodeRefinement(value.planning.refinement)))
  && (value.selectedStory === undefined || typeof value.selectedStory === "string" && Array.isArray(value.stories) && value.stories.includes(value.selectedStory));
const numberedRecords = (path: string): readonly string[] => readdirSync(path).filter(name => /^\d{12}\.json$/.test(name)).sort();
const readRecord = (path: string, head: string, decode: DecodeState): OpenSession => {
  const file = join(path, head);
  if (!lstatSync(file).isFile()) throw new Error("Discovery record must be a regular file.");
  const record: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (!object(record) || !decode(record.state) || record.design !== undefined && !decodeDesign(record.design)
      || record.requirements !== undefined && (!object(record.requirements) || typeof record.requirements.path !== "string"
        || !sha(record.requirements.revision) || !sha(record.requirements.designRevision))
      || record.entry !== undefined && !isDiscoveryEntry(record.entry)
      || record.publication !== undefined && !decodePublication(record.publication)
      || record.nativeBacklog !== undefined && !decodeNativeBacklogPublication(record.nativeBacklog)
      || record.nativePublicationAttempt !== undefined && (!object(record.nativePublicationAttempt) || !sha(record.nativePublicationAttempt.digest))
      || record.draftTree !== undefined && !decodeDraftTree(record.draftTree)
      || record.delivery !== undefined && !isDeliveryCheckpoint(record.delivery))
    throw new Error("Discovery record is unreadable.");
  const visit = stateOf(record.state);
  if (sha256(visit.session) !== basename(path) || visit.project !== undefined && visit.project !== resolve(path, "../../.."))
    throw new Error("Discovery record belongs to a different project or session.");
  return { path, version: Number(head.slice(0, 12)), record: { state: record.state, ...(record.design === undefined ? {} : { design: record.design }),
    ...(record.entry === undefined ? {} : { entry: record.entry }),
    ...(record.requirements === undefined ? {} : { requirements: record.requirements as RequirementsRef }),
    ...(record.publication === undefined ? {} : { publication: record.publication }),
    ...(record.nativeBacklog === undefined ? {} : { nativeBacklog: record.nativeBacklog }),
    ...(record.nativePublicationAttempt === undefined ? {} : { nativePublicationAttempt: record.nativePublicationAttempt as {readonly digest:string} }),
    ...(record.draftTree === undefined ? {} : { draftTree: record.draftTree }),
    ...(record.delivery === undefined ? {} : { delivery: record.delivery }) } };
};

const readSession = (path: string, decode: DecodeState): OpenSession | undefined => {
  const head = numberedRecords(path).at(-1);
  return head === undefined ? undefined : readRecord(path, head, decode);
};
/** Reuse the immutable snapshot history as the receipt store, never a second journal. */
export function readDeliveryReceipt(opened: OpenSession, invocation: string, decode: DecodeState): Result<DeliveryCheckpoint | undefined> {
  try {
    // Historical records before this release need not use today's Discovery schema.
    // Read only the snapshots that contain a matching delivery receipt.
    const recorded = numberedRecords(opened.path).find(name => {
      const file = join(opened.path, name);
      if (!lstatSync(file).isFile()) throw new Error("Invalid session record");
      const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
      return object(raw) && object(raw.delivery) && raw.delivery.invocation === invocation;
    });
    const receipt = recorded === undefined ? undefined : readRecord(opened.path, recorded, decode).record.delivery;
    return ok(receipt);
  } catch (error) { return deliveryStorageError(error); }
}

/** Read an existing session without creating a directory or writing a new checkpoint. */
export const readSavedDiscovery = (project: string, session: string, decode: DecodeState): OpenSession | undefined => {
  try {
    const root = realpathSync(project);
    const directories = [".upf-tools", "discovery-sessions", sha256(session)]
      .reduce((paths: readonly string[], part) => [...paths, join(paths.at(-1) ?? root, part)], []);
    const path = directories.at(-1);
    return path !== undefined && directories.every((directory) => lstatSync(directory).isDirectory())
      ? readSession(path, decode) : undefined;
  } catch {
    return undefined;
  }
};

/** Continuation never creates a record, and distinguishes missing and damaged storage. */
const deliveryStorageError = (error: unknown) => missing(error)
  ? deliveryFailure("state-missing", "No saved workflow was found.", "Start fresh only for new work; otherwise restore the existing workflow record.")
  : deliveryFailure("state-unreadable", "A saved workflow could not be read.", "Restore the original numbered session record, then retry without recreating work.");
const readDeliveryDirectory = (path: string, decode: DecodeState): Result<OpenSession | undefined> => {
  try {
    return lstatSync(path).isDirectory() ? ok(readSession(path, decode)) : deliveryStorageError(null);
  } catch (error) { return deliveryStorageError(error); }
};
const sessionRefMatches = (opened: OpenSession, ref: string): boolean =>
  opened.record.entry?.ref === ref || opened.record.publication?.stories?.includes(ref) === true
  || opened.record.nativeBacklog?.items.some(item=>item.id===ref)===true
  || opened.record.delivery?.state.ref === ref || opened.record.delivery?.state.nativeRef === ref;
const candidatesFor = (records: readonly OpenSession[], ref?: string): readonly OpenSession[] =>
  ref === undefined ? records : records.filter(record => sessionRefMatches(record, ref));
const redundantEntry = (opened: OpenSession, published: OpenSession): boolean =>
  opened.record.publication === undefined && opened.record.state.phase === "active" && opened.record.state.node === "context"
  && opened.record.entry !== undefined && sessionRefMatches(published, opened.record.entry.ref);
const chooseDeliverySession = (records: readonly OpenSession[], ref?: string): Result<OpenSession> => {
  const matching = candidatesFor(records, ref);
  const published = matching.filter(opened => opened.record.publication?.stories?.length || opened.record.nativeBacklog?.items.some(item=>item.kind==='user_story'));
  const [selected, ...others] = published;
  const candidates = selected !== undefined && others.length === 0 && matching.every(opened => opened === selected || redundantEntry(opened, selected))
    ? [selected] : matching;
  switch (candidates.length) {
    case 0: return deliveryFailure("state-missing", "No saved workflow matches this request.", "Restore the original workflow reference; do not recreate existing work.");
    case 1: return ok(candidates[0]!);
    default: return deliveryFailure("state-ambiguous", "More than one saved workflow matches.", "Choose the existing work item before resuming; do not guess or create a new one.", candidates.map(opened => ({ref: opened.record.entry?.ref, stories: opened.record.publication?.stories})));
  }
};
export function readDeliverySession(project: string, decode: DecodeState, session?: string, ref?: string): Result<OpenSession> {
  try {
    const base = [".upf-tools", "discovery-sessions"].reduce((parent, directory) => {
      const path = join(parent, directory);
      if (!lstatSync(path).isDirectory()) throw new Error("Invalid session directory");
      return path;
    }, realpathSync(project));
    const names = session === undefined ? readdirSync(base).filter(name => /^[a-f0-9]{64}$/u.test(name)) : [sha256(session)];
    const loaded = collect(names.map(name => readDeliveryDirectory(join(base, name), decode)));
    return loaded.ok ? chooseDeliverySession(loaded.value.flatMap(record => record === undefined ? [] : [record]), ref) : loaded;
  } catch (error) { return deliveryStorageError(error); }
}

const storageFailure = (state?: DiscoveryState) => discoveryRecovery(state,
  "Discovery could not read or save its project record. Restore access to .upf-tools/discovery-sessions and resume from the saved session.");

export const openDiscovery = (project: string, decode: DecodeState, session: string, supplied?: DiscoveryState): OpenSession | Recovery => {
  try {
    const path = sessionDirectory(project, session);
    const saved = readSession(path, decode);
    const initial = initialState(session);
    const bound = { ...initial, project: realpathSync(project) };
    const retry = isDeepStrictEqual(supplied, initial) && isDeepStrictEqual(saved?.record.state, bound);
    if (saved !== undefined) return supplied === undefined || retry || isDeepStrictEqual(saved.record.state, supplied) ? saved : stale(saved.record.state);
    return isDeepStrictEqual(supplied, initial) ? { path, version: -1, record: { state: bound } }
      : discoveryRecovery(undefined, "Start the Discovery session at context with occurrence 0, or open the existing recorded session by ID.");
  } catch {
    return storageFailure();
  }
};

/** Publish one immutable state update. A competing writer wins by creating the same numbered file first. */
export const saveDiscovery = (opened: OpenSession, next: SessionRecord, decode: DecodeState): Recovery | undefined => {
  const temporary = join(opened.path, `.${randomUUID()}.pending`);
  try {
    const latest = readSession(opened.path, decode);
    if ((latest?.version ?? -1) !== opened.version) return latest === undefined ? storageFailure() : stale(latest.record.state);
    if (opened.version >= 0 && isDeepStrictEqual(opened.record, next)) return undefined;
    writeFileSync(temporary, JSON.stringify(next), { flag: "wx", mode: 0o600, flush: true });
    linkSync(temporary, join(opened.path, fileName(opened.version + 1)));
    return undefined;
  } catch (error) {
    return object(error) && error.code === "EEXIST" ? recoverLatest(opened, decode) : storageFailure(opened.record.state);
  } finally {
    removePending(temporary);
  }
};
const removePending = (path: string): void => {
  try { rmSync(path, { force: true }); }
  catch { /* Unpublished temporary records never participate in recovery. */ }
};
const recoverLatest = (opened: OpenSession, decode: DecodeState): Recovery => {
  try {
    const latest = readSession(opened.path, decode);
    return latest === undefined ? storageFailure() : stale(latest.record.state);
  } catch {
    return storageFailure();
  }
};

export const savedDesign = (project: string, designPath: string): SavedDesign | undefined => {
  try {
    const root = realpathSync(project);
    const document = resolve(root, isAbsolute(designPath) ? relative(resolve(project), designPath) : designPath);
    const within = relative(root, document);
    if (within === "" || within === ".." || within.startsWith(`..${sep}`) || isAbsolute(within)) return undefined;
    if (realpathSync(document) !== document || !lstatSync(document).isFile()) return undefined;
    return {
      designPath: within,
      revision: `sha256:${sha256(readFileSync(document))}`,
      material: `[Saved design](<${document.split(sep).join("/")}>)`,
    };
  } catch {
    return undefined;
  }
};
type ApprovalReference = {
  readonly session: string;
  readonly instance: string;
};

export type LocalDesignApproval = {
  readonly kind: "approved-design";
  readonly title: string;
  readonly revision: string;
  readonly material: string;
  readonly content?: string;
  readonly approval: ApprovalReference;
};

/** Resolve the exact recorded approval and recheck the bytes handed to drafting. */
export const readLocalApproval = (project: string, record: SessionRecord): LocalDesignApproval | undefined => {
  const { state, design } = record;
  if (state.phase !== "active" || state.node !== "complete" || state.approvedInstance === undefined || design === undefined
    || nextDiscovery(state).kind !== "ready" || !verifyDesign(project, record)) return undefined;
  try {
    const bytes = readFileSync(join(project, design.designPath));
    const content = bytes.toString("utf8");
    return `sha256:${sha256(bytes)}` === design.revision
      ? { kind: "approved-design", title: design.designPath, revision: design.revision, material: design.material,
        approval: { session: state.session, instance: state.approvedInstance },
        ...(bytes.equals(Buffer.from(content, "utf8")) ? { content } : {}) }
      : undefined;
  } catch {
    return undefined;
  }
};

export const previewHandoff = (design: { readonly title: string; readonly revision: string; readonly content?: string; readonly approval?: ApprovalReference }, requirements?: RequirementsRef) =>
  design.content === undefined ? { instruction: "The approved design must be readable as text before preparing a preview." }
    : requirements === undefined && design.approval !== undefined
    ? { handoff: { kind: "prepare-requirements" as const, stage: "discovery" as const, title: design.title,
      revision: design.revision, content: design.content, approval: design.approval,
      nextAction: { plugin: "bmad-method", skill: "bmad-prd" } as const,
      skillPath: ".upf-tools/plugins/bmad-method/source/skills/bmad-prd/SKILL.md",
      event: { kind: "requirements-complete", path: "<project-relative finalized PRD>", revision: "<exact sha256 revision>" },
      instruction: "The approved design is the input. Use native BMad bmad-prd in headless mode, scaled to the approved scope, to create or reconcile and finalize named requirements. Reuse an existing PRD that covers this exact design, including one produced during Discovery; no new discovery interview. Preserve stable leading requirement IDs (for example FR-1:). Resolve actual source gaps with the native author; do not introduce new product decisions. Return the finalized artifact path and exact revision using the displayed event to next with the same session. Do not draft work items yet." } }
    : { handoff: { kind: "prepare-work-item-preview" as const, stage: "backlog-refinement" as const, title: design.title, revision: design.revision, content: design.content,
      nextAction: { plugin: "agile-backlog-toolkit", skill: "generate-work-item" } as const,
      skillPath: agileSkillPath("generate-work-item"), nativeSkills: nativeAgileSkills(), ...(requirements === undefined ? {} : { requirements }),
      ...(design.approval === undefined ? {} : { approval: design.approval, draftTree: {
        command: "node .upf-tools/bin/agent-plugin project draft-tree --input <proposal.json>",
        input: { session: design.approval.session, instance: design.approval.instance, revision: design.revision, items: [], files: {} },
        itemSchema: { ref: "draft:<unique-slug>", kind: "epic | feature | story | task", title: "<exact draft title>", parent: "null for root, otherwise exact draft ref" },
        fileSchema: { "<draft ref>": { draft: "<project-relative draft Markdown path>", spec: "<project-relative spec Markdown path>", requirements: "<for multi-Story scope: exact scoped named requirements Markdown path>" } },
        instruction: "Populate items and files with the native drafts and specs, save this JSON inside the project, and run the command. Reuse its checked proposal on next; it does not authorize publication." } }),
      instruction: [DESIGN_DRAFT_HANDOFF, AGILE_STAGE_HANDOFF].join("\n") } };

type DraftFiles = Readonly<Record<string, { readonly draft: string; readonly spec: string }>>;
type DraftNode = Extract<ReturnType<typeof resolveDraftTree>, { readonly ok: true }>["nodes"][number];
const draftProposalSource = (project: string, file: string) => {
  try {
    const saved = savedDesign(project, file);
    if (saved === undefined) return undefined;
    const bytes = readFileSync(join(project, saved.designPath));
    if (`sha256:${sha256(bytes)}` !== saved.revision) return undefined;
    const value: unknown = JSON.parse(bytes.toString("utf8"));
    return object(value) ? { path: saved.designPath, digest: saved.revision, value } : undefined;
  } catch {
    return undefined;
  }
};
// Compare separators without resolving dot segments or accepting alternate file identities.
const draftPathKey = (path: unknown): unknown => typeof path === "string" ? path.split(sep).join("/") : path;
const draftFile = (project: string, path: unknown): path is string =>
  typeof path === "string" && path.endsWith(".md") && !isAbsolute(path)
    && draftPathKey(savedDesign(project, path)?.designPath) === draftPathKey(path);
const draftFiles = (project: string, files: unknown, nodes: readonly DraftNode[]): files is DraftFiles =>
  object(files) && Object.keys(files).length === nodes.length && nodes.every(({ ref }) => {
    const pair = files[ref];
    return object(pair) && draftFile(project, pair.draft) && draftFile(project, pair.spec) && pair.draft !== pair.spec;
  }) && new Set(Object.values(files).flatMap(pair => object(pair) ? [pair.draft, pair.spec].map(draftPathKey) : [])).size === nodes.length * 2;
const draftTreeRecovery = (proposal: string) =>
  `Restore or explicitly recheck the exact draft proposal at ${proposal}. Do not regenerate the draft set or infer publication consent.`;

/** The explicit draft-tree command records progress; the resolver used by publication remains read-only. */
export const checkpointDraftTree = (project: string, opened: OpenSession, design: LocalDesignApproval, file: string,
    input: unknown, nodes: readonly DraftNode[], decode: DecodeState): Recovery | undefined => {
  const source = draftProposalSource(project, file);
  return source === undefined || !isDeepStrictEqual(source.value, input)
    ? discoveryRecovery(opened.record.state, draftTreeRecovery(file))
    : source.value.files !== undefined && !draftFiles(project, source.value.files, nodes)
      ? discoveryRecovery(opened.record.state, `Supply distinct existing project-relative draft and spec Markdown paths for every ref in ${source.path}.`)
      : opened.record.publication !== undefined ? undefined
        : saveDiscovery(opened, { ...opened.record, draftTree: { proposal: source.path, digest: source.digest,
          revision: design.revision, approval: design.approval.instance } }, decode);
};

const checkedDraftHandoff = (project: string, design: LocalDesignApproval, checked: DraftTreeRef, requirements: RequirementsRef) => {
  const source = draftProposalSource(project, checked.proposal);
  const tree = resolveDraftTree(source?.value.items);
  if (source?.digest !== checked.digest || source.value.session !== design.approval.session
    || source.value.instance !== design.approval.instance || source.value.revision !== design.revision || !tree.ok
    || checked.revision !== design.revision || checked.approval !== design.approval.instance)
    return { kind: "recovery" as const, instruction: draftTreeRecovery(checked.proposal) };
  const files = source.value.files;
  if (files !== undefined && !draftFiles(project, files, tree.nodes))
    return { kind: "recovery" as const, instruction: `Restore the exact draft/spec paths named by ${checked.proposal}, then resume the same draft set.` };
  const handoff = { kind: "resume-work-item-preview" as const, stage: "backlog-refinement" as const, revision: design.revision, approval: design.approval,
    title: design.title, proposal: checked.proposal, nodes: tree.nodes, requirements, nativeSkills: nativeAgileSkills(),
    nativeValidation: "not-run" as const, publication: "not-authorized" as const };
  return files === undefined ? { handoff: { ...handoff,
      nextAction: { operation: "record-draft-artifacts" } as const,
      input: { ...source.value, files: {} },
      command: "node .upf-tools/bin/agent-plugin project draft-tree --input <proposal.json>",
      instruction: "The hierarchy is checked, but draft/spec paths were not supplied. Use existing native drafts when available; complete only missing native drafts. Supply the exact paths for each ref in files, then recheck this same proposal." } }
    : { handoff: { ...handoff, files, nextAction: { plugin: "agile-backlog-toolkit", skill: "validate-artifact" } as const,
      skillPath: agileSkillPath("validate-artifact"),
      transport: { command: "node .upf-tools/bin/agent-plugin project prepare-publication --input <review-request.json>",
        input: { session: design.approval.session, instance: design.approval.instance, revision: design.revision,
          items: source.value.items, files, review: Object.fromEntries(tree.nodes.map(({ref,kind}) => [ref, { rawDraft: "<exact raw Markdown snapshot under .upf-tools/staging>", evidence: kind === "story" ? { sizing: "<native sizing evidence>", coverage: "<native requirements coverage>" } : {} }])) },
        instruction: "Supply the preserved raw snapshot path and native sizing/coverage (where required). Retain any already reviewed prefix and recorded split unchanged. Native Agile owns validation and its result. For a native CWP board this command passes the existing refined artifacts to CWP for the exact read-only publication preview. Do not assemble validation JSON or edit the native artifacts. Preview is not tracker authorization." },
      instruction: "Use these exact drafts. If raw drafts still await user feedback, show them; preserve their exact bytes in .upf-tools/staging before native enrichment. If already enriched and a raw snapshot exists, do not enrich or ask again. Complete native Agile validation once, reusing its existing result. Use the returned prepare-publication transport to pass the final artifacts to the native CWP publication owner. Do not regenerate reviewed drafts or validate raw drafts against the managed template. A checked hierarchy is not tracker authorization." } };
};

/** The framework retains references only. BMad owns the requirements content. */
export const verifiedRequirements = (project: string, record: SessionRecord): RequirementsRef | undefined => {
  const requirements = record.requirements;
  const actual = requirements === undefined ? undefined : savedDesign(project, requirements.path);
  return requirements !== undefined && requirements.designRevision === record.design?.revision
    && actual?.revision === requirements.revision && actual.designPath === requirements.path ? requirements : undefined;
};

export const recordRequirements = (project: string, opened: OpenSession, path: string, revision: string, decode: DecodeState) => {
  const approval = readLocalApproval(project, opened.record);
  const file = savedDesign(project, path);
  if (approval === undefined || file === undefined || file.designPath !== path || file.revision !== revision
    || !path.endsWith(".md") || path === approval.title)
    return discoveryRecovery(opened.record.state, "Return the exact finalized requirements file produced by BMad for this approved design.");
  const requirements = { path, revision, designRevision: approval.revision };
  if (opened.record.publication !== undefined || opened.record.nativeBacklog !== undefined || opened.record.draftTree !== undefined && opened.record.requirements !== undefined && !isDeepStrictEqual(opened.record.requirements, requirements))
    return discoveryRecovery(opened.record.state, "Preserve the existing draft/publication. Reconcile requirements through its native owner rather than replacing the source.");
  const next = { ...opened.record, requirements };
  return saveDiscovery(opened, next, decode) ?? { kind: "ready", state: next.state, ...resumePreviewHandoff(project, approval, next) };
};

/** Publication receipts already have a verified continuation in the host runtime. */
export const resumePreviewHandoff = (project: string, design: LocalDesignApproval, record: SessionRecord) => {
  const requirements = verifiedRequirements(project, record);
  // Historical accepted publications must resume, not reopen Discovery.
  if (record.publication !== undefined) return previewHandoff(design, requirements);
  if (requirements === undefined) return previewHandoff(design);
  return record.draftTree !== undefined ? checkedDraftHandoff(project, design, record.draftTree, requirements)
    : { handoff:{kind:"prepare-native-backlog" as const,stage:"backlog-refinement" as const,title:design.title,
      revision:design.revision,approval:design.approval,requirements,
      nextAction:{plugin:"agile-backlog-toolkit",skill:"refine-backlog"} as const,
      skillPath:agileSkillPath("refine-backlog"),
      instruction:"Invoke the pinned native Agile refine-backlog skill with the exact finalized requirements path. The native component owns all drafts, refinement, review and breakdown decisions. A review_required response is interim; the native visual component continues independently. On its completion notice or the user's request to resume, call UPF next with the same session to inspect the saved outcome. Do not invoke another Agile skill or publish items while its review is pending."} };
};

type LocalDesignRecord =
  | { readonly kind: "approved"; readonly design: LocalDesignApproval }
  | { readonly kind: "pending-review" | "approval-needs-recovery"; readonly state: DiscoveryState; readonly session: string; readonly revision: string };

const designFromSession = (project: string, directory: string, ref: string, decode: DecodeState, tracker: TrackerSettings): readonly LocalDesignRecord[] => {
  try {
    if (!lstatSync(directory).isDirectory()) return [];
    const record = readSession(directory, decode)?.record;
    if (record?.entry?.step !== "selected" || record.entry.ref !== ref || !matchesDiscoveryTracker(record.entry,tracker) || record.design === undefined) return [];
    const state = stateOf(record.state);
    if (sha256(state.session) !== basename(directory)) return [];
    switch (state.node) {
      case "review":
        return [{ kind: "pending-review", state: record.state, session: state.session, revision: record.design.revision }];
      case "complete": {
        const design = readLocalApproval(project, record);
        return design === undefined
          ? [{ kind: "approval-needs-recovery", state: record.state, session: state.session, revision: record.design.revision }]
          : [{ kind: "approved", design }];
      }
      default: return [];
    }
  } catch {
    return []; // A missing or damaged record cannot attest to an approval.
  }
};

/** Read pending reviews and approved versions from the ticket’s local Discovery sessions. */
export const localDesignRecords = (project: string, ref: string, decode: DecodeState, tracker: TrackerSettings): readonly LocalDesignRecord[] => {
  try {
    const tools = join(realpathSync(project), ".upf-tools");
    const sessions = join(tools, "discovery-sessions");
    if (![tools, sessions].every((path) => lstatSync(path).isDirectory())) return [];
    return readdirSync(sessions).filter((name) => /^[a-f0-9]{64}$/.test(name))
      .flatMap((name) => designFromSession(project, join(sessions, name), ref, decode, tracker));
  } catch {
    return [];
  }
};

/** Verify companion paths and content revisions at every file boundary. */
export const verifyCompanions = (project: string, companions: Readonly<Record<string, string>> | undefined): boolean =>
  companions === undefined || Object.entries(companions).every(([path, revision]) => {
    const saved = isAbsolute(path) ? undefined : savedDesign(project, path);
    return saved !== undefined && saved.designPath === path && saved.revision === revision;
  });

export const DESIGN_RECOVERY = "Read the saved project design with question design. Show its link and new revision, then register that revision before requesting approval.";
export const verifyDesign = (project: string, record: SessionRecord): boolean => {
  const state = stateOf(record.state);
  return verifyCompanions(project, state.companions) && verifyCompanions(project, state.ideaGroup?.companions)
    && (record.design === undefined ? state.revision === undefined
      : state.revision === record.design.revision && state.material === record.design.material
        && isDeepStrictEqual(record.design, savedDesign(project, record.design.designPath)));
};
export const reviewRecord = (state: DiscoveryState, previous: SessionRecord, design = previous.design): SessionRecord =>
  ({ state, ...(design !== undefined && stateOf(state).revision === design.revision ? { design } : {}),
    ...(previous.entry === undefined ? {} : { entry: previous.entry }),
    ...(previous.publication === undefined ? {} : { publication: previous.publication }),
    ...(previous.nativeBacklog === undefined ? {} : {nativeBacklog:previous.nativeBacklog}),
    ...(previous.nativePublicationAttempt === undefined ? {} : {nativePublicationAttempt:previous.nativePublicationAttempt}),
    ...(previous.delivery === undefined ? {} : { delivery: previous.delivery }),
    ...(previous.requirements !== undefined && stateOf(state).revision === previous.requirements.designRevision && stateOf(state).approvedInstance === stateOf(previous.state).approvedInstance ? { requirements: previous.requirements } : {}),
    ...(previous.draftTree !== undefined && stateOf(state).revision === previous.draftTree.revision
      && stateOf(state).approvedInstance === previous.draftTree.approval ? { draftTree: previous.draftTree } : {}) });

/** Older saved publications used a provider-named wire key. Read it without rewriting the journal. */
export const publicationTrackerScope = (ref:PublicationRef):string|undefined=>ref.trackerScope??ref.azureScope;
