import { recordDecision, type DiscoveryDecision, type IdeaGroup } from './discovery-decisions.js';
import { sha256 } from '@agent-plugins/compiler';
import { resolveDiscoveryStep, type DiscoveryNode } from './discovery-storyboard.js';
import { normalizeQuestionAnswer, prepareRenderedQuestion, type DecisionContext, type PreparedQuestion, type QuestionAnswer, type QuestionCapabilities, type QuestionResponse } from './question-channel.js';
import { reduceElicitation, type ElicitationAction, type ElicitationState } from './elicitation.js';
import { resolveQuestion, type QuestionWording } from './question-catalog.js';
import type { Question } from './questions.js';

import { invalidateWrittenResults, missingDiscoveryWork, recordDiscoveryWork, type DiscoveryWork, type WorkEvent } from './discovery-work.js';

interface DiscoveryVisit {
  readonly work?: DiscoveryWork;
  readonly project?: string;
  readonly decisions?: readonly DiscoveryDecision[];
  readonly staleGroups?: readonly string[];
  readonly evidence?: readonly DiscoveryEvidence[];
  readonly research?: DiscoveryResearch;
  readonly session: string;
  readonly occurrence: number;
  readonly node: string;
  readonly revision?: string;
  readonly material?: string;
  readonly companions?: Readonly<Record<string, string>>;
  readonly selectedIdeaIds?: readonly string[];
  readonly approvedInstance?: string;
  readonly approvedOccurrence?: number;
  readonly elicitation?: ElicitationState;
  readonly elicitationEvents?: readonly string[];
  readonly decisionAnswer?: DiscoveryChoiceAnswer;
  readonly ideaGroup?: IdeaGroup;
}
export interface DiscoveryResearch { readonly sources: readonly string[]; readonly method: string; readonly workspace: string; readonly decisionRecord: string; readonly budget: number; readonly spent: number; readonly passes: readonly { readonly cost: number; readonly verification: boolean }[] }
export interface DiscoveryEvidence { readonly id: string; readonly finding: string; readonly source: string; readonly status: 'supported' | 'provisional' | 'contradicted' }
export type DiscoveryChoiceScope = 'delegated' | 'elicitation-methods' | 'elicitation-review';
export interface DiscoveryChoiceAnswer {
  readonly scope: DiscoveryChoiceScope;
  readonly answer: Extract<QuestionAnswer, { readonly kind: 'answer' }>;
}
export interface DiscoveryActive extends DiscoveryVisit { readonly phase: 'active' }
export interface DiscoveryWaiting extends DiscoveryVisit {
  readonly phase: 'waiting';
  readonly clarification?: string;
  readonly textFallback?: boolean;
  readonly choiceScope?: DiscoveryChoiceScope;
  readonly pending: Extract<PreparedQuestion, { readonly continuation: DecisionContext }>;
}
export interface DiscoveryPaused { readonly phase: 'paused'; readonly previous: DiscoveryActive | DiscoveryWaiting }
export type DiscoveryState = DiscoveryActive | DiscoveryWaiting | DiscoveryPaused;
export type DiscoveryEvent = { readonly kind: 'ask' | 'connect'; readonly capabilities: QuestionCapabilities; readonly language?: string; readonly wording?: QuestionWording }
  | { readonly kind: 'ask-choice'; readonly capabilities: QuestionCapabilities; readonly question: Question; readonly scope: DiscoveryChoiceScope; readonly acceptKey?: string; readonly ideaGroup?: IdeaGroup; readonly requiresEvidence?: readonly string[] }
  | { readonly kind: 'research-plan'; readonly plan: Omit<DiscoveryResearch, 'spent' | 'passes'>; readonly approvalInstance: string }
  | { readonly kind: 'research-pass'; readonly cost: number; readonly verification: boolean }
  | { readonly kind: 'research-evidence'; readonly evidence: DiscoveryEvidence }
  | WorkEvent
  | { readonly kind: 'answer'; readonly response: QuestionResponse; readonly revision?: string; readonly comments?: Readonly<Record<string, string>> }
  | { readonly kind: 'recover-input'; readonly instance: string; readonly reply: boolean }
  | { readonly kind: 'facts'; readonly facts: Readonly<{ clear?: boolean; discuss?: boolean; small?: boolean; design?: boolean }>; readonly context?: string }
  | { readonly kind: 'advance'; readonly revision?: string; readonly material?: string; readonly designPath?: string; readonly companions?: Readonly<Record<string, string>>; readonly selectedIdeaIds?: readonly string[] }
  | { readonly kind: 'review-revision'; readonly revision: string; readonly material: string; readonly designPath?: string; readonly companions?: Readonly<Record<string, string>>; readonly selectedIdeaIds?: readonly string[]; readonly changedDependencies?: readonly string[] }
  | { readonly kind: 'retry' }
  | { readonly kind: 'elicitation'; readonly session: string; readonly occurrence: number; readonly eventId: string; readonly action: ElicitationAction }
  | { readonly kind: 'pause' | 'resume' };
