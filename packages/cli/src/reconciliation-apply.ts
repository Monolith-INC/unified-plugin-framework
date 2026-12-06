import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { object } from '@agent-plugins/project';
import { hashProposal, readReconciliationStatuses, type ApplyProposal } from './reconciliation-preview.js';
import { checkpointReconciliation, readReconciliationReplay, type PreviewRuntime } from './reconciliation-runtime.js';

const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';
const texts = (value: unknown): boolean => Array.isArray(value) && value.every(text);
const token = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const progress = (value: unknown): boolean => object(value) && Object.keys(value).length === 4 && ['orientation', 'decisions', 'evidence', 'unfinished'].every((key) => texts(value[key]));
const parse = (value: unknown): ApplyProposal | null => {
  if (!object(value) || Object.keys(value).length !== 10 || !text(value.checkout) || !text(value.chat) || !token(value.revision) || !text(value.journalRoot) || !texts(value.sourceRoots) || !texts(value.notes) || !Array.isArray(value.sources) || !Array.isArray(value.authority) || !progress(value.progress) || !token(value.approvalId)) return null;
  if (!value.sources.every((source: unknown) => object(source) && Object.keys(source).length === 3 && text(source.path) && (source.kind === 'markdown' || source.kind === 'journal') && token(source.sha256))) return null;
  if (!value.authority.every((entry: unknown) => object(entry) && Object.keys(entry).length === 2
    && text(entry.reference) && (entry.state === 'open' || entry.state === 'complete' || entry.state === 'canceled'))) return null;
  const payload = { checkout: value.checkout, chat: value.chat, revision: value.revision, journalRoot: value.journalRoot, sourceRoots: value.sourceRoots, notes: value.notes, sources: value.sources, authority: value.authority, progress: value.progress };
  return hashProposal(payload) === value.approvalId ? value as unknown as ApplyProposal : null;
};
export interface ApplyRuntime extends PreviewRuntime {
  readonly checkpoint: typeof checkpointReconciliation;
  readonly replay: typeof readReconciliationReplay;
}
const failure = (reason: string) => ({ ok: false as const, reason });
const receipt = (disposition: 'recorded' | 'already-recorded', proposal: ApplyProposal, sessionId: string) =>
  ({ ok: true as const, disposition, approvalId: proposal.approvalId, sessionId, chat: proposal.chat, checkout: proposal.checkout });
/** Validate approval and current evidence before invoking the conditional writer. */
export const applyReconciliation = async (input: unknown, approval: string, chat: string, runtime: ApplyRuntime, python = 'python3') => {
  const proposal = parse(input);
  if (proposal === null || !text(approval) || !text(chat) || proposal.approvalId !== approval || proposal.chat !== chat) return failure('invalid approval or proposal');
  const checkout = await runtime.checkout();
  if (checkout === null || checkout !== proposal.checkout) return failure('checkout changed');
  const settings = await runtime.settings(checkout);
  if (settings === null || settings.journalRoot !== proposal.journalRoot || !isDeepStrictEqual(settings.sourceRoots, proposal.sourceRoots)) return failure('settings changed; preview again');
  const revision = await runtime.revision(checkout, settings, chat, python);
  if (revision === null) return failure('conditional runtime unavailable');
  if (revision === proposal.revision) {
    const authority = await readReconciliationStatuses(proposal.authority.map(({ reference }) => reference), checkout, runtime);
    if (!isDeepStrictEqual(authority, proposal.authority)) return failure('work status changed or is unavailable; preview again');
  }
  const sources = await runtime.sources(checkout, settings, proposal.notes, python);
  if (revision !== proposal.revision) {
    const sessionId = await runtime.replay(checkout, chat, sources, proposal.revision, approval, proposal.progress, python);
    return sessionId === null ? failure('stale-revision') : receipt('already-recorded', proposal, sessionId);
  }
  const ownPrefix = `${settings.journalRoot}/${createHash('sha256').update(chat).digest('hex')}/`;
  const historical = sources.files.filter((file) => file.kind !== 'journal' || !file.path.startsWith(ownPrefix)).map(({ path, kind, sha256 }) => ({ path, kind, sha256 }));
  if (sources.notes.some((note) => note.reason !== 'missing journal root') || !isDeepStrictEqual(historical, proposal.sources)) return failure('evidence changed or unavailable; preview again');
  const result = await runtime.checkpoint(checkout, settings, chat, proposal.revision, proposal.approvalId, proposal.progress, python);
  if (!object(result) || result.ok !== true || (result.disposition !== 'recorded' && result.disposition !== 'already-recorded') || !object(result.session) || !text(result.session.id) || result.session.chat !== chat || result.session.checkout !== checkout) return failure(object(result) && typeof result.code === 'string' ? result.code : 'checkpoint not confirmed');
  return receipt(result.disposition, proposal, result.session.id);
};
