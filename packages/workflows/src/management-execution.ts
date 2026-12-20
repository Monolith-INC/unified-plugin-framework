import { posix } from "node:path";
import type { ManagementPreparation } from "./management-preparation.js";

/** Observations are supplied by the host and checkpoint owners; this module performs no effects. */
export type PreparedManagementAssignment = Extract<ManagementPreparation, { status: "ready" }>;
export interface ManagementExecutionAssignment {
  readonly id: string;
  readonly revision: string;
  readonly authorization: { readonly revision: string; readonly grants: readonly { readonly operation: string; readonly resource: string }[] };
  readonly prepared: PreparedManagementAssignment;
}
export interface ManagementActiveAssignment {
  readonly id: string;
  readonly resources: readonly string[];
}
export interface ManagementReport {
  readonly assignmentId: string;
  readonly revision: string;
  readonly status: "complete" | "partial" | "blocked" | "cancelled";
  readonly sources: readonly string[];
  readonly effects: readonly string[];
  readonly checks: readonly string[];
  readonly uncertainty: readonly string[];
  readonly nextAction: string;
}
export interface ManagementAcceptanceEvidence {
  readonly assignmentId: string;
  readonly revision: string;
  readonly criterion: string;
  readonly accepted: boolean;
  readonly owner: string;
  readonly reference: string;
}
export interface ManagementEffect {
  readonly id: string;
  readonly operation: string;
  readonly resource: string;
}
export interface ManagementEffectObservation {
  readonly assignmentId: string;
  readonly revision: string;
  readonly effectId: string;
  readonly state: "complete" | "missing" | "unknown";
  readonly owner: string;
  readonly reference: string;
}
export type ManagementExecutionInput =
  | { readonly action: "dispatch"; readonly assignment: ManagementExecutionAssignment; readonly active: readonly ManagementActiveAssignment[]; readonly concurrencyLimit: number }
  | { readonly action: "clarify"; readonly original: ManagementExecutionAssignment; readonly assignment: ManagementExecutionAssignment; readonly sessionId: string; readonly unfinished: boolean; readonly reason: string }
  | { readonly action: "assess"; readonly changeRevision: string; readonly assignment: ManagementExecutionAssignment; readonly report: ManagementReport; readonly evidence: readonly ManagementAcceptanceEvidence[]; readonly review: { readonly assignmentId: string; readonly reviewerAssignmentId: string; readonly revision: string; readonly status: "complete" | "partial" | "blocked" | "cancelled"; readonly verdict: "pass" | "fail"; readonly reference: string } }
  | { readonly action: "resume"; readonly assignment: ManagementExecutionAssignment; readonly interrupted: boolean; readonly retryAssignmentId: string; readonly active: readonly ManagementActiveAssignment[]; readonly concurrencyLimit: number; readonly effects: readonly ManagementEffect[]; readonly observations: readonly ManagementEffectObservation[] };
export type ManagementExecutionDecision =
  | { readonly status: "request"; readonly request: { readonly kind: "fresh-assignment"; readonly assignment: ManagementExecutionAssignment } | { readonly kind: "clarification"; readonly sessionId: string; readonly assignment: ManagementExecutionAssignment; readonly reason: string } | { readonly kind: "retry-remaining"; readonly assignment: ManagementExecutionAssignment; readonly effects: readonly ManagementEffect[] } }
  | { readonly status: "reconciled"; readonly assignmentId: string; readonly revision: string }
  | { readonly status: "advance"; readonly assignmentId: string; readonly revision: string }
  | { readonly status: "blocked"; readonly reason: string; readonly recovery: string };

const blocked = (reason: string, recovery: string): ManagementExecutionDecision => ({ status: "blocked", reason, recovery });
const present = (value: string): boolean => value.trim().length > 0;
const resources = (assignment: ManagementExecutionAssignment): readonly string[] => assignment.prepared.brief.assignment.ownedResources ?? [];
const hasApprovedGrants = (assignment: ManagementExecutionAssignment): boolean =>
  present(assignment.id) && present(assignment.revision) && assignment.authorization.revision === assignment.revision && (assignment.prepared.brief.assignment.approvedGrants ?? []).every((grant) => assignment.authorization.grants.some((approved) => approved.operation === grant.operation && approved.resource === grant.resource));
