import { isDeepStrictEqual } from "node:util";
import { basename, dirname, join } from "node:path";
import { flatMap, object, ok, parseJson, type Result } from "@agent-plugins/project";
import { HOSTS } from "./host-table.js";
import type { HostName } from "./host-names.js";
import { directory, readConfinedText, setupFailure, writeText } from "./tooling-files.js";

type HookGroup = {
  readonly matcher: string;
  readonly hooks: readonly { readonly type: "command"; readonly command: string; readonly timeout: number }[];
};
export type LifecycleGroup = {
  readonly event: "SessionStart" | "UserPromptSubmit" | "Stop";
  readonly matcher: string;
};

const windows = process.platform === "win32";
const quote = (value: string): string => "'" + value.replaceAll("'", windows ? "''" : "'\"'\"'") + "'";
const command = (python: string, script: string, project: string, args: readonly string[]): string =>
  (windows ? "& " : "") + [python, "-I", script, project, ...args].map(quote).join(" ");
const group = (matcher: string, invocation: string): HookGroup =>
  ({ matcher, hooks: [{ type: "command", command: invocation, timeout: 10 }] });

const scriptPaths = (invocation: string, script: string, project: string): readonly string[] =>
  [script, ...Array.from(invocation.matchAll(/distributions[\\/]([0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?)[\\/]/gu), ([, version]) =>
    join(project, ".upf-tools", "distributions", version ?? "", "packages", "cli", "scripts", basename(script)))];

const matchesInterpreter = (invocation: string, script: string, project: string, args: readonly string[]): boolean => {
  const placeholder = "__UPF_PYTHON__";
  const [prefix = "", suffix = ""] = command(placeholder, script, project, args).split(placeholder, 2);
  if (!invocation.startsWith(prefix) || !invocation.endsWith(suffix)) return false;
  const interpreter = invocation.slice(prefix.length, invocation.length - suffix.length)
    .replaceAll(windows ? "''" : "'\"'\"'", "'");
  return interpreter !== "" && invocation === command(interpreter, script, project, args);
};

const ownsGroup = (candidate: unknown, matcher: string, script: string, project: string, args: readonly string[]): boolean => {
  if (!object(candidate) || !Array.isArray(candidate.hooks) || !object(candidate.hooks[0])
      || typeof candidate.hooks[0].command !== "string") return false;
  const invocation = candidate.hooks[0].command;
  return isDeepStrictEqual(candidate, group(matcher, invocation))
    && scriptPaths(invocation, script, project).some((path) => matchesInterpreter(invocation, path, project, args));
};

type HookRows = Readonly<Record<string, unknown>>;
export type ManagedGroup = {
  readonly event: string;
  readonly desired: unknown;
  readonly owns: (candidate: unknown) => boolean;
  readonly preserveExisting?: boolean;
};

const mergeOne = (rows: HookRows, { event, desired, owns, preserveExisting }: ManagedGroup): Result<HookRows> => {
  const current = rows[event] === undefined ? [] : rows[event];
  if (!Array.isArray(current)) return setupFailure(`Existing ${event} hooks must be an array.`);
  const indices = current.flatMap((candidate, index) => owns(candidate) ? [index] : []);
  if (indices.length > 1) return setupFailure(`More than one managed UPF group exists for ${event}; preserve and reconcile the groups.`);
  const position = indices[0];
  return ok({ ...rows, [event]: position === undefined ? [...current, desired]
    : current.map((entry, index) => index === position && !preserveExisting ? desired : entry) });
};

/** Replace only one recognized owned group per event. Unrelated entries keep their order and content. */
export const mergeHookGroups = (raw: unknown, groups: readonly ManagedGroup[]): Result<HookRows> => {
  const base = raw ?? {};
  if (!object(base) || (base.hooks !== undefined && !object(base.hooks))) return setupFailure("Project hooks must be grouped by event.");
  const hooks = groups.reduce<Result<HookRows>>((result, spec) => flatMap(result, (rows) =>
    mergeOne(rows, spec)), ok(base.hooks ?? {}));
  return flatMap(hooks, (rows) => ok({ ...base, hooks: rows }));
};

export type HookWriteObservation = { readonly path: string; readonly before: string | null; readonly after: string };

type HookPlan = { readonly path: string; readonly raw: string | null; readonly next: HookRows; readonly ready: boolean };
const planHookGroups = async (project: string, host: HostName, python: string,
  groups: readonly ManagedGroup[]): Promise<Result<HookPlan>> => {
  const adapter = HOSTS[host];
  const registry = await adapter.checkHookRegistry(project, python);
  if (!registry.ok) return registry;
  const path = join(project, adapter.hooksFile);
  const raw = await readConfinedText(project, path, python);
  if (!raw.ok) return raw;
  const existing = raw.value === null ? ok(null) : parseJson(raw.value);
  return flatMap(existing, (value) => flatMap(mergeHookGroups(value, groups),
    (next) => ok({ path, raw: raw.value, next, ready: isDeepStrictEqual(value, next) })));
};

export const lifecycleGroups = (project: string, python: string, script: string,
  specs: readonly LifecycleGroup[], args: readonly string[] = []): readonly ManagedGroup[] => {
  const invocation = command(python, script, project, args);
  return specs.map(({ event, matcher }) => ({
    event, desired: group(matcher, invocation),
    owns: (candidate: unknown) => ownsGroup(candidate, matcher, script, project, args),
  }));
};

const writeHookPlan = async (project: string, python: string, plan: HookPlan,
  observe?: (observation: HookWriteObservation) => Promise<Result<string>>): Promise<Result<string>> => {
  if (plan.ready) return ok(plan.path);
  const parent = await directory(project, dirname(plan.path));
  if (!parent.ok) return parent;
  const after = JSON.stringify(plan.next, null, 2) + "\n";
  const result = await writeText(project, plan.path, after, plan.raw, python, true);
  if (!result.ok || observe === undefined) return result;
  const observed = await observe({ path: plan.path, before: plan.raw, after });
  return observed.ok ? result : observed;
};

export const hookGroupsReady = async (project: string, host: HostName, python: string,
  groups: readonly ManagedGroup[]): Promise<Result<boolean>> =>
  flatMap(await planHookGroups(project, host, python, groups), (plan) => ok(plan.ready));

export const wireHookGroups = async (project: string, host: HostName, python: string,
  groups: readonly ManagedGroup[], observe?: (observation: HookWriteObservation) => Promise<Result<string>>): Promise<Result<string>> => {
  const plan = await planHookGroups(project, host, python, groups);
  return plan.ok ? writeHookPlan(project, python, plan.value, observe) : plan;
};
