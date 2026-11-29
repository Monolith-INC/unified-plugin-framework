import { randomUUID } from 'node:crypto';
import { sha256 } from '@agent-plugins/compiler';
import { fail, isArtifact, isState, nodeProjectIO, object, operate, text, type Artifact, type ProjectIO, type WorkItem } from '@agent-plugins/project';
import { entryChoice, extrasQuestion, isDiscoveryOperation, modeQuestion, nextDiscovery, normalizeQuestionAnswer,
  type DiscoveryOperation, type DiscoveryState, type QuestionCapabilities, type QuestionResponse } from '@agent-plugins/workflows';
import { discoveryState, questionResponse } from './question-command.js';
import { openDiscovery, saveDiscovery, type OpenSession } from './question-session.js';
import type { DiscoveryEntry } from './discovery-entry-state.js';

export const textEntry: QuestionCapabilities = { native: null, canvas: null, reply: true };
export const canvasEntry: QuestionCapabilities = { ...textEntry, canvas: { single: true, several: true, custom: true, consent: false } };
const recover = (instruction: string) => ({ kind: 'recovery' as const, instruction });
const receipt = (artifact: Artifact): boolean => artifact.kind === 'approved-design' && artifact.revision === `sha256:${sha256(artifact.content)}`;
const readProject = (project: ProjectIO, operation: 'get_work_item' | 'list_artifacts', ref: string, cursor?: string) =>
  operate(project, { operation, ref, ...(cursor === undefined ? {} : { cursor }) })();
const lookupError = (reply: Awaited<ReturnType<typeof readProject>>) => reply.ok
  ? recover('Finish project-operations setup and retry this work item in the current project.') : recover(reply.error.recovery);
const approvedDesign = async (project: ProjectIO, ref: string, seen: readonly string[] = []): Promise<{ readonly kind: 'approved'; readonly artifact: Artifact } | null | ReturnType<typeof recover>> => {
  const reply = await readProject(project, 'list_artifacts', ref, seen.at(-1));
  if (!reply.ok || reply.value.status !== 'completed') return lookupError(reply);
  const value = reply.value.value;
  if (!object(value) || !Array.isArray(value.items) || !value.items.every(isArtifact)) return recover('The tracker did not return a valid artifact list.');
  const approved = value.items.find(receipt);
  if (approved !== undefined) return { kind: 'approved', artifact: approved };
  if (value.hasMore !== true) return null;
  return text(value.cursor) && !seen.includes(value.cursor) ? approvedDesign(project, ref, [...seen, value.cursor])
    : recover('The tracker did not return a usable artifact cursor.');
};

const entryInstance = (session: string, ordinal: number): string => JSON.stringify([session, 'entry', ordinal]);
const scope = (entry: DiscoveryEntry) => ({ ref: entry.ref, title: entry.title, language: entry.language, ordinal: entry.ordinal });
const viewEntry = (state: DiscoveryState, entry: DiscoveryEntry) => entry.step === 'selected'
  ? { kind: 'selected' as const, state, entry } : { kind: 'entry-choice' as const, state, entry };
