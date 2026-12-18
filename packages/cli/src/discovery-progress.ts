import { object, text } from '@agent-plugins/project';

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
      return value.next === 'review-story-postflight' && text(value.evidence)
        ? { step: value.step, next: value.next, id, evidence: value.evidence } : null;
    case 'reviewed':
      return value.next === 'delivery' && value.authorization === 'delivery-required' && text(value.evidence)
        ? { step: value.step, next: value.next, id, evidence: value.evidence, authorization: value.authorization } : null;
    case 'done':
      return text(value.evidence) ? { step: value.step, id, evidence: value.evidence } : null;
    default: return null;
  }
};
