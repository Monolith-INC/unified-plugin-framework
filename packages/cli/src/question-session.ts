import { matchesDiscoveryTracker, type TrackerSettings } from "@agent-plugins/project";
import { randomUUID } from "node:crypto";
import { linkSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { sha256 } from "@agent-plugins/compiler";
import { AGILE_STAGE_HANDOFF, agileSkillPath, nativeAgileSkills, DESIGN_DRAFT_HANDOFF, nextDiscovery, type DiscoveryState, type PendingChoice } from "@agent-plugins/workflows";

import { isDiscoveryEntry, type DiscoveryEntry } from "./discovery-entry-state.js";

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

export type PublicationRef = {
  readonly session: string; readonly revision: string; readonly approval: string;
  readonly proposal: string; readonly digest: string; readonly stories?: readonly string[]; readonly selectedStory?: string; readonly pending?: true; readonly trackerScope?: string; readonly azureScope?: string; readonly proof?: PublicationProof;
  readonly published?: Readonly<Record<string, string>>;
  readonly scope?: readonly { readonly id: string; readonly kind: 'feature' | 'epic' }[];
  readonly planning?: { readonly identity: string; readonly choice: PendingChoice; readonly selected?: readonly string[] };
};
type SessionRecord = { readonly state: DiscoveryState; readonly design?: SavedDesign; readonly entry?: DiscoveryEntry; readonly publication?: PublicationRef };
export type OpenSession = { readonly path: string; readonly version: number; readonly record: SessionRecord };
type SavedDesign = { readonly designPath: string; readonly revision: string; readonly material: string };
type DecodeState = (value: unknown) => value is DiscoveryState;

const object = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null;
const missing = (error: unknown): boolean => object(error) && error.code === "ENOENT";
const fileName = (version: number): string => `${String(version).padStart(12, "0")}.json`;
const stateOf = (state: DiscoveryState) => state.phase === "paused" ? state.previous : state;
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
const decodeProof = (value: unknown): boolean => Array.isArray(value) && value.length > 0 && value.length <= 256 && value.every((entry) =>
  object(entry) && typeof entry.ref === 'string' && typeof entry.key === 'string' && /^[a-f0-9]{64}$/u.test(entry.key)
  && ['epic', 'feature', 'user_story', 'task', 'bug'].some((kind) => kind === entry.kind)
  && (entry.parent === null || typeof entry.parent === 'string') && typeof entry.title === 'string' && sha(entry.body)
  && (entry.review === undefined || sha(entry.review))
  && (entry.dependencies === undefined || Array.isArray(entry.dependencies) && entry.dependencies.every((ref) => typeof ref === 'string'))
  && object(entry.spec) && typeof entry.spec.title === 'string' && sha(entry.spec.revision));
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
    && (value.planning.selected === undefined || Array.isArray(value.planning.selected) && value.planning.selected.every((id) => typeof id === 'string')))
  && (value.selectedStory === undefined || typeof value.selectedStory === "string" && Array.isArray(value.stories) && value.stories.includes(value.selectedStory));
const readSession = (path: string, decode: DecodeState): OpenSession | undefined => {
  const head = readdirSync(path).filter((name) => /^\d{12}\.json$/.test(name))
    .reduce((latest, file) => file > latest ? file : latest, "");
  if (head === "") return undefined;
  const file = join(path, head);
  if (!lstatSync(file).isFile()) throw new Error("Discovery record must be a regular file.");
  const record: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (!object(record) || !decode(record.state) || record.design !== undefined && !decodeDesign(record.design)
      || record.entry !== undefined && !isDiscoveryEntry(record.entry)
      || record.publication !== undefined && !decodePublication(record.publication))
    throw new Error("Discovery record is unreadable.");
  const visit = stateOf(record.state);
  if (sha256(visit.session) !== basename(path) || visit.project !== undefined && visit.project !== resolve(path, "../../.."))
    throw new Error("Discovery record belongs to a different project or session.");
  return { path, version: Number(head.slice(0, 12)), record: { state: record.state, ...(record.design === undefined ? {} : { design: record.design }),
    ...(record.entry === undefined ? {} : { entry: record.entry }),
    ...(record.publication === undefined ? {} : { publication: record.publication }) } };
};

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

export const previewHandoff = (design: { readonly title: string; readonly revision: string; readonly content?: string; readonly approval?: ApprovalReference }) =>
  design.content === undefined ? { instruction: "The approved design must be readable as text before preparing a preview." }
    : { handoff: { kind: "prepare-work-item-preview" as const, title: design.title, revision: design.revision, content: design.content,
      nextAction: { plugin: "agile-backlog-toolkit", skill: "generate-work-item" } as const,
      skillPath: agileSkillPath("generate-work-item"), nativeSkills: nativeAgileSkills(),
      ...(design.approval === undefined ? {} : { approval: design.approval }),
      instruction: [DESIGN_DRAFT_HANDOFF, AGILE_STAGE_HANDOFF].join("\n") } };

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
    ...(previous.publication === undefined ? {} : { publication: previous.publication }) });

/** Older saved publications used a provider-named wire key. Read it without rewriting the journal. */
export const publicationTrackerScope = (ref:PublicationRef):string|undefined=>ref.trackerScope??ref.azureScope;
