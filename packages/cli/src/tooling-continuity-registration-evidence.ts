import { execFile } from "node:child_process";
import { realpath } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { object } from "@agent-plugins/project";
import { stableJson } from "@agent-plugins/compiler";
import { readConfinedText, safePath } from "./tooling-files.js";
import type { HostName } from "./host-names.js";

const record = (value: unknown): Record<string, unknown> => object(value) ? value : {};
const key = (value: unknown): string => stableJson(value as Parameters<typeof stableJson>[0]);
const split = (python: string, command: string): Promise<unknown> => new Promise((resolve, reject) => {
  const child = execFile(python, ["-I", "-c", "import json,shlex,sys; print(json.dumps(shlex.split(sys.stdin.read())))"],
    { timeout: 30000, maxBuffer: 4 * 1024 * 1024 }, (error, output) => error ? reject(error) : resolve(JSON.parse(output)));
  child.stdin?.on("error", reject);
  child.stdin?.end(command);
});
export const readContinuityEvidence = async (project: string, host: HostName, python: string): Promise<{ readonly path: string; readonly status: string; readonly group?: string; readonly definition?: string }> => {
  const path = join(project, `.agent-continuity/project-hooks-${host}.json`);
  const read = await readConfinedText(project, path, python);
  if (!read.ok) return { path, status: "unreadable" };
  if (read.value === null) return { path, status: "absent" };
  try {
    const marker = record(JSON.parse(read.value));
    const entry = record(marker.entry);
    const hooks = Array.isArray(entry.hooks) ? entry.hooks : [];
    const handler = record(hooks[0]);
    const root = marker.root;
    const canonical = await realpath(project);
    if (marker.schema !== 1 || marker.host !== host || typeof root !== "string" || root === "" || isAbsolute(root) || !await safePath(canonical, join(canonical, root)) || Object.keys(entry).length !== 1 || hooks.length !== 1 || Object.keys(handler).length !== 2 || handler.type !== "command" || typeof handler.command !== "string") return { path, status: "malformed" };
    const parts = await split(python, handler.command);
    if (!Array.isArray(parts) || parts.length !== 8 || parts[0] !== "python3" || typeof parts[1] !== "string" || !parts[1].endsWith("/skills/session-continue/scripts/lifecycle.py") || parts[2] !== "--project" || parts[3] !== canonical || parts[4] !== "--root" || parts[5] !== root || parts[6] !== "--host" || parts[7] !== host) return { path, status: "malformed" };
    return { path, status: "parsed", group: key(entry), definition: key({ matcher: null, handler }) };
  } catch {
    return { path, status: "malformed" };
  }
};
