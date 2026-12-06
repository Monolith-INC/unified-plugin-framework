import { createHash } from "node:crypto";
import { object, type Result, type State, type Task, type WorkItem } from "@agent-plugins/project";
import type { SourceCollection, SourceFile, SourceNote } from "./reconciliation-sources.js";

export interface SourceLink { readonly path: string; readonly line?: number }
export interface Evidence { readonly kind: "decision" | "unfinished"; readonly text: string; readonly source: SourceLink; readonly references: readonly string[] }
export interface Progress { readonly orientation: readonly string[]; readonly decisions: readonly string[]; readonly evidence: readonly string[]; readonly unfinished: readonly string[] }
export interface Authority { readonly reference: string; readonly state: "open" | "complete" | "canceled" | "unavailable" }
export interface ClassifiedEvidence extends Evidence { readonly status: "proposed" | "superseded" | "unresolved" | "existing"; readonly reason: string }
export interface EvidenceExtraction { readonly evidence: readonly Evidence[]; readonly notes: readonly SourceNote[] }
export type WorkItemReader = (reference: string) => Task<WorkItem>;
const refs = (text: string): readonly string[] => [...new Set(text.match(/\b[A-Z][A-Z0-9]*-\d+\b|\b[0-9a-f]{40}\b/g) ?? [])].sort();
const entry = (kind: Evidence["kind"], text: string, path: string, line?: number): Evidence => ({ kind, text, source: line === undefined ? { path } : { path, line }, references: refs(text) });
interface MarkdownState { readonly section: Evidence["kind"] | null; readonly level: number; readonly fence: string | null; readonly evidence: readonly Evidence[] }
const markdownLine = (state: MarkdownState, line: string, index: number, path: string): MarkdownState => {
  const fence = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
  if (state.fence !== null) return fence !== undefined && fence[0] === state.fence[0] && fence.length >= state.fence.length ? { ...state, fence: null } : state;
  if (fence !== undefined) return { ...state, fence };
  const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
  if (heading) {
    const depth = heading[1]?.length ?? 0;
    const title = heading[2]?.trim().toLowerCase() ?? "";
    if (/^decisions?$/.test(title)) return { ...state, section: "decision", level: depth };
    if (/^(unfinished(?: work)?|open (?:items|work)|next steps)$/.test(title)) return { ...state, section: "unfinished", level: depth };
    return depth <= state.level ? { ...state, section: null } : state;
  }
  const item = /^\s*(?:[-*+]\s+|\d+[.)]\s+)(?:\[([ xX])\]\s*)?(.+?)\s*$/.exec(line);
  return state.section !== null && item && item[1]?.toLowerCase() !== "x" && item[2]
    ? { ...state, evidence: [...state.evidence, entry(state.section, item[2], path, index + 1)] } : state;
};
const markdown = (file: SourceFile): readonly Evidence[] => file.content.split(/\r?\n/).reduce<MarkdownState>(
  (state, line, index) => markdownLine(state, line, index, file.path),
  { section: null, level: 0, fence: null, evidence: [] },
).evidence;
const texts = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every((item: unknown) => typeof item === "string" && item.trim() !== "");
const journal = (file: SourceFile, checkout: string): EvidenceExtraction => {
  try {
    const value: unknown = JSON.parse(file.content);
    if (!object(value) || value.schema !== 1 || value.checkout !== checkout || typeof value.chat !== "string" || value.chat.trim() === ""
      || typeof value.id !== "string" || value.id.trim() === "" || typeof value.previous !== "string"
      || !Number.isSafeInteger(value.started_at) || !Number.isSafeInteger(value.observed_at)
      || (value.started_at as number) < 0 || (value.observed_at as number) < (value.started_at as number)
      || !object(value.state) || !["active", "closed"].includes(String(value.state.kind))
      || typeof value.intention !== "string" || !Array.isArray(value.events) || !Array.isArray(value.receipts)
      || !texts(value.issues) || !texts(value.notes)
      || !file.path.endsWith(`/${createHash("sha256").update(value.chat).digest("hex")}/${value.id}.json`)
      || value.id.includes("/") || value.id.includes("\\") || !object(value.progress)
      || ![value.progress.orientation, value.progress.decisions, value.progress.evidence, value.progress.unfinished].every(texts)) {
      return { evidence: [], notes: [{ path: file.path, reason: "unreadable or different-checkout journal record" }] };
    }
    const decisions = value.progress.decisions as readonly string[];
    const unfinished = value.progress.unfinished as readonly string[];
    return { evidence: [...decisions.map((text) => entry("decision", text, file.path)), ...unfinished.map((text) => entry("unfinished", text, file.path))], notes: [] };
  } catch { return { evidence: [], notes: [{ path: file.path, reason: "unreadable journal record" }] }; }
};
/** Extract local evidence; raw journal documents are never part of the report. */
export const extractReconciliationEvidence = (sources: SourceCollection, checkout: string): EvidenceExtraction => {
  const extracted = sources.files.map((file) => file.kind === "markdown" ? { evidence: markdown(file), notes: [] } : journal(file, checkout));
  return { evidence: extracted.flatMap((item) => item.evidence), notes: [...sources.notes, ...extracted.flatMap((item) => item.notes)] };
};
const landingClaim = /^(?:land|merge)\s+(?:([0-9a-f]{40})|`([0-9a-f]{40})`)\.?$/i;
const workItemClaim = /^(?:(?:finish|complete|close|resolve)\s+)?(?:\[)?([A-Z][A-Z0-9]*-\d+)(?=$|[\s:\]—])/i;

