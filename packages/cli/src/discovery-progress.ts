import { object, text } from '@agent-plugins/project';
import type { DiscoveryState } from '@agent-plugins/workflows';

/** Accept only the workflow stages the plugin can return for an active Story. */
export const discoveryProgress = (value: unknown, id: string): Record<string, unknown> | null => {
  if (!object(value) || value.kind !== 'story-progress' || value.id !== id) return null;
  switch (value.step) {
    case 'published':
      return value.next === 'story-readiness' ? { step: value.step, next: value.next, id } : null;
    case 'ready':
      return value.next === 'start-ticket' && value.authorization === 'implementation-start-required' && text(value.evidence)
        ? { step: value.step, next: value.next, id, evidence: value.evidence, authorization: value.authorization } : null;
    case 'in-progress':
      return value.next === 'implement-work' ? { step: value.step, next: value.next, id } : null;
    case 'implementation-verified':
      return (value.next === 'review-story-preflight' || value.next === 'review-story-postflight') && text(value.evidence)
        ? { step: value.step, next: value.next, id, evidence: value.evidence } : null;
    case 'reviewed':
      return value.next === 'delivery' && value.authorization === 'delivery-required' && text(value.evidence)
        ? { step: value.step, next: value.next, id, evidence: value.evidence, authorization: value.authorization } : null;
    case 'done':
      return text(value.evidence) ? { step: value.step, id, evidence: value.evidence } : null;
    default: return null;
  }
};


type DiscoveryStage = DiscoveryState;
const stages: Readonly<Record<string, { readonly name: string; readonly current: string; readonly next: string }>> = {
  context: { name: 'Context', current: 'Understand the request.', next: 'Choose how to explore it.' },
  conversation: { name: 'Conversation', current: 'Discuss the request.', next: 'Choose the next focused question or play back understanding.' },
  elicitation: { name: 'Exploration', current: 'Explore the decision.', next: 'Review the result.' },
  'after-elicitation': { name: 'Result review', current: 'Review the result.', next: 'Choose whether to continue or play back understanding.' },
  playback: { name: 'Playback', current: 'Play back the understanding.', next: 'Choose whether to continue or size the work.' },
  sizing: { name: 'Sizing', current: 'Determine the scope.', next: 'Choose the appropriate design path.' },
  design: { name: 'Design', current: 'Prepare the design.', next: 'Review the saved design and revision.' },
  review: { name: 'Review', current: 'Review the design.', next: 'Decide whether to revise or approve it.' },
  complete: { name: 'Discovery', current: 'The shown design was approved.', next: 'Prepare a work-item preview.' },
};
const visit = (state: DiscoveryStage): Exclude<DiscoveryStage, { readonly phase: 'paused' }> => state.phase === 'paused' ? state.previous : state;
/** Report changes once; a read or retry of the same stage adds no duplicate status. */
export const discoveryTransition = (previous: DiscoveryStage, current: DiscoveryStage) => {
  const before = visit(previous);
  const after = visit(current);
  const stage = stages[after.node];
  const prior = stages[before.node];
  return before.node === after.node || stage === undefined || prior === undefined ? null
    : { completed: `${prior.name} step completed.`, current: stage.current, next: stage.next };
};
