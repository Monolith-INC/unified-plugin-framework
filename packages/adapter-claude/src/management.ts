/** Observations are supplied by the caller; tool exclusion alone cannot prove indirect restrictions. */
export const claudeManagementObservation = <P, O extends string>(profiles: readonly P[], availableOperations: readonly O[], readOperations: readonly O[]) => ({
  profiles, availableOperations, readOperations, availableControls: [],
});

/** Claude custom-agent fields. Excluding Agent does not establish a full delegation boundary. */
export const claudeManagementSettings = (selection: { readonly binding: string; readonly effort: string; readonly access: string }) => ({
  model: selection.binding,
  effort: selection.effort,
  disallowedTools: ["Agent"],
  ...(selection.access === "read-only" ? { tools: ["Read", "Grep", "Glob"] } : {}),
});

type HandoffRequest = {
  readonly assignment: { readonly prepared: { readonly brief: { readonly assignment: { readonly role: string } } } };
} & ({ readonly kind: "clarification"; readonly sessionId: string } | { readonly kind: "fresh-assignment" | "retry-remaining" });
/** Native host tool guidance; the manager invokes the tool and collects its report. */
export const claudeManagementHandoff = (request: HandoffRequest) => ({
  tool: request.kind === "clarification" ? "SendMessage" : "Agent",
  arguments: request.kind === "clarification"
    ? { to: request.sessionId, message: `Continue this unchanged assignment.\n${JSON.stringify(request)}` }
    : { description: "Execute managed assignment", prompt: `Execute only this bounded assignment. Do not delegate. Report the required structured evidence.\n${JSON.stringify(request)}`, subagent_type: request.assignment.prepared.brief.assignment.role },
  context: request.kind === "clarification" ? "Message only the identified unfinished agent." : "Start a fresh agent with the supplied assignment and report contract. Verify the native role definition applies the selected settings before dispatch.",
  report: "Collect the structured report from the agent and submit it with independently verified checkpoint evidence to management next.",
});
