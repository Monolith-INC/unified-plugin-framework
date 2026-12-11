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

export const azureSetup = Object.freeze({
  mode:"scoped",
  note:"Azure Boards uses the Microsoft Azure DevOps MCP browser sign-in. The installer only reads the existing work item. Run the check from your local desktop so Microsoft can open the system-default browser.",
  fields:[
    {key:"organization",label:"Azure DevOps organization",rule:"an organization name",example:"contoso",valid:validAzureOrganization},
    {key:"project",label:"Azure Boards project name",rule:"a project name",example:"Internal Tools",valid:validAzureProject},
  ],
  probe:{key:"trackerRef",label:"Existing Azure work-item ID for read verification",rule:"a positive numeric ID",example:"1234",valid:validAzureItem},
  hint:(names:readonly string[])=>names.some(name=>/^(azure[-_ ]devops|azure[-_ ]boards)$/iu.test(name))
    && !names.some(name=>/^(linear|jira|github[-_ ]issues)$/iu.test(name)),
} as const);