/** A contextual reference alone does not identify the work claimed by a note. */
export const workStatusReference = ({ kind, text, references }: Evidence): string | null => {
  if (kind !== "unfinished" || references.length !== 1) return null;
  const landing = landingClaim.exec(text.trim());
  const identity = landing?.[1] ?? landing?.[2] ?? workItemClaim.exec(text.trim())?.[1];
  return identity === references[0] ? identity ?? null : null;
};

const classify = (item: Evidence, progress: Progress, authority: readonly Authority[]): ClassifiedEvidence => {
  const existing = item.kind === "decision" ? progress.decisions : progress.unfinished;
  const reference = workStatusReference(item);
  const states = authority.filter((entry) => entry.reference === reference).map((entry) => entry.state);
  const base = { ...item };
  if (item.kind === "decision") return existing.includes(item.text) ? { ...base, status: "existing", reason: "already in active progress" }
    : { ...base, status: "proposed", reason: "decision recorded in source" };
  if (reference === null || states.length === 0 || states.includes("unavailable") || new Set(states).size !== 1) return { ...base, status: "unresolved", reason: "identity or authoritative status is missing or conflicting" };
  if (states[0] === "complete" || states[0] === "canceled") return { ...base, status: "superseded", reason: states[0] === "complete" ? "authoritative status is complete" : "authoritative status is canceled" };
  return existing.includes(item.text) ? { ...base, status: "existing", reason: "already in active progress" }
    : { ...base, status: "proposed", reason: "authoritative status is open" };
};
/** Existing progress is only compared; it is never modified. */
export const classifyReconciliationEvidence = (evidence: readonly Evidence[], progress: Progress, authority: readonly Authority[]): readonly ClassifiedEvidence[] => evidence.map((item) => classify(item, progress, authority));
const status = (state: State): Authority["state"] => state === "done" ? "complete" : state === "canceled" ? "canceled" : "open";
/** The caller supplies a project-scoped read capability. No note text is sent to it. */
export const readReconciliationAuthority = async (references: readonly string[], read: WorkItemReader): Promise<readonly Authority[]> => {
  const unique = [...new Set(references)].sort();
  const lookup = async (reference: string, index: number): Promise<Authority> => {
    if (index >= 100 || !/^[A-Z][A-Z0-9]*-\d+$/.test(reference)) return { reference, state: "unavailable" };
    try {
      const result: Result<WorkItem> = await read(reference)();
      return { reference, state: result.ok && result.value.id === reference ? status(result.value.state) : "unavailable" };
    } catch { return { reference, state: "unavailable" }; }
  };
  const collect = (index: number): Promise<readonly Authority[]> => index >= unique.length ? Promise.resolve([])
    : lookup(unique[index] ?? "", index).then((result) => collect(index + 1).then((rest) => [result, ...rest]));
  return collect(0);
};