export interface DiscoveryGuidance { readonly node: string; readonly instruction: string; readonly directions: readonly string[]; readonly context?: string }
export type DiscoveryNext = { readonly kind: 'ready' | 'needs-input' | 'needs-custom' | 'waiting' | 'paused' | 'invalid-event'; readonly state: DiscoveryState; readonly guidance: DiscoveryGuidance }
  | { readonly kind: 'needs-clarification'; readonly state: DiscoveryWaiting; readonly guidance: DiscoveryGuidance; readonly custom: string }
  | { readonly kind: 'interaction-failure'; readonly state: DiscoveryActive; readonly guidance: DiscoveryGuidance; readonly reason: string }
  | { readonly kind: 'recovery'; readonly state: unknown; readonly instruction: string };

const INSTRUCTIONS: Readonly<Record<string, string>> = Object.freeze({
  context: 'Understand the request and its context.', conversation: 'Discuss one focused question at a time.',
  elicitation: 'Explore the decision with the relevant technique.', 'after-elicitation': 'Review the result and choose a direction.',
  playback: 'Play back the understanding for the user.', sizing: 'Determine the scope of the work.',
  design: 'Save the written design and show its content or accessible link and revision to the user.',
  review: 'Do you approve this design?', complete: 'Discovery is complete. The user approved the shown design revision.',
});
const guidance = (node: DiscoveryNode): DiscoveryGuidance => ({ node: node.id, instruction: INSTRUCTIONS[node.id] ?? 'Recover the discovery state.', directions: node.directions.map((item) => item.target) });
const instance = (state: DiscoveryVisit): string => JSON.stringify([
  state.session, state.occurrence, state.revision ?? null,
  ...(state.material === undefined ? [] : [sha256(state.material)]),
  ...(state.companions === undefined ? [] : [sha256(JSON.stringify(Object.entries(state.companions).sort(([a], [b]) => a.localeCompare(b))))]),
]);
const hasMaterial = <T extends { readonly revision?: string; readonly material?: string }>(visit: T): visit is T & { readonly revision: string; readonly material: string } =>
  Boolean(visit.revision?.trim() && visit.material?.trim());