const canonicalResource = (resource: string): string => posix.normalize(resource.replaceAll("\\", "/")).replace(/\/$/, "") || "/";
const overlaps = (left: string, right: string): boolean => {
  const a = canonicalResource(left);
  const b = canonicalResource(right);
  return a === b || (a === "/" && b.startsWith("/")) || (b === "/" && a.startsWith("/")) || (a === "." && !b.startsWith("/")) || (b === "." && !a.startsWith("/")) || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
};
const canonicalValue = (value: unknown): unknown => {
  switch (true) {
    case Array.isArray(value): return (value as readonly unknown[]).map(canonicalValue);
    case value !== null && typeof value === "object": return Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => [key, canonicalValue(entry)]));
    default: return value;
  }
};
const dispatch = (input: Extract<ManagementExecutionInput, { action: "dispatch" }>): ManagementExecutionDecision => {
  const owned = resources(input.assignment);
  switch (true) {
    case !present(input.assignment.id) || !present(input.assignment.revision): return blocked("assignment", "Supply an assignment ID and approved revision.");
    case !hasApprovedGrants(input.assignment): return blocked("permission", "Obtain current revision approval for the scoped grants.");
    case !Number.isSafeInteger(input.concurrencyLimit) || input.concurrencyLimit < 1 || input.active.length >= input.concurrencyLimit: return blocked("concurrency", "Wait for an active assignment or increase the applicable limit if authorized.");
    case input.active.some((active) => active.id === input.assignment.id || active.resources.some((resource) => owned.some((ownedResource) => overlaps(ownedResource, resource)))): return blocked("ownership", "Wait until the competing assignment closes and its effects are reconciled.");
    default: return { status: "request", request: { kind: "fresh-assignment", assignment: input.assignment } };
  }
};
const clarify = (input: Extract<ManagementExecutionInput, { action: "clarify" }>): ManagementExecutionDecision => {
  switch (true) {
    case !input.unfinished || !present(input.sessionId) || !present(input.reason): return blocked("clarification", "Use a fresh assignment or supply the unfinished session and justification.");
    case JSON.stringify(canonicalValue(input.original)) !== JSON.stringify(canonicalValue(input.assignment)): return blocked("scope-changed", "Create a fresh assignment for changed scope, revision or permissions.");
    case !hasApprovedGrants(input.assignment): return blocked("permission", "Obtain current revision approval for the scoped grants.");
    default: return { status: "request", request: { kind: "clarification", sessionId: input.sessionId, assignment: input.assignment, reason: input.reason } };
  }
};
const supportedReport = (assignment: ManagementExecutionAssignment, changeRevision: string, report: ManagementReport): boolean =>
  report.assignmentId === assignment.id && report.revision === changeRevision && report.status === "complete" && present(report.nextAction)
  && [report.sources, report.effects, report.checks, report.uncertainty].every((items) => items.length > 0 && items.every(present));
const accepted = (assignment: ManagementExecutionAssignment, changeRevision: string, evidence: readonly ManagementAcceptanceEvidence[], criterion: string): boolean =>
  evidence.some((item) => item.assignmentId === assignment.id && item.revision === changeRevision && item.criterion === criterion && item.accepted && present(item.owner) && present(item.reference))
  && !evidence.some((item) => item.assignmentId === assignment.id && item.revision === changeRevision && item.criterion === criterion && !item.accepted);
const assess = (input: Extract<ManagementExecutionInput, { action: "assess" }>): ManagementExecutionDecision => {
  const { assignment, changeRevision, report, review, evidence } = input;
  switch (true) {
    case !hasApprovedGrants(assignment): return blocked("permission", "Obtain approval for the current revision.");
    case !present(changeRevision) || !supportedReport(assignment, changeRevision, report): return blocked("report", "Obtain a complete structured report for this assignment and revision.");
    case review.assignmentId !== assignment.id || review.reviewerAssignmentId === assignment.id || !present(review.reviewerAssignmentId) || review.revision !== changeRevision || review.status !== "complete" || review.verdict !== "pass" || !present(review.reference): return blocked("review", "Obtain an independent review of the current revision.");
    case assignment.prepared.brief.acceptanceCriteria.length === 0 || !assignment.prepared.brief.acceptanceCriteria.every((criterion) => present(criterion) && accepted(assignment, changeRevision, evidence, criterion)): return blocked("acceptance", "Verify each acceptance criterion with its native checkpoint owner for this revision.");
    default: return { status: "advance", assignmentId: assignment.id, revision: changeRevision };
  }
};
const authorized = (assignment: ManagementExecutionAssignment, effect: ManagementEffect): boolean =>
  assignment.authorization.revision === assignment.revision && assignment.authorization.grants.some((grant) => grant.operation === effect.operation && grant.resource === effect.resource)
  && assignment.prepared.selection.operations.includes(effect.operation) && resources(assignment).includes(effect.resource)
  && (assignment.prepared.brief.assignment.approvedGrants ?? []).some((grant) => grant.operation === effect.operation && grant.resource === effect.resource);
