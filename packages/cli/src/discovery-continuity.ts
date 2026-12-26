import { publicationTrackerScope, publicationFeature } from "./question-session.js";
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { object, parseJson, text } from '@agent-plugins/project';
import type { DiscoveryDelivery, DiscoveryState, DiscoveryDecision } from '@agent-plugins/workflows';
import { isDeepStrictEqual } from 'node:util';
import { readLocalApproval, readSavedDiscovery, saveDiscovery, type PublicationProof, type PublicationRef } from './question-session.js';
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
  if (state === undefined || (message.kind !== 'entry-choice' && message.kind !== 'selected' && message.kind !== 'ready' && message.kind !== 'waiting' && message.kind !== 'paused' && message.kind !== 'needs-input' && message.kind !== 'needs-custom')) return null;
  const visit = progressState(state);
  const handoff = object(message.handoff) ? message.handoff : null;
  const hardening = visit.work?.results.filter(({ step, status, revision }) =>
    step.startsWith('bmad-review:') && status === 'completed' && revision === visit.revision).map(({ step }) => step).sort() ?? [];
  const entry = message.kind === 'entry-choice' && object(message.entry) ? message.entry : undefined;
  return { session: visit.session, occurrence: visit.occurrence, node: visit.node, phase: state.phase,
    ...(entry === undefined ? {} : { entryStep: entry.step, entryOrdinal: entry.ordinal }),
    revision: visit.revision, approval: visit.approvedInstance, hardening,
    ...(handoff?.stage === 'backlog-refinement' ? { deliveryStage: 'backlog-refinement' } : {}),
    next: object(handoff?.nextAction) && text(handoff.nextAction.skill) ? handoff.nextAction.skill
      : object(handoff?.nextAction) && text(handoff.nextAction.operation) ? handoff.nextAction.operation : 'upf_discovery_entry' };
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
  const reference = authoritative.record.entry?.ref;
  const checkpoint = reference === undefined ? stage : { ...stage, ref: reference };
  return await saveStage(project, chat, journal, checkpoint, authoritative.version)
    ? { ...delivery, message: { ...delivery.message, continuity: { status: 'saved', step: stage.node, next: stage.next } } }
    : { ...delivery, message: { ...delivery.message, continuity: { status: 'not-saved',
      recovery: 'Retry next for the same saved Discovery session after restoring Agent Continuity.' } } };
};

const proposalPath = (project: string, file: string): string | undefined => {
  const child = relative(project, resolve(project, file));
  return child !== '' && child !== '..' && !child.startsWith(`..${sep}`) && !isAbsolute(child) ? child : undefined;
};
export const verifiedPublicationRef = (project: string, session: string): PublicationRef | undefined => {
  const saved = readSavedDiscovery(project, session, discoveryState)?.record;
  if (saved?.publication === undefined) return undefined;
  const design = readLocalApproval(project, saved);
  return design?.revision === saved.publication.revision && design.approval.instance === saved.publication.approval
    && design.approval.session === saved.publication.session ? saved.publication : undefined;
};

const publicationStage = (ref: PublicationRef) => {
  const { planning, ...publication } = ref;
  const refinement = planning?.refinement;
  const plan = refinement?.implementationPlan;
  const node = plan?.complete === true ? 'implementation' : refinement?.tasks !== undefined ? 'implementation-planning'
    : refinement?.drafts !== undefined ? 'publication' : 'backlog-refinement';
  const next = plan?.complete === true ? 'story-readiness' : plan !== undefined ? 'persist-implementation-plan'
    : refinement?.tasks !== undefined ? 'plan-implementation' : refinement?.drafts !== undefined
    ? refinement.publication?.consent === 'accepted' ? 'apply-refinement-publication' : refinement.publication?.consent === 'declined' ? 'publication-declined' : 'approve-refinement-publication'
    : refinement?.selected !== undefined ? 'persist-refinement-tasks' : refinement !== undefined ? 'select-refinement-tasks'
    : planning?.selected !== undefined ? 'plan-selected-stories' : ref.stories?.length === 0 ? 'decompose-backlog' : 'select-published-stories';
  return ref.stories === undefined
    ? { ...publication, node: 'drafts-validated', next: publicationTrackerScope(ref) !== undefined ? 'publication-receipt' : 'publication-approval' }
    : { ...publication, published: true, node, next, ...(plan === undefined ? {} : { planRevision: plan.revision }) };
};

