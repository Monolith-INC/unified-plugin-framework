import { execFile } from "node:child_process";
import { join } from "node:path";
import { HOSTS } from "./host-table.js";
import type { HostName } from "./host-names.js";
import { readConfinedText } from "./tooling-files.js";

type Format = "json" | "toml";
export type RegistrationSource = { readonly host: HostName; readonly format: Format; readonly path: string } &
  ({ readonly status: "parsed"; readonly value: unknown } | { readonly status: "absent" } |
   { readonly status: "failure"; readonly reason: "unreadable" | "malformed" });

export const parseToml = (python: string, text: string): Promise<unknown> => new Promise((resolve, reject) => {
  const child = execFile(python, ["-I", "-c", "import json,sys,tomllib\ntry: print(json.dumps(tomllib.loads(sys.stdin.read())))\nexcept (tomllib.TOMLDecodeError, TypeError, ValueError): sys.exit(2)"],
    { timeout: 30000, maxBuffer: 4 * 1024 * 1024 }, (error, output) => error ? reject(error) : resolve(JSON.parse(output)));
  child.stdin?.on("error", reject);
  child.stdin?.end(text);
});

const readSource = async (project: string, python: string, host: HostName, format: Format, relativePath: string): Promise<RegistrationSource> => {
  const source = { host, format, path: join(project, relativePath) } as const;
  const read = await readConfinedText(project, source.path, python);
  if (!read.ok) return { ...source, status: "failure", reason: "unreadable" };
  if (read.value === null) return { ...source, status: "absent" };
  try {
    return { ...source, status: "parsed", value: format === "json" ? JSON.parse(read.value) : await parseToml(python, read.value) };
  } catch (error) {
    return { ...source, status: "failure", reason: format === "json" || (typeof error === "object" && error !== null && "code" in error && error.code === 2) ? "malformed" : "unreadable" };
  }
};

/** Read registration inputs without exposing their contents at the reporting boundary. */
export const readRegistrationSources = (project: string, host: HostName, python = "python3"): Promise<readonly RegistrationSource[]> =>
  Promise.all((host === "codex"
    ? [["json", HOSTS.codex.hooksFile], ["toml", ".codex/config.toml"]] as const
    : [["json", ".claude/settings.json"], ["json", HOSTS.claude.hooksFile], ["json", ".mcp.json"]] as const)
    .map(([format, path]) => readSource(project, python, host, format, path)));
