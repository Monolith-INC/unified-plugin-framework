import { randomUUID } from 'node:crypto';
import { sha256 } from '@agent-plugins/compiler';
import { fail, isArtifact, nodeProjectIO, object, operate, parseSettings, readDiscoverySubject, text, trackerCapabilities, withProjectTrackerSession, type Artifact, type ProjectIO } from '@agent-plugins/project';
import { entryChoice, extrasQuestion, isDiscoveryOperation, modeQuestion, nextDiscovery, normalizeQuestionAnswer, recordDecision,
  type DiscoveryOperation, type DiscoveryState, type QuestionCapabilities, type QuestionResponse } from '@agent-plugins/workflows';
import { discoveryState, questionResponse } from './question-command.js';
import { DESIGN_RECOVERY, localDesignRecords, openDiscovery, previewHandoff, readSavedDiscovery, resumePreviewHandoff, saveDiscovery, type LocalDesignApproval, type OpenSession } from './question-session.js';
import type { DiscoveryEntry, EntrySource } from './discovery-entry-state.js';
import { findDraftPath, findDraftSources, validDraftKey, verifyDraftSource } from './discovery-draft-source.js';

export const textEntry: QuestionCapabilities = { native: null, canvas: null, reply: true };
export const canvasEntry: QuestionCapabilities = { ...textEntry, canvas: { single: true, several: true, custom: true, consent: false } };
const recover = (instruction: string, reason?: string) => ({ kind: 'recovery' as const, instruction, ...(reason === undefined ? {} : { reason }) });
const receipt = (artifact: Artifact): boolean => (artifact.kind === 'approved-design' || artifact.kind === 'linked-design-candidate') && artifact.revision === `sha256:${sha256(artifact.content)}`;
const readProject = (project: ProjectIO, operation: 'get_work_item' | 'list_artifacts', ref: string, cursor?: string) =>
  operate(project, { operation, ref, ...(cursor === undefined ? {} : { cursor }) })();
const lookupError = (reply: Awaited<ReturnType<typeof readProject>>) => reply.ok
  ? recover('Finish project-operations setup and retry this work item in the current project.') : recover(reply.error.recovery, reply.error.code);
const linkedApprovals = async (project: ProjectIO, ref: string, found: readonly Artifact[] = [], seen: readonly string[] = []):
  Promise<readonly Artifact[] | ReturnType<typeof recover>> => {
  const reply = await readProject(project, 'list_artifacts', ref, seen.at(-1));
  if (!reply.ok || reply.value.status !== 'completed') return lookupError(reply);
  const value = reply.value.value;
  if (!object(value) || !Array.isArray(value.items) || !value.items.every(isArtifact)) return recover('The tracker did not return a valid artifact list.');
  const approvals = [...found, ...value.items.filter(receipt)];
  if (value.hasMore !== true) return approvals;
  return text(value.cursor) && !seen.includes(value.cursor) ? linkedApprovals(project, ref, approvals, [...seen, value.cursor])
    : recover('The tracker did not return a usable artifact cursor.');
};

const resolveApproval = (candidates: readonly (Artifact | LocalDesignApproval)[], approvedRevision?: string) => {
  const distinct = [...new Map(candidates.map((design) => [design.revision, design])).values()]
    .sort((left, right) => left.revision.localeCompare(right.revision));
  const [only] = distinct;
  const label = distinct.some((design) => design.kind === 'linked-design-candidate') ? 'linked' : 'approved';
  const chosen = approvedRevision === undefined ? (distinct.length === 1 ? only : undefined)
    : distinct.find(({ revision }) => revision === approvedRevision);
  switch (true) {
    case chosen !== undefined: return { kind: 'approved' as const, artifact: chosen };
    case approvedRevision === undefined && distinct.length === 0: return null;
    case distinct.length === 0: return { ...recover('The selected approval is no longer valid. Reopen the ticket without an approvedRevision to start Discovery again.'),
      reason: 'stale-approved-revision' as const };
    default: return { ...recover(approvedRevision === undefined
      ? `Ask which ${label} revision to use, then send the ticket ref and the selected approvedRevision.`
      : 'The selected approval is no longer valid. Show the remaining verified revisions and ask which one to use.'),
      ...(approvedRevision === undefined ? {} : { reason: 'stale-approved-revision' as const }),
      designs: distinct.map(({ title, revision }) => ({ title, revision })) };
  }
};

const entryInstance = (session: string, ordinal: number): string => JSON.stringify([session, 'entry', ordinal]);
const scope = (entry: DiscoveryEntry) => ({ ref: entry.ref, title: entry.title, language: entry.language, ordinal: entry.ordinal, ...(entry.source === undefined ? {} : { source: entry.source }) });
const viewEntry = (state: DiscoveryState, entry: DiscoveryEntry) => entry.step === 'selected'
  ? { kind: 'selected' as const, state, entry } : { kind: 'entry-choice' as const, state, entry };
