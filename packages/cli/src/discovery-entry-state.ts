import type { DraftSource } from './discovery-draft-source.js';
import type { DiscoveryOperation, PendingChoice } from '@agent-plugins/workflows';
import { isDiscoveryOperation } from '@agent-plugins/workflows';
import { object, text } from '@agent-plugins/project';

export type EntrySource = { readonly provider: string; readonly kind: string; readonly state: string; readonly description: string; readonly requestedRef?: string; readonly trackerScope?: string; readonly deliveryLimit?: string; readonly draft?: DraftSource };
type WorkScope = { readonly ref: string; readonly title: string; readonly language: string; readonly ordinal: number; readonly source?: EntrySource };
export type DiscoveryEntry = WorkScope & (
  | { readonly step: 'mode'; readonly decision: PendingChoice; readonly clarification?: string }
  | { readonly step: 'extras'; readonly mode: DiscoveryOperation; readonly decision: PendingChoice }
  | { readonly step: 'selected'; readonly mode: DiscoveryOperation; readonly custom?: string }
);

export const isDiscoveryEntry = (value: unknown): value is DiscoveryEntry => object(value)
  && text(value.ref) && text(value.title) && text(value.language) && typeof value.ordinal === 'number'
  && (value.source === undefined || object(value.source) && text(value.source.provider) && text(value.source.kind)
    && text(value.source.state) && typeof value.source.description === "string"
    && (value.source.requestedRef === undefined || text(value.source.requestedRef))
    && (value.source.trackerScope === undefined || text(value.source.trackerScope))
    && (value.source.deliveryLimit === undefined || text(value.source.deliveryLimit))
    && (value.source.draft === undefined || object(value.source.draft) && text(value.source.draft.project) && text(value.source.draft.path)
      && text(value.source.draft.revision) && text(value.source.draft.candidateSet) && value.source.draft.status === 'unpublished'))
  && Number.isSafeInteger(value.ordinal) && value.ordinal >= 0
  && (value.step === 'mode' && isPending(value.decision)
    || value.step === 'extras' && isDiscoveryOperation(value.mode) && isPending(value.decision)
    || value.step === 'selected' && isDiscoveryOperation(value.mode) && (value.custom === undefined || text(value.custom)));

const isPending = (value: unknown): boolean => object(value) && text(value.instance) && object(value.question) && object(value.continuation)
  && value.instance === value.continuation.instance && Array.isArray(value.displayedKeys) && Array.isArray(value.answerForms)
  && (value.kind === 'text' || value.kind === 'canvas' || value.kind === 'native' || value.kind === 'needs-input') && value.kind === value.continuation.channel;
