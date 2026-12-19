/** Observations are supplied by the caller; custom agents inherit the parent's sandbox. */
export const codexManagementObservation = <P, O extends string>(profiles: readonly P[], availableOperations: readonly O[], readOperations: readonly O[]) => ({
  profiles, availableOperations, readOperations, availableControls: [],
});

/** Settings for a Codex custom agent; these do not override inherited sandbox settings. */
export const codexManagementSettings = (selection: { readonly binding: string; readonly effort: string; readonly access: string }) => ({
  model: selection.binding,
  model_reasoning_effort: selection.effort,
});