const save = (opened: OpenSession, entry: DiscoveryEntry, state = opened.record.state) => {
  const rejected = saveDiscovery(opened, { ...opened.record, entry, state }, discoveryState);
  return rejected ?? viewEntry(state, entry);
};
const extras = (opened: OpenSession, base: ReturnType<typeof scope>, mode: DiscoveryOperation, capabilities: QuestionCapabilities) => {
  const state = opened.record.state;
  const question = extrasQuestion(mode, base.language);
  const decision = state.phase === 'paused' || question === null ? null : entryChoice(question, entryInstance(state.session, base.ordinal), capabilities);
  return decision === null ? recover('The Discovery extras decision could not be prepared.') : save(opened, { ...base, step: 'extras', mode, decision });
};
const openMode = (opened: OpenSession, item: { readonly id: string; readonly title: string; readonly source?: EntrySource }, language: string, mode: DiscoveryOperation | undefined, capabilities: QuestionCapabilities) => {
  const base = { ref: item.id, title: item.title, language, ordinal: 0, ...(item.source === undefined ? {} : { source: item.source }) };
  const state = opened.record.state;
  if (mode !== undefined) return extras(opened, base, mode, capabilities);
  const decision = state.phase === 'paused' ? null : entryChoice(modeQuestion(item.id, item.title, language, item.source), entryInstance(state.session, 0), capabilities);
  return decision === null ? recover('The Discovery approach decision could not be prepared.') : save(opened, { ...base, step: 'mode', decision });
};
const openNew = (root: string, item: { readonly id: string; readonly title: string; readonly source?: EntrySource }, language: string, mode: DiscoveryOperation | undefined, capabilities: QuestionCapabilities) => {
  const session = randomUUID();
  const opened = openDiscovery(root, discoveryState, session, { session, occurrence: 0, phase: 'active', node: 'context' });
  return 'kind' in opened ? opened : openMode(opened, item, language, mode, capabilities);
};
const openDraftEntry = async (root: string, ref: string, drafts: ReturnType<typeof findDraftSources>, mode: DiscoveryOperation | undefined, capabilities: QuestionCapabilities, project: ProjectIO, draftPath?: string) => {
  if (drafts.kind === 'incomplete') return recover(`Draft search incomplete: ${drafts.reason}`, 'draft-search-incomplete');
  if (drafts.candidates.length === 0) return recover('No matching unpublished draft was found. Check the exact backlog reference.', 'not-found');
  if (drafts.candidates.length > 1 && draftPath === undefined) return { ...recover('More than one draft matches this key. Select the intended source before continuing.', 'draft-ambiguous'),
    candidates: drafts.candidates.map(({ title, draft }) => ({ title, ...draft })) };
  const candidate = draftPath === undefined ? drafts.candidates[0] : drafts.candidates.find(({ draft }) => draft.path === draftPath);
  if (candidate === undefined) return recover('The selected draft is no longer available. Retry the search.', 'draft-selection-stale');
  const settings = await operate(project, null)();
  if (!settings.ok || settings.value.status !== 'completed') return recover('Restore the configured project before continuing.', 'setup-needed');
  const parsed = parseSettings(settings.value.value);
  if (!parsed.ok) return recover(parsed.error.recovery, parsed.error.code);
  const tracker = parsed.value.tracker;
  const trackerScope = trackerCapabilities(tracker.adapter).checkpointScope?.(tracker);
  const source: EntrySource = { provider: tracker.adapter, kind: 'draft', state: 'unpublished',
    description: candidate.description, requestedRef: ref, draft: candidate.draft, ...(trackerScope === undefined ? {} : { trackerScope }) };
  return openNew(root, { id: candidate.key, title: candidate.title, source }, settings.value.language, mode, capabilities);
};
export const startEntry = async (root: string, ref: string, mode: DiscoveryOperation | undefined, capabilities: QuestionCapabilities, approvedRevision?: string, supplied?: ProjectIO, draftPath?: string) => {
  const project = supplied ?? nodeProjectIO(root);
  const localPath = ref.replaceAll('\\', '/');
  // A fresh indexed draft is Discovery input, not a native tracker item.
  if (localPath.startsWith('backlog/')) return openDraftEntry(root, ref, findDraftPath(root, localPath), mode, capabilities, project);
  const drafts = validDraftKey(ref) && approvedRevision === undefined ? findDraftSources(root, ref) : undefined;
  if (drafts !== undefined && (drafts.kind === 'incomplete' || drafts.candidates.length > 0 || draftPath !== undefined))
    return openDraftEntry(root, ref, drafts, mode, capabilities, project, draftPath);
  // Only a reference that is not a local draft enters the selected tracker route.
  return (supplied === undefined ? (run:()=>Promise<unknown>) => withProjectTrackerSession(root,run) : (run:()=>Promise<unknown>) => run())(async () => {
  const reply = await readDiscoverySubject(project, ref)();
  if (!reply.ok) {
    if (reply.error.code === 'setup-needed') {
      const setup = await operate(project, { operation: 'get_work_item', ref })();
      return setup.ok ? setup.value : recover(setup.error.recovery, setup.error.code);
    }
    return reply.error.code === 'not-found' ? recover('No tracker item or matching draft was found. Check the reference or create the item through the normal workflow.', 'not-found')
      : recover(reply.error.recovery, reply.error.code);
  }
  const item = reply.value.subject;
  const trackerScope=trackerCapabilities(reply.value.tracker.adapter).checkpointScope?.(reply.value.tracker);
  const source = { ...(trackerScope === undefined ? {} : { trackerScope }), provider: item.provider, kind: item.sourceKind, state: item.sourceState, description: item.description, requestedRef: ref,
    ...(item.deliveryLimit === undefined ? {} : { deliveryLimit: item.deliveryLimit }) };
  // Only a known delivery subject in a mapped non-intake state can be routed to delivery.
  // An unmapped type or state is evidence for Discovery, not a reason to reject the input.
  if (item.deliveryKind !== null && item.state !== null && item.state !== 'backlog')
    return { kind: 'resume-work', ref: item.id, state: item.state, source } as const;
  const local = localDesignRecords(root, item.id, discoveryState, reply.value.tracker);
  const pending = local.filter((record) => record.kind !== 'approved');
  const [review] = pending;
  if (review !== undefined) return pending.length === 1
    ? { ...recover(review.kind === 'pending-review'
      ? 'Resume the recorded Discovery review by session ID before preparing a preview.'
      : review.state.phase === 'paused'
        ? 'Resume the paused Discovery session by ID and verify its approval before preparing a preview.'
        : DESIGN_RECOVERY), session: review.session, state: review.state }
    : { ...recover('Choose which pending Discovery review to resume before preparing a preview.'),
      reviews: pending.map(({ session, revision }) => ({ session, revision })) };
  // Linked-only projects still work, but an older linked receipt cannot override the local Discovery record.
  const localApprovals = local.flatMap((record) => record.kind === 'approved' ? [record.design] : []);
  const candidates = localApprovals.length > 0 ? localApprovals : await linkedApprovals(project, item.id);
  if ('kind' in candidates) return candidates;
  const design = resolveApproval(candidates, approvedRevision);
  if (design?.kind === 'recovery') return design;
  if (design?.kind === 'approved' && design.artifact.kind === 'linked-design-candidate')
    return { kind:'linked-design-review', ref:item.id, source, design:design.artifact,
      instruction:'Show this linked candidate and its revision. Obtain a recorded design approval through the normal Discovery review before drafting work items.' } as const;
  if (design?.kind === 'approved') {
    const artifact = design.artifact;
    const saved = 'approval' in artifact ? readSavedDiscovery(root, artifact.approval.session, discoveryState)?.record : undefined;
    const handoff = saved !== undefined && 'approval' in artifact ? resumePreviewHandoff(root, artifact, saved) : previewHandoff(artifact);
    return { kind: 'linked-design', ref: item.id, source, design: artifact, ...handoff } as const;
  }
  return openNew(root, { id: item.id, title: item.title, source }, reply.value.language, mode, capabilities);
  });
};
const capabilitiesOf = (entry: Exclude<DiscoveryEntry, { readonly step: 'selected' }>) =>
  entry.decision.kind === 'canvas' ? canvasEntry : textEntry;
