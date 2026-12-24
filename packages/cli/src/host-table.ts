import { execFile } from "node:child_process";
import { readlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { codexDiscoveryRegistration } from "@agent-plugins/adapter-codex";
import { fail, nodeProjectFiles, object, ok, type Result } from "@agent-plugins/project";
import type { HostName } from "./host-names.js";
import { parseSkillFrontmatter, hasValidSkillFrontmatter, HOST_SPECS, HOST_SPECS_FILE, hostSpecMatches, mergeHostSpecReceipt, type HostSpecContract } from "./host-specs.js";
import { skillNames } from "./plugin-reader.js";
import { directory, readConfinedText, readText, safePath, writeText } from "./tooling-files.js";
import type { HostCli } from "./tooling-host-cli.js";
import type { ProjectServer, RegisterProjectServers } from "./project-server.js";
import { setupClaudeServers } from "./tooling-claude-mcp.js";
import { configureHostDesktop } from "./tooling-azure-desktop.js";

export interface DiscoveredSkill {
  readonly name: string;
  readonly path: string;
  readonly scope?: string;
  readonly pluginId?: string | null;
}

/** A plugin directory the host should load, under the name its skills are owned by. */
export interface HostPlugin { readonly name: string; readonly root: string; readonly kind: "framework" | "dependency" }

/**
 * Where one project's setup lives. `canonical` is the project's real path; `claudeState` is retained for optional
 * external tooling compatibility and is never mutated during zero-CLI installation.
 */
export interface HostContext {
  readonly program?: string;
  readonly project: string;
  readonly canonical: string;
  readonly claudeState: string;
  readonly tools: string;
  readonly python: string;
  readonly knowledgeCommand?: string;
  readonly codexQuestions?: boolean;
  readonly discoveryRegistration?: ReturnType<typeof codexDiscoveryRegistration>;
  /** Time-limit multiple for optional commands; set only when retrying a timeout. */
  readonly patience?: number;
}

/** What setup needs from the user's environment, read once at the program edge. */
export interface HostEnvironment { readonly claudeState: string; readonly hostCli?: HostCli; readonly patience?: number }

/** One host's spec-driven project layout and deterministic zero-CLI operations. */
export interface HostTooling {
  readonly label: string;
  /** What setup changes for this host, as the installer shows it before asking to apply. */
  readonly changes: string;
  readonly notice?: string;
  /** Legacy host payload folder relative to tools root (retained for path helpers). */
  readonly frameworkDir: string;
  /** The host manifest path defined by this host's spec. */
  readonly manifest: string;
  readonly skillsFolder: (project: string) => Promise<Result<string>>;
  readonly hooksFile: string;
  readonly continuityArgs: readonly string[];
  readonly checkHookRegistry: (project: string, python: string) => Promise<Result<true>>;
  readonly registerProjectServers: RegisterProjectServers;
  /** Pinned host specification contract recorded in `.agent-plugins/host-specs.json`. */
  readonly spec: HostSpecContract;
  readonly catalog: (context: HostContext, plugins: readonly HostPlugin[]) => Promise<Result<string>>;
  readonly register: (context: HostContext) => Promise<Result<string>>;
  readonly registered: (context: HostContext) => Promise<Result<boolean>>;
  readonly activate: (context: HostContext, plugin: HostPlugin) => Promise<Result<string>>;
  readonly discover: (context: HostContext) => Promise<Result<readonly DiscoveredSkill[]>>;
}

const registerSpec = async (context: HostContext, host: HostName): Promise<Result<string>> => {
  const path = join(context.project, HOST_SPECS_FILE);
  if (!await safePath(context.project, path)) {
    return fail("symlink-escape", "The host specification receipt path escapes the project or follows a symbolic link.",
      "Preserve the linked path and choose an unlinked location inside the project.");
  }
  const dir = await directory(context.project, dirname(path));
  if (!dir.ok) return dir;
  const raw = await nodeProjectFiles.read(path)();
  if (!raw.ok) return raw;
  const next = mergeHostSpecReceipt(raw.value, host);
  return isDeepStrictEqual(next, raw.value) ? ok(path)
    : nodeProjectFiles.write(path, next, raw.value)().then((saved) => saved.ok ? ok(path) : saved);
};

const specRegistered = async (context: HostContext, host: HostName): Promise<Result<boolean>> => {
  const path = join(context.project, HOST_SPECS_FILE);
  const raw = await nodeProjectFiles.read(path)();
  return raw.ok ? ok(hostSpecMatches(raw.value, host)) : raw;
};

const linkedSkills = (skillsDir: string): Result<never> =>
  fail("symlink-escape", `The host skills directory (${skillsDir}) uses an unsupported symbolic link.`,
    "Preserve the link and use a real project skills directory.");

const codexSkillsFolder = async (project: string): Promise<Result<string>> => {
  const folder = join(project, HOST_SPECS.codex.skillsDir);
  return await safePath(project, folder) ? ok(folder) : linkedSkills(HOST_SPECS.codex.skillsDir);
};

/** Claude supports one direct same-checkout alias. Return the unlinked target, not the symlink. */
const claudeSkillsFolder = async (project: string): Promise<Result<string>> => {
  const folder = join(project, HOST_SPECS.claude.skillsDir);
  if (await safePath(project, folder)) return ok(folder);
  const alias = await safePath(project, dirname(folder))
    && await readlink(folder).then((link) => link === "../.agents/skills", () => false);
  return alias ? codexSkillsFolder(project) : linkedSkills(HOST_SPECS.claude.skillsDir);
};

/**
 * Deterministic, zero-CLI skill discovery directly from the host's project-local skills directory (`.agents/skills` or
 * `.claude/skills`). Verifies symlink containment and Agent Skills YAML frontmatter without launching any host CLI.
 */
const discoverLocalSkills = async (context: HostContext, resolve: HostTooling["skillsFolder"]): Promise<Result<readonly DiscoveredSkill[]>> => {
  const folder = await resolve(context.project);
  if (!folder.ok) return folder;
  const root = folder.value;
  const names = skillNames(root);
  const checked = await Promise.all(names.map(async (name) => {
    const skillDir = join(root, name);
    const skillFile = join(skillDir, "SKILL.md");
    const contained = await safePath(context.project, skillDir) && await safePath(context.project, skillFile);
    if (!contained) return { kind: "escape" as const, name, path: skillFile };
    const read = await readText(skillFile);
    if (!read.ok || read.value === null) return { kind: "invalid" as const, name, path: skillFile };
    const declared = parseSkillFrontmatter(read.value)?.name;
    return hasValidSkillFrontmatter(read.value, name)
      ? { kind: "valid" as const, skill: { name, path: skillFile, scope: "repo" } satisfies DiscoveredSkill }
      : declared !== undefined && hasValidSkillFrontmatter(read.value, declared)
        ? { kind: "claim" as const, skill: { name: declared, path: skillFile, scope: "repo" } }
        : { kind: "invalid" as const, name, path: skillFile };
  }));
  const escaped = checked.find((entry) => entry.kind === "escape");
  if (escaped !== undefined) {
    return fail("symlink-escape", `Skill ${escaped.name} escapes the project or follows a symbolic link.`,
      "Preserve the linked path and reconcile the active skill directory.");
  }
  // A misnamed folder can conflict with an installed skill, but cannot satisfy discovery by itself.
  const valid = new Set(checked.flatMap(entry => entry.kind === "valid" ? [entry.skill.name] : []));
  return ok(checked.flatMap(entry => entry.kind === "valid" || (entry.kind === "claim" && valid.has(entry.skill.name))
    ? [entry.skill] : []));
};

const CODEX_CONFIG_FILE = ".codex/config.toml" as const;

const TOML_PLAN = String.raw`
import itertools, json, sys, tomllib
request = json.load(sys.stdin)
original = request['existing'] or ''
newline = '\r\n' if '\r\n' in original else '\n'

def stable(value):
    if isinstance(value, dict):
        return ('dict', tuple((key, stable(value[key])) for key in sorted(value)))
    if isinstance(value, list):
        return ('list', tuple(stable(item) for item in value))
    return (type(value).__name__, repr(value))

def choose(candidates, expected):
    def valid(candidate):
        try:
            return stable(tomllib.loads(candidate)) == stable(expected)
        except ValueError:
            return False
    return next(candidate for candidate in candidates if valid(candidate))

def feature(content, key):
    old = tomllib.loads(content)
    features = old.get('features', {})
    if not isinstance(features, dict):
        raise ValueError('features is not a table')
    if key in features:
        return content
    expected = {**old, 'features': {**features, key: True}}
    rows = content.splitlines(keepends=True)
    suffix = '' if not content or content.endswith('\n') else newline
    candidates = itertools.chain(
        ('features.' + key + ' = true' + newline + content,),
        (''.join(rows[:i]) + key + ' = true' + newline + ''.join(rows[i:]) for i in range(len(rows) + 1) if i == 0 or rows[i - 1].endswith('\n')),
        (content + suffix + key + ' = true' + newline,
         content + suffix + '[features]' + newline + key + ' = true' + newline),
    )
    return choose(candidates, expected)

def registration(content, requested):
    current = tomllib.loads(content)
    servers = current.get('mcp_servers', {})
    name = requested['name']
    target = {key: requested[key] for key in ('command', 'args')}
    if name in servers:
        if any(servers[name].get(key) != value for key, value in target.items()):
            prior = servers[name]
            args = target['args']
            known_discovery = name == 'upf_discovery' and len(args) == 7 and args[-2] == '--python' and prior.get('args') == args[:-2]
            known_native = prior.get('args') is not None and prior['args'] in [requested.get('previousArgs'), *requested.get('legacyArgs', [])]
            if prior.get('command') != target['command'] or not (known_discovery or known_native):
                raise ValueError('conflicting project server registration')
            expected = {**current, 'mcp_servers': {**servers, name: {**prior, 'args': args}}}
            rows = content.splitlines(keepends=True)
            candidates = (''.join(rows[:i] + ['args = ' + json.dumps(args, ensure_ascii=False) + newline] + rows[i+1:])
                          for i, row in enumerate(rows) if row.strip().startswith('args'))
            return registration(choose(candidates, expected), requested)
        # Remove only the exact installer-owned environment line from the v0.14.0 gateway.
        # Check the entire parsed TOML to preserve unrelated server configuration.
        if name == 'workflow-integrations' and servers[name].get('env_vars') == ['AZURE_DEVOPS_PAT']:
            clean = {key: value for key, value in servers[name].items() if key != 'env_vars'}
            expected = {**current, 'mcp_servers': {**servers, name: clean}}
            rows = content.splitlines(keepends=True)
            candidates = (''.join(rows[:i] + rows[i+1:]) for i, row in enumerate(rows)
                          if row.strip() == 'env_vars = ["AZURE_DEVOPS_PAT"]')
            return next((candidate for candidate in candidates if stable(tomllib.loads(candidate)) == stable(expected)), content)
        return content
    expected = {**current, 'mcp_servers': {**servers, name: target}}
    section = newline.join((f'[mcp_servers.{name}]', *(key + ' = ' + json.dumps(value, ensure_ascii=False) for key, value in target.items())))
    return choose((content.rstrip('\r\n') + newline * 2 + section + newline,), expected)

try:
    parsed = tomllib.loads(original)
    hooks = parsed.get('hooks', {})
    if not isinstance(hooks, dict) or any(not isinstance(groups, list) or any(not isinstance(group, dict) or not isinstance(group.get('hooks', []), list) or any(not isinstance(handler, dict) for handler in group.get('hooks', [])) for group in groups) for groups in hooks.values()):
        print(json.dumps({'kind': 'invalid'}))
    else:
        native = feature(original, 'default_mode_request_user_input') if request.get('questions', True) else original
        requested = request.get('discovery')
        content = native if requested is None else registration(feature(native, requested['feature']), requested)
        for server in request.get('servers', []):
            content = registration(content, server)
        print(json.dumps({'kind': 'existing' if original == content else 'change', 'content': content, 'hasHooks': 'hooks' in parsed}))
except (ValueError, TypeError, AttributeError, StopIteration):
    print(json.dumps({'kind': 'invalid'}))
`;

type ConfigPlan = { readonly kind: "existing" | "change"; readonly content: string; readonly hasHooks: boolean };
const configFailure = (): Result<never> => fail("invalid-codex-config", "The Codex configuration cannot be safely updated.", "Preserve the file and resolve its TOML or path before rerunning setup.");
const codexHookConflict = (): Result<never> =>
  fail("host-configuration-conflict", "Codex project TOML already declares hooks; UPF will not create a competing .codex/hooks.json registry.",
    "Reconcile the project hook declarations in .codex/config.toml and .codex/hooks.json, preserving unrelated hooks and reviewing normal host trust.");
const planConfig = (python: string, project: string, existing: string | null, discovery: HostContext["discoveryRegistration"], servers:readonly ProjectServer[]=[], questions=true): Promise<Result<ConfigPlan>> => new Promise((resolve) => {
  const child = execFile(python, ["-I", "-c", TOML_PLAN], { cwd: project, timeout: 30000, maxBuffer: 4 * 1024 * 1024 }, (error, stdout) => {
    try {
      const value: unknown = error === null ? JSON.parse(stdout) : null;
      if (object(value) && value.kind === "hook-conflict") return resolve(codexHookConflict());
      resolve(object(value) && (value.kind === "existing" || value.kind === "change") && typeof value.content === "string" && typeof value.hasHooks === "boolean"
        ? ok({ kind: value.kind, content: value.content, hasHooks: value.hasHooks }) : configFailure());
    } catch { resolve(configFailure()); }
  });
  child.stdin?.on("error", () => resolve(configFailure()));
  child.stdin?.end(JSON.stringify({ existing, discovery, servers, questions }));
});
const configPlan = async (context: HostContext): Promise<Result<{ readonly previous: string | null; readonly plan: ConfigPlan }>> => {
  const path = join(context.project, CODEX_CONFIG_FILE);
  if (!await safePath(context.project, path)) return configFailure();
  const existing = await readConfinedText(context.project, path, context.python);
  if (!existing.ok) return configFailure();
  const planned = await planConfig(context.python, context.project, existing.value, context.discoveryRegistration);
  return planned.ok ? ok({ previous: existing.value, plan: planned.value }) : planned;
};

const ensureCodexConfig = async (context: HostContext): Promise<Result<string>> => {
  const path = join(context.project, CODEX_CONFIG_FILE);
  const result = await configPlan(context);
  if (!result.ok) return result;
  if (result.value.plan.kind === "existing") return ok(path);
  const dir = await directory(context.project, dirname(path));
  if (!dir.ok) return dir;
  return writeText(context.project, path, result.value.plan.content, result.value.previous, context.python, true);
};

/** Inspect or register exact project MCP entries without replacing existing TOML. */
export const setupCodexServers = async (project:string, python:string, servers:readonly ProjectServer[], apply:boolean):Promise<Result<boolean>> => {
  const path=join(project,CODEX_CONFIG_FILE);
  if (!await safePath(project,path)) return configFailure();
  const raw=await readConfinedText(project,path,python);
  if (!raw.ok) return configFailure();
  const plan=await planConfig(python,project,raw.value,undefined,servers,false);
  if (!plan.ok) return plan;
  if (plan.value.kind==="existing") return ok(true);
  if (!apply) return ok(false);
  const folder=await directory(project,dirname(path));
  if (!folder.ok) return folder;
  const saved=await writeText(project,path,plan.value.content,raw.value,python,true);
  return saved.ok ? ok(true) : saved;
};

/** Avoid installing competing hook registries or changing existing host trust. */
const checkCodexHookRegistry = async (project: string, python: string): Promise<Result<true>> => {
  const path = join(project, CODEX_CONFIG_FILE);
  if (!await safePath(project, path)) return configFailure();
  const raw = await readConfinedText(project, path, python);
  if (!raw.ok) return configFailure();
  if (raw.value === null) return ok(true);
  const plan = await planConfig(python, project, raw.value, undefined, [], false);
  if (!plan.ok) return plan;
  if (!plan.value.hasHooks) return ok(true);
  const json = await readConfinedText(project, join(project, ".codex/hooks.json"), python);
  return !json.ok ? json : json.value === null ? ok(true) : codexHookConflict();
};

const withCodexHookRegistry = async <A>(context: HostContext, action: () => Promise<Result<A>>): Promise<Result<A>> => {
  const registry = await checkCodexHookRegistry(context.project, context.python);
  return registry.ok ? action() : registry;
};

const CODEX = Object.freeze<HostTooling>({
  label: "Codex",
  changes: "Codex project skills (.agents/skills), config (.codex/config.toml), hooks (.codex/hooks.json), and host spec receipt (.agent-plugins/host-specs.json)",
  frameworkDir: "plugins",
  manifest: ".codex-plugin/plugin.json",
  skillsFolder: codexSkillsFolder,
  hooksFile: ".codex/hooks.json",
  continuityArgs: [],
  checkHookRegistry: checkCodexHookRegistry,
  registerProjectServers: setupCodexServers,
  spec: HOST_SPECS.codex,
  catalog: (_context, _plugins) => Promise.resolve(ok(HOST_SPECS_FILE)),
  register: (context) => withCodexHookRegistry(context, () => registerSpec(context, "codex").then((saved) =>
    saved.ok && context.codexQuestions === true ? ensureCodexConfig(context).then(async (cfg) => {
      if (!cfg.ok || context.discoveryRegistration === undefined) return cfg.ok ? saved : cfg;
      const desktop = await configureHostDesktop(context.project, context.python, true);
      return desktop.ok ? saved : desktop;
    }) : saved)),
  registered: (context) => withCodexHookRegistry(context, async () => {
    const spec = await specRegistered(context, "codex");
    if (!spec.ok || !spec.value || context.codexQuestions !== true) return spec;
    const cfg = await configPlan(context);
    if (!cfg.ok || cfg.value.plan.kind !== "existing" || context.discoveryRegistration === undefined) return cfg.ok ? ok(cfg.value.plan.kind === "existing") : cfg;
    return configureHostDesktop(context.project, context.python, false);
  }),
  activate: (_context, plugin) => Promise.resolve(ok(plugin.name)),
  discover: (context) => discoverLocalSkills(context, codexSkillsFolder),
});

const CLAUDE = Object.freeze<HostTooling>({
  label: "Claude Code",
  changes: "Claude Code project skills (.claude/skills), hooks (.claude/settings.local.json), selected project MCP servers (.mcp.json), and host spec receipt (.agent-plugins/host-specs.json)",
  notice: "Keep generated machine-local MCP paths out of shared commits. Claude still asks for project MCP approval.",
  frameworkDir: "hosts/claude",
  manifest: ".claude-plugin/plugin.json",
  skillsFolder: claudeSkillsFolder,
  hooksFile: ".claude/settings.local.json",
  continuityArgs: ["claude"],
  checkHookRegistry: async () => ok<true>(true),
  registerProjectServers: setupClaudeServers,
  spec: HOST_SPECS.claude,
  catalog: (_context, _plugins) => Promise.resolve(ok(HOST_SPECS_FILE)),
  register: (context) => registerSpec(context, "claude"),
  registered: (context) => specRegistered(context, "claude"),
  activate: (_context, plugin) => Promise.resolve(ok(plugin.name)),
  discover: (context) => discoverLocalSkills(context, claudeSkillsFolder),
});

/** Claude Code keeps its user state in `.claude.json` inside `CLAUDE_CONFIG_DIR` when set, otherwise in the home folder. */
export const claudeStateFile = (home: string, configDir: string | undefined): string => join(configDir ?? home, ".claude.json");

export const HOSTS: Readonly<Record<HostName, HostTooling>> = Object.freeze({ codex: CODEX, claude: CLAUDE });
