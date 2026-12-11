import { object } from "./model.js";

export const validAzureOrganization = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/u.test(value);
export const validAzureProject = (value: unknown): value is string =>
  typeof value === "string" && /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,63}$/u.test(value);
export const validAzureItem = (value: unknown): value is string =>
  typeof value === "string" && /^[1-9][0-9]{0,9}$/u.test(value);

/** A project MCP declaration is a hint, not consent or proof of Boards access. */
export const suggestsAzureBoards = (value: unknown): boolean => {
  const names = object(value) && object(value.mcpServers) ? Object.keys(value.mcpServers) : [];
  return names.some((name) => /^(azure[-_ ]devops|azure[-_ ]boards)$/iu.test(name))
    && !names.some((name) => /^(linear|jira|github[-_ ]issues)$/iu.test(name));
};

/** Compatibility for older accepted plans and installed settings; never adds the probe to scope. */
export const legacyAzureProbe = (value: unknown): string | undefined => {
  const tracker = object(value) && object(value.tracker) ? value.tracker : undefined;
  const values = tracker?.adapter === "azure_devops" && object(tracker.values) ? tracker.values : undefined;
  return validAzureOrganization(values?.organization) && validAzureProject(values?.project) && validAzureItem(values?.probeId)
    ? values.probeId : undefined;
};
