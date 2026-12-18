import { isDeepStrictEqual } from "node:util";
import { join } from "node:path";
import { fail, object, ok, parseJson, type Result } from "@agent-plugins/project";
import { readConfinedText, writeText } from "./tooling-files.js";

import type { ProjectServer } from "./project-server.js";

const conflict = (): Result<never> => fail("host-configuration-conflict",
  "Claude project MCP configuration is invalid or contains a conflicting UPF server name.",
  "Preserve .mcp.json, reconcile the individual server entries, and retry. Do not enable all project servers.");

/** Register only exact UPF project servers; Claude retains control of workspace and MCP approval. */
export const setupClaudeServers = async (
  project: string, python: string, servers: readonly ProjectServer[], apply: boolean,
): Promise<Result<boolean>> => {
  const path = join(project, ".mcp.json");
  const raw = await readConfinedText(project, path, python);
  if (!raw.ok) return raw;
  const parsed = raw.value === null ? ok({}) : parseJson(raw.value);
  if (!parsed.ok || !object(parsed.value)) return conflict();
  const current = parsed.value.mcpServers ?? {};
  if (!object(current)) return conflict();
  const expected = Object.fromEntries(servers.map(({ name, command, args }) => [name, { type: "stdio", command, args }]));
  const exactPrevious = (name:string):boolean => {
    const server=servers.find((entry)=>entry.name===name);
    return server!==undefined && [server.previousArgs,...(server.legacyArgs??[])].some((args)=>
      args!==undefined && isDeepStrictEqual(current[name],{type:"stdio",command:server.command,args}));
  };
  if (Object.entries(expected).some(([name, entry]) =>
    Object.hasOwn(current, name) && !isDeepStrictEqual(current[name],entry) && !exactPrevious(name))) return conflict();
  if (Object.entries(expected).every(([name, entry]) => isDeepStrictEqual(current[name],entry))) return ok(true);
  if (!apply) return ok(false);
  const merged = { ...parsed.value, mcpServers: { ...current, ...expected } };
  const saved = await writeText(project, path, JSON.stringify(merged, null, 2) + "\n", raw.value, python, true);
  return saved.ok ? ok(true) : saved;
};
