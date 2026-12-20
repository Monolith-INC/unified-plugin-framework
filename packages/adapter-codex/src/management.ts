/** Observations are supplied by the caller; custom agents inherit the parent's sandbox. */
export const codexManagementObservation = <P, O extends string>(profiles: readonly P[], availableOperations: readonly O[], readOperations: readonly O[]) => ({
  profiles, availableOperations, readOperations, availableControls: [],
});

/** Settings for a Codex custom agent; these do not override inherited sandbox settings. */
export const codexManagementSettings = (selection: { readonly binding: string; readonly effort: string; readonly access: string }) => ({
  model: selection.binding,
  model_reasoning_effort: selection.effort,
});

type HandoffRequest = {
  readonly assignment: { readonly id: string; readonly prepared: { readonly selection: { readonly binding: string; readonly effort: string }; readonly brief: { readonly assignment: { readonly role: string } } } };
} & ({ readonly kind: "clarification"; readonly sessionId: string; readonly reason: string } | { readonly kind: "fresh-assignment" | "retry-remaining" });
/** Native host tool guidance; the manager invokes the tool and collects its report. */
const fallbackRole: Readonly<Record<string, string>> = { "upf-discovery": "explorer", "upf-implementer": "worker", "upf-reviewer": "default", "upf-knowledge": "default" };
export const codexManagementHandoff = (request: HandoffRequest, verifiedRoles: readonly string[] = []) => ({
  tool: request.kind === "clarification" ? "collaboration.followup_task" : "collaboration.spawn_agent",
  arguments: request.kind === "clarification"
    ? { target: request.sessionId, message: `Continue this unchanged assignment. Reason: ${request.reason}\n${JSON.stringify(request.assignment)}` }
    : { task_name: `upf_${request.assignment.id.toLowerCase().replace(/[^a-z0-9_]/g, "_")}`, message: `Execute only this bounded assignment. Do not delegate. Report the required structured evidence.\n${JSON.stringify(request)}`, fork_turns: "none", agent_type: verifiedRoles.includes(request.assignment.prepared.brief.assignment.role) ? request.assignment.prepared.brief.assignment.role : fallbackRole[request.assignment.prepared.brief.assignment.role] ?? "default", model: request.assignment.prepared.selection.binding, reasoning_effort: request.assignment.prepared.selection.effort },
  context: request.kind === "clarification" ? "Continue only the identified unfinished session." : "Start a fresh context with the supplied assignment and report contract.",
  report: "Collect the structured report from the host session and submit it with independently verified checkpoint evidence to management next.",
});
