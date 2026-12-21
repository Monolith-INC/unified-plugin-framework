import { realpathSync } from "node:fs";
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
import { NODE_PLUGIN_FACTS_IO, readContentTree, readExactSkillTree } from "./plugin-reader.js";
import { command, scaled, sequence } from "./tooling-process.js";
import { HOSTS, type DiscoveredSkill, type HostContext, type HostEnvironment } from "./host-table.js";
import type { HostName } from "./host-names.js";
import { selectActiveMatches, skillOwner, versionSegment } from "./tooling-skill-ownership.js";
import { collectSkillEvidence, matchesRendering, sameSkillTree, skillRendering, type EvidenceInput } from "./tooling-skill-evidence.js";
import { preserveModifiedSkill } from "./tooling-skill-backup.js";
export { selectActiveMatches } from "./tooling-skill-ownership.js";
import { previousBacklogDraftSkill, projectBacklogDraftSkill } from "./tooling-backlog-projection.js";
import { KNOWLEDGE_PLUGIN, projectKnowledgeSkill } from "./tooling-knowledge-command.js";
import { resolveSourceBundle } from "./bundle-source.js";
import { directory, readConfinedText, readText, safePath, setupFailure, withSetupStage, writeText } from "./tooling-files.js";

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
  readonly prior?: readonly ((markdown: string) => string | null)[];
}
const projections = (ref: PluginSkillRef): SkillProjection | undefined => {
  switch (ref.plugin) {
    case KNOWLEDGE_PLUGIN: return { render: projectKnowledgeSkill };
    case "agile-backlog-toolkit": return ref.skill === "generate-work-item" ? { render: projectBacklogDraftSkill, prior: [previousBacklogDraftSkill] } : undefined;
    default: return undefined;
  }
};

export interface MaterializedSkillSpec {
  readonly plugin: string;
  readonly sourceSkill: string;
  readonly targetName: string;
  readonly projection?: SkillProjection;
}

const dependencyRefs = (adapter: BindingFacts["adapter"]): readonly PluginSkillRef[] => [
  ...Object.values(adapter.fulfil).flat(),
  ...adapter.catalog.filter(({ onRequestFor }) => onRequestFor === undefined),
  ...(adapter.supportSkills ?? []),
  ...adapter.knowledgeStores.map(({ plugin, setup }) => ({ plugin, skill: setup })),
];

