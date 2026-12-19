import type { PreparedQuestion, DecisionContext, QuestionAnswer, QuestionResponse } from './question-channel.js';

export interface IdeaGroup { readonly id: string; readonly designRevision: string; readonly companions: Readonly<Record<string, string>>; readonly dependencies: Readonly<Record<string, readonly string[]>> }

/** The exact decision and response retained with its discovery session. */
export interface DiscoveryDecision {
  readonly session: string;
  readonly project?: string;
  readonly node: string;
  readonly revision?: string;
  readonly instance: string;
  readonly question: DecisionContext['question'];
  readonly displayedKeys: readonly string[];
  readonly channel: DecisionContext['channel'];
  readonly response: QuestionResponse;
  readonly ideaGroup?: IdeaGroup;
  readonly comments?: Readonly<Record<string, string>>;
  readonly selectedIdeas?: readonly string[];
  readonly rejectedIdeas?: readonly string[];
  readonly answer: Extract<QuestionAnswer, { readonly kind: 'answer' }>;
}

export const recordDecision = (context: {
  readonly session: string; readonly project?: string; readonly node: string; readonly revision?: string;
  readonly ideaGroup?: IdeaGroup;
  readonly pending: Extract<PreparedQuestion, { readonly continuation: DecisionContext }>;
}, response: QuestionResponse, answer: DiscoveryDecision['answer'], comments?: Readonly<Record<string, string>>): DiscoveryDecision => structuredClone({
  session: context.session, ...(context.project === undefined ? {} : { project: context.project }), node: context.node,
  ...(context.revision === undefined ? {} : { revision: context.revision }), instance: context.pending.instance,
  question: context.pending.question, displayedKeys: context.pending.displayedKeys, channel: context.pending.continuation.channel,
  response, answer, ...(comments === undefined ? {} : { comments }), ...(context.ideaGroup === undefined ? {} : { ideaGroup: context.ideaGroup,
    selectedIdeas: answer.keys, rejectedIdeas: context.pending.displayedKeys.filter((key) => !answer.keys.includes(key)) }),
});
