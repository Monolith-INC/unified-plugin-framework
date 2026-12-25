import { fileURLToPath } from "node:url";
import { HOSTS } from "./host-table.js";
import type { BootstrapInput } from "./tooling-input.js";
import { lifecycleGroups, type LifecycleGroup } from "./tooling-hook-registry.js";
import { readContinuityRoot } from "./tooling-owner-continuity.js";

// Historical path identity only: the bridge is no longer shipped or executed.
const bridge = fileURLToPath(new URL("../scripts/codex-continuity.py", import.meta.url));
const groups: readonly LifecycleGroup[] = [
  { event: "SessionStart", matcher: "startup|resume" },
  { event: "Stop", matcher: "" },
];

export const needsAutomaticContinuity = (input: BootstrapInput): boolean => input.workflows.includes("continuity");

export const continuityGroups = (project: string, python: string, host: BootstrapInput["host"]) => lifecycleGroups(project, python, bridge, groups, HOSTS[host].continuityArgs);

export const continuityJournalReady = async (project:string,python:string):Promise<boolean> =>
  (await readContinuityRoot(project,python)).ok;
