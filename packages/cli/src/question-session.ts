import { randomUUID } from "node:crypto";
import { linkSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { sha256 } from "@agent-plugins/compiler";
import { nextDiscovery, type DiscoveryState } from "@agent-plugins/workflows";

import { isDiscoveryEntry, type DiscoveryEntry } from "./discovery-entry-state.js";

type Recovery = { readonly kind: "recovery"; readonly state: DiscoveryState | undefined; readonly instruction: string };
type SessionRecord = { readonly state: DiscoveryState; readonly design?: SavedDesign; readonly entry?: DiscoveryEntry };
export type OpenSession = { readonly path: string; readonly version: number; readonly record: SessionRecord };
type SavedDesign = { readonly designPath: string; readonly revision: string; readonly material: string };
type DecodeState = (value: unknown) => value is DiscoveryState;

const object = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null;
const missing = (error: unknown): boolean => object(error) && error.code === "ENOENT";
const fileName = (version: number): string => `${String(version).padStart(12, "0")}.json`;
const stateOf = (state: DiscoveryState) => state.phase === "paused" ? state.previous : state;
const initialState = (session: string): DiscoveryState => ({ session, node: "context", occurrence: 0, phase: "active" });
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
const readSession = (path: string, decode: DecodeState): OpenSession | undefined => {
  const head = readdirSync(path).filter((name) => /^\d{12}\.json$/.test(name))
    .reduce((latest, file) => file > latest ? file : latest, "");
  if (head === "") return undefined;
  const file = join(path, head);
  if (!lstatSync(file).isFile()) throw new Error("Discovery record must be a regular file.");
  const record: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (!object(record) || !decode(record.state) || record.design !== undefined && !decodeDesign(record.design)
      || record.entry !== undefined && !isDiscoveryEntry(record.entry))
    throw new Error("Discovery record is unreadable.");
  return { path, version: Number(head.slice(0, 12)), record: { state: record.state, ...(record.design === undefined ? {} : { design: record.design }),
    ...(record.entry === undefined ? {} : { entry: record.entry }) } };
};

const storageFailure = (state?: DiscoveryState) => discoveryRecovery(state,
  "Discovery could not read or save its project record. Restore access to .upf-tools/discovery-sessions and resume from the saved session.");

export const openDiscovery = (project: string, decode: DecodeState, session: string, supplied?: DiscoveryState): OpenSession | Recovery => {
  try {
    const path = sessionDirectory(project, session);
    const saved = readSession(path, decode);
    if (saved !== undefined) return supplied === undefined || isDeepStrictEqual(saved.record.state, supplied) ? saved : stale(saved.record.state);
    const initial = initialState(session);
    return isDeepStrictEqual(supplied, initial) ? { path, version: -1, record: { state: initial } }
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
export type LocalDesignApproval = {
  readonly kind: "approved-design";
  readonly title: string;
  readonly revision: string;
  readonly material: string;
  readonly content?: string;
};

export const readLocalApproval = (project: string, design: SavedDesign): LocalDesignApproval | undefined => {
  try {
    const bytes = readFileSync(join(project, design.designPath));
    const content = bytes.toString("utf8");
    return `sha256:${sha256(bytes)}` === design.revision
      ? { kind: "approved-design", title: design.designPath, revision: design.revision, material: design.material,
        ...(bytes.equals(Buffer.from(content, "utf8")) ? { content } : {}) }
      : undefined;
  } catch {
    return undefined;
  }
};

const PREVIEW_INSTRUCTIONS = [
  "When this handoff arrives, show the proposed work items in this conversation without waiting for another request. Use the approved revision and content in this handoff as the source.",
  "Show each item's type, title, short purpose, and immediate parent where applicable. Include only the levels the design needs. Give proposed items stable references for this preview so children can point to unpublished parents. Check that every parent reference resolves and that the hierarchy has no cycles.",
  "Use the configured project adapter's search_work_items operation to look for existing work. Read all result pages needed to assess a match. Link clear matches by issue reference or URL, flag ambiguous matches for the user, and say when lookup failed. Never present an unverified match as confirmed.",
  "For proposal-only feedback, update the hierarchy in this conversation under the same design approval. Keep references for retained items, repair links affected by the edit, and show the updated hierarchy. If feedback changes the product requirements, register the revised design with Discovery and wait for its fresh approval and handoff before showing a replacement hierarchy. Recover the pending review by session if needed.",
  "During preview and edits, use tracker reads only. Tracker publication requires separate approval of the exact items and destination.",
].join("\n");

export const previewHandoff = (design: { readonly title: string; readonly revision: string; readonly content?: string }) =>
  design.content === undefined ? { instruction: "The approved design must be readable as text before preparing a preview." }
    : { handoff: { kind: "prepare-work-item-preview" as const, title: design.title, revision: design.revision, content: design.content,
      instruction: PREVIEW_INSTRUCTIONS } };

type LocalDesignRecord =
  | { readonly kind: "approved"; readonly design: LocalDesignApproval }
  | { readonly kind: "pending-review"; readonly state: DiscoveryState; readonly session: string; readonly revision: string };

const designFromSession = (project: string, directory: string, ref: string, decode: DecodeState): readonly LocalDesignRecord[] => {
  try {
    if (!lstatSync(directory).isDirectory()) return [];
    const record = readSession(directory, decode)?.record;
    if (record?.entry?.step !== "selected" || record.entry.ref !== ref || record.design === undefined) return [];
    const state = stateOf(record.state);
    if (sha256(state.session) !== basename(directory)) return [];
    switch (state.node) {
      case "review":
        return [{ kind: "pending-review", state: record.state, session: state.session, revision: record.design.revision }];
      case "complete": {
        if (state.phase !== "active" || nextDiscovery(state).kind !== "ready" || !verifyDesign(project, record)) return [];
        const design = readLocalApproval(project, record.design);
        return design === undefined ? [] : [{ kind: "approved", design }];
      }
      default: return [];
    }
  } catch {
    return []; // A missing or damaged record cannot attest to an approval.
  }
};

/** Read pending reviews and approved versions from the ticket’s local Discovery sessions. */
export const localDesignRecords = (project: string, ref: string, decode: DecodeState): readonly LocalDesignRecord[] => {
  try {
    const tools = join(realpathSync(project), ".upf-tools");
    const sessions = join(tools, "discovery-sessions");
    if (![tools, sessions].every((path) => lstatSync(path).isDirectory())) return [];
    return readdirSync(sessions).filter((name) => /^[a-f0-9]{64}$/.test(name))
      .flatMap((name) => designFromSession(project, join(sessions, name), ref, decode));
  } catch {
    return [];
  }
};

export const DESIGN_RECOVERY = "Read the saved project design with question design. Show its link and new revision, then register that revision before requesting approval.";
export const verifyDesign = (project: string, record: SessionRecord): boolean =>
  record.design === undefined ? stateOf(record.state).revision === undefined
    : stateOf(record.state).revision === record.design.revision && stateOf(record.state).material === record.design.material
      && isDeepStrictEqual(record.design, savedDesign(project, record.design.designPath));
export const reviewRecord = (state: DiscoveryState, previous: SessionRecord, design = previous.design): SessionRecord =>
  ({ state, ...(design !== undefined && stateOf(state).revision === design.revision ? { design } : {}),
    ...(previous.entry === undefined ? {} : { entry: previous.entry }) });
