import { object, text, fail, ok, type Result } from '@agent-plugins/project';
import { sha256 } from '@agent-plugins/compiler';
import { discoveryProgress } from './discovery-progress.js';

// The existing delivery boundaries, not a new design-stage model.
// Runtime continuation failures are returned to the workflow agent, not the installer.
export type DeliveryFailureCode = 'state-missing' | 'state-unreadable' | 'state-ambiguous' | 'native-evidence-invalid'
  | 'state-evidence-changed' | 'transition-not-ready' | 'native-plan-unverified' | 'tracker-scope-changed'
  | 'revision-unavailable' | 'design-approval-stale' | 'publication-approval-stale';
export const deliveryFailure = (code: DeliveryFailureCode, reason: string, instruction: string, details?: unknown): Result<never> =>
  fail(code, reason, instruction, details);
type Stage = 'discovery' | 'backlog-refinement' | 'implementation-planning' | 'implementation' | 'verification';
type Owner = 'upf' | 'bmad-method' | 'agile-backlog-toolkit' | 'codex-workflows-plugin' | 'monolithic-code-review-toolkit';
export type DeliveryState = Readonly<{
  stage: Stage; owner: Owner; ref: string; sourceRevision: string; next: string | null;
  expectedOutput: string; evidence?: string; nativeRef?: string; nativeRevision?: string; authorization?: string; publicationRevision?: string; migrationRevision?: string; artifactPath?: string;
}>;
export type DeliveryCheckpoint = Readonly<{ state: DeliveryState; receipt: string; invocation?: string }>;
const stages: readonly Stage[] = ['discovery', 'backlog-refinement', 'implementation-planning', 'implementation', 'verification'];
const owners: readonly Owner[] = ['upf', 'bmad-method', 'agile-backlog-toolkit', 'codex-workflows-plugin', 'monolithic-code-review-toolkit'];
const optionalText = (value: unknown): boolean => value === undefined || text(value);
const isDeliveryState = (value: unknown): value is DeliveryState => object(value)
  && stages.some(stage => stage === value.stage) && owners.some(owner => owner === value.owner)
  && text(value.ref) && text(value.sourceRevision) && (value.next === null || text(value.next)) && text(value.expectedOutput)
  && optionalText(value.evidence) && optionalText(value.nativeRef) && optionalText(value.nativeRevision) && optionalText(value.authorization)
  && optionalText(value.publicationRevision) && optionalText(value.migrationRevision) && optionalText(value.artifactPath);
export const isDeliveryCheckpoint = (value: unknown): value is DeliveryCheckpoint => object(value)
  && isDeliveryState(value.state) && text(value.receipt) && optionalText(value.invocation)
  && value.receipt === receiptFor(value.state);
const receiptFor = (state: DeliveryState): string => `sha256:${sha256(JSON.stringify(state))}`;
const nativeStage = (step: unknown): Pick<DeliveryState, 'stage' | 'owner' | 'expectedOutput'> => {
  switch (step) {
    case 'published': return { stage: 'implementation-planning', owner: 'codex-workflows-plugin', expectedOutput: 'Accepted native implementation plan' };
    case 'implementation-verified': return { stage: 'verification', owner: 'monolithic-code-review-toolkit', expectedOutput: 'Verified review evidence' };
    case 'reviewed': case 'done': return { stage: 'verification', owner: 'codex-workflows-plugin', expectedOutput: 'Native delivery evidence' };
    default: return { stage: 'implementation', owner: 'codex-workflows-plugin', expectedOutput: 'Implemented Story and verification evidence' };
  }
};
/** Native owner validates identity and migration; UPF never infers completion from a tracker lane. */
export function nativeDeliveryState(value: unknown, ref: string, sourceRevision: string, head: string): Result<DeliveryState> {
  const resolved = object(value) && text(value.id) && (value.id === ref || value.previousId === ref && text(value.migrationDigest)) ? value.id : null;
  const progress = resolved === null ? null : discoveryProgress(value, resolved);
  if (progress === null || !text(resolved)) return deliveryFailure('native-evidence-invalid', 'The native owner could not verify the same Story.', 'Reconcile the existing native Story and migration evidence, then retry.');
  return ok({ ...nativeStage(progress.step), ref, sourceRevision, nativeRef: resolved, nativeRevision: head,
    next: text(progress.next) ? progress.next : null, ...(text(progress.evidence) ? { evidence: progress.evidence } : {}),
    ...(text(progress.authorization) ? { authorization: progress.authorization } : {}),
    ...(object(value) && text(value.migrationDigest) ? { migrationRevision: value.migrationDigest } : {}) });
}
export const sameDeliveryScope = (previous: DeliveryState, observed: DeliveryState): boolean =>
  previous.ref === observed.ref && previous.sourceRevision === observed.sourceRevision
  && (previous.publicationRevision === undefined || previous.publicationRevision === observed.publicationRevision)
  && (previous.nativeRef === undefined || previous.nativeRef === observed.nativeRef || observed.migrationRevision !== undefined);
export const stageOrder = (stage: Stage): number => stages.indexOf(stage);
// Native progress is already verified by its owner. When a legacy continuation has
// moved further, catch up one boundary at a time without re-executing its work.
const nextBoundary = (previous: DeliveryState, observed: DeliveryState): DeliveryState => {
  const next = stages[stageOrder(previous.stage) + 1];
  switch (next) {
    case observed.stage: return observed;
    case 'implementation-planning': return { ...observed, stage: next, owner: 'codex-workflows-plugin', next: 'next-state', expectedOutput: 'Accepted native implementation plan' };
    case 'implementation': return { ...observed, stage: next, owner: 'codex-workflows-plugin', next: 'next-state', expectedOutput: 'Implemented Story and verification evidence' };
    default: return observed;
  }
};
const checkpoint = (state: DeliveryState, invocation?: string): Result<DeliveryCheckpoint> => ok({ state, receipt: receiptFor(state), ...(invocation === undefined ? {} : { invocation }) });
export function advanceDelivery(previous: DeliveryCheckpoint | undefined, observed: DeliveryState, invocation?: string): Result<DeliveryCheckpoint> {
  if (previous === undefined) return checkpoint(observed, invocation);
  switch (true) {
    case !sameDeliveryScope(previous.state, observed): return deliveryFailure('state-evidence-changed', 'The selected work or its source revision changed.', 'Reconcile the same authoritative artifact before advancing.');
    case invocation !== undefined && previous.invocation === invocation: return ok(previous);
    case stages.indexOf(previous.state.stage) >= stages.indexOf(observed.stage):
      return deliveryFailure('transition-not-ready', 'The native owner has not confirmed the next stage.', `Continue ${observed.owner}: ${observed.next ?? 'the verified native delivery'}. Retry only after the owner confirms completion.`);
    default: return checkpoint(nextBoundary(previous.state, observed), invocation);
  }
}
