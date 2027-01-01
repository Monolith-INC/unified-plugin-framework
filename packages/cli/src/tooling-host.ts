import type { SkillUpgradeProof, UpgradeJournal } from "./tooling-upgrade-journal.js";
import { randomUUID } from "node:crypto";
import { lstatSync, realpathSync } from "node:fs";
import { cp, lstat, readdir, rename, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { codexDiscoveryRegistration } from "@agent-plugins/adapter-codex";
import { sha256 } from "@agent-plugins/compiler";
import { fail, object, ok, parseJson, type Result } from "@agent-plugins/project";
import { adapterPlugins, checkPluginBinding, findWorkflow, LOCK_FILE, parseLock, pinMatches, projectSkillName, WORKFLOWS, type BindingFacts, type PluginSkillRef } from "@agent-plugins/workflows";
import { corePluginRoots, rootArg, rootPluginName, selectedPlugins, sourcesFor, verifySource, type DependencySource, type SourceFetcher } from "./dependency-sources.js";
import { fetchSources, GIT_FETCHER, unfetched, type FetchContext } from "./dependency-fetch.js";
import { bundledRoots, distributionFiles } from "./distribution.js";
import type { BootstrapInput } from "./tooling-input.js";
import { gatherBinding, parseRootArgs, type PluginRootArg } from "./plugin-facts.js";
import { NODE_PLUGIN_FACTS_IO, readContentTree } from "./plugin-reader.js";
import { command, scaled, sequence } from "./tooling-process.js";
import { HOSTS, type DiscoveredSkill, type HostContext, type HostEnvironment } from "./host-table.js";
import type { HostName } from "./host-names.js";
import { selectActiveMatches, skillOwner, versionSegment } from "./tooling-skill-ownership.js";
import { collectSkillEvidence, matchesRendering, skillEvidenceRecovery, type EvidenceInput } from "./tooling-skill-evidence.js";
import { preserveModifiedSkill } from "./tooling-skill-backup.js";
import { inspectPendingSkill, readSkillUpgrade, updateSkill } from "./tooling-skill-upgrade.js";
export { selectActiveMatches } from "./tooling-skill-ownership.js";
import { retiredEarlierBacklogRendering, retiredLatestBacklogRendering } from "./tooling-retired-backlog-renderings.js";
import { KNOWLEDGE_PLUGIN, projectKnowledgeSkill } from "./tooling-knowledge-command.js";
import { resolveSourceBundle } from "./bundle-source.js";
import { directory, readConfinedText, readText, safePath, setupFailure, withSetupStage, writeText } from "./tooling-files.js";
import { bmadResolverReady, configureBmadOutput, inspectBmadOutput } from "./tooling-bmad-output.js";

export const FRAMEWORK_ROOT = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
export const toolsRoot = (project: string): string => join(project, ".upf-tools");
export const pluginTarget = (project: string, name: string): string => join(toolsRoot(project), "plugins", name);
export const pluginNames = (input: BootstrapInput): readonly string[] => selectedPlugins(input.workflows, "core");
const FRAMEWORK_PLUGIN = FRAMEWORK_ROOT;

/** All workflow contract operation names owned by `unified-plugin-framework`. */
export const FRAMEWORK_CONTRACT_OPERATIONS: ReadonlySet<string> = new Set(
  Object.values(WORKFLOWS).flatMap((adapter) => Object.keys(adapter.fulfil)),
);

/** Source directory of a framework-shipped plugin (`unified-plugin-framework` lives at repo root `.`). */
export const frameworkPluginRoot = (name: string): string =>
  name === "unified-plugin-framework" ? FRAMEWORK_ROOT : join(FRAMEWORK_ROOT, "plugins", name);
/** Verified checkouts of fetched dependency sources, one per plugin and pinned version. */
export const sourcesRoot = (project: string): string => join(toolsRoot(project), "sources");

/** Selected plugins without an explicit root, each with its declared source at the pinned version. */
export const dependencySources = (project: string, input: BootstrapInput): Result<readonly DependencySource[]> => {
  const roots = parseRootArgs(project, input.pluginRoots);
  return roots.ok ? sourcesFor(NODE_PLUGIN_FACTS_IO, FRAMEWORK_PLUGIN, input.workflows, roots.roots, "core") : setupFailure(roots.message);
};

const includedRoots = (project: string, input: BootstrapInput, mode: "verify" | "resolve" = "verify"): Result<readonly PluginRootArg[]> | null => {
  const sources = dependencySources(project, input);
  return sources.ok ? bundledRoots(FRAMEWORK_ROOT, sources.value, mode) : sources;
};
export const resolvedInput = (project: string, input: BootstrapInput): BootstrapInput => {
  const included = includedRoots(project, input, "resolve");
  const sources = dependencySources(project, input);
  return included !== null ? included.ok ? { ...input, pluginRoots: [...input.pluginRoots,
    ...included.value.map(({ name, version, path }) => `${name}@${version}=${path}`)] } : input
    : sources.ok ? { ...input, pluginRoots: [...input.pluginRoots, ...sources.value.map((source) => rootArg(sourcesRoot(project), source))] } : input;
};
/** Installed distributions verify local content and never enter the development fetch path. */
export const pendingSources = (project: string, input: BootstrapInput): Promise<Result<readonly DependencySource[]>> => {
  const included = includedRoots(project, input);
  const sources = dependencySources(project, input);
  return included !== null ? Promise.resolve(included.ok ? ok([]) : included)
    : sources.ok ? unfetched(fetchContext(project, input, GIT_FETCHER), sources.value).then(ok) : Promise.resolve(sources);
};
const fetchContext = (project: string, input: BootstrapInput, fetcher: SourceFetcher): FetchContext => ({ project, cache: sourcesRoot(project),
  verify: verifySource(NODE_PLUGIN_FACTS_IO, FRAMEWORK_PLUGIN, input.workflows), fetcher });
const fetchDependencies = (project: string, input: BootstrapInput, fetcher: SourceFetcher): Promise<Result<string>> => {
  const included = includedRoots(project, input);
  const sources = dependencySources(project, input);
  return included !== null ? Promise.resolve(included.ok ? ok("Bundled dependency sources verified.") : included)
    : sources.ok ? fetchSources(fetchContext(project, input, fetcher), sources.value) : Promise.resolve(sources);
};

export const pluginBindings = (project: string, input: BootstrapInput): Result<readonly BindingFacts[]> => {
  const parsed = parseRootArgs(project, input.pluginRoots);
  const roots = parsed.ok ? corePluginRoots(NODE_PLUGIN_FACTS_IO, input.workflows, parsed.roots) : [];
  const bindings = input.workflows.map((name) => {
    const adapter = findWorkflow(name);
    return parsed.ok && adapter !== undefined ? gatherBinding(NODE_PLUGIN_FACTS_IO, adapter,
      FRAMEWORK_PLUGIN, roots) : undefined;
  });
  const problem = bindings.find((binding) => binding?.kind !== "facts");
  return !parsed.ok || problem !== undefined || bindings.some((binding) => binding === undefined)
    ? fail("dependency-source", "A selected dependency root is missing or unreadable.", "Provide clean published roots for every selected workflow using the same syntax as adapter-check; preserve dependency sources.")
    : checkedBindings(bindings.flatMap((binding) => binding?.kind === "facts" ? [{ ...binding.facts, scope: "core" as const }] : []));
};
const checkedBindings = (bindings: readonly BindingFacts[]): Result<readonly BindingFacts[]> => {
  const failed = bindings.map(checkPluginBinding).find((result) => result.status !== "ready");
  const unpinned = bindings.flatMap(({ adapter, installed, lock, scope }) => adapterPlugins(adapter, scope)
    .filter((name) => !pinMatches(lock, adapter.workflow, name, installed.get(name))));
  return failed?.status === "not-ready" ? fail("dependency-binding", failed.reason,
    failed.recovery.action === "ask-user" ? failed.recovery.message : failed.recovery.goal)
    : unpinned.length > 0 ? fail("dependency-pin", `Selected sources differ from their exact pins: ${unpinned.join(", ")}.`,
      "Use the published pinned source, or complete the normal reviewed upgrade-check process before bootstrapping it.") : ok(bindings);
};

interface SkillProjection {
  readonly render: (markdown: string) => string | null;
}
const projections = (ref: PluginSkillRef): SkillProjection | undefined => {
  switch (ref.plugin) {
    case KNOWLEDGE_PLUGIN: return { render: projectKnowledgeSkill };
    default: return undefined;
  }
};

const priorRenderings = (ref: PluginSkillRef) => ref.plugin === "agile-backlog-toolkit" && ref.skill === "generate-work-item"
  ? [retiredEarlierBacklogRendering, retiredLatestBacklogRendering] as const : undefined;

export interface MaterializedSkillSpec {
  readonly plugin: string;
  readonly sourceSkill: string;
  readonly targetName: string;
  readonly projection?: SkillProjection;
  /** Historical variants are evidence only, never an incoming rendering. */
  readonly priorRenderings?: readonly ((markdown: string) => string | null)[];
}

const dependencyRefs = (adapter: BindingFacts["adapter"]): readonly PluginSkillRef[] => [
  ...Object.values(adapter.fulfil).flat(),
  ...adapter.catalog.filter(({ onRequestFor }) => onRequestFor === undefined),
  ...(adapter.supportSkills ?? []),
  ...adapter.knowledgeStores.map(({ plugin, setup }) => ({ plugin, skill: setup })),
];

/** Unique dependency skills to materialize for the selected workflow bindings, with collision-free target names. */
export const dependencyMaterializations = (bindings: readonly Pick<BindingFacts, "adapter">[]): readonly MaterializedSkillSpec[] => {
  const specs = bindings.flatMap(({ adapter }) =>
    dependencyRefs(adapter).map((ref): MaterializedSkillSpec => {
      const projection = projections(ref);
      const prior = priorRenderings(ref);
      return { plugin: ref.plugin, sourceSkill: ref.skill,
        targetName: projectSkillName(ref, FRAMEWORK_CONTRACT_OPERATIONS),
        ...(projection === undefined ? {} : { projection }),
        ...(prior === undefined ? {} : { priorRenderings: prior }) };
    }),
  );
  return [...new Map(specs.map((spec) => [JSON.stringify([spec.targetName, spec.plugin, spec.sourceSkill]), spec])).values()];
};

/** Every expected dependency skill name as materialized into the host's project-local skills directory. */
export const expectedDependencySkills = (bindings: readonly BindingFacts[]): readonly string[] =>
  dependencyMaterializations(bindings).map(({ targetName }) => targetName);

export interface DriftedSkill {
  readonly name: string;
  readonly paths: readonly string[];
  readonly status: "upgradeable" | "restorable" | "modified" | "missing" | "uncertain";
  readonly recovery?: string;
}

const skillStatus = (kind: Awaited<ReturnType<typeof collectSkillEvidence>>["kind"]): DriftedSkill["status"] | "current" => {
  switch (kind) {
    case "incoming": return "current";
    case "previous": return "upgradeable";
    case "missing": return "missing";
    case "different": return "modified";
    case "unsafe": case "insufficient": case "conflict": return "uncertain";
  }
};

export const skillDrift = (
  discovered: readonly DiscoveredSkill[],
  name: string,
  plugin: string,
  bare: boolean,
  sourceDir: string,
  overrides?: ReadonlyMap<string, string>,
): DriftedSkill | undefined => {
  const matches = selectActiveMatches(discovered, name, plugin, bare);
  const source = readContentTree(sourceDir, overrides);
  const mismatched = !source.ok
    ? matches.map(({ path }) => path)
    : matches.filter((entry) => {
        const active = readContentTree(dirname(entry.path));
        return !active.ok || active.value !== source.value;
      }).map(({ path }) => path);
  return matches.length === 0 ? { name, paths: [], status: "missing" } : mismatched.length > 0 ? { name, paths: mismatched, status: "modified" } : undefined;
};

const dependencySkillInspections = (project: string, input: BootstrapInput, discovered: readonly DiscoveredSkill[],
  folder: string | undefined, proof?: SkillUpgradeProof) => {
  const staged = stagedBindings(project, input);
  const bindings = staged.ok ? staged : pluginBindings(project, input);
  const parsed = parseRootArgs(project, input.pluginRoots);
  const roots = staged.ok || !parsed.ok ? [] : corePluginRoots(NODE_PLUGIN_FACTS_IO, input.workflows, parsed.roots);
  const incoming = new Map(roots.map(root => [rootPluginName(NODE_PLUGIN_FACTS_IO, root), root.path]));
  const specs = dependencyMaterializations(bindings.ok ? bindings.value : input.workflows.flatMap(workflow => {
    const adapter = findWorkflow(workflow);
    return adapter === undefined ? [] : [{ adapter }];
  }));
  const selected = bindings.ok ? specs : specs.filter(spec =>
    folder !== undefined && proof?.pendingSkill(join(folder, spec.targetName)) !== undefined);
  return selected.map(spec => {
    const root = staged.ok || !bindings.ok ? join(pluginTarget(project, spec.plugin), "source") : incoming.get(spec.plugin);
    return { spec, inspection: root === undefined ? null : { project, source: join(root, "skills", spec.sourceSkill),
      host: input.host, python: input.python, discovered, spec, specs } };
  });
};

const skillRequest = (input: EvidenceInput, folder: string, proof?: SkillUpgradeProof) => ({
  project: input.project, spec: input.spec, python: input.python, source: input.source,
  target: join(folder, input.spec.targetName), pin: pinnedVersion(input.spec.plugin),
  retained: (version: string) => retainedSkill(input, version),
  verifiedIncoming: () => verifiedIncoming(input.project, input.source, input.spec),
  ...(proof === undefined ? {} : { proof }),
});

const withSkillProof = (input: EvidenceInput, proof?: SkillUpgradeProof): EvidenceInput => proof === undefined ? input : {
  ...input,
  readVerifiedInstallation: async key => {
    const owner = skillOwner(input.spec) + key.version;
    const digest = proof.proof(key.target, owner);
    return digest === undefined ? undefined : { ...key, digest };
  },
};

type SkillStatus = { readonly status: ReturnType<typeof skillStatus>; readonly recovery?: string };
const recordedSkillStatus = async (input: EvidenceInput, folder: string, evidence: InspectedSkill, proof?: SkillUpgradeProof): Promise<SkillStatus> => {
  const recovery = skillEvidenceRecovery(evidence, input.spec);
  const status = skillStatus(evidence.kind);
  if (evidence.kind === "unsafe" || evidence.kind === "conflict" || evidence.kind === "different") {
    return { status, ...(recovery === undefined ? {} : { recovery }) };
  }
  const request = skillRequest(input, folder, proof);
  const record = await readSkillUpgrade(request);
  if (!record.ok) return { status: "uncertain", recovery: `${record.error.message} ${record.error.recovery}` };
  const pending = await inspectPendingSkill(request, record.value);
  if (!pending.ok) return { status: "uncertain", recovery: `${pending.error.message} ${pending.error.recovery}` };
  switch (pending.value?.kind) {
    case "restore": return { status: "restorable", recovery: `Restore the verified predecessor at ${request.target} and recover the accepted incoming source.` };
    case "install": case "finalize": return { status: "upgradeable" };
    default: return record.value.upgrade?.phase === "complete" && evidence.kind === "missing"
      ? { status: "uncertain", recovery: `The completed skill at ${request.target} is missing. Preserve its backups and reconcile the removal.` }
      : { status, ...(recovery === undefined ? {} : { recovery }) };
  }
};

/** Compare against the pinned staged source, or the verified incoming roots before staging. */
export const driftedSkills = async (project: string, input: BootstrapInput, discovered: readonly DiscoveredSkill[],
  proof?: SkillUpgradeProof): Promise<readonly DriftedSkill[]> => {
  const folder = await HOSTS[input.host].skillsFolder(project);
  const checked = await Promise.all(dependencySkillInspections(project, input, discovered, folder.ok ? folder.value : undefined,
    proof).map(async ({ spec, inspection }): Promise<DriftedSkill | undefined> => {
    if (inspection === null || !folder.ok) return { name: spec.targetName, paths: [], status: "uncertain" as const };
    const evidence = await inspectSkillEvidence(withSkillProof(inspection, proof));
    const { status, recovery } = await recordedSkillStatus(inspection, folder.value, evidence, proof);
    return status === "current" ? undefined : { name: spec.targetName, paths: evidence.paths, status,
      ...(recovery === undefined ? {} : { recovery }) };
  }));
  return checked.filter((entry): entry is DriftedSkill => entry !== undefined);
};

/** Preserve recoverable skills when dependency staging blocks activation. */
export const recoverBlockedDependencySkills = async <A>(project: string, input: BootstrapInput, environment: HostEnvironment,
  blocked: Result<A>, journal?: UpgradeJournal): Promise<Result<A>> => {
  if (blocked.ok) return blocked;
  const discovered = await discoverHost(project, input, environment);
  const folder = await HOSTS[input.host].skillsFolder(project);
  if (!discovered.ok || !folder.ok) return blocked;
  const attempts = await Promise.all(dependencySkillInspections(project, input, discovered.value, folder.value, journal).map(async ({ spec, inspection }) => {
    if (inspection === null) return [];
    const evidence = await inspectSkillEvidence(withSkillProof(inspection, journal));
    const { status, recovery: repair } = await recordedSkillStatus(inspection, folder.value, evidence, journal);
    if (status === "restorable") {
      const restored = await applySkill(inspection, folder.value, evidence, journal, true);
      return restored.ok ? [] : [restored.error.message];
    }
    if (evidence.kind !== "different") return repair === undefined ? [] : [repair];
    const backup = await backUpEditedSkill(inspection, join(folder.value, spec.targetName), evidence);
    return backup.ok ? [] : [backup.error.message];
  }));
  const details = attempts.flat();
  return details.length === 0 ? blocked : fail(blocked.error.code, [blocked.error.message, ...details].join(" "),
    blocked.error.recovery, blocked.error.details);
};

/** Validate materialized dependency skills against their pinned staged sources. */
export const activeSkillsMatch = async (project: string, input: BootstrapInput, discovered: readonly DiscoveredSkill[]): Promise<boolean> =>
  stagedBindings(project, input).ok && (await driftedSkills(project, input, discovered)).length === 0;

/** Plugins this framework ships itself, rather than pinned dependencies. */
export const FRAMEWORK_PLUGINS: readonly string[] = Object.freeze(["unified-plugin-framework"]);

export interface FrameworkSkillRecord {
  readonly name: string;
  readonly plugin: string;
  readonly sha256: string;
}

/** Every framework skill expected in the host's project-local skills directory, paired with its compiled bundle digest. */
export const frameworkSkills = (host: HostName): readonly FrameworkSkillRecord[] =>
  FRAMEWORK_PLUGINS.flatMap((plugin) => {
    const compiled = resolveSourceBundle(frameworkPluginRoot(plugin), host);
    if (!compiled.ok) return [];
    return compiled.value.bundle.files
      .filter((file) => /^skills\/[^/]+\/SKILL\.md$/u.test(file.path))
      .map((file) => {
        const name = file.path.split("/")[1] ?? "";
        return { name, plugin, sha256: sha256(file.content) };
      });
  });

/** Verify every compiled framework skill exists in `discovered` and matches the compiled bundle byte-for-byte. */
export const frameworkSkillsMatch = async (discovered: readonly DiscoveredSkill[], host: HostName): Promise<boolean> => {
  const expected = frameworkSkills(host);
  if (expected.length === 0) return false;
  const checks = await Promise.all(expected.map(async ({ name, sha256: expectedDigest }) => {
    const matches = selectActiveMatches(discovered, name, "unified-plugin-framework", true);
    if (matches.length === 0) return false;
    const files = await Promise.all(matches.map(async ({ path }) => {
      const text = await readText(path);
      return text.ok && text.value !== null && sha256(Buffer.from(text.value, "utf8")) === expectedDigest;
    }));
    return files.every(Boolean);
  }));
  return checks.every(Boolean);
};

/** Fetch and verify missing pinned sources, then stage complete unmodified trees under `.upf-tools/plugins/<name>/source`. */
export const stageDependencies = (project: string, input: BootstrapInput, fetcher: SourceFetcher = GIT_FETCHER): Promise<Result<string>> =>
  fetchDependencies(project, input, fetcher).then((fetched) => fetched.ok ? stageResolved(project, resolvedInput(project, input)) : fetched);
const stageResolved = (project: string, input: BootstrapInput): Promise<Result<string>> => {
  const bindings = pluginBindings(project, input);
  const roots = parseRootArgs(project, input.pluginRoots);
  return !bindings.ok ? Promise.resolve(bindings) : !roots.ok ? Promise.resolve(setupFailure(roots.message))
    : sequence(pluginNames(input), (name) => stageNamed(project, roots.roots, name, input.python), "Pinned dependencies staged.").then((staged) => {
      const checked = staged.ok ? stagedBindings(project, input) : staged;
      return checked.ok ? staged : checked;
    });
};

/** Installed sources are checked against the same binding gate, rather than trusting a marker alone. */
export const stagedBindings = (project: string, input: BootstrapInput): Result<readonly BindingFacts[]> => pluginBindings(project, {
  ...input, pluginRoots: pluginNames(input).map((name) => `${name}@${pinnedVersion(name)}=${join(pluginTarget(project, name), "source")}`),
});
const stageNamed = (project: string, roots: readonly PluginRootArg[], name: string, python: string): Promise<Result<string>> => {
  const root = roots.find((root) => rootPluginName(NODE_PLUGIN_FACTS_IO, root) === name);
  return root === undefined ? Promise.resolve(setupFailure(`No source for ${name}.`)) : stageDependency(project, name, root.path, python);
};
export const stageDependency = async (project: string, name: string, source: string, python = "python3"): Promise<Result<string>> => {
  const target = pluginTarget(project, name);
  const marker = await readConfinedText(project, join(target, "upf-source.json"), python);
  const manifest = JSON.stringify({ source: resolve(source), version: pinnedVersion(name) }, null, 2);
  return !marker.ok ? marker : marker.value !== null ? marker.value === manifest || markerMatches(marker.value, source) ? ok(target)
    : identicalSource(target, source) ? writeText(project, join(target, "upf-source.json"), manifest, marker.value, python).then((saved) => saved.ok ? ok(target) : saved)
      : upgradeWrapper(project, name, source, target, marker.value, manifest, python)
    : directory(project, dirname(target)).then((dir) => dir.ok ? copySource(project, target, source, name, manifest, python) : dir);
};
const wrapperConflict = (name:string) => fail("modified-file",
  `An existing ${name} wrapper has different source settings.`, "Preserve it and reconcile its recorded source.");
const retiredWrapper = (project:string,name:string,version:string):string =>
  join(toolsRoot(project),"retired-dependencies",`${name}@${version}`);
/** A prior staged wrapper may contain interpreter-created caches. Retire the
 * entire wrapper (including those bytes); never execute or copy cache files.
 * Only regular cache files with a corresponding released Python source qualify. */
const generatedPythonCache = (released:ReadonlySet<string>,left:string,right:string,path:string):boolean => {
  const match=/^(?:(.*)\/)?__pycache__\/([^/]+)\.cpython-[0-9]+(?:\.opt-[12])?\.pyc$/u.exec(path);
  if(match===null)return false;
  const source=(match[1]===undefined?"":match[1]+"/")+(match[2]??"")+".py";
  return released.has(source)&&lstatSync(join(left,source)).isFile()&&lstatSync(join(right,path)).isFile();
};
const sameInventory = (left:string,right:string):boolean => {
  try {
    const inventory=distributionFiles(left);
    const released=new Set(inventory.map(({path})=>path));
    const actual=distributionFiles(right);
    const sourceFiles=actual.filter(({path})=>released.has(path)||!generatedPythonCache(released,left,right,path));
    return inventory.every(({sha256})=>sha256!=="unsupported-link")
      && JSON.stringify(inventory)===JSON.stringify(sourceFiles);
  } catch { return false; }
};
const previousWrapper = async(project:string,name:string,target:string,marker:string,skill?:string):Promise<string|null> => {
  try {
    const parsed:unknown=JSON.parse(marker);
    if (!object(parsed) || !versionSegment(parsed.version) || typeof parsed.source!=="string") return null;
    const distributions=join(toolsRoot(project),"distributions");
    const [release,dependencies,dependency,...subpath]=relative(distributions,parsed.source).split(sep);
    if (!versionSegment(release) || dependencies!=="dependencies" || dependency!==`${name}@${parsed.version}`) return null;
    const root=join(distributions,release);
    const previous=join(root,dependencies,dependency,...subpath);
    if (previous!==parsed.source || !await safePath(project,previous) || !await safePath(project,target)) return null;
    if (!await safePath(project, join(root, "distribution.json"))) return null;
    const verified=bundledRoots(root,[{plugin:name,version:parsed.version,path:subpath.join(sep),repository:"",ref:""}]);
    const entries=await readdir(target);
    if (skill !== undefined && (!await safePath(project, join(previous, "skills", skill))
      || !await safePath(project, join(target, "source", "skills", skill))
      || !matchesRendering(join(previous, "skills", skill), join(target, "source", "skills", skill), [undefined]))) return null;
    return verified?.ok && entries.length===2 && entries.includes("source") && entries.includes("upf-source.json")
      && await safePath(project,join(target,"source")) && (skill !== undefined || sameInventory(previous,join(target,"source")))
      ? retiredWrapper(project,name,parsed.version) : null;
  } catch { return null; }
};
/** Accept only the requested version of a wrapper still backed by its release inventory. */
type SourceRequest = Pick<EvidenceInput, "project" | "spec" | "python">;
const verifiedWrapperSkill = async (input: SourceRequest, version: string, wrapper: string): Promise<string | undefined> => {
  const { project, spec, python } = input;
  const marker = await readConfinedText(project, join(wrapper, "upf-source.json"), python);
  const source = join(wrapper, "source", "skills", spec.sourceSkill);
  return marker.ok && marker.value !== null && await safePath(project, source)
    && await previousWrapper(project, spec.plugin, wrapper, marker.value, spec.sourceSkill) === retiredWrapper(project, spec.plugin, version)
    ? source : undefined;
};

const retainedSkill = async (input: SourceRequest, version: string): Promise<string | undefined> =>
  await verifiedWrapperSkill(input, version, pluginTarget(input.project, input.spec.plugin))
    ?? await verifiedWrapperSkill(input, version, retiredWrapper(input.project, input.spec.plugin, version));

/** Development callers may supply a verified checkout directly. Installed wrappers must match the packaged source. */
const verifiedIncoming = async (project: string, source: string, spec: MaterializedSkillSpec): Promise<boolean> => {
  const wrapper = pluginTarget(project, spec.plugin);
  if (source !== join(wrapper, "source", "skills", spec.sourceSkill)) return true;
  const path = join(wrapper, "upf-source.json");
  if (!await safePath(project, path) || !await safePath(project, source)) return false;
  const marker = await readText(path);
  const distributions = join(toolsRoot(project), "distributions") + sep;
  const installed = FRAMEWORK_ROOT.startsWith(distributions);
  if (!marker.ok || marker.value === null) return marker.ok && !installed;
  const parsed = parseJson(marker.value);
  if (!parsed.ok || !object(parsed.value) || typeof parsed.value.source !== "string") return false;
  if (!parsed.value.source.startsWith(distributions)) return !installed;
  return await previousWrapper(project, spec.plugin, wrapper, marker.value, spec.sourceSkill)
    === retiredWrapper(project, spec.plugin, pinnedVersion(spec.plugin));
};

/** Read-only evidence for one selected installation. The caller supplies the verified incoming source. */
export const inspectSkillEvidence = (input: EvidenceInput) =>
  collectSkillEvidence(input, pinnedVersion(input.spec.plugin), retainedSkill, verifiedIncoming);

/** Repeated installations can retire the same verified release more than once.
 * Keep the canonical retained skill proof and preserve each additional wrapper,
 * including its caches, under a unique sibling. Never qualify a disputed archive. */
const wrapperOccupied = (path: string): Promise<boolean> => lstat(path).then(()=>true).catch((error:unknown)=>
  !object(error)||error.code!=="ENOENT");
const retirementDestination = async(project:string,name:string,backup:string,oldMarker:string,python:string):Promise<string|null> => {
  if (!await wrapperOccupied(backup)) return backup;
  const retained=await readConfinedText(project,join(backup,"upf-source.json"),python);
  const prior=parseJson(oldMarker);
  if (!retained.ok || retained.value===null || !prior.ok || !object(prior.value) || typeof prior.value.source!=="string"
    || await previousWrapper(project,name,backup,retained.value)!==backup
    || !sameInventory(prior.value.source,join(backup,"source"))) return null;
  const unique=`${backup}.repeat-${randomUUID()}`;
  return await safePath(project,unique) && !await wrapperOccupied(unique) ? unique : null;
};

const upgradeWrapper = async(project:string,name:string,source:string,target:string,oldMarker:string,marker:string,
  python:string):Promise<Result<string>> => {
  const backup=await previousWrapper(project,name,target,oldMarker);
  if (backup===null || !await safePath(project,backup)) return wrapperConflict(name);
  const parent=await directory(project,dirname(backup));
  if (!parent.ok) return parent;
  return withSetupStage(project,python,async (staged)=>{
    try {
      await copyDependencyTree(source,staged);
      await writeFile(join(staged,"upf-source.json"),marker,{encoding:"utf8",flag:"wx"});
      const current=await readConfinedText(project,join(target,"upf-source.json"),python);
      if (!current.ok || current.value!==oldMarker || await previousWrapper(project,name,target,oldMarker)!==backup)
        return wrapperConflict(name);
      const destination=await retirementDestination(project,name,backup,oldMarker,python);
      if (destination===null) return wrapperConflict(name);
      await rename(target,destination);
      return rename(staged,target).then(()=>ok(target)).catch(async()=>{
        await rename(destination,target).catch(()=>undefined);
        return setupFailure(`Could not replace ${name}; the old wrapper was retained.`);
      });
    } catch { return setupFailure(`Could not stage a verified upgrade of ${name}.`); }
  });
};
const copyDependencyTree = (source:string,staged:string) =>
  cp(source, join(staged, "source"), { recursive: true, dereference: false, verbatimSymlinks: true, errorOnExist: true, force: false,
    filter: (path) => ![".git", "node_modules", ".venv", "__pycache__"].some((part) => path.split(/[\\/]/).includes(part)) });

const identicalSource = (target: string, source: string): boolean => {
  const staged = readContentTree(join(target, "source"));
  const expected = readContentTree(source);
  return staged.ok && expected.ok && staged.value === expected.value;
};
const markerMatches = (raw: string, source: string): boolean => {
  try { const marker: unknown = JSON.parse(raw); return object(marker) && marker.source === resolve(source); }
  catch { return false; }
};
const copySource = async (project: string, target: string, source: string, name: string, marker: string, python: string): Promise<Result<string>> => {
  const occupied = await wrapperOccupied(target);
  const safe = await safePath(project, target);
  return !safe ? fail("symlink-escape", `The ${name} wrapper follows a linked path.`, "Preserve the link and reconcile the installation location.")
    : occupied ? fail("unmanaged-file", `An unmanaged ${name} wrapper already exists.`, "Preserve existing files and reconcile ownership before rerunning.")
    : withSetupStage(project, python, (staged) =>
      copyDependencyTree(source,staged)
      .then(() => writeText(project, join(staged, "upf-source.json"), marker, null, python))
      .then((written) => written.ok ? rename(staged, target).then(() => ok(target)) : written))
      .catch(() => fail("partial-step", `Could not stage ${name}.`, "Preserve the existing source and wrapper, then rerun staging."));
};
const pinnedVersion = (name: string): string => {
  const raw = NODE_PLUGIN_FACTS_IO.readJson(join(FRAMEWORK_PLUGIN, LOCK_FILE));
  const lock = raw.kind === "value" ? parseLock(raw.value) : undefined;
  return lock?.ok ? lock.lock.plugins.find((pin) => pin.plugin === name)?.version ?? "0.0.0" : "0.0.0";
};

/** The selected host's view of this project's setup. */
const hostContext = (project: string, input: BootstrapInput, environment: HostEnvironment): HostContext => ({ project,
  canonical: realProject(project), claudeState: environment.claudeState, tools: toolsRoot(project), python: input.python, codexQuestions: input.consent.codexQuestions,
  ...(input.host === "codex" && input.workflows.includes("discovery") && input.consent.codexQuestions
    ? { discoveryRegistration: codexDiscoveryRegistration(project, process.execPath, join(toolsRoot(project), "bin/agent-plugin"), input.python) } : {}), // fp-allow: no-ambient-effect -- installer program edge
  ...(environment.hostCli?.kind === "available" ? { program: environment.hostCli.program } : {}),
  ...(environment.patience === undefined ? {} : { patience: environment.patience }) });
const realProject = (project: string): string => {
  try { return realpathSync(project); } catch { return resolve(project); }
};

/** Legacy host payload path helper retained for compatibility. */
export const frameworkTarget = (project: string, host: HostName, name: string): string => join(toolsRoot(project), HOSTS[host].frameworkDir, name);

export const registerHost = (project: string, input: BootstrapInput, environment: HostEnvironment): Promise<Result<string>> =>
  HOSTS[input.host].register(hostContext(project, input, environment));
export const hostRegistered = (project: string, input: BootstrapInput, environment: HostEnvironment): Promise<Result<boolean>> =>
  HOSTS[input.host].registered(hostContext(project, input, environment));

/**
 * Deterministic, zero-CLI host plugin activation: records the pinned host spec receipt, materializes all required
 * dependency skills into the host's project-local skills directory (`.agents/skills` or `.claude/skills`), and
 * initializes required project runtimes (`_bmad/`).
 */
export const installHostPlugins = (project: string, input: BootstrapInput, environment: HostEnvironment, names: readonly string[], journal?: UpgradeJournal): Promise<Result<string>> => {
  const host = HOSTS[input.host];
  const context = hostContext(project, input, environment);
  return host.register(context)
    .then((registered) => registered.ok ? materializeDependencies(project, input, environment, names, journal) : registered)
    .then(async (activated) => {
      if (!activated.ok) return activated;
      const runtime = await ensureBmadRuntime(project, input, environment, names);
      return runtime.ok ? activated : runtime;
    });
};

const BMAD_PLUGIN = "bmad-method";
const BMAD_RUNTIME_FILES: readonly string[] = Object.freeze([
  "_bmad/scripts/resolve_customization.py",
  "_bmad/scripts/resolve_config.py",
  "_bmad/config.toml",
]);
const bmadSetupScript = (project: string): string => join(pluginTarget(project, BMAD_PLUGIN), "source/skills/bmad/scripts/setup.py");
const hasStagedBmadSetup = (project: string, input: BootstrapInput): Promise<boolean> =>
  !pluginNames(input).includes(BMAD_PLUGIN)
    ? Promise.resolve(false)
    : readText(bmadSetupScript(project)).then((read) => read.ok && read.value !== null);

/** BMad skills require the project `_bmad/` runtime scripts and config created by the staged `bmad` setup script. */
export const bmadRuntimeReady = async (project: string, input: BootstrapInput): Promise<boolean> => {
  if (!await hasStagedBmadSetup(project, input)) return true;
  const checks = await Promise.all(BMAD_RUNTIME_FILES.map(async (rel) => {
    const file = join(project, rel);
    return await safePath(project, file) && await readText(file).then((read) => read.ok && read.value !== null);
  }));
  return checks.every(Boolean) && await bmadResolverReady(project, input.python);
};

/** Only inspect an output binding when the staged native BMad runtime is selected. */
export const bmadOutputBinding = async (project: string, input: BootstrapInput) =>
  await hasStagedBmadSetup(project, input) ? inspectBmadOutput(project, input.python) : ok(null);

const ensureBmadRuntime = async (
  project: string,
  input: BootstrapInput,
  environment: HostEnvironment,
  names: readonly string[],
): Promise<Result<string>> => {
  if (!names.includes(BMAD_PLUGIN) || !await hasStagedBmadSetup(project, input)) return ok("BMad runtime not required.");
  if (!(await Promise.all(["_bmad", "_bmad/config.toml", "_bmad/custom/config.toml", "_bmad/custom/config.user.toml"]
    .map(path => safePath(project, join(project, path))))).every(Boolean)) {
    return fail("symlink-escape", "The BMad runtime or configuration follows a linked path.", "Preserve the link and reconcile the project runtime location.");
  }
  const folder = await HOSTS[input.host].skillsFolder(project);
  if (!folder.ok) return folder;
  const bareDir = folder.value;
  const activeBmad = join(bareDir, "bmad");
  const activeExists = await readText(join(activeBmad, "scripts/setup.py")).then((read) => read.ok && read.value !== null);
  const skillDir = activeExists ? activeBmad : join(pluginTarget(project, BMAD_PLUGIN), "source/skills/bmad");
  const script = join(skillDir, "scripts/setup.py");
  const initialized = await command(input.python, [script, "--project-root", project, "--skill", skillDir, "--root", bareDir], project, scaled(60_000, environment.patience));
  return initialized.ok ? configureBmadOutput(project, input.python) : initialized;
};

type SkillApplication = {
  readonly name: string;
  readonly status: DriftedSkill["status"] | "current" | "upgraded" | "installed";
  readonly result: Result<string>;
};
const summarizeSkills = (outcomes: readonly SkillApplication[]): Result<string> => {
  const affected = outcomes.filter(({ status }) => status !== "current");
  const summary = affected.map(({ name, status }) => `${name}: ${status}`).join("; ");
  const errors = affected.flatMap(({ result }) => result.ok ? [] : [result.error]);
  return outcomes.every(({ result }) => result.ok)
    ? ok(summary || "Dependency skills are current.")
    : fail("active-skill-drift", [`Dependency skills: ${summary}.`, ...errors.map(({ message }) => message)].join(" "),
      [...errors.map(({ recovery }) => recovery), "After reconciling the reported paths, repeat setup."].join(" "), affected);
};

const materializeDependencies = async (project: string, input: BootstrapInput, environment: HostEnvironment,
  names: readonly string[], journal?: UpgradeJournal): Promise<Result<string>> => {
  if (!pluginNames(input).some((name) => names.includes(name))) return ok("No dependency skills selected.");
  const bindings = stagedBindings(project, input);
  const fallback = bindings.ok ? bindings : pluginBindings(project, input);
  if (!fallback.ok) return fallback;
  const allSpecs = dependencyMaterializations(fallback.value);
  const specs = allSpecs.filter(({ plugin }) => names.includes(plugin));
  const folder = await HOSTS[input.host].skillsFolder(project);
  if (!folder.ok) return folder;
  const discovered = await discoverHost(project, input, environment);
  if (!discovered.ok) return discovered;
  const outcomes = await specs.reduce<Promise<readonly SkillApplication[]>>(async (prior, spec) => {
    const done = await prior;
    const inspection = { project, host: input.host, python: input.python, spec, specs: allSpecs,
      discovered: discovered.value, source: join(pluginTarget(project, spec.plugin), "source/skills", spec.sourceSkill) };
    const evidence = await inspectSkillEvidence(withSkillProof(inspection, journal));
    const { status } = await recordedSkillStatus(inspection, folder.value, evidence, journal);
    const result = await applySkill(inspection, folder.value, evidence, journal);
    return [...done, { name: spec.targetName, status: applicationStatus(status, result.ok), result }];
  }, Promise.resolve([]));
  return summarizeSkills(outcomes);
};

const applicationStatus = (status: ReturnType<typeof skillStatus>, saved: boolean): SkillApplication["status"] => {
  switch (status) {
    case "upgradeable": return saved ? "upgraded" : "upgradeable";
    case "missing": return saved ? "installed" : "missing";
    case "current": return saved ? "current" : "uncertain";
    default: return status;
  }
};

/** Direct callers can also use the older Codex project folder. */
export const materializeSkill = async (project: string, folder: string, spec: MaterializedSkillSpec, python: string): Promise<Result<string>> => {
  const input = { project, spec, python, discovered: [], source: join(pluginTarget(project, spec.plugin), "source/skills", spec.sourceSkill) };
  if (folder === join(project, ".codex/skills")) return applyInspectedSkill({ ...input, host: "codex", legacyCodex: true }, folder);
  const codex = await HOSTS.codex.skillsFolder(project);
  if (codex.ok && folder === codex.value) return applyInspectedSkill({ ...input, host: "codex" }, folder);
  const claude = await HOSTS.claude.skillsFolder(project);
  if (claude.ok && folder === claude.value) return applyInspectedSkill({ ...input, host: "claude" }, folder);
  return setupFailure("The destination is outside the supported project skill folders.");
};

type InspectedSkill = Awaited<ReturnType<typeof inspectSkillEvidence>>;
const applyInspectedSkill = async (input: EvidenceInput, folder: string): Promise<Result<string>> =>
  applySkill(input, folder, await inspectSkillEvidence(input));

const applySkill = async (input: EvidenceInput, folder: string, evidence: InspectedSkill, journal?: UpgradeJournal,
  restoreOnly = false): Promise<Result<string>> => {
  const { project, spec } = input;
  const request = skillRequest(input, folder, journal);
  const { target } = request;
  if (evidence.kind === "unsafe" || !await safePath(project, target)) {
    return fail("symlink-escape", `Skill directory ${spec.targetName} follows a linked path.`, "Preserve the link and reconcile the active skill directory.");
  }
  const recorded = await readSkillUpgrade(request);
  if (!recorded.ok) return recorded;
  if (evidence.kind === "different") return backUpEditedSkill(input, target, evidence);
  const pending = recorded.value.upgrade?.phase === "pending" || journal?.pendingSkill(target) !== undefined;
  if (evidence.kind === "incoming" || evidence.kind === "previous" || evidence.kind === "missing"
    || (evidence.kind === "insufficient" && pending))
    return updateSkill({ ...request, ...(journal === undefined ? {} : { journal }) }, recorded.value,
      evidence.kind === "previous" ? { ...evidence, kind: "previous" } : { kind: evidence.kind }, restoreOnly);
  return fail("modified-file", `Skill ${spec.targetName} is ${skillStatus(evidence.kind)} (${evidence.kind}).`,
    skillEvidenceRecovery(evidence, spec) ?? "Preserve the existing skill and reconcile its content or ownership explicitly.",
    evidence.paths);
};

const backUpEditedSkill = async (input: EvidenceInput, target: string,
  evidence: Extract<InspectedSkill, { kind: "previous" | "different" }>): Promise<Result<string>> => {
  const { project, spec, python } = input;
  const marker = skillOwner(spec) + evidence.version;
  const backup = await preserveModifiedSkill({ project, target, python, digest: evidence.digest, version: evidence.version, marker });
  const paths = evidence.paths.join(", ");
  const verifiedState = `Affected paths: ${paths}. Last verified state: ${marker}.`;
  return backup.ok
    ? fail("modified-file",
      `Skill ${spec.targetName} is modified. Its verified backup is at ${relative(project, backup.value)}. ${verifiedState}`,
      `Preserve the existing skill. For ${paths}, compare the verified backup with the verified predecessor and reconcile the differences before you rerun the installer.`,
      evidence.paths)
    : fail(backup.error.code, `${backup.error.message} ${verifiedState}`, backup.error.recovery, evidence.paths);
};

export const discoverHost = (project: string, input: BootstrapInput, environment: HostEnvironment): Promise<Result<readonly DiscoveredSkill[]>> =>
  HOSTS[input.host].discover(hostContext(project, input, environment));