const savedWork = (visit: DiscoveryVisit): Pick<DiscoveryVisit, 'work' | 'project' | 'decisions' | 'staleGroups' | 'evidence' | 'research'> => ({
  ...(visit.work === undefined ? {} : { work: visit.work }),
  ...(visit.project === undefined ? {} : { project: visit.project }),
  ...(visit.decisions === undefined ? {} : { decisions: visit.decisions }),
  ...(visit.staleGroups === undefined ? {} : { staleGroups: visit.staleGroups }),
  ...(visit.evidence === undefined ? {} : { evidence: visit.evidence }),
  ...(visit.research === undefined ? {} : { research: visit.research }),
});
const changedCompanions = (before: Readonly<Record<string, string>> = {}, after: Readonly<Record<string, string>> = {}): readonly string[] =>
  [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((path) => before[path] !== after[path]);
const savedMaterial = (visit: Pick<DiscoveryVisit, 'revision' | 'material' | 'companions' | 'selectedIdeaIds'>): Pick<DiscoveryVisit, 'revision' | 'material' | 'companions' | 'selectedIdeaIds'> =>
  hasMaterial(visit) ? { revision: visit.revision, material: visit.material, ...(visit.companions === undefined ? {} : { companions: structuredClone(visit.companions) }), ...(visit.selectedIdeaIds === undefined ? {} : { selectedIdeaIds: [...visit.selectedIdeaIds] }) } : {};
export const reviewHeading = (visit: DiscoveryVisit): string => `${visit.material} (\`${visit.revision}\`)\n\n`;
const reviewRecovery = 'Show the saved design or its accessible link and revision. Provide both material and revision to review it.';
const equalStrings = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((value, index) => value === b[index]);
const validDirection = (state: DiscoveryWaiting, node: DiscoveryNode): boolean => {
  const { pending } = state;
  const question = pending.question;
  const saved = pending.continuation.question;
  return question.kind === 'single' && saved.kind === 'single' && question.explanation === saved.explanation
    && question.allowOther === saved.allowOther && question.options.length === saved.options.length && question.options.length === pending.displayedKeys.length
    && question.options.every((option, index) => option.key === saved.options[index]?.key && option.label === saved.options[index]?.label
      && option.description === saved.options[index]?.description && option.recommended === saved.options[index]?.recommended && option.group === saved.options[index]?.group)
    && question.options.every((option, index) => option.key === pending.displayedKeys[index])
    && equalStrings(pending.displayedKeys, pending.continuation.displayedKeys)
    && equalStrings(pending.displayedKeys, node.directions.map((direction) => direction.target))
    && equalStrings(pending.answerForms, ['single-key', 'custom'])
    && pending.instance === instance(state) && pending.continuation.instance === pending.instance
    && pending.kind === pending.continuation.channel && !pending.continuation.answered
    && (pending.continuation.pendingCustomKeys === undefined || pending.continuation.pendingCustomKeys.length === 0)
    && (state.node !== 'review' || hasMaterial(state) && question.explanation.startsWith(reviewHeading(state)));
};
export const isDiscoveryChoiceScope = (value: unknown): value is DiscoveryChoiceScope =>
  value === 'delegated' || value === 'elicitation-methods' || value === 'elicitation-review';
const validChoiceScope = (node: string, scope: DiscoveryChoiceScope): boolean => scope === 'delegated' ? true : node === 'elicitation';
const validPending = (state: DiscoveryWaiting, node: DiscoveryNode): boolean => state.choiceScope === undefined
  ? validDirection(state, node)
  : validChoiceScope(node.id, state.choiceScope) && state.pending.instance === instance(state)
    && state.pending.continuation.instance === state.pending.instance && state.pending.kind === state.pending.continuation.channel
    && !state.pending.continuation.answered;
const selectedIdeasMatch = (state: DiscoveryVisit): boolean => {
  const groups = (state.decisions ?? []).filter((decision) => decision.ideaGroup !== undefined);
  const latest = groups.filter((decision, index) => !groups.slice(index + 1).some((later) => later.ideaGroup?.id === decision.ideaGroup?.id));
  const selected = latest.flatMap((decision) => decision.selectedIdeas ?? []);
  return latest.length === 0 || state.selectedIdeaIds !== undefined && new Set(state.selectedIdeaIds).size === state.selectedIdeaIds.length
    && selected.length === state.selectedIdeaIds.length && selected.every((id) => state.selectedIdeaIds?.includes(id));
};
const prepare = (state: DiscoveryActive, node: DiscoveryNode, event: Extract<DiscoveryEvent, { kind: 'ask' | 'connect' }>): DiscoveryNext => {
  const missing = node.id === 'review' && !selectedIdeasMatch(state) ? 'Record the selected idea IDs included in this design.'
    : node.id === 'review' && (state.staleGroups?.length ?? 0) > 0 ? 'Review the changed idea groups before approving the design.'
    : node.id === 'review' ? missingDiscoveryWork(state.work, state) : undefined;
  const item = resolveQuestion('discovery.direction', { language: event.language ?? 'en', instruction: INSTRUCTIONS[node.id] ?? '', directions: node.directions, ...(event.wording === undefined ? {} : { wording: event.wording }) });
  switch (true) {
    case !item.ok: return { kind: 'recovery', state, instruction: `Resolve question wording: ${item.reason}.` };
    case missing !== undefined: return { kind: 'recovery', state, instruction: missing };
    case state.node === 'review' && !hasMaterial(state): return { kind: 'recovery', state, instruction: reviewRecovery };
    default: {
      const question = node.id === 'review' ? { ...item.question, explanation: reviewHeading(state) + item.question.explanation } : item.question;
      const context: DecisionContext = { instance: instance(state), question, displayedKeys: node.directions.map((direction) => direction.target), answered: false, channel: 'needs-input' };
      const pending = prepareRenderedQuestion(context, event.capabilities, true);
      return pending.kind === 'invalid' ? { kind: 'recovery', state, instruction: 'Correct the decision context.' }
        : { kind: pending.kind === 'needs-input' ? 'needs-input' : 'waiting', state: { ...state, phase: 'waiting', pending }, guidance: guidance(node) };
    }
  }
};
const unchanged = (state: DiscoveryState, node: DiscoveryNode, kind: 'ready' | 'needs-input' | 'needs-custom' | 'waiting' | 'paused' | 'invalid-event'): DiscoveryNext => ({ kind, state, guidance: guidance(node) });
const methodActions: readonly string[] = ['@reshuffle', '@list-all'];
const offeredMethods = (state: DiscoveryActive, scope: DiscoveryChoiceScope, question: Question) => {
  switch (scope) {
    case 'delegated': return { ok: true as const, value: state.elicitation };
    case 'elicitation-review': return state.elicitation?.kind === 'reviewing' && question.kind === 'confirm'
      ? { ok: true as const, value: state.elicitation } : { ok: false as const };
    case 'elicitation-methods': return question.kind === 'several'
      ? reduceElicitation(state.elicitation, { kind: 'offer', methods: question.options.flatMap(({ key }) =>
        key === undefined || methodActions.includes(key) ? [] : [key]) }) : { ok: false as const };
  }
};
const validGroup = (group: IdeaGroup, keys: readonly string[]): boolean => group !== null && typeof group === 'object' && typeof group.id === 'string' && group.id.trim().length > 0
  && typeof group.designRevision === 'string' && group.designRevision.trim().length > 0
  && typeof group.companions === 'object' && group.companions !== null && Object.values(group.companions).every((value) => typeof value === 'string' && value.trim().length > 0)
  && typeof group.dependencies === 'object' && group.dependencies !== null && keys.every((key) => Array.isArray(group.dependencies[key])
    && group.dependencies[key]?.every((value) => typeof value === 'string' && value.trim().length > 0));
const prepareChoice = (state: DiscoveryActive, node: DiscoveryNode, event: Extract<DiscoveryEvent, { kind: 'ask-choice' }>): DiscoveryNext => {
  const { scope, acceptKey } = event;
  const missingEvidence = event.requiresEvidence?.find((id) => [...(state.evidence ?? [])].reverse().find((item) => item.id === id)?.status !== 'supported');
  if (missingEvidence !== undefined) return { kind: 'recovery', state, instruction: `Gather supported evidence for ${missingEvidence} before this choice.` };
  const question = scope === 'elicitation-methods' && event.question.kind === 'several'
    ? { ...event.question, continueLabel: 'Proceed without selecting methods' } : event.question;
  const displayedKeys = question.kind === 'confirm' ? [acceptKey ?? 'apply', 'reject'] : question.options.flatMap(({ key }) => key === undefined ? [] : [key]);
  const continuation: DecisionContext = { instance: instance(state), question, displayedKeys, answered: false,
    channel: 'needs-input', ...(question.kind === 'confirm' ? { acceptKey: acceptKey ?? 'apply' } : {}) };
  const offered = offeredMethods(state, scope, question);
  const pending = prepareRenderedQuestion(continuation, event.capabilities, true);
  return !validChoiceScope(node.id, scope) || node.id === 'complete' && (scope !== 'delegated' || (question.kind !== 'confirm' && question.kind !== 'single') || event.ideaGroup !== undefined) || !offered.ok || pending.kind === 'invalid'
    || event.ideaGroup !== undefined && (scope !== 'delegated' || question.kind !== 'several' || displayedKeys.length > 4
      || !validGroup(event.ideaGroup, displayedKeys) || state.revision !== undefined && event.ideaGroup?.designRevision !== state.revision)
    ? unchanged(state, node, 'invalid-event')
    : unchanged({ ...state, phase: 'waiting', choiceScope: scope, pending,
      ...(state.node === 'complete' ? { approvedOccurrence: state.approvedOccurrence ?? state.occurrence - 1 } : {}),
      ...(event.ideaGroup === undefined ? {} : { ideaGroup: structuredClone(event.ideaGroup) }),
      ...(offered.value === undefined ? {} : { elicitation: offered.value }) }, node, pending.kind === 'needs-input' ? 'needs-input' : 'waiting');
};
const recoverInput = (state: DiscoveryWaiting, node: DiscoveryNode, event: Extract<DiscoveryEvent, { kind: 'recover-input' }>): DiscoveryNext => {
  const pending = prepareRenderedQuestion(state.pending.continuation,
    { native: null, canvas: null, reply: event.reply }, true);
  switch (true) {
    case (state.pending.kind !== 'native' && state.pending.kind !== 'canvas') || event.instance !== state.pending.instance:
      return unchanged(state, node, 'invalid-event');
    case pending.kind === 'invalid': return unchanged(state, node, 'invalid-event');
    default: return unchanged({ ...state, pending, textFallback: true }, node, pending.kind === 'needs-input' ? 'needs-input' : 'waiting');
  }
};
const chosenMethod = (answer: DiscoveryChoiceAnswer['answer']): ElicitationAction | undefined => {
  switch (true) {
    case answer.custom !== null: return undefined;
    case answer.keys.length === 0: return { kind: 'proceed' };
    case answer.keys.some((key) => methodActions.includes(key)): return undefined;
    default: return { kind: 'choose', methods: answer.keys };
  }
};
const choiceAction = ({ scope, answer }: DiscoveryChoiceAnswer): ElicitationAction | undefined => {
  switch (scope) {
    case 'delegated': return undefined;
    case 'elicitation-methods': return chosenMethod(answer);
    case 'elicitation-review': return answer.consent === null ? undefined : { kind: answer.consent === 'accepted' ? 'apply' : 'reject' };
  }
};
const answerChoice = (state: DiscoveryWaiting, node: DiscoveryNode, choice: DiscoveryChoiceAnswer, response: QuestionResponse, comments?: Readonly<Record<string, string>>): DiscoveryNext => {
  const { pending, choiceScope, clarification, ideaGroup, ...visit } = state;
  const action = choiceAction(choice);
  const change = action === undefined ? { ok: true as const, value: state.elicitation } : reduceElicitation(state.elicitation, action);
  const mixedAction = choice.scope === 'elicitation-methods' && (choice.answer.keys.length > 1 || choice.answer.custom !== null)
    && choice.answer.keys.some((key) => methodActions.includes(key));
  return !change.ok || mixedAction
    ? unchanged(state, node, 'invalid-event')
    : unchanged({ ...visit, phase: 'active', occurrence: state.occurrence + 1, decisionAnswer: choice, decisions: [...(state.decisions ?? []), recordDecision(state, response, choice.answer, comments)],
      ...(ideaGroup === undefined ? {} : { staleGroups: (state.staleGroups ?? []).filter((id) => id !== ideaGroup.id) }),
      ...(change.value === undefined ? {} : { elicitation: change.value }) }, node, 'ready');
};
const customFollowup = (state: DiscoveryWaiting, node: DiscoveryNode, keys: readonly string[]): DiscoveryNext => {
  const next = { ...state, occurrence: state.occurrence + 1 };
  const pending = { ...state.pending, instance: instance(next),
    continuation: { ...state.pending.continuation, instance: instance(next), pendingCustomKeys: keys } };
  return Number.isSafeInteger(next.occurrence) ? unchanged({ ...next, pending }, node, 'needs-custom')
    : unchanged(state, node, 'invalid-event');
};
const explicitDesignApprovals: ReadonlySet<string> = new Set([
  'approve this design', 'i approve this design', 'i approve the design',
  'i approve the revised design', 'i approve this revised design',
]);
const acceptsDesignText = (state: DiscoveryWaiting, response: QuestionResponse, custom: string): boolean =>
  state.node === 'review' && state.choiceScope === undefined && response.channel === 'text'
  && state.pending.continuation.pendingCustomKeys === undefined
  && explicitDesignApprovals.has(custom.trim().toLowerCase().replace(/[.!]$/, ''));

const respond = (state: DiscoveryWaiting, node: DiscoveryNode, event: Extract<DiscoveryEvent, { kind: 'answer' }>): DiscoveryNext => {
  const answer = normalizeQuestionAnswer(state.pending.continuation, event.response);
  const target = answer.kind !== 'answer' ? undefined
    : answer.custom === null ? answer.keys.length === 1 ? answer.keys[0] : undefined
      : acceptsDesignText(state, event.response, answer.custom) ? 'complete' : undefined;
  const valid = event.revision === state.revision && target !== undefined && node.directions.some((item) => item.target === target);
  const validComments = event.comments === undefined || state.ideaGroup !== undefined && typeof event.comments === 'object' && event.comments !== null && !Array.isArray(event.comments)
    && Object.entries(event.comments).every(([key, value]) => state.pending.displayedKeys.includes(key) && typeof value === 'string' && value.trim().length > 0);
  switch (true) {
    case !validComments: return unchanged(state, node, 'invalid-event');
    case event.revision !== state.revision: return unchanged(state, node, 'invalid-event');
    case answer.kind === 'needs-custom': return customFollowup(state, node, answer.keys);
    case state.choiceScope !== undefined && answer.kind === 'answer': return answerChoice(state, node, { scope: state.choiceScope, answer }, event.response, event.comments);
    case valid && answer.kind === 'answer': return nextDiscovery({ ...savedWork(state), decisions: [...(state.decisions ?? []), recordDecision(state, event.response, answer)], session: state.session, occurrence: state.occurrence + 1, node: target, phase: 'active',
      ...(node.id === 'review' && target === 'design' && state.work !== undefined ? { work: invalidateWrittenResults(state.work) } : {}),
      ...(target === 'complete' ? { ...savedMaterial(state), approvedInstance: state.pending.instance, approvedOccurrence: state.occurrence } : {}) });
    case answer.kind === 'answer' && answer.custom !== null: return { kind: 'needs-clarification', state: { ...state, clarification: answer.custom }, guidance: guidance(node), custom: answer.custom };
    default: return unchanged(state, node, 'invalid-event');
  }
};
const advance = (state: DiscoveryActive, node: DiscoveryNode, event: Extract<DiscoveryEvent, { kind: 'advance' }>): DiscoveryNext => {
  const [only] = node.directions;
  const missing = only?.target === 'review' ? missingDiscoveryWork(state.work) : undefined;
  return state.node === 'elicitation' && state.elicitation?.kind !== 'done' ? { kind: 'interaction-failure', state, guidance: guidance(node), reason: 'elicitation-incomplete' }
    : node.directions.length !== 1 || only === undefined ? unchanged(state, node, 'invalid-event')
    : missing !== undefined ? { kind: 'recovery', state, instruction: missing }
    : only.target === 'review' && !hasMaterial(event) ? { kind: 'recovery', state, instruction: reviewRecovery }
      : nextDiscovery({ ...savedWork(state), session: state.session, occurrence: state.occurrence + 1, node: only.target, phase: 'active', ...(only.target === 'review' ? savedMaterial(event) : {}) });
};
const elicitation = (state: DiscoveryActive, node: DiscoveryNode, event: Extract<DiscoveryEvent, { kind: 'elicitation' }>): DiscoveryNext => {
  const result = event.session === state.session && event.occurrence === state.occurrence && event.eventId.trim().length > 0 && !state.elicitationEvents?.includes(event.eventId)
    ? reduceElicitation(state.elicitation, event.action) : { ok: false as const, reason: 'stale-event' };
  return result.ok ? { kind: 'ready', state: { ...state, elicitation: result.value, elicitationEvents: [...(state.elicitationEvents ?? []), event.eventId] }, guidance: guidance(node) }
    : { kind: 'interaction-failure', state, guidance: guidance(node), reason: result.reason };
};
const factualTarget = (node: string, facts: Extract<DiscoveryEvent, { kind: 'facts' }>['facts']): string | null => {
  switch (node) {
    case 'context': return facts.small !== undefined || facts.design !== undefined ? null : facts.clear === true && facts.discuss === false ? 'design' : facts.clear === false && facts.discuss === true ? 'conversation' : null;
    case 'sizing': return facts.clear !== undefined || facts.discuss !== undefined ? null : typeof facts.small === 'boolean' && typeof facts.design === 'boolean' && facts.small !== facts.design ? 'design' : null;
    default: return null;
  }
};
const fromFacts = (state: DiscoveryActive, node: DiscoveryNode, event: Extract<DiscoveryEvent, { kind: 'facts' }>): DiscoveryNext => {
  const target = factualTarget(node.id, event.facts);
  if (target === null || !node.directions.some((direction) => direction.target === target)) return { kind: 'recovery', state, instruction: 'Provide consistent facts for this step.' };
  const next = nextDiscovery({ ...savedWork(state), session: state.session, occurrence: state.occurrence + 1, node: target, phase: 'active' });
  return next.kind === 'ready' && event.context !== undefined ? { ...next, guidance: { ...next.guidance, context: event.context } } : next;
};

/** Accept the native owner's actual design output; intermediate conversation nodes are not completion conditions. */
export function stageNativeDesign(state: DiscoveryState, design: Readonly<{ revision: string; material: string; companions?: Readonly<Record<string, string>>; selectedIdeaIds?: readonly string[] }>): DiscoveryNext {
  return state.phase === 'paused' ? { kind: 'recovery', state, instruction: 'Resume the saved Discovery session before presenting its design.' } : stageActiveNativeDesign(state, design);
}
function stageActiveNativeDesign(state: DiscoveryActive | DiscoveryWaiting, design: Readonly<{ revision: string; material: string; companions?: Readonly<Record<string, string>>; selectedIdeaIds?: readonly string[] }>): DiscoveryNext {
  const candidate = { ...design, ...(design.companions === undefined && state.companions !== undefined ? { companions: state.companions } : {}), ...(design.selectedIdeaIds === undefined && state.selectedIdeaIds !== undefined ? { selectedIdeaIds: state.selectedIdeaIds } : {}) };
  switch (true) {
    case state.node === 'complete': return { kind: 'recovery', state, instruction: 'Resume the approved design and its native handoff; do not replace an accepted design implicitly.' };
    case state.phase === 'waiting' && (state.node !== 'review' || state.choiceScope !== undefined):
      return { kind: 'recovery', state, instruction: 'Resolve the recorded decision before presenting the design.' };
    case state.work === undefined || !hasMaterial(design): return { kind: 'recovery', state, instruction: 'Restore the selected Discovery mode and the actual saved design.' };
    case state.node === 'review' && state.revision === candidate.revision && state.material === candidate.material
      && changedCompanions(state.companions, candidate.companions).length === 0 && equalStrings(state.selectedIdeaIds ?? [], candidate.selectedIdeaIds ?? []): return nextDiscovery(state);
    case state.node === 'review': return nextDiscovery(state, { kind: 'review-revision', ...candidate });
    default: return nextDiscovery({ ...savedWork(state), session: state.session, occurrence: state.occurrence + 1,
      node: 'review', phase: 'active', ...candidate });
  }
}

/** Resolve one explicit event without persistence, presentation, or execution effects. */
export const nextDiscovery = (state: DiscoveryState | undefined, event?: DiscoveryEvent): DiscoveryNext => {
  if (state === undefined) return { kind: 'recovery', state, instruction: 'Restore or start a discovery session.' };
  if (state.phase === 'paused') {
    const result = resolveDiscoveryStep(state.previous.node);
    return result.kind === 'invalid-state' ? { kind: 'recovery', state, instruction: 'Restore a valid discovery step.' }
      : event?.kind === 'resume' ? nextDiscovery(state.previous) : unchanged(state, result.node, event === undefined ? 'paused' : 'invalid-event');
  }
  // An already-active session is resumed by reading its current step, not by advancing it.
  if (event?.kind === 'resume') return nextDiscovery(state);
  const result = resolveDiscoveryStep(state.node);
  if (result.kind === 'invalid-state') return { kind: 'recovery', state, instruction: 'Restore a valid discovery step.' };
  if (!state.session || !Number.isSafeInteger(state.occurrence) || state.occurrence < 0) return { kind: 'recovery', state, instruction: 'Restore the session and step occurrence.' };
  if (state.node === 'complete' && (!selectedIdeasMatch(state) || (state.staleGroups?.length ?? 0) > 0 || !hasMaterial(state) || missingDiscoveryWork(state.work, state) !== undefined || state.approvedInstance !== instance({ ...state, occurrence: state.approvedOccurrence ?? state.occurrence - 1 })))
    return { kind: 'recovery', state, instruction: 'Restore the matching design and its approval, or show the saved design for review.' };
  if (state.phase === 'waiting' && (!validPending(state, result.node)
    || state.choiceScope === undefined && state.node === 'review' && missingDiscoveryWork(state.work, state) !== undefined))
    return { kind: 'recovery', state, instruction: 'Restore the decision shown for this session and revision.' };
  if (event?.kind === 'pause') return unchanged({ phase: 'paused', previous: state }, result.node, 'paused');
  if (event?.kind === 'review-revision' && (state.node === 'review' || state.node === 'complete') && hasMaterial(event) && (event.revision !== state.revision || event.material !== state.material || changedCompanions(state.companions, event.companions).length > 0 || (event.changedDependencies?.length ?? 0) > 0 || event.selectedIdeaIds !== undefined && !equalStrings(event.selectedIdeaIds, state.selectedIdeaIds ?? [])))
    return nextDiscovery({ ...savedWork(state), session: state.session, occurrence: state.occurrence + 1, node: 'review', phase: 'active', revision: event.revision, material: event.material, ...(event.companions === undefined ? {} : { companions: structuredClone(event.companions) }), ...((event.selectedIdeaIds ?? state.selectedIdeaIds) === undefined ? {} : { selectedIdeaIds: [...(event.selectedIdeaIds ?? state.selectedIdeaIds ?? [])] }),
      staleGroups: [...new Set([...(state.staleGroups ?? []), ...(state.decisions ?? []).flatMap((decision, index, decisions) => decision.ideaGroup === undefined || decisions.slice(index + 1).some((later) => later.ideaGroup?.id === decision.ideaGroup?.id) ? []
        : decision.displayedKeys.some((key) => (event.selectedIdeaIds !== undefined && event.selectedIdeaIds.includes(key) !== (decision.selectedIdeas ?? []).includes(key)) ||
          decision.ideaGroup?.dependencies[key]?.some((dependency) => [...changedCompanions(state.companions, event.companions), ...(event.changedDependencies ?? [])].includes(dependency))) ? [decision.ideaGroup.id] : [])])],
      ...(state.work === undefined ? {} : { work: invalidateWrittenResults(state.work) }) });
  if (state.phase === 'waiting') {
    if (event?.kind === 'retry') {
      const { pending, clarification, choiceScope, ideaGroup, textFallback, ...visit } = state;
      return nextDiscovery({ ...visit, occurrence: state.occurrence + 1, phase: 'active' });
    }
    if (state.clarification !== undefined) return event === undefined ? { kind: 'needs-clarification', state, guidance: guidance(result.node), custom: state.clarification } : unchanged(state, result.node, 'invalid-event');
    if (event?.kind === 'recover-input') return recoverInput(state, result.node, event);
    if (event?.kind === 'answer') return respond(state, result.node, event);
    if (event?.kind === 'connect' && state.pending.kind === 'needs-input') {
      const pending = prepareRenderedQuestion(state.pending.continuation, state.textFallback === true
        ? { native: null, canvas: null, reply: event.capabilities.reply } : event.capabilities, true);
      return pending.kind === 'invalid' ? unchanged(state, result.node, 'invalid-event') :
        { kind: pending.kind === 'needs-input' ? 'needs-input' : 'waiting', state: { ...state, pending }, guidance: guidance(result.node) };
    }
    return unchanged(state, result.node, event === undefined ? state.pending.continuation.pendingCustomKeys !== undefined ? 'needs-custom' : state.pending.kind === 'needs-input' ? 'needs-input' : 'waiting' : 'invalid-event');
  }
  if (event?.kind === 'research-plan') {
    const plan = event.plan;
    return plan !== null && typeof plan === 'object' && Array.isArray(plan.sources) && plan.sources.length > 0
      && plan.sources.every((value) => typeof value === 'string' && value.trim().length > 0)
      && [plan.method, plan.workspace, plan.decisionRecord].every((value) => typeof value === 'string' && value.trim().length > 0)
      && Number.isSafeInteger(plan.budget) && plan.budget >= (state.research?.spent ?? 0)
      && (state.decisions ?? []).some((decision) => decision.instance === event.approvalInstance && decision.question.kind === 'confirm'
        && decision.question.explanation === `Approve research plan ${JSON.stringify(plan)}` && decision.answer.consent === 'accepted')
      ? unchanged({ ...state, research: { ...structuredClone(plan), spent: state.research?.spent ?? 0, passes: state.research?.passes ?? [] } }, result.node, 'ready')
      : unchanged(state, result.node, 'invalid-event');
  }
  if (event?.kind === 'research-pass') {
    const research = state.research;
    return research !== undefined && Number.isSafeInteger(event.cost) && event.cost > 0 && typeof event.verification === 'boolean'
      && research.spent + event.cost <= research.budget
      ? unchanged({ ...state, research: { ...research, spent: research.spent + event.cost, passes: [...research.passes, { cost: event.cost, verification: event.verification }] } }, result.node, 'ready')
      : { kind: 'recovery', state, instruction: 'Record a research plan and an authorized budget before this pass.' };
  }
  if (event?.kind === 'research-evidence') {
    const value = event.evidence;
    return value !== null && typeof value === 'object' && typeof value.id === 'string' && value.id.trim().length > 0
      && typeof value.finding === 'string' && value.finding.trim().length > 0 && typeof value.source === 'string' && value.source.trim().length > 0
      && ['supported', 'provisional', 'contradicted'].includes(value.status)
      ? unchanged({ ...state, evidence: [...(state.evidence ?? []), structuredClone(value)] }, result.node, 'ready')
      : unchanged(state, result.node, 'invalid-event');
  }
  if ((event?.kind === 'select-skills' || event?.kind === 'skill-result' || event?.kind === 'stage-review') && state.node !== 'complete') {
    const change = recordDiscoveryWork(state.work, event, state.node === 'review' ? state : {});
    if (!change.ok) return { kind: 'recovery', state, instruction: change.instruction };
    const updated = { ...state, work: change.work };
    return event.kind === 'skill-result' && event.status === 'failed'
      ? { kind: 'recovery', state: updated, instruction: event.recovery }
      : unchanged(updated, result.node, 'ready');
  }
  return event?.kind === 'ask' && (state.node === 'elicitation' || result.node.directions.length === 1) ? unchanged(state, result.node, 'invalid-event')
    : event?.kind === 'ask' ? prepare(state, result.node, event)
    : event?.kind === 'ask-choice' ? prepareChoice(state, result.node, event)
    : event?.kind === 'advance' ? advance(state, result.node, event)
    : event?.kind === 'facts' ? fromFacts(state, result.node, event)
    : event?.kind === 'elicitation' && state.node === 'elicitation' ? elicitation(state, result.node, event)
    : unchanged(state, result.node, event === undefined ? 'ready' : 'invalid-event');
};
