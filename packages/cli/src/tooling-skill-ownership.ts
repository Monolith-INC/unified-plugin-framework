import { lstat } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import { object } from "@agent-plugins/project";
import type { HostName } from "./host-names.js";
import { HOSTS, type DiscoveredSkill } from "./host-table.js";
import { readText, safePath } from "./tooling-files.js";
import type { MaterializedSkillSpec } from "./tooling-host.js";

export interface SkillInspection {
  readonly project: string;
  readonly source: string;
  readonly spec: MaterializedSkillSpec;
  readonly python: string;
  readonly discovered: readonly DiscoveredSkill[];
  readonly host: HostName;
  readonly specs?: readonly MaterializedSkillSpec[];
  readonly legacyCodex?: true;
}

export type OwnershipProblem = { readonly paths: readonly string[] } & (
  | { readonly kind: "unsafe" | "missing" }
  | { readonly kind: "insufficient"; readonly blocker: "ownership-evidence" }
  | { readonly kind: "conflict"; readonly blocker: "duplicate-copies" | "ownership-conflict" }
);
type Ownership =
  | { readonly kind: "owned"; readonly version: string; readonly target: string; readonly paths: readonly string[] }
  | OwnershipProblem;

/** Prefer repo-scoped skills when a host also lists global copies. */
export const selectActiveMatches = (
  discovered: readonly DiscoveredSkill[],
  name: string,
  _plugin: string,
  _bare: boolean,
): readonly DiscoveredSkill[] => {
  const matches = discovered.filter((entry) => entry.name === name);
  const repo = matches.filter((entry) => entry.scope === "repo");
  return repo.length > 0 ? repo : matches;
};

export const skillOwner = (spec: MaterializedSkillSpec): string => `${spec.plugin}/${spec.sourceSkill}@`;
export const versionSegment = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9][0-9A-Za-z.+-]*$/u.test(value);

const nameSegment = (value: string): boolean => /^[A-Za-z0-9][A-Za-z0-9._-]*$/u.test(value);
const validSpec = ({ plugin, sourceSkill, targetName }: MaterializedSkillSpec): boolean =>
  [plugin, sourceSkill, targetName].every(nameSegment);

const conflictingSpec = ({ spec, specs }: SkillInspection): boolean =>
  (specs ?? []).some((candidate) => candidate.targetName === spec.targetName && skillOwner(candidate) !== skillOwner(spec));

const conflictingDiscovery = (matches: readonly DiscoveredSkill[], plugin: string): boolean =>
  matches.some(({ pluginId }) => pluginId != null && pluginId !== plugin);

const fileKind = (path: string): Promise<"file" | "directory" | "absent" | "unsafe"> =>
  lstat(path).then((stat) => stat.isFile() ? "file" as const : stat.isDirectory() ? "directory" as const : "unsafe" as const)
    .catch((error: unknown) => object(error) && error.code === "ENOENT" ? "absent" : "unsafe");

const problem = (kind: "unsafe" | "missing", paths: readonly string[]): OwnershipProblem => ({ kind, paths });
const unprovedOwnership = (paths: readonly string[]): OwnershipProblem =>
  ({ kind: "insufficient", blocker: "ownership-evidence", paths });
const conflict = (blocker: "duplicate-copies" | "ownership-conflict", paths: readonly string[]): OwnershipProblem =>
  ({ kind: "conflict", blocker, paths });

const markerOwnership = (prefix: string, marker: string | null, target: string, paths: readonly string[]): Ownership => {
  if (marker === null) return unprovedOwnership(paths);
  if (!marker.startsWith(prefix)) return conflict("ownership-conflict", paths);
  const version = marker.slice(prefix.length);
  return versionSegment(version) ? { kind: "owned", version, target, paths } : unprovedOwnership(paths);
};

const inspectMarker = async (input: SkillInspection, paths: readonly string[], skillFile: string): Promise<Ownership> => {
  const target = dirname(skillFile);
  const markerPath = join(target, ".upf-source");
  if (!await safePath(input.project, markerPath)) return problem("unsafe", paths);
  switch (await fileKind(markerPath)) {
    case "absent": return unprovedOwnership(paths);
    case "file": {
      const marker = await readText(markerPath);
      return marker.ok ? markerOwnership(skillOwner(input.spec), marker.value, target, paths) : problem("unsafe", paths);
    }
    default: return problem("unsafe", paths);
  }
};

const inspectPath = async (input: SkillInspection, discovered: readonly string[], skillFile: string): Promise<Ownership> => {
  const paths = [skillFile];
  if (!await safePath(input.project, skillFile)) return problem("unsafe", paths);
  switch (await fileKind(skillFile)) {
    case "file": return inspectMarker(input, paths, skillFile);
    case "absent": {
      const targetKind = await fileKind(dirname(skillFile));
      return targetKind === "absent" && discovered.length === 0 ? problem("missing", [])
        : targetKind === "unsafe" ? problem("unsafe", paths) : unprovedOwnership(paths);
    }
    default: return problem("unsafe", paths);
  }
};

const matchPaths = (input: SkillInspection, matches: readonly DiscoveredSkill[], canonical: string): readonly string[] => {
  const configured = join(input.project, HOSTS[input.host].spec.skillsDir, input.spec.targetName, "SKILL.md");
  return [...new Set(matches.map(({ path }) => path === configured ? canonical : path))];
};

/** Resolve the host destination and check its ownership claim before comparing any content. */
export const inspectOwnership = async (input: SkillInspection): Promise<Ownership> => {
  const { project, spec, discovered, host } = input;
  const matches = selectActiveMatches(discovered, spec.targetName, spec.plugin, true);
  const reported = [...new Set(matches.map(({ path }) => path))];
  if (!validSpec(spec)) return problem("unsafe", reported);
  const folder = input.legacyCodex === true && host === "codex"
    ? join(project, ".codex/skills")
    : await HOSTS[host].skillsFolder(project).then(result => result.ok ? result.value : undefined);
  if (folder === undefined) return problem("unsafe", reported);
  const skillFile = join(folder, spec.targetName, "SKILL.md");
  const paths = matchPaths(input, matches, skillFile);
  if (paths.length > 1) return conflict("duplicate-copies", paths);
  if (conflictingSpec(input) || conflictingDiscovery(matches, spec.plugin))
    return conflict("ownership-conflict", paths.length === 0 ? [skillFile] : paths);
  if (paths.some((path) => !isAbsolute(path) || path !== skillFile)) return problem("unsafe", paths);
  return inspectPath(input, paths, skillFile);
};
