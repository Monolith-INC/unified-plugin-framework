import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { classifyReconciliationEvidence, extractReconciliationEvidence, readReconciliationAuthority, workStatusReference, type Authority, type Progress } from './reconciliation-evidence.js';
import type { PreviewRuntime } from './reconciliation-runtime.js';

export interface PreviewRequest { readonly chat: string; readonly notes?: readonly string[]; readonly python?: string }
export interface SourceFingerprint { readonly path: string; readonly kind: 'markdown' | 'journal'; readonly sha256: string }
export interface ApplyProposal { readonly checkout: string; readonly chat: string; readonly revision: string; readonly journalRoot: string; readonly sourceRoots: readonly string[]; readonly notes: readonly string[]; readonly sources: readonly SourceFingerprint[]; readonly authority: readonly Authority[]; readonly progress: Progress; readonly approvalId: string }
export const hashProposal = (value: unknown): string => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const cited = (text: string, path: string, line?: number): string => `${text} (${path}${line === undefined ? '' : `:${line}`})`;
const commitAuthorities = async (refs: readonly string[], checkout: string, runtime: PreviewRuntime, index = 0): Promise<readonly Authority[]> => {
  const reference = refs[index];
  if (reference === undefined) return [];
  if (index >= 100) return refs.slice(index).map((ref) => ({ reference: ref, state: 'unavailable' as const }));
  const state = await runtime.commit(checkout, reference) === true ? 'complete' : 'unavailable';
  return [{ reference, state }, ...await commitAuthorities(refs, checkout, runtime, index + 1)];
};
const isCommit = (reference: string): boolean => /^[a-f0-9]{40}$/.test(reference);

/** Resolve only exact references through the configured read capabilities. */
export const readReconciliationStatuses = async (references: readonly string[], checkout: string, runtime: PreviewRuntime): Promise<readonly Authority[]> => {
  const refs = [...new Set(references)].sort();
  const tracker = await readReconciliationAuthority(refs.filter((ref) => !isCommit(ref)), (ref) => () => runtime.workItem(checkout, ref));
  return [...tracker, ...await commitAuthorities(refs.filter(isCommit), checkout, runtime)];
};

/** Produce a deterministic proposal; all effects are supplied at the entry boundary. */
export const previewReconciliation = async (request: PreviewRequest, runtime: PreviewRuntime) => {
  const checkout = await runtime.checkout();
  if (checkout === null) return { ok: false as const, reason: 'checkout unavailable' };
  const settings = await runtime.settings(checkout);
  if (settings === null) return { ok: false as const, reason: 'continuity settings unavailable' };
  const python = request.python ?? 'python3';
  const before = await runtime.revision(checkout, settings, request.chat, python);
  const sources = await runtime.sources(checkout, settings, request.notes ?? [], python);
  const journal = await runtime.journal(checkout, request.chat, sources, python);
  const after = await runtime.revision(checkout, settings, request.chat, python);
  const ownFolder = createHash('sha256').update(request.chat).digest('hex');
  const ownPrefix = `${settings.journalRoot}/${ownFolder}/`;
  const historical = { ...sources, files: sources.files.filter((file) => file.kind !== 'journal' || !file.path.startsWith(ownPrefix)) };
  const extraction = extractReconciliationEvidence(historical, checkout);
  const references = extraction.evidence.flatMap((item) => workStatusReference(item) ?? []);
  const authority = await readReconciliationStatuses(references, checkout, runtime);
  const base: Progress = journal?.progress ?? { orientation: [], decisions: [], evidence: [], unfinished: [] };
  const classified = classifyReconciliationEvidence(extraction.evidence, base, authority).map((item) => {
    const saved = item.kind === 'decision' ? base.decisions : base.unfinished;
    return item.status === 'proposed' && saved.includes(cited(item.text, item.source.path, item.source.line))
      ? { ...item, status: 'existing' as const, reason: 'already in active progress' } : item;
  });
  const decisions = classified.filter((item) => item.kind === 'decision' && item.status === 'proposed');
  const unfinished = classified.filter((item) => item.kind === 'unfinished' && item.status === 'proposed');
  const superseded = classified.filter((item) => item.status === 'superseded');
  const unresolved = classified.filter((item) => item.status === 'unresolved');
  const appendNew = (saved: readonly string[], added: readonly string[]): readonly string[] => [...saved, ...[...new Set(added)].filter((text) => !saved.includes(text))];
  const progress: Progress = { ...base, decisions: appendNew(base.decisions, decisions.map((item) => cited(item.text, item.source.path, item.source.line))),
    unfinished: appendNew(base.unfinished.filter((text) => !superseded.some((item) => item.text === text || cited(item.text, item.source.path, item.source.line) === text)), unfinished.map((item) => cited(item.text, item.source.path, item.source.line)) ) };
  const fingerprints: readonly SourceFingerprint[] = historical.files.map(({ path, kind, sha256 }) => ({ path, kind, sha256 }));
  const journalIssues = sources.notes.filter((note) => note.reason !== 'missing journal root');
  const applicable = before !== null && before === after && journal !== null && journal.revision === before && journal.bad.length === 0 && journalIssues.length === 0 && !isDeepStrictEqual(base, progress);
  const usedReferences = new Set([...unfinished, ...superseded].flatMap((item) => item.references));
  const usedAuthority = authority.filter(({ reference }) => usedReferences.has(reference));
  const payload = { checkout, chat: request.chat, revision: before ?? '', journalRoot: settings.journalRoot, sourceRoots: settings.sourceRoots, notes: request.notes ?? [], sources: fingerprints, authority: usedAuthority, progress };
  const proposal: ApplyProposal | null = applicable ? { ...payload, approvalId: hashProposal(payload) } : null;
  return { ok: true as const, decisions, unfinished, superseded, unresolved, diagnostics: [...extraction.notes, ...(journal?.bad ?? []).map((path) => ({ path, reason: 'damaged journal' }))],
    eligibility: applicable ? 'applicable' as const : 'read-only' as const, proposal };
};
