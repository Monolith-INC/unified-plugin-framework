import type { Result } from "@agent-plugins/project";

/** Stdio server entry; adapters own registration and leave approval to the host. */
export type ProjectServer = { readonly name: string; readonly command: string; readonly args: readonly string[]; readonly previousArgs?: readonly string[]; readonly legacyArgs?: readonly (readonly string[])[] };
export type RegisterProjectServers = (project: string, python: string, servers: readonly ProjectServer[],
  apply: boolean) => Promise<Result<boolean>>;
