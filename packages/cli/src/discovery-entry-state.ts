import type { DiscoveryOperation, PendingChoice } from '@agent-plugins/workflows';
import { isDiscoveryOperation } from '@agent-plugins/workflows';
import { object, text } from '@agent-plugins/project';

type WorkScope = { readonly ref: string; readonly title: string; readonly language: string; readonly ordinal: number };
export type DiscoveryEntry = WorkScope & (
  | { readonly step: 'mode'; readonly decision: PendingChoice; readonly clarification?: string }
  | { readonly step: 'extras'; readonly mode: DiscoveryOperation; readonly decision: PendingChoice }
  | { readonly step: 'selected'; readonly mode: DiscoveryOperation; readonly custom?: string }
);

export const isDiscoveryEntry = (value: unknown): value is DiscoveryEntry => object(value)
  && text(value.ref) && text(value.title) && text(value.language) && typeof value.ordinal === 'number'
  && Number.isSafeInteger(value.ordinal) && value.ordinal >= 0
  && (value.step === 'mode' && isPending(value.decision)
    || value.step === 'extras' && isDiscoveryOperation(value.mode) && isPending(value.decision)
    || value.step === 'selected' && isDiscoveryOperation(value.mode) && (value.custom === undefined || text(value.custom)));

const isPending = (value: unknown): boolean => object(value) && text(value.instance) && object(value.question) && object(value.continuation)
  && value.instance === value.continuation.instance && Array.isArray(value.displayedKeys) && Array.isArray(value.answerForms)
  && (value.kind === 'text' || value.kind === 'canvas' || value.kind === 'native' || value.kind === 'needs-input') && value.kind === value.continuation.channel;
