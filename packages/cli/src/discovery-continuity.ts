import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { object, text } from '@agent-plugins/project';
import type { DiscoveryDelivery, DiscoveryState } from '@agent-plugins/workflows';
import { isDeepStrictEqual } from 'node:util';
import { readLocalApproval, readSavedDiscovery } from './question-session.js';
import { discoveryState } from './question-command.js';
import { safePath } from './tooling-files.js';
import { nodePreviewRuntime, runContinuity } from './reconciliation-runtime.js';

const prefix = 'UPF Discovery checkpoint: ';
const identity = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/u.test(value);
export const discoveryChat = (value: unknown): string | undefined => identity(value) ? value : undefined;

const interpreter = (project: string): Promise<string> => readFile(join(project, '.upf-tools/setup-plan.json'), 'utf8')
  .then((raw) => {
    const saved: unknown = JSON.parse(raw);
    return object(saved) && text(saved.python) ? saved.python : 'python3';
  }).catch(() => 'python3');

const progressState = (state: DiscoveryState) => state.phase === 'paused' ? state.previous : state;
const pointer = ({ state, message }: DiscoveryDelivery) => {
  if (state === undefined || (message.kind !== 'ready' && message.kind !== 'waiting' && message.kind !== 'paused' && message.kind !== 'needs-input' && message.kind !== 'needs-custom')) return null;
  const visit = progressState(state);
  const handoff = object(message.handoff) ? message.handoff : null;
  const hardening = visit.work?.results.filter(({ step, status, revision }) =>
    step.startsWith('bmad-review:') && status === 'completed' && revision === visit.revision).map(({ step }) => step).sort() ?? [];
  return { session: visit.session, occurrence: visit.occurrence, node: visit.node, phase: state.phase,
    revision: visit.revision, approval: visit.approvedInstance, hardening,
    next: handoff === null ? 'upf_discovery_entry' : 'generate-work-item' };
};
const journalConfig = async (project: string) => {
  const settings = await nodePreviewRuntime(project).settings(project);
  return settings === null || isAbsolute(settings.journalRoot) ? null : settings;
};
const openJournal = async (project: string, chat: string) => {
  const settings = await journalConfig(project);
  if (settings === null) return null;
  const python = await interpreter(project);
  const run = (input: unknown) => runContinuity(project, settings, python, input);
  return { run, current: await run({ operation: 'continue', chat, checkout: project }) };
};

type Journal = NonNullable<Awaited<ReturnType<typeof openJournal>>>;
const orientationOf = (value: unknown): readonly string[] => {
  const progress = object(value) && object(value.session) ? value.session.progress : undefined;
  return object(progress) && Array.isArray(progress.orientation) ? progress.orientation.filter(text) : [];
};
const stageOf = (journal: Journal | null): Readonly<Record<string, unknown>> | null => {
  const marker = orientationOf(journal?.current).filter((entry) => entry.startsWith(prefix)).at(-1);
  try {
    const stage: unknown = marker === undefined ? null : JSON.parse(marker.slice(prefix.length));
    return object(stage) && identity(stage.session) ? stage : null;
  } catch { return null; }
};
const saveStage = async (project: string, chat: string, journal: Journal, stage: unknown, version: number): Promise<boolean> => {
  const { current, run } = journal;
  if (!object(current) || current.ok !== true || !text(current.revision) || !object(current.session) ||
      !object(current.session.progress)) return false;
  const saved = prefix + JSON.stringify(stage);
  const id = 'upf-discovery:' + createHash('sha256').update(JSON.stringify([version, current.revision, saved])).digest('hex');
  const orientation = orientationOf(current);
  const verified = orientation.includes(saved) ? current : await run({
    operation: 'checkpoint', chat, checkout: project, expectedRevision: current.revision,
    event: { id, kind: 'task', outcome: 'succeeded',
      progress: { ...current.session.progress, orientation: [...orientation.filter((entry) => !entry.startsWith(prefix)), saved] } },
  });
  return object(verified) && verified.ok === true && orientationOf(verified).includes(saved);
};