const publicationBase = async (project: string, input: unknown, file: string, digest: string) => {
  if (!object(input) || !identity(input.session) || !text(input.instance) || !text(input.revision)) return null;
  const path = proposalPath(project, file);
  if (path === undefined || !await safePath(project, resolve(project, path))) return null;
  const verified = readSavedDiscovery(project, input.session, discoveryState);
  const approval = verified === undefined ? undefined : readLocalApproval(project, verified.record);
  if (verified === undefined || approval?.revision !== input.revision || approval.approval.instance !== input.instance) return null;
  return { verified, ref: { session: input.session, revision: input.revision, approval: input.instance, proposal: path, digest } };
};
const storePublicationRef = (opened: NonNullable<ReturnType<typeof readSavedDiscovery>>, publication: PublicationRef) =>
  saveDiscovery(opened, { ...opened.record, publication }, discoveryState) === undefined;

/** Bind each effect to the accepted, confined proposal file, not just the input parsed at command start. */
export const matchesPublicationInput = async (project: string, file: string, input: unknown): Promise<boolean> => {
  const path = proposalPath(project, file);
  if (path === undefined || !await safePath(project, resolve(project, path))) return false;
  const bytes = await readFile(resolve(project, path), 'utf8').catch(() => null);
  const checked = bytes === null ? null : parseJson(bytes);
  return checked?.ok === true && isDeepStrictEqual(checked.value, input);
};

export const savePendingPublication = async (project: string, input: unknown, file: string, digest: string,
    proof: PublicationProof, trackerScope?: string): Promise<boolean> => {
  if (!await matchesPublicationInput(project, file, input)) return false;
  const source = await publicationBase(project, input, file, digest);
  if (source === null) return false;
  const { verified, ref } = source;
  const last = verified.record.publication;
  if (last?.approval === ref.approval && (last.stories !== undefined || last.pending === true)) {
    if (last.digest === digest) return publicationTrackerScope(last) === trackerScope
      && storePublicationRef(verified, { ...last, proposal: ref.proposal });
    const prior = last.proof;
    const feature = prior === undefined ? undefined : publicationFeature(prior);
    const added = proof.at(-1);
    if (last.pending === true || last.revision !== ref.revision || publicationTrackerScope(last) !== trackerScope
      || prior === undefined || feature === undefined || proof.length !== prior.length + 1 || proof.some((row) => row.review === undefined)
      || !isDeepStrictEqual(proof.slice(0, -1), prior) || added?.kind !== 'user_story' || added.parent !== feature.ref
      || last.published === undefined || !prior.every((row) => text(last.published?.[row.ref]))) return false;
    const { planning: _planning, selectedStory: _selectedStory, ...previous } = last;
    return storePublicationRef(verified, { ...previous, ...ref, pending: true, proof });
  }
  return storePublicationRef(verified, { ...ref, pending: true, ...(trackerScope === undefined ? {} : { trackerScope }), proof });
};

export const finishedPublication = (ref: PublicationRef, items: readonly unknown[]): PublicationRef => {
  const { pending: _pending, planning: _planning, selectedStory: _selectedStory, ...base } = ref;
  return { ...base, published: Object.fromEntries(items.flatMap((item)=>object(item)&&text(item.ref)&&identity(item.id)?[[item.ref,item.id]]:[])), stories: items.flatMap((item) => object(item) && item.kind === 'user_story' && identity(item.id) ? [item.id] : []),
    scope: items.flatMap((item) => object(item) && (item.kind === 'feature' || item.kind === 'epic') && identity(item.id) ? [{ id: item.id, kind: item.kind }] : []) };
};