/** Unique dependency skills to materialize for the selected workflow bindings, with collision-free target names. */
export const dependencyMaterializations = (bindings: readonly BindingFacts[]): readonly MaterializedSkillSpec[] => {
  const specs = bindings.flatMap(({ adapter }) =>
    dependencyRefs(adapter).map((ref): MaterializedSkillSpec => {
      const projection = projections(ref);
      return { plugin: ref.plugin, sourceSkill: ref.skill,
        targetName: projectSkillName(ref, FRAMEWORK_CONTRACT_OPERATIONS),
        ...(projection === undefined ? {} : { projection }) };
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
  readonly status: "upgradeable" | "modified" | "missing" | "uncertain";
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

/** Compare against the pinned staged source, or the verified incoming roots before staging. */
export const driftedSkills = async (project: string, input: BootstrapInput, discovered: readonly DiscoveredSkill[]): Promise<readonly DriftedSkill[]> => {
  const staged = stagedBindings(project, input);
  const bindings = staged.ok ? staged : pluginBindings(project, input);
  if (!bindings.ok) return [];
  const parsed = parseRootArgs(project, input.pluginRoots);
  const roots = staged.ok || !parsed.ok ? [] : corePluginRoots(NODE_PLUGIN_FACTS_IO, input.workflows, parsed.roots);
  const incoming = new Map(roots.map(root => [rootPluginName(NODE_PLUGIN_FACTS_IO, root), root.path]));
  const specs = dependencyMaterializations(bindings.value);
  const checked = await Promise.all(specs.map(async (spec) => {
    const root = staged.ok ? join(pluginTarget(project, spec.plugin), "source") : incoming.get(spec.plugin);
    if (root === undefined) return { name: spec.targetName, paths: [], status: "uncertain" as const };
    const source = join(root, "skills", spec.sourceSkill);
    const evidence = await inspectSkillEvidence({ project, source, host: input.host, python: input.python, discovered, spec, specs });
    const status = skillStatus(evidence.kind);
    return status === "current" ? undefined : { name: spec.targetName, paths: evidence.paths, status };
  }));
  return checked.filter((entry): entry is DriftedSkill => entry !== undefined);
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
const sameInventory = (left:string,right:string):boolean => {
  try {
    const inventory=distributionFiles(left);
    return inventory.every(({sha256})=>sha256!=="unsupported-link")
      && JSON.stringify(inventory)===JSON.stringify(distributionFiles(right));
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
      if (!current.ok || current.value!==oldMarker || await previousWrapper(project,name,target,oldMarker)!==backup
        || await lstat(backup).then(()=>true).catch((error:unknown)=>!object(error)||error.code!=="ENOENT")) return wrapperConflict(name);
      await rename(target,backup);
      return rename(staged,target).then(()=>ok(target)).catch(async()=>{
        await rename(backup,target).catch(()=>undefined);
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
  const occupied = await lstat(target).then(() => true).catch((error: unknown) =>
    !object(error) || error.code !== "ENOENT");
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
const hostContext = (project: string, input: BootstrapInput, environment: HostEnvironment, knowledgeCommand?: string): HostContext => ({ project,
  canonical: realProject(project), claudeState: environment.claudeState, tools: toolsRoot(project), python: input.python, codexQuestions: input.consent.codexQuestions,
  ...(input.host === "codex" && input.workflows.includes("discovery") && input.consent.codexQuestions
    ? { discoveryRegistration: codexDiscoveryRegistration(project, process.execPath, join(toolsRoot(project), "bin/agent-plugin"), input.python) } : {}), // fp-allow: no-ambient-effect -- installer program edge
  ...(environment.hostCli?.kind === "available" ? { program: environment.hostCli.program } : {}),
  ...(knowledgeCommand === undefined ? {} : { knowledgeCommand }), ...(environment.patience === undefined ? {} : { patience: environment.patience }) });
const realProject = (project: string): string => {
  try { return realpathSync(project); } catch { return resolve(project); }
};

/** Legacy host payload path helper retained for compatibility. */
export const frameworkTarget = (project: string, host: HostName, name: string): string => join(toolsRoot(project), HOSTS[host].frameworkDir, name);

export const registerHost = (project: string, input: BootstrapInput, environment: HostEnvironment, knowledgeCommand?: string): Promise<Result<string>> =>
  HOSTS[input.host].register(hostContext(project, input, environment, knowledgeCommand));
export const hostRegistered = (project: string, input: BootstrapInput, environment: HostEnvironment, knowledgeCommand?: string): Promise<Result<boolean>> =>
  HOSTS[input.host].registered(hostContext(project, input, environment, knowledgeCommand));

/**
 * Deterministic, zero-CLI host plugin activation: records the pinned host spec receipt, materializes all required
 * dependency skills into the host's project-local skills directory (`.agents/skills` or `.claude/skills`), and
 * initializes required project runtimes (`_bmad/`).
 */
export const installHostPlugins = (project: string, input: BootstrapInput, environment: HostEnvironment, names: readonly string[]): Promise<Result<string>> => {
  const host = HOSTS[input.host];
  const context = hostContext(project, input, environment);
  return host.register(context)
    .then((registered) => registered.ok ? materializeDependencies(project, input, environment, names) : registered)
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
  return checks.every(Boolean);
};

const ensureBmadRuntime = async (
  project: string,
  input: BootstrapInput,
  environment: HostEnvironment,
  names: readonly string[],
): Promise<Result<string>> => {
  if (!names.includes(BMAD_PLUGIN) || !await hasStagedBmadSetup(project, input)) return ok("BMad runtime not required.");
  if (!await safePath(project, join(project, "_bmad"))) {
    return fail("symlink-escape", "The _bmad runtime directory follows a linked path.", "Preserve the link and reconcile the project runtime location.");
  }
  const folder = await HOSTS[input.host].skillsFolder(project);
  if (!folder.ok) return folder;
  const bareDir = folder.value;
  const activeBmad = join(bareDir, "bmad");
  const activeExists = await readText(join(activeBmad, "scripts/setup.py")).then((read) => read.ok && read.value !== null);
  const skillDir = activeExists ? activeBmad : join(pluginTarget(project, BMAD_PLUGIN), "source/skills/bmad");
  const script = join(skillDir, "scripts/setup.py");
  return command(input.python, [script, "--project-root", project, "--skill", skillDir, "--root", bareDir], project, scaled(60_000, environment.patience));
};

type SkillApplication = {
  readonly name: string;
  readonly status: DriftedSkill["status"] | "current" | "upgraded" | "installed";
  readonly result: Result<string>;
};
const summarizeSkills = (outcomes: readonly SkillApplication[]): Result<string> => {
  const affected = outcomes.filter(({ status }) => status !== "current");
  const summary = affected.map(({ name, status }) => `${name}: ${status}`).join("; ");
  const modified = affected.flatMap(({ status, result }) => status === "modified" && !result.ok ? [result.error.message] : []);
  return outcomes.every(({ result }) => result.ok)
    ? ok(summary || "Dependency skills are current.")
    : fail("active-skill-drift", `Dependency skills: ${summary}.`,
      [...modified, "Preserve the reported copies and use each skill's recovery before retrying."].join(" "), affected);
};

const materializeDependencies = async (project: string, input: BootstrapInput, environment: HostEnvironment,
  names: readonly string[]): Promise<Result<string>> => {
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
    const evidence = await inspectSkillEvidence(inspection);
    const result = await applySkill(inspection, folder.value, evidence);
    const status = skillStatus(evidence.kind);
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

type SkillUpgrade = { readonly phase:"pending"|"complete"; readonly target:string; readonly from:string;
  readonly to:string; readonly before:string; readonly after:string };
type SkillUpgradeRecord = { readonly path:string; readonly raw:string|null; readonly upgrade:SkillUpgrade|null };
const absent = (path:string):Promise<boolean> => lstat(path).then(()=>false).catch((error:unknown)=>object(error)&&error.code==="ENOENT");
const skillBackup = (project:string,folder:string,spec:MaterializedSkillSpec,version:string):string =>
  join(toolsRoot(project),"retired-skills",version,folder.endsWith(join(".claude","skills"))?"claude":"codex",spec.targetName);
const skillTreeDigest = (value:unknown):value is string => typeof value==="string" && /^[0-9a-f]{64}$/u.test(value);
const readSkillUpgrade = async(project:string,target:string,spec:MaterializedSkillSpec,python:string):Promise<Result<SkillUpgradeRecord>>=>{
  const location=relative(project,target);
  const path=join(toolsRoot(project),"skill-upgrades",`${sha256(location)}.json`);
  const loaded=await readConfinedText(project,path,python);
  if (!loaded.ok) return loaded;
  if (loaded.value===null) return ok({path,raw:null,upgrade:null});
  const parsed=parseJson(loaded.value);
  const value=parsed.ok?parsed.value:undefined;
  if (!object(value)||value.target!==location||(value.phase!=="pending"&&value.phase!=="complete")
    ||!versionSegment(value.from)||typeof value.to!=="string"||!value.to.startsWith(skillOwner(spec))
    ||!versionSegment(value.to.slice(skillOwner(spec).length))||value.to===`${skillOwner(spec)}${value.from}`
    ||!skillTreeDigest(value.before)||!skillTreeDigest(value.after))
    return setupFailure(`The saved ${spec.targetName} skill upgrade cannot be verified; preserve it and reconcile it explicitly.`);
  return ok({path,raw:loaded.value,upgrade:{phase:value.phase,target:location,from:value.from,to:value.to,before:value.before,after:value.after}});
};
const saveSkillUpgrade = async(project:string,record:SkillUpgradeRecord,upgrade:SkillUpgrade,python:string):Promise<Result<SkillUpgradeRecord>>=>{
  const raw=JSON.stringify(upgrade);
  const saved=await writeText(project,record.path,raw,record.raw,python);
  if (!saved.ok) return saved;
  const observed=await readConfinedText(project,record.path,python);
  return observed.ok&&observed.value===raw?ok({path:record.path,raw,upgrade}):setupFailure("The skill upgrade record could not be read back.");
};
const verifiedRetiredSkill = async(project:string,spec:MaterializedSkillSpec,backup:string,version:string,python:string):Promise<string|undefined>=>{
  if (!versionSegment(version) || !await safePath(project, backup)) return undefined;
  const previous = await retainedSkill({ project, spec, python }, version);
  if (previous === undefined) return undefined;
  const marker=await readConfinedText(project,join(backup,".upf-source"),python);
  const rendering=await skillRendering(previous, spec, "retained");
  const active=readContentTree(backup);
  return marker.ok && marker.value===`${skillOwner(spec)}${version}` && active.ok
    && rendering !== null && matchesRendering(previous, backup, [rendering.current, ...rendering.previous]) ? active.value : undefined;
};
const recoverRetiredSkill = async (project:string,folder:string,spec:MaterializedSkillSpec,target:string,record:SkillUpgradeRecord,python:string):Promise<Result<boolean>> => {
  if (!await absent(target)) return ok(false);
  if (record.upgrade?.phase==="complete") return setupFailure(`The completed ${spec.targetName} skill is missing; preserve its backups and reconcile it explicitly.`);
  if (record.upgrade?.phase==="pending") {
    const {from,before}=record.upgrade;
    const backup=skillBackup(project,folder,spec,from);
    if (await verifiedRetiredSkill(project,spec,backup,from,python)!==before)
      return setupFailure(`The pending ${spec.targetName} skill backup no longer matches its recorded content.`);
    return restoreRetiredSkill(backup,target,spec);
  }
  const versions=await readdir(join(toolsRoot(project),"retired-skills")).catch((error:unknown)=>
    object(error)&&error.code==="ENOENT"?[]:null);
  if (versions===null) return setupFailure(`The ${spec.targetName} skill backup history is unreadable.`);
  const candidates=await Promise.all(versions.filter(versionSegment).map(async(version)=>{
    const backup=skillBackup(project,folder,spec,version);
    return await absent(backup)?null:await verifiedRetiredSkill(project,spec,backup,version,python)===undefined?"":backup;
  }));
  const matches=candidates.filter((entry):entry is string=>entry!==null);
  if (matches.includes("")) return setupFailure(`A retained ${spec.targetName} backup was modified or cannot be verified; preserve it and reconcile it explicitly.`);
  if (matches.length===0) return ok(false);
  if (matches.length!==1) return setupFailure(`Multiple retained backups for ${spec.targetName} need reconciliation.`);
  const backup=matches[0];
  if (backup===undefined) return ok(false);
  return restoreRetiredSkill(backup,target,spec);
};
const restoreRetiredSkill = async(backup:string,target:string,spec:MaterializedSkillSpec):Promise<Result<boolean>>=>
  await absent(target)?rename(backup,target).then(()=>ok(true)).catch(()=>setupFailure(`Could not restore the retained ${spec.targetName} skill; preserve its backup and retry.`))
    :setupFailure(`The active ${spec.targetName} skill appeared while recovering it; preserve both copies.`);
const beginSkillUpgrade = async(project:string,record:SkillUpgradeRecord,upgrade:SkillUpgrade,python:string):Promise<Result<SkillUpgradeRecord>>=>{
  if (record.upgrade?.phase!=="pending") return saveSkillUpgrade(project,record,upgrade,python);
  const observed=await readConfinedText(project,record.path,python);
  return observed.ok&&observed.value===record.raw&&JSON.stringify(record.upgrade)===JSON.stringify(upgrade)
    ? ok(record):setupFailure("The pending skill upgrade does not match the installed predecessor; reconcile the saved upgrade before retrying.");
};
const finishSkillUpgrade = async(project:string,folder:string,spec:MaterializedSkillSpec,target:string,record:SkillUpgradeRecord,python:string):Promise<Result<string>>=>{
  if (record.upgrade?.phase!=="pending") return ok(target);
  const {from,before,after,to}=record.upgrade;
  const marker=await readConfinedText(project,join(target,".upf-source"),python);
  const active=readContentTree(target);
  if (!marker.ok||marker.value!==to||!active.ok||active.value!==after
    ||await verifiedRetiredSkill(project,spec,skillBackup(project,folder,spec,from),from,python)!==before)
    return setupFailure(`The ${spec.targetName} replacement and its retained backup could not both be verified.`);
  const done=await saveSkillUpgrade(project,record,{...record.upgrade,phase:"complete"},python);
  return done.ok?ok(target):done;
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

const applySkill = async (input: EvidenceInput, folder: string, evidence: InspectedSkill): Promise<Result<string>> => {
  const { project, spec, source, python } = input;
  const target = join(folder, spec.targetName);
  if (evidence.kind === "unsafe" || !await safePath(project, target)) {
    return fail("symlink-escape", `Skill directory ${spec.targetName} follows a linked path.`, "Preserve the link and reconcile the active skill directory.");
  }
  if (evidence.kind === "different") {
    const backup = await preserveModifiedSkill({ project, target, python, digest: evidence.digest, version: evidence.version,
      marker: skillOwner(spec) + evidence.version });
    return backup.ok
      ? fail("modified-file", `Skill ${spec.targetName} is modified. Its verified backup is at ${relative(project, backup.value)}.`,
        "Preserve the existing skill and reconcile its content explicitly.", evidence.paths)
      : backup;
  }
  if (evidence.kind !== "incoming" && evidence.kind !== "previous" && evidence.kind !== "missing")
    return fail("modified-file", `Skill ${spec.targetName} is ${skillStatus(evidence.kind)} (${evidence.kind}).`,
      "Preserve the existing skill and reconcile its content or ownership explicitly.", evidence.paths);
  const recorded=await readSkillUpgrade(project,target,spec,python);
  if (!recorded.ok) return recorded;
  const pending=recorded.value.upgrade?.phase==="pending"?recorded.value.upgrade:null;
  if (evidence.kind === "incoming" && pending === null) return ok(target);
  if (!await verifiedIncoming(project, source, spec)) return wrapperConflict(spec.plugin);
  const ownerPrefix = skillOwner(spec);
  const pin = pinnedVersion(spec.plugin);
  const expected = `${ownerPrefix}${pin}`;
  const overrides = await skillRendering(source, spec);
  if (overrides === null) return setupFailure(`The pinned ${spec.plugin}/${spec.sourceSkill} cannot be adapted to the UPF draft contract.`);
  const sourceDigest = readContentTree(source, overrides.current);
  if (!sourceDigest.ok || !readExactSkillTree(source, overrides.current).ok)
    return setupFailure(`Staged source for ${spec.plugin}/${spec.sourceSkill} is unreadable.`);
  if (pending!==null&&(pending.to!==expected||pending.after!==sourceDigest.value))
    return setupFailure(`The pending ${spec.targetName} upgrade targets a different dependency; preserve it and reconcile it explicitly.`);
  if (evidence.kind === "incoming") return finishSkillUpgrade(project,folder,spec,target,recorded.value,python);
  if (evidence.kind === "missing") {
    const recovered = await recoverRetiredSkill(project, folder, spec, target, recorded.value, python);
    if (!recovered.ok) return recovered;
    if (recovered.value) return applyInspectedSkill(input, folder);
  }
  if (evidence.kind === "previous" && evidence.version === pin) {
    if (pending!==null) return setupFailure(`The ${spec.targetName} replacement differs from the pending upgrade.`);
    const migration = overrides.migration;
    const targetFile = join(target, "SKILL.md");
    const old = migration === null ? null : await readConfinedText(project, targetFile, python);
    const marker = await readConfinedText(project, join(target, ".upf-source"), python);
    return migration !== null && old?.ok && migration.before.includes(old.value ?? "")
      && marker.ok && marker.value === expected && sameSkillTree(target, evidence.digest)
      ? writeText(project, targetFile, migration.after, old.value, python, true).then(saved => saved.ok ? ok(target) : saved)
      : fail("modified-file", `Active skill ${spec.targetName} differs from its pinned source.`, "Preserve the edited copy and reconcile it explicitly.");
  }
  if (evidence.kind === "previous") {
    const { version, digest } = evidence;
    const verified = readContentTree(target);
    if (!verified.ok || !sameSkillTree(target, digest))
      return fail("modified-file", `Cannot verify ${spec.targetName} against the previous dependency.`,
        "Preserve the skill and check the retained dependency and its release inventory.");
    const backup=skillBackup(project,folder,spec,version);
    const backups=await directory(project,dirname(backup));
    if (!backups.ok) return backups;
    if (!await safePath(project,backup) || !await absent(backup))
      return setupFailure(`A previous backup for ${spec.targetName} already exists.`);
    return withSetupStage(project,python,async(staged)=>{
      try {
        await cp(source,staged,{recursive:true,errorOnExist:false,force:false});
        if (overrides.current?.has("SKILL.md")) await writeFile(join(staged,"SKILL.md"),overrides.current.get("SKILL.md") ?? "","utf8");
        await writeFile(join(staged,".upf-source"),expected,"utf8");
        const stagedDigest=readContentTree(staged);
        if (!stagedDigest.ok||stagedDigest.value!==sourceDigest.value) return setupFailure(`The staged ${spec.targetName} skill changed before replacement.`);
        const begun=await beginSkillUpgrade(project,recorded.value,
          {phase:"pending",target:relative(project,target),from:version,to:expected,before:verified.value,after:sourceDigest.value},python);
        if (!begun.ok) return begun;
        const currentMarker=await readConfinedText(project,join(target,".upf-source"),python);
        if (!currentMarker.ok || currentMarker.value!==ownerPrefix + version || !sameSkillTree(target, digest))
          return fail("modified-file", `Active skill ${spec.targetName} changed during staging.`, "Preserve the edited copy and reconcile it explicitly.");
        if (!await absent(backup)) return setupFailure(`A previous backup for ${spec.targetName} already exists.`);
        await rename(target,backup);
        return await rename(staged,target).then(()=>finishSkillUpgrade(project,folder,spec,target,begun.value,python),async()=>{
          const restored=await restoreRetiredSkill(backup,target,spec);
          return setupFailure(restored.ok ? `Could not replace ${spec.targetName}; the previous skill was restored.` : `Could not replace ${spec.targetName}; its previous skill remains in ${backup}.`);
        });
      } catch { return setupFailure(`Could not stage or retain the previous ${spec.targetName} skill.`); }
    });
  }
  if (pending!==null) return setupFailure(`The pending ${spec.targetName} upgrade could not verify ownership of the active skill.`);
  const existing = await readText(join(target, "SKILL.md"));
  if (!existing.ok) return existing;
  if (existing.value !== null) {
    return fail("unmanaged-file", `Existing skill ${spec.targetName} is unmanaged; preserve it.`, "Move or reconcile the unmanaged skill before rerunning setup.");
  }
  const created = await directory(project, target);
  if (!created.ok) return created;
  try {
    const entries = await readdir(target);
    if (entries.length > 0) return fail("unmanaged-file", `Existing skill directory ${spec.targetName} is not empty.`, "Preserve existing files and reconcile ownership before rerunning.");
    await cp(source, target, { recursive: true, errorOnExist: false, force: false });
    if (overrides.current?.has("SKILL.md")) {
      await writeFile(join(target, "SKILL.md"), overrides.current.get("SKILL.md") ?? "", "utf8");
    }
    await writeFile(join(target, ".upf-source"), expected, "utf8");
    return ok(target);
  } catch {
    return fail("partial-step", `Skill ${spec.targetName} could not be materialized; inspect its partial directory before resuming.`, "Clean or reconcile the partial skill directory, then rerun setup.");
  }
};

export const discoverHost = (project: string, input: BootstrapInput, environment: HostEnvironment): Promise<Result<readonly DiscoveredSkill[]>> =>
  HOSTS[input.host].discover(hostContext(project, input, environment));
