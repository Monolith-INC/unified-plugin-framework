import { fileURLToPath } from "node:url";
import type { Result } from "@agent-plugins/project";
import type { BootstrapInput } from "./tooling-input.js";
import { planLifecycleHooks, writeLifecycleHooks, type LifecycleGroup } from "./tooling-hook-registry.js";

const script = fileURLToPath(new URL("../scripts/codex-orientation.py", import.meta.url));
const groups: readonly LifecycleGroup[] = [
  { event: "SessionStart", matcher: "startup|resume" },
  { event: "UserPromptSubmit", matcher: "" },
];

export const needsOrientation = (input: BootstrapInput): boolean =>
  input.workflows.some((workflow) => ["discovery", "project-tracking", "implementation", "code-review", "knowledge", "continuity"].includes(workflow));

export const installedOrientation = async (project: string, python: string, host: BootstrapInput["host"]): Promise<boolean> => {
  const plan = await planLifecycleHooks(project, host, python, script, groups);
  return plan.ok && plan.value.ready;
};

export const wireOrientation = async (project: string, python: string, host: BootstrapInput["host"]): Promise<Result<string>> => {
  const plan = await planLifecycleHooks(project, host, python, script, groups);
  return plan.ok ? writeLifecycleHooks(project, python, plan.value) : plan;
};