const observed = (assignment: ManagementExecutionAssignment, observations: readonly ManagementEffectObservation[], effect: ManagementEffect): ManagementEffectObservation | undefined => {
  const matching = observations.filter((item) => item.assignmentId === assignment.id && item.revision === assignment.revision && item.effectId === effect.id && present(item.owner) && present(item.reference));
  return matching.length === 1 ? matching[0] : undefined;
};
const retryAssignment = (assignment: ManagementExecutionAssignment, id: string, effects: readonly ManagementEffect[]): ManagementExecutionAssignment => {
  const matches = (grant: { readonly operation: string; readonly resource: string }): boolean => effects.some((effect) => effect.operation === grant.operation && effect.resource === grant.resource);
  const operations = assignment.prepared.selection.operations.filter((operation) => effects.some((effect) => effect.operation === operation));
  const ownedResources = resources(assignment).filter((resource) => effects.some((effect) => effect.resource === resource));
  const approvedGrants = (assignment.prepared.brief.assignment.approvedGrants ?? []).filter(matches);
  return { ...assignment, id, authorization: { ...assignment.authorization, grants: assignment.authorization.grants.filter(matches) }, prepared: { ...assignment.prepared, selection: { ...assignment.prepared.selection, operations }, brief: { ...assignment.prepared.brief, assignment: { ...assignment.prepared.brief.assignment, operations, ownedResources, approvedGrants }, limits: [...assignment.prepared.brief.limits, "Retry only the listed missing effects. Do not repeat completed effects or perform other writes."] } } };
};
const resume = (input: Extract<ManagementExecutionInput, { action: "resume" }>): ManagementExecutionDecision => {
  switch (true) {
    case !input.interrupted: return blocked("interruption", "Record the interruption before resuming.");
    case !hasApprovedGrants(input.assignment): return blocked("permission", "Obtain current revision approval for the scoped grants.");
    case input.effects.some((effect, index) => !present(effect.id) || input.effects.findIndex((item) => item.id === effect.id) !== index || !authorized(input.assignment, effect)): return blocked("permission", "Confirm the approved operation and resource for every distinct effect.");
    case (input.assignment.prepared.brief.assignment.approvedGrants ?? []).some((grant) => !input.effects.some((effect) => effect.operation === grant.operation && effect.resource === grant.resource)): return blocked("readback", "Read back every approved write through its owning adapter before resuming.");
    case input.effects.some((effect) => { const observation = observed(input.assignment, input.observations, effect); return observation === undefined || observation.state === "unknown"; }): return blocked("readback", "Read back each effect through its owning adapter before retrying.");
    case input.effects.every((effect) => observed(input.assignment, input.observations, effect)?.state === "complete"): return { status: "reconciled", assignmentId: input.assignment.id, revision: input.assignment.revision };
    case input.effects.some((effect) => observed(input.assignment, input.observations, effect)?.state === "missing" && input.effects.some((other) => other.operation === effect.operation && overlaps(other.resource, effect.resource) && observed(input.assignment, input.observations, other)?.state === "complete")): return blocked("recovery-scope", "Separate completed and missing effects into independently authorized scopes before retrying.");
    case !present(input.retryAssignmentId) || input.retryAssignmentId === input.assignment.id: return blocked("assignment", "Supply a new, unused assignment ID for the fresh retry context.");
    default: {
      const effects = input.effects.filter((effect) => observed(input.assignment, input.observations, effect)?.state === "missing");
      const assignment = retryAssignment(input.assignment, input.retryAssignmentId, effects);
      const decision = dispatch({ action: "dispatch", assignment, active: input.active, concurrencyLimit: input.concurrencyLimit });
      return decision.status === "blocked" ? decision : { status: "request", request: { kind: "retry-remaining", assignment, effects } };
    }
  }
};
/** Decide the next managed handoff from explicit, already verified host observations. */
export const decideManagementExecution = (input: ManagementExecutionInput): ManagementExecutionDecision => {
  switch (input.action) {
    case "dispatch": return dispatch(input);
    case "clarify": return clarify(input);
    case "assess": return assess(input);
    case "resume": return resume(input);
  }
};