/** Continuity owns the journal and copies only a reference to the saved authoritative workflow. */
export const checkpointDiscovery = async (project: string, chat: string, delivery: DiscoveryDelivery): Promise<DiscoveryDelivery> => {
  const stage = pointer(delivery);
  if (stage === null) return delivery;
  const journal = await openJournal(project, chat);
  if (journal === null) return delivery;
  const authoritative = readSavedDiscovery(project, stage.session, discoveryState);
  if (authoritative === undefined || !isDeepStrictEqual(authoritative.record.state, delivery.state)) return delivery;
  const later = stageOf(journal);
  if ((later?.next === 'publication-approval' || later?.published === true) && later.session === stage.session && later.revision === stage.revision
      && later.approval === stage.approval && stage.node === 'complete') return { ...delivery,
    message: { ...delivery.message, continuity: { status: 'saved', step: later.node, next: later.next } } };
  return await saveStage(project, chat, journal, stage, authoritative.version)
    ? { ...delivery, message: { ...delivery.message, continuity: { status: 'saved', step: stage.node, next: stage.next } } }
    : { ...delivery, message: { ...delivery.message, continuity: { status: 'not-saved',
      recovery: 'Retry next for the same saved Discovery session after restoring Agent Continuity.' } } };
};

const proposalPath = (project: string, file: string): string | undefined => {
  const child = relative(project, resolve(project, file));
  return child !== '' && child !== '..' && !child.startsWith(`..${sep}`) && !isAbsolute(child) ? child : undefined;
};
/** Save a pointer only after native validation or a confirmed publication read-back. */
export const checkpointDraftDelivery = async (project: string, chat: string, input: unknown,
    file: string, result: Readonly<Record<string, unknown>>): Promise<boolean> => {
  if (!object(input) || !identity(input.session) || !text(input.instance) || !text(input.revision)
      || !text(result.approvalDigest)) return false;
  const verified = readSavedDiscovery(project, input.session, discoveryState);
  const approval = verified === undefined ? undefined : readLocalApproval(project, verified.record);
  const path = proposalPath(project, file);
  if (verified === undefined || approval?.revision !== input.revision || approval.approval.instance !== input.instance || path === undefined || !await safePath(project, resolve(project, path))) return false;
  const journal = await openJournal(project, chat);
  const common = { session: input.session, revision: input.revision, approval: input.instance, proposal: path, digest: result.approvalDigest };
  if (journal === null) return false;
  switch (result.kind) {
    case 'publication-preview': {
      const current = stageOf(journal);
      if (current?.published === true && current.session === input.session && current.digest === result.approvalDigest) return true;
      return saveStage(project, chat, journal, { ...common, node: 'drafts-validated', next: 'publication-approval' }, verified.version);
    }
    case 'publication-read-back': return !Array.isArray(result.items) ? false : saveStage(project, chat, journal,
      { ...common, published: true, node: 'published', next: 'story-readiness',
        stories: result.items.filter((item) => object(item) && item.kind === 'user_story' && identity(item.id)).map(({ id }) => id) },
      verified.version);
    default: return false;
  }
};

export const workflowFromContinuity = async (project: string, chat: string) => stageOf(await openJournal(project, chat));

/** Record a stage derived by `next` only while the same published checkpoint is current. */
export const checkpointPublishedStage = async (project: string, chat: string,
    previous: Readonly<Record<string, unknown>>, workflow: Readonly<Record<string, unknown>>): Promise<boolean> => {
  if (!identity(previous.session) || !text(workflow.step)) return false;
  const journal = await openJournal(project, chat);
  if (journal === null || !isDeepStrictEqual(stageOf(journal), previous)) return false;
  const verified = readSavedDiscovery(project, previous.session, discoveryState);
  const approval = verified === undefined ? undefined : readLocalApproval(project, verified.record);
  if (verified === undefined || approval?.revision !== previous.revision || approval?.approval.instance !== previous.approval) return false;
  return saveStage(project, chat, journal, { ...previous, node: workflow.step, next: workflow.next ?? null,
    ...(text(workflow.evidence) ? { evidence: workflow.evidence } : { evidence: null }) }, verified.version);
};
