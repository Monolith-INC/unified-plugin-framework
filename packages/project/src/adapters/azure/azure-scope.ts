export const validAzureOrganization = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/u.test(value);
export const validAzureProject = (value: unknown): value is string =>
  typeof value === "string" && /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,63}$/u.test(value);
export const validAzureItem = (value: unknown): value is string =>
  typeof value === "string" && /^[1-9][0-9]{0,9}$/u.test(value);

/** Only Discovery accepts displayed references; typed tracker operations still require the bare ID. */
export const canonicalAzureDiscoveryRef = (ref: string): string | undefined =>
  /^(?:[\p{L}][\p{L} ._-]{0,39} +)?#?([1-9][0-9]{0,9})$/u.exec(ref.trim())?.[1];

/** Persist scoped configuration, never the setup probe item or credentials. */
export const scopedAzureValues = (values: Readonly<Record<string, string>>) => Object.fromEntries(
  Object.entries(values).filter(([key]) => key === "organization" || key === "project" || key === "delivery.fixtureRef"
    || key === "delivery.cleanupPolicyPath" || /^(kind|state)\./u.test(key)),
);
