import { lstat } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { object, parseJson, type Result } from "@agent-plugins/project";
import { HOSTS } from "./host-table.js";
import type { BootstrapInput } from "./tooling-input.js";
import { hookGroupsReady, lifecycleGroups, wireHookGroups, type LifecycleGroup } from "./tooling-hook-registry.js";
import { readConfinedText, safePath } from "./tooling-files.js";

const bridge = fileURLToPath(new URL("../scripts/codex-continuity.py", import.meta.url));
const groups: readonly LifecycleGroup[] = [
  { event: "SessionStart", matcher: "startup|resume" },
  { event: "Stop", matcher: "" },
];

export const needsAutomaticContinuity = (input: BootstrapInput): boolean => input.workflows.includes("continuity");

export const continuityGroups = (project: string, python: string, host: BootstrapInput["host"]) => lifecycleGroups(project, python, bridge, groups, HOSTS[host].continuityArgs);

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

export const installedAutomaticContinuity = (project: string, python: string, host: BootstrapInput["host"]): Promise<Result<boolean>> =>
  hookGroupsReady(project, host, python, lifecycleGroups(project, python, bridge, groups, HOSTS[host].continuityArgs));

export const wireAutomaticContinuity = (project: string, python: string, host: BootstrapInput["host"]): Promise<Result<string>> =>
  wireHookGroups(project, host, python, lifecycleGroups(project, python, bridge, groups, HOSTS[host].continuityArgs));