type OpenEntry = Exclude<DiscoveryEntry, { readonly step: 'selected' }>;
const newDecision = (opened: OpenSession, entry: OpenEntry) => {
  const state = opened.record.state;
  const ordinal = entry.ordinal + 1;
  const decision = state.phase === 'paused' ? null
    : entryChoice(entry.decision.question, entryInstance(state.session, ordinal), capabilitiesOf(entry));
  return decision === null ? null : { ordinal, decision };
};
const clarifyMode = (opened: OpenSession, entry: Extract<DiscoveryEntry, { readonly step: 'mode' }>, clarification: string) => {
  const updated = newDecision(opened, entry);
  return updated === null ? recover('Restore the current Discovery approach decision.') : save(opened, { ...entry, ...updated, clarification });
};
const customFollowup = (opened: OpenSession, entry: OpenEntry, keys: readonly string[]) => {
  const updated = newDecision(opened, entry);
  return updated === null ? recover('Restore the current Discovery decision.') : save(opened, { ...entry, ...updated, decision: {
    ...updated.decision, continuation: { ...updated.decision.continuation, pendingCustomKeys: keys },
  } });
};
const progress = (opened: OpenSession, entry: Exclude<DiscoveryEntry, { readonly step: 'selected' }>, answer: Extract<ReturnType<typeof normalizeQuestionAnswer>, { readonly kind: 'answer' }>) => {
  const [key] = answer.keys;
  switch (entry.step) {
    case 'mode': return isDiscoveryOperation(key) ? extras(opened, { ...scope(entry), ordinal: entry.ordinal + 1 }, key, capabilitiesOf(entry))
      : answer.custom === null ? recover('Choose one of the displayed Discovery approaches.')
      : clarifyMode(opened, entry, answer.custom);
    case 'extras': {
      const result = nextDiscovery(opened.record.state, { kind: 'select-skills', mode: entry.mode, selected: answer.keys });
      return result.kind !== 'ready' ? result : save(opened, { ...scope(entry), step: 'selected', mode: entry.mode,
        ...(answer.custom === null ? {} : { custom: answer.custom }) }, result.state);
    }
  }
};
const answered = (project: string, opened: OpenSession, entry: DiscoveryEntry, response: QuestionResponse) => {
  const state = opened.record.state;
  if (entry.step === 'selected' || state.phase === 'paused') return { kind: 'ignored', state } as const;
  const answer = normalizeQuestionAnswer(entry.decision.continuation, response);
  switch (answer.kind) {
    case 'answer': {
      const receipt = recordDecision({ project, session: state.session, node: entry.step, pending: entry.decision }, response, answer);
      const updated = { ...state, decisions: [...(state.decisions ?? []), receipt] };
      return progress({ ...opened, record: { ...opened.record, state: updated } }, entry, answer);
    }
    case 'needs-custom': return customFollowup(opened, entry, answer.keys);
    default: return { kind: answer.kind, state: opened.record.state, entry } as const;
  }
};
const fallback = (opened: OpenSession, entry: DiscoveryEntry, instance: string) => {
  const state = opened.record.state;
  if (entry.step === 'selected' || entry.decision.kind === 'text' || entry.decision.instance !== instance || state.phase === 'paused') return { kind: 'ignored', state } as const;
  const decision = entryChoice(entry.decision.question, entry.decision.instance, textEntry);
  return decision === null ? recover('The numbered fallback could not be prepared.') : save(opened, { ...entry, decision });
};
export const continueEntry = (root: string, session: string, action?: { readonly response: QuestionResponse } | { readonly fallback: string }) => {
  const opened = openDiscovery(root, discoveryState, session);
  if ('kind' in opened) return opened;
  const { state, entry } = opened.record;
  if (entry === undefined) return recover('Use question entry to start a work item from the current project.');
  if (entry.source?.draft !== undefined && !verifyDraftSource(root, entry.ref, entry.source.draft)) return recover('The draft source or project changed. Start intake again and review the current source.', 'draft-source-changed');
  return action === undefined ? viewEntry(state, entry) : 'response' in action ? answered(root, opened, entry, action.response) : fallback(opened, entry, action.fallback);
};
const projectLanguage = (root: string, fallback: string): Promise<string> =>
  operate(nodeProjectIO(root), null)().then((reply) =>
    reply.ok && reply.value.status === 'completed' ? reply.value.language : fallback);