/** Preview, commit receipt and journal status are distinct; pending is recorded before the first write. */
export const checkpointDraftDelivery = async (project: string, chat: string | undefined, input: unknown,
    file: string, result: Readonly<Record<string, unknown>>): Promise<{ recorded: boolean; continuity: 'saved' | 'not-saved' }> => {
  const failure = { recorded: false, continuity: 'not-saved' } as const;
  const source = text(result.approvalDigest) ? await publicationBase(project, input, file, result.approvalDigest) : null;
  if (source === null) return failure;
  const { verified, ref } = source;
  const last = verified.record.publication;
  const matching = last?.approval === ref.approval ? last : undefined;
  if (matching?.stories !== undefined && matching.pending !== true) {
    // A cumulative preview is read-only; keep the last verified receipt until the new proof is bound before writes.
    if (result.kind === 'publication-preview' && matching.revision === ref.revision) return { recorded: true, continuity: 'not-saved' };
    const sameReceipt = result.kind !== 'publication-read-back' || (Array.isArray(result.items)
      && isDeepStrictEqual(matching.published,finishedPublication(ref,result.items).published));
    return { recorded: matching.digest === ref.digest && sameReceipt, continuity: 'not-saved' };
  }
  if (matching?.pending === true && result.kind === 'publication-preview')
    return { recorded: matching.digest === ref.digest, continuity: 'not-saved' };
  if (result.kind === 'publication-read-back' && (matching?.pending !== true || matching.digest !== ref.digest)) return failure;
  const trackerScope=matching===undefined?undefined:publicationTrackerScope(matching);
  const saved = result.kind === 'publication-read-back' && Array.isArray(result.items) ? finishedPublication({ ...ref, ...(matching?.proof === undefined ? {} : { proof: matching.proof }), ...(trackerScope === undefined ? {} : {trackerScope}) }, result.items) : ref;
  if (!storePublicationRef(verified, saved)) return failure;
  if (chat === undefined) return { recorded: true, continuity: 'not-saved' };
  const journal = await openJournal(project, chat);
  return { recorded: true,
    continuity: journal !== null && await saveStage(project, chat, journal, publicationStage(saved), verified.version) ? 'saved' : 'not-saved' };
};

export const saveRecoveredPublication = (project: string, previous: PublicationRef, items: readonly unknown[]): PublicationRef | undefined => {
  const saved = readSavedDiscovery(project, previous.session, discoveryState);
  if (saved === undefined || !isDeepStrictEqual(saved.record.publication, previous)) return undefined;
  const final = finishedPublication(previous, items);
  return storePublicationRef(saved, final) ? final : undefined;
};

/** Persist reconstructed proof only if the original receipt has not changed. */
export const saveRecoveredProof = (project: string, previous: PublicationRef, proof: PublicationProof): PublicationRef | undefined => {
  const saved = readSavedDiscovery(project, previous.session, discoveryState);
  if (saved === undefined || !isDeepStrictEqual(saved.record.publication, previous) || previous.proof !== undefined) return undefined;
  const next = { ...previous, proof };
  return storePublicationRef(saved, next) ? next : undefined;
};

export const workflowFromContinuity = async (project: string, chat: string) => stageOf(await openJournal(project, chat));

/** Record a stage derived by `next` only while the same published checkpoint is current. */
export const checkpointPublishedStage = async (project: string, chat: string,
    previous: PublicationRef, workflow: Readonly<Record<string, unknown>>): Promise<boolean> => {
  if (!identity(previous.session) || !text(workflow.step)) return false;
  const journal = await openJournal(project, chat);
  if (journal === null) return false;
  const verified = readSavedDiscovery(project, previous.session, discoveryState);
  const approval = verified === undefined ? undefined : readLocalApproval(project, verified.record);
  if (verified === undefined || approval?.revision !== previous.revision || approval?.approval.instance !== previous.approval) return false;
  if (!isDeepStrictEqual(verified.record.publication, previous)) return false;
  return saveStage(project, chat, journal, { ...publicationStage(previous), node: workflow.step, next: workflow.next ?? null,
    ...(text(workflow.evidence) ? { evidence: workflow.evidence } : { evidence: null }) }, verified.version);
};

/** Bind a selection to the same already-published set, never to a new tracker record. */
export const choosePublishedStory = (project: string, previous: PublicationRef, id: string): PublicationRef | undefined => {
  if (!previous.stories?.includes(id)) return undefined;
  const saved = readSavedDiscovery(project, previous.session, discoveryState);
  if (saved === undefined || !isDeepStrictEqual(saved.record.publication, previous)) return undefined;
  const publication = { ...previous, selectedStory: id };
  return saveDiscovery(saved, { ...saved.record, publication }, discoveryState) === undefined ? publication : undefined;
};

/** Update a planning decision only against the exact saved publication snapshot. */
export const savePlanningSelection = (project: string, previous: PublicationRef, planning: NonNullable<PublicationRef['planning']>, receipt?: DiscoveryDecision): PublicationRef | undefined => {
  const saved = readSavedDiscovery(project, previous.session, discoveryState);
  if (saved === undefined || !isDeepStrictEqual(saved.record.publication, previous)) return undefined;
  const publication = { ...previous, planning };
  const state = saved.record.state;
  if (state.phase === 'paused') return undefined;
  const next = receipt === undefined ? state : { ...state, decisions: [...(state.decisions ?? []), receipt] };
  return saveDiscovery(saved, { ...saved.record, state: next, publication }, discoveryState) === undefined ? publication : undefined;
};
