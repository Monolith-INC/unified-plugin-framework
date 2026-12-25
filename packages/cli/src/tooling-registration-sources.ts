import { readdir } from "node:fs/promises";
import { bundledRoots } from "./distribution.js";
import { execFile } from "node:child_process";
import { isAbsolute, join, resolve } from "node:path";
import { HOSTS } from "./host-table.js";
import { object } from "@agent-plugins/project";
import { stableJson } from "@agent-plugins/compiler";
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

/** Reject ambiguous keys and numbers that would lose information on a JSON rewrite. */
const STRICT_JSON = `
import json, math, sys
def pairs(entries):
    result = {}
    for key, value in entries:
        if key in result:
            raise ValueError("duplicate key")
        result[key] = value
    return result
def integer(value):
    number = int(value)
    if abs(number) > 9007199254740991:
        raise ValueError("unsafe integer")
    return number
def floating(value):
    number = float(value)
    if not math.isfinite(number):
        raise ValueError("nonfinite number")
    return number
try:
    print(json.dumps(json.loads(sys.stdin.read(), object_pairs_hook=pairs, parse_int=integer, parse_float=floating, parse_constant=floating), allow_nan=False))
except (ValueError, TypeError, OverflowError):
    sys.exit(2)
`;
export const parseStrictJson = (python: string,text: string): Promise<unknown> => new Promise((resolve,reject)=>{
  const child=execFile(python,["-I","-c",STRICT_JSON],{timeout:30000,maxBuffer:4*1024*1024},(error,output)=>error?reject(error):resolve(JSON.parse(output)));
  child.stdin?.on("error",reject);
  child.stdin?.end(text);
});

const readSource = async (project: string, python: string, host: HostName, format: Format, relativePath: string): Promise<RegistrationSource> => {
  const source = { host, format, path: join(project, relativePath) } as const;
  const read = await readConfinedText(project, source.path, python);
  if (!read.ok) return { ...source, status: "failure", reason: "unreadable" };
  if (read.value === null) return { ...source, status: "absent" };
  try {
    return { ...source, status: "parsed", value: format === "json" ? await parseStrictJson(python,read.value) : await parseToml(python, read.value) };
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

export type HookRegistrySelection =
  | { readonly status: "available"; readonly source: RegistrationSource }
  | { readonly status: "conflict" | "unavailable"; readonly paths: readonly string[] };

const validHookSource = (source: RegistrationSource | undefined): source is RegistrationSource =>
  source?.status === "absent" || (source?.status === "parsed" && object(source.value)
    && (source.value.hooks === undefined || object(source.value.hooks)));
const inlineHooks = (source: RegistrationSource): boolean =>
  source.status === "parsed" && object(source.value) && Object.hasOwn(source.value, "hooks");

/** Use the same single-registry boundary as the orientation writer. */
export const selectHookRegistry = (project: string, host: HostName, sources: readonly RegistrationSource[]): HookRegistrySelection => {
  const json = sources.find((source) => source.host === host && source.path === join(project, HOSTS[host].hooksFile));
  const toml = sources.find((source) => source.host === "codex" && source.path === join(project, ".codex/config.toml"));
  const jsonPath = join(project, HOSTS[host].hooksFile);
  const tomlPath = join(project, ".codex/config.toml");
  if (!validHookSource(json)) return { status: "unavailable", paths: [jsonPath] };
  if (host !== "codex") return { status: "available", source: json };
  if (!validHookSource(toml)) return { status: "unavailable", paths: [tomlPath] };
  return inlineHooks(toml) && json.status !== "absent"
    ? { status: inlineHooks(json) ? "conflict" : "unavailable", paths: [jsonPath, tomlPath] }
    : { status: "available", source: inlineHooks(toml) ? toml : json };
};

const knowledgeAdapters = async (project: string, python: string): Promise<readonly string[]> => {
  const base = join(resolve(project), ".upf-tools/distributions");
  const releases = await readdir(base).catch(() => [] as string[]);
  const candidates = await Promise.all(releases.filter((version) => /^[0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?$/u.test(version)).map(async (version) => {
    const root = join(base, version);
    const owner = join(root, "dependencies/monolithic-code-review-toolkit@0.6.0");
    const [distribution, manifest, entry] = await Promise.all([readConfinedText(project, join(root, "distribution.json"), python), readConfinedText(project, join(owner, "plugins/monolithic-code-review-toolkit/plugin.json"), python), readConfinedText(project, join(owner, "adapters/knowledge/mcrt_knowledge_mcp.py"), python)]);
    if (!distribution.ok || distribution.value === null || !manifest.ok || manifest.value === null || !entry.ok || entry.value === null) return null;
    try {
      const dist: unknown = JSON.parse(distribution.value);
      const plugin: unknown = JSON.parse(manifest.value);
      const verified = bundledRoots(root, [{ plugin: "monolithic-code-review-toolkit", version: "0.6.0", path: "", repository: "", ref: "" }]);
      return object(dist) && dist.format === "upf-distribution/1" && dist.version === version && Array.isArray(dist.plugins) && dist.plugins.filter((item: unknown) => object(item) && item.plugin === "monolithic-code-review-toolkit" && item.version === "0.6.0").length === 1 && object(plugin) && plugin.name === "monolithic-code-review-toolkit" && plugin.version === "0.6.0" && verified?.ok ? join(owner, "adapters/knowledge") : null;
    } catch { return null; }
  }));
  return candidates.filter((candidate): candidate is string => candidate !== null);
};

/** Recognize only the installed schema-1 Knowledge adapter contract that wrote this registry. */
export const readClaudeKnowledgeReceipt = async (project: string, python: string): Promise<string | null> => {
  const path = join(project, ".claude/mcrt-knowledge-adapter-install.json");
  const raw = await readConfinedText(project, path, python);
  if (!raw.ok || raw.value === null) return null;
  try {
    const receipt: unknown = JSON.parse(raw.value);
    if (!object(receipt) || receipt.schema_version !== 1 || !["append", "replace"].includes(String(receipt.config_action)) || receipt.config_path !== join(resolve(project), ".mcp.json") || typeof receipt.adapter_root !== "string" || typeof receipt.knowledge_root !== "string" || !isAbsolute(receipt.knowledge_root)) return null;
    const adapters = await knowledgeAdapters(project, python);
    const adapter = adapters.find((candidate) => candidate === receipt.adapter_root);
    if (adapter === undefined) return null;
    const entry = join(adapter, "mcrt_knowledge_mcp.py");
    const installed = await readConfinedText(project, entry, python);
    return installed.ok && installed.value !== null ? stableJson({ command: "python3.12", args: [entry], env: { MCRT_KNOWLEDGE_ROOT: receipt.knowledge_root } }) : null;
  } catch {
    return null;
  }
};
