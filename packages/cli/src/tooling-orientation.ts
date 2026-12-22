import { fileURLToPath } from "node:url";
import type { Result } from "@agent-plugins/project";
import type { BootstrapInput } from "./tooling-input.js";
import { hookGroupsReady, lifecycleGroups, wireHookGroups, type LifecycleGroup } from "./tooling-hook-registry.js";

const script = fileURLToPath(new URL("../scripts/codex-orientation.py", import.meta.url));
const groups: readonly LifecycleGroup[] = [
  { event: "SessionStart", matcher: "startup|resume" },
  { event: "UserPromptSubmit", matcher: "" },
];

export const needsOrientation = (input: BootstrapInput): boolean =>
  input.workflows.some((workflow) => ["discovery", "project-tracking", "implementation", "code-review", "knowledge", "continuity"].includes(workflow));

export const orientationGroups = (project: string, python: string) => lifecycleGroups(project, python, script, groups);

export const installedOrientation = (project: string, python: string, host: BootstrapInput["host"]): Promise<Result<boolean>> =>
  hookGroupsReady(project, host, python, lifecycleGroups(project, python, script, groups));

export const wireOrientation = (project: string, python: string, host: BootstrapInput["host"]): Promise<Result<string>> =>
  wireHookGroups(project, host, python, lifecycleGroups(project, python, script, groups));