export const entryRequest = (root: string, input: unknown, capabilities = textEntry, project?: ProjectIO) => {
  if (!object(input)) return invalid();
  if (text(input.ref) && input.session === undefined && (input.mode === undefined || isDiscoveryOperation(input.mode))
    && (input.approvedRevision === undefined || text(input.approvedRevision)) && (input.draftPath === undefined || text(input.draftPath)))
    return startEntry(root, input.ref, input.mode, capabilities, input.approvedRevision, project, input.draftPath);
  if (input.ref === undefined && input.session === undefined && text(input.title) && (input.mode === undefined || isDiscoveryOperation(input.mode))) {
    const { title, mode, language } = input;
    return projectLanguage(root, text(language) ? language : 'en').then((selected) =>
      openNew(root, { id: 'idea', title }, selected, mode, capabilities));
  }
  if (!text(input.session)) return invalid();
  if (questionResponse(input.response) && (input.response.channel === 'text' || input.response.channel === 'dismissed'))
    return continueEntry(root, input.session, { response: input.response });
  if (text(input.fallback)) return continueEntry(root, input.session, { fallback: input.fallback });
  return input.response === undefined && input.fallback === undefined ? continueEntry(root, input.session) : invalid();
};
const invalid = () => fail('invalid-entry', 'Supply your starting text, a tracker reference, or a recorded session and answer.', 'Run question --help for entry requests.');
