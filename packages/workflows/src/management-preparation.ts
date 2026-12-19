import { resolveManagementAssignment, type ManagementAssignment, type ManagementProfileAdapter, type ManagementResolution } from "./management-resolution.js";

export interface ManagementBrief {
  readonly objective: string;
  readonly inputs: readonly string[];
  readonly exclusions: readonly string[];
  readonly acceptanceCriteria: readonly string[];
  readonly limits: readonly string[];
  readonly reportingContract: readonly string[];
}

export interface ManagementPreparationAdapter {
  readonly observe: (assignment: ManagementAssignment) => ManagementProfileAdapter;
}

export interface ManagementPreparationRequest {
  readonly assignment: ManagementAssignment;
  readonly brief: ManagementBrief;
}

export type ManagementPreparation =
  | { readonly status: "ready"; readonly brief: ManagementBrief & { readonly assignment: ManagementAssignment; readonly controlsToApply: readonly string[]; readonly enforcedControls: readonly string[]; readonly instructionOnly: readonly string[] }; readonly selection: Extract<ManagementResolution, { status: "ready" }> }
  | Extract<ManagementResolution, { status: "unavailable" }>;

const effectiveAssignment = (assignment: ManagementAssignment): ManagementAssignment => ({
  ...assignment,
  ...(assignment.approvedGrants === undefined ? {} : { approvedGrants: assignment.approvedGrants.filter(
    (grant) => assignment.operations.includes(grant.operation) && (assignment.ownedResources ?? []).includes(grant.resource),
  ) }),
});

/** Prepare an effective brief and binding without starting a session. */
export const prepareManagementAssignment = (adapter: ManagementPreparationAdapter, request: ManagementPreparationRequest): ManagementPreparation => {
  const complete = request.brief.objective.trim().length > 0 && [request.brief.inputs, request.brief.exclusions, request.brief.acceptanceCriteria, request.brief.limits, request.brief.reportingContract].every((items) => items.length > 0 && items.every((item) => item.trim().length > 0));
  const selection = complete ? resolveManagementAssignment(adapter.observe(request.assignment), request.assignment) : { status: "unavailable" as const, reason: "brief" as const, recovery: "Complete the objective, inputs, exclusions, acceptance criteria, limits and reporting contract." };
  switch (selection.status) {
    case "unavailable": return selection;
    case "ready": return { status: "ready", brief: { ...request.brief, assignment: effectiveAssignment(request.assignment), controlsToApply: selection.controlsToApply, enforcedControls: selection.enforcedControls, instructionOnly: selection.instructionOnly }, selection };
  }
};
