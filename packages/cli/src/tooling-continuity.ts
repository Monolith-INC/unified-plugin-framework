import { lstat } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { object, ok, parseJson, type Result } from "@agent-plugins/project";
import type { BootstrapInput } from "./tooling-input.js";
import { directory, readConfinedText, safePath, setupFailure, writeText } from "./tooling-files.js";

const bridge = fileURLToPath(new URL("../scripts/codex-continuity.py", import.meta.url));
export const needsAutomaticContinuity = (input: BootstrapInput): boolean =>
  (input.host === "codex" || input.host === "claude") && input.workflows.includes("continuity");

const shellCommand = (args: readonly string[]): string => process.platform === "win32"
  ? "& " + args.map((arg) => "'" + arg.replaceAll("'", "''") + "'").join(" ")
  : args.map((arg) => "'" + arg.replaceAll("'", "'\"'\"'") + "'").join(" ");
const bridgeInvocation = (project: string, path: string, python: string, host: BootstrapInput["host"]): string =>
  shellCommand([python, "-I", path, project, ...(host === "claude" ? ["claude"] : [])]);

const hooksPath = (project: string, host: BootstrapInput["host"]): string =>
  host === "claude" ? join(project, ".claude", "settings.local.json") : join(project, ".codex", "hooks.json");
const specs = (project: string, python: string, host: BootstrapInput["host"]) => {
  const hook = { type: "command", command: bridgeInvocation(project, bridge, python, host), timeout: 10 };
  return { SessionStart: { matcher: "startup|resume", hooks: [hook] }, Stop: { matcher: "", hooks: [hook] } };
};

const usesBridge = (command: string, project: string, path: string, host: BootstrapInput["host"]): boolean => {
  const [prefix = "", suffix = ""] = bridgeInvocation(project, path, "__UPF_PYTHON__", host).split("__UPF_PYTHON__");
  if (!command.startsWith(prefix) || !command.endsWith(suffix)) return false;
  const quoted = command.slice(prefix.length, command.length - suffix.length);
  const python = quoted.replaceAll(process.platform === "win32" ? "''" : "'\"'\"'", "'");
  return python !== "" && bridgeInvocation(project, path, python, host) === command;
};

const installedGroup = (candidate: unknown, expected: ReturnType<typeof specs>["SessionStart"], project: string, host: BootstrapInput["host"]): boolean => {
  if (!object(candidate) || !Array.isArray(candidate.hooks) || candidate.hooks.length !== 1
      || !object(candidate.hooks[0]) || typeof candidate.hooks[0].command !== "string") return false;
  const { command } = candidate.hooks[0];
  const versions = [...command.matchAll(/distributions[\\/]([0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?)[\\/]/g)];
  const paths = [bridge, ...versions.map((entry) =>
    join(project, ".upf-tools", "distributions", entry[1] ?? "", "packages", "cli", "scripts", "codex-continuity.py"))];
  return paths.some((path) => usesBridge(command, project, path, host))
    && isDeepStrictEqual(candidate, { ...expected, hooks: [{ ...expected.hooks[0], command }] });
};

const merge = (existing: unknown, project: string, python: string, host: BootstrapInput["host"]): Result<Readonly<Record<string, unknown>>> => {
  if (existing !== null && !object(existing)) return setupFailure("Project hooks must be a JSON object.");
  const base = existing ?? {};
  if (base.hooks !== undefined && !object(base.hooks)) return setupFailure("Project hooks must be grouped by event.");
  const current = base.hooks ?? {};
  const entries = Object.entries(specs(project, python, host));
  if (entries.some(([event]) => current[event] !== undefined && !Array.isArray(current[event]))) {
    return setupFailure("Existing Project lifecycle hook groups must be arrays.");
  }
  const added = Object.fromEntries(entries.map(([event, group]) => {
    const groups: readonly unknown[] = Array.isArray(current[event]) ? current[event] : [];
    const installed = groups.findIndex((candidate) => installedGroup(candidate, group, project, host));
    return [event, installed === -1 ? [...groups, group]
      : groups.map((candidate, index) => index === installed ? group : candidate)];
  }));
  return ok({ ...base, hooks: { ...current, ...added } });
};

export const continuityJournalReady = async (project: string, python: string): Promise<boolean> => {
  const raw = await readConfinedText(project, join(project, ".unified-plugin-framework.json"), python);
  const parsed = raw.ok && raw.value !== null ? parseJson(raw.value) : null;
  const journal = parsed?.ok && object(parsed.value) && object(parsed.value.continuity)
    ? parsed.value.continuity.journalRoot : null;
  if (typeof journal !== "string" || journal.trim() === "" || isAbsolute(journal)) return false;
  const path = join(project, journal);
  return await safePath(project, path) && await lstat(path).then((entry) => entry.isDirectory()).catch((error: unknown) =>
    object(error) && error.code === "ENOENT");
};

const hookPlan = async (project: string, path: string, python: string, host: BootstrapInput["host"]) => {
  if (!await safePath(project, path)) return setupFailure("Project hooks follow a symbolic link or escape the project.");
  const raw = await readConfinedText(project, path, python);
  if (!raw.ok) return raw;
  const existing = raw.value === null ? ok(null) : parseJson(raw.value);
  if (!existing.ok) return existing;
  const next = merge(existing.value, project, python, host);
  return next.ok ? ok({ raw: raw.value, existing: existing.value, merged: next.value }) : next;
};

export const installedAutomaticContinuity = async (project: string, python: string, host: BootstrapInput["host"]): Promise<boolean> => {
  const plan = await hookPlan(project, hooksPath(project, host), python, host);
  return plan.ok && isDeepStrictEqual(plan.value.existing, plan.value.merged);
};

export const wireAutomaticContinuity = async (project: string, python: string, host: BootstrapInput["host"]): Promise<Result<string>> => {
  const path = hooksPath(project, host);
  const parent = await directory(project, dirname(path));
  if (!parent.ok) return parent;
  const plan = await hookPlan(project, path, python, host);
  if (!plan.ok) return plan;
  return isDeepStrictEqual(plan.value.existing, plan.value.merged) ? ok(path)
    : writeText(project, path, JSON.stringify(plan.value.merged, null, 2) + "\n", plan.value.raw, python, true);
};
