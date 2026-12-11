export const validAzureOrganization = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/u.test(value);
export const validAzureProject = (value: unknown): value is string =>
  typeof value === "string" && /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,63}$/u.test(value);
export const validAzureItem = (value: unknown): value is string =>
  typeof value === "string" && /^[1-9][0-9]{0,9}$/u.test(value);
