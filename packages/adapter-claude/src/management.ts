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