const save = (opened: OpenSession, entry: DiscoveryEntry, state = opened.record.state) => {
  const rejected = saveDiscovery(opened, { ...opened.record, entry, state }, discoveryState);
  return rejected ?? viewEntry(state, entry);
};
const extras = (opened: OpenSession, base: ReturnType<typeof scope>, mode: DiscoveryOperation, capabilities: QuestionCapabilities) => {
  const state = opened.record.state;
  const question = extrasQuestion(mode);
  const decision = state.phase === 'paused' || question === null ? null : entryChoice(question, entryInstance(state.session, base.ordinal), capabilities);
  return decision === null ? recover('The Discovery extras decision could not be prepared.') : save(opened, { ...base, step: 'extras', mode, decision });
};
const openMode = (opened: OpenSession, item: Pick<WorkItem, 'id' | 'title'>, language: string, mode: DiscoveryOperation | undefined, capabilities: QuestionCapabilities) => {
  const base = { ref: item.id, title: item.title, language, ordinal: 0 };
  const state = opened.record.state;
  if (mode !== undefined) return extras(opened, base, mode, capabilities);
  const decision = state.phase === 'paused' ? null : entryChoice(modeQuestion(item.id, item.title), entryInstance(state.session, 0), capabilities);
  return decision === null ? recover('The Discovery approach decision could not be prepared.') : save(opened, { ...base, step: 'mode', decision });
};
const openNew = (root: string, item: Pick<WorkItem, 'id' | 'title'>, language: string, mode: DiscoveryOperation | undefined, capabilities: QuestionCapabilities) => {
  const session = randomUUID();
  const opened = openDiscovery(root, discoveryState, session, { session, occurrence: 0, phase: 'active', node: 'context' });
  return 'kind' in opened ? opened : openMode(opened, item, language, mode, capabilities);
};
const workItem = (value: unknown): value is WorkItem => object(value) && text(value.id) && text(value.title) && isState(value.state);
export const startEntry = async (root: string, ref: string, mode: DiscoveryOperation | undefined, capabilities: QuestionCapabilities) => {
  const project = nodeProjectIO(root);
  const reply = await readProject(project, 'get_work_item', ref);
  if (!reply.ok || reply.value.status !== 'completed') return lookupError(reply);
  const item = reply.value.value;
  if (!workItem(item)) return recover('The current tracker did not return a usable work item.');
  if (item.state !== 'backlog') return { kind: 'resume-work', ref: item.id, state: item.state } as const;
  const design = await approvedDesign(project, item.id);
  if (design?.kind === 'recovery') return design;
  if (design?.kind === 'approved') return { kind: 'linked-design', ref: item.id, design: design.artifact } as const;
  return openNew(root, item, reply.value.language, mode, capabilities);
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
const answered = (opened: OpenSession, entry: DiscoveryEntry, response: QuestionResponse) => {
  if (entry.step === 'selected') return { kind: 'ignored', state: opened.record.state } as const;
  const answer = normalizeQuestionAnswer(entry.decision.continuation, response);
  switch (answer.kind) {
    case 'answer': return progress(opened, entry, answer);
    case 'needs-custom': return customFollowup(opened, entry, answer.keys);
    default: return { kind: answer.kind, state: opened.record.state, entry } as const;
  }
};
const fallback = (opened: OpenSession, entry: DiscoveryEntry, instance: string) => {
  const state = opened.record.state;
  if (entry.step === 'selected' || entry.decision.kind === 'text' || entry.decision.instance !== instance || state.phase === 'paused') return { kind: 'ignored', state } as const;
  const ordinal = entry.ordinal + 1;
  const decision = entryChoice(entry.decision.question, entryInstance(state.session, ordinal), textEntry);
  return decision === null ? recover('The numbered fallback could not be prepared.') : save(opened, { ...entry, ordinal, decision });
};
export const continueEntry = (root: string, session: string, action?: { readonly response: QuestionResponse } | { readonly fallback: string }) => {
  const opened = openDiscovery(root, discoveryState, session);
  if ('kind' in opened) return opened;
  const { state, entry } = opened.record;
  if (entry === undefined) return recover('Use question entry to start a work item from the current project.');
  return action === undefined ? viewEntry(state, entry) : 'response' in action ? answered(opened, entry, action.response) : fallback(opened, entry, action.fallback);
};
const resumeEntry = (root: string, session: string, capabilities: QuestionCapabilities) => {
  const saved = continueEntry(root, session);
  if (saved.kind !== 'entry-choice') return saved;
  const { decision } = saved.entry;
  const unavailable = decision.kind === 'canvas' && capabilities.canvas === null
    || decision.kind === 'native' && capabilities.native === null;
  if (!unavailable) return saved;
  return continueEntry(root, session, { fallback: saved.entry.decision.instance });
};
export const entryRequest = (root: string, input: unknown, capabilities = textEntry) => {
  if (!object(input)) return invalid();
  if (text(input.ref) && input.session === undefined && (input.mode === undefined || isDiscoveryOperation(input.mode)))
    return startEntry(root, input.ref, input.mode, capabilities);
  if (input.ref === undefined && input.session === undefined && text(input.title) && isDiscoveryOperation(input.mode))
    return openNew(root, { id: 'idea', title: input.title }, text(input.language) ? input.language : 'en', input.mode, capabilities);
  if (!text(input.session)) return invalid();
  if (questionResponse(input.response) && (input.response.channel === 'text' || input.response.channel === 'dismissed'))
    return continueEntry(root, input.session, { response: input.response });
  if (text(input.fallback)) return continueEntry(root, input.session, { fallback: input.fallback });
  return input.response === undefined && input.fallback === undefined ? resumeEntry(root, input.session, capabilities) : invalid();
};
const invalid = () => fail('invalid-entry', 'Supply a tracker reference or a recorded session and answer.', 'Run question --help for entry requests.');
