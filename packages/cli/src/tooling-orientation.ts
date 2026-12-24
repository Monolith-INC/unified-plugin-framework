import { writeOrientationReceipt } from "./tooling-registration-receipts.js";
import { fileURLToPath } from "node:url";
import { fail, object, ok, type Result } from "@agent-plugins/project";
import { join } from "node:path";
import { readConfinedText, setupFailure, writeText } from "./tooling-files.js";
import { parseToml } from "./tooling-registration-sources.js";
import type { BootstrapInput } from "./tooling-input.js";
import { hookGroupsReady, lifecycleGroups, wireHookGroups, type LifecycleGroup } from "./tooling-hook-registry.js";

const script = fileURLToPath(new URL("../scripts/codex-orientation.py", import.meta.url));
const groups: readonly LifecycleGroup[] = [
  { event: "SessionStart", matcher: "startup|resume" },
  { event: "UserPromptSubmit", matcher: "" },
];

export const needsOrientation = (input: BootstrapInput): boolean =>
  input.workflows.some((workflow) => ["discovery", "project-tracking", "implementation", "code-review", "knowledge", "continuity"].includes(workflow));

export const orientationGroups = (project: string, python: string) =>
  lifecycleGroups(project, python, script, groups).map((group) => ({ ...group, preserveExisting: true }));

type TomlPlan = { readonly path: string; readonly before: string; readonly after: string; readonly ready: boolean };

const tomlPlan = async (project: string, python: string, host: BootstrapInput["host"]): Promise<Result<TomlPlan | null>> => {
  if (host !== "codex") return ok(null);
  const path = join(project, ".codex", "config.toml");
  const [config, json] = await Promise.all([
    readConfinedText(project, path, python),
    readConfinedText(project, join(project, ".codex", "hooks.json"), python),
  ]);
  if (!config.ok) return config;
  if (!json.ok) return json;
  if (config.value === null) return ok(null);
  try {
    const parsed = await parseToml(python, config.value);
    if (!object(parsed)) return setupFailure("Codex configuration must be a TOML table.");
    if (parsed.hooks === undefined) return ok(null);
    if (json.value !== null) return fail("host-configuration-conflict", "Codex project declares both hook registries.", "Preserve and reconcile the registries.");
    if (!object(parsed.hooks)) return setupFailure("Ambiguous Codex hook registry; preserve and reconcile it.");
    const specs = orientationGroups(project, python);
    const additions = specs.map((spec) => {
      const current = parsed.hooks && object(parsed.hooks) ? parsed.hooks[spec.event] : undefined;
      if (current !== undefined && !Array.isArray(current)) return null;
      const matches = (current ?? []).filter(spec.owns);
      if (matches.length > 1) return null;
      if (matches.length === 1) return "";
      const desired = spec.desired as { readonly matcher: string; readonly hooks: readonly { readonly command: string; readonly timeout: number }[] };
      const handler = desired.hooks[0];
      return handler === undefined ? null : `\n[[hooks.${spec.event}]]\nmatcher = ${JSON.stringify(desired.matcher)}\n\n[[hooks.${spec.event}.hooks]]\ntype = "command"\ncommand = ${JSON.stringify(handler.command)}\ntimeout = ${handler.timeout}\n`;
    });
    if (additions.some((entry) => entry === null)) return setupFailure("Ambiguous Codex hook entries; preserve and reconcile them.");
    const after = config.value + additions.join("");
    await parseToml(python, after);
    return ok({ path, before: config.value, after, ready: after === config.value });
  } catch {
    return setupFailure("Codex TOML cannot be safely parsed; preserve and reconcile it.");
  }
};

export const installedOrientation = async (project: string, python: string, host: BootstrapInput["host"]): Promise<Result<boolean>> => {
  const plan = await tomlPlan(project, python, host);
  return !plan.ok ? plan : plan.value === null ? hookGroupsReady(project, host, python, orientationGroups(project, python)) : ok(plan.value.ready);
};

export const wireOrientation = async (project: string, python: string, host: BootstrapInput["host"]): Promise<Result<string>> => {
  const plan = await tomlPlan(project, python, host);
  if (!plan.ok) return plan;
  if (plan.value === null) return wireHookGroups(project, host, python, orientationGroups(project, python), (observation) =>
    writeOrientationReceipt(project, host, python, orientationGroups(project, python), observation));
  if (plan.value.ready) return ok(plan.value.path);
  const written = await writeText(project, plan.value.path, plan.value.after, plan.value.before, python, true);
  if (!written.ok) return written;
  const observed = await writeOrientationReceipt(project, host, python, orientationGroups(project, python),
    { path: plan.value.path, before: plan.value.before, after: plan.value.after }, "toml");
  return observed.ok ? written : observed;
};
