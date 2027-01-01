import { execFile } from "node:child_process";
import { lstat } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { fail, flatMap, nodeProjectIO, object, ok, parseJson, parseSettings, type Result } from "@agent-plugins/project";
import { readConfinedText, safePath, writeText } from "./tooling-files.js";
import { command } from "./tooling-process.js";

const BASE = "_bmad/config.toml";
const TEAM = "_bmad/custom/config.toml";
const USER = "_bmad/custom/config.user.toml";
const RESOLVER = "_bmad/scripts/resolve_config.py";
const OUTPUT_KEY = "core.output_folder";
const DEFAULT = "{project-root}/_bmad-output";
const conflict = (message: string): Result<never> => fail("bmad-output-conflict", message,
  "Preserve existing BMad configuration and outputs; reconcile its native core.output_folder setting, then rerun setup.");

type Binding =
  | { readonly kind: "ready"; readonly output: string; readonly source: "base" | "team" | "user" }
  | { readonly kind: "configure"; readonly observed: string | null; readonly output: string;
      readonly previous: string | null; readonly content: string };

// Use the selected Python's strict TOML parser to decide whether a new field
// can be inserted without rewriting or changing any existing setting or comment.
// The native resolver, not this editing plan, verifies the effective output.
const PLAN = String.raw`
import copy,json,re,sys,tomllib
r=json.load(sys.stdin)
def layer(raw):
    parsed=tomllib.loads(raw or "")
    core=parsed.get("core", {})
    if not isinstance(core,dict): raise ValueError("core must be a table")
    value=core.get("output_folder")
    if value is not None and (not isinstance(value,str) or not value or value.strip()!=value or any(c in value for c in "\r\n\0")):
        raise ValueError("output_folder must be a nonempty path")
    return parsed,value
def show(value):
    print(json.dumps(value))
base,b=layer(r["base"]); team,t=layer(r["team"]); user,u=layer(r["user"])
for source,value in (("user",u),("team",t),("base",b if b!=r["default"] else None)):
    if value is not None:
        show({"kind":"ready","output":value,"source":source});sys.exit()
s=r["team"] or ""
target=copy.deepcopy(team)
target.setdefault("core",{})["output_folder"]=r["desired"]
nl="\r\n" if "\r\n" in s else "\n"
key="output_folder = "+json.dumps(r["desired"],ensure_ascii=False)
end="" if not s or s.endswith(("\n","\r")) else nl
candidates=[s+end+(nl if s else "")+"[core]"+nl+key+nl, "core."+key+nl+s]
# An explicit root table or inline table may already contain unrelated fields.
for m in re.finditer(r"(?m)^[ \t]*\[[ \t]*(?:core|\"core\"|'core')[ \t]*\][ \t]*(?:#[^\r\n]*)?(?:\r?\n|$)",s):
    at=m.end()
    candidates.append(s[:at]+("" if s[:at].endswith("\n") else nl)+key+nl+s[at:])
for m in re.finditer(r"(?m)^[ \t]*(?:core|\"core\"|'core')[ \t]*=[ \t]*\{",s):
    at=m.end()
    candidates.extend(s[:at]+" "+key+tail+s[at:] for tail in (", "," "))
for candidate in candidates:
    try:
        if tomllib.loads(candidate)==target:
            show({"kind":"configure","observed":b,"output":r["desired"],"content":candidate});sys.exit()
    except ValueError: pass
raise ValueError("cannot add output_folder without preserving existing TOML")
`;
const plan = (project: string, python: string, inputs: { readonly base: string; readonly team: string | null; readonly user: string | null },
  output: string): Promise<Result<Binding>> => new Promise((settle) => {
  const blocked = () => conflict("BMad's native configuration cannot be safely extended with an output folder.");
  const child = execFile(python, ["-I", "-c", PLAN], { cwd: project, timeout: 30_000, maxBuffer: 4 * 1024 * 1024 }, (error, stdout) => {
    const result = error === null ? parseJson(stdout) : blocked();
    if (!result.ok || !object(result.value)) return settle(blocked());
    const value = result.value;
    if (value.kind === "ready" && typeof value.output === "string" &&
      (value.source === "base" || value.source === "team" || value.source === "user"))
      return settle(ok({ kind: "ready", output: value.output, source: value.source }));
    return settle(value.kind === "configure" && value.output === output && typeof value.content === "string"
      && (value.observed === null || value.observed === DEFAULT)
      ? ok({ kind: "configure", observed: value.observed, output, previous: inputs.team, content: value.content })
      : blocked());
  });
  child.stdin?.on("error", () => settle(blocked()));
  child.stdin?.end(JSON.stringify({ ...inputs, desired: output, default: DEFAULT }));
});
const resolverFiles = ["resolve_config.py", "config_utils.py"] as const;
export const bmadResolverReady = async (project: string, python: string): Promise<boolean> => {
  const checks = await Promise.all(resolverFiles.map(async (file) => {
    const [installed, staged] = await Promise.all([
      readConfinedText(project, join(project, "_bmad/scripts", file), python),
      readConfinedText(project, join(project, ".upf-tools/plugins/bmad-method/source/skills/bmad/scripts", file), python),
    ]);
    return installed.ok && staged.ok && installed.value !== null && installed.value === staged.value;
  }));
  return checks.every(Boolean);
};
const nativeOutput = async (project: string, python: string): Promise<Result<string | null>> => {
  const script = join(project, RESOLVER);
  if (!await bmadResolverReady(project, python))
    return conflict("The installed BMad configuration resolver does not match its staged native source.");
  const observed = await command(python, [script, "--project-root", project, "--key", OUTPUT_KEY], project, 30_000);
  if (!observed.ok) return conflict("The native BMad configuration resolver could not verify its output folder.");
  const parsed = parseJson(observed.value);
  return parsed.ok && object(parsed.value) && (parsed.value[OUTPUT_KEY] === undefined || typeof parsed.value[OUTPUT_KEY] === "string")
    ? ok((parsed.value[OUTPUT_KEY] as string | undefined) ?? null)
    : conflict("The native BMad configuration resolver returned an invalid output folder.");
};
const readBinding = async (project: string, python: string, output: string): Promise<Result<Binding>> => {
  const [base, team, user] = await Promise.all([BASE, TEAM, USER].map(path => readConfinedText(project, join(project, path), python)));
  if (base === undefined || team === undefined || user === undefined || !base.ok || !team.ok || !user.ok || base.value === null)
    return conflict("The BMad configuration layers are missing or unreadable.");
  const candidate = await plan(project, python, { base: base.value, team: team.value, user: user.value }, output);
  if (!candidate.ok) return candidate;
  const observed = await nativeOutput(project, python);
  const expected = candidate.value.kind === "ready" ? candidate.value.output : candidate.value.observed;
  return !observed.ok ? observed : observed.value === expected ? candidate
    : conflict("The native BMad resolver disagrees with the observed configuration layers.");
};

/** Mirror the accepted project artifacts root only when no BMad output override exists. */
export const inspectBmadOutput = async (project: string, python: string): Promise<Result<Binding>> => {
  const settings = flatMap(await nodeProjectIO(project).readSettings(), parseSettings);
  if (!settings.ok) return settings;
  const artifacts = settings.value.artifactsPath;
  const target = resolve(project, artifacts, "BMad");
  const unsafe = () => conflict("The accepted BMad artifacts folder must be inside the project, not a file or a linked path.");
  if (artifacts.trim() !== artifacts || /[\r\n\0]/u.test(artifacts) || artifacts.includes("{project-root}")
    || !await safePath(project, target)) return unsafe();
  const directory = await lstat(target).then(info => info.isDirectory())
    .catch((error: unknown) => object(error) && error.code === "ENOENT");
  return directory ? readBinding(project, python, `{project-root}/${relative(project, target).split(sep).join("/")}`) : unsafe();
};

export const configureBmadOutput = async (project: string, python: string): Promise<Result<string>> => {
  const binding = await inspectBmadOutput(project, python);
  if (!binding.ok) return binding;
  if (binding.value.kind === "ready") return ok(binding.value.output);
  const { content, previous, output } = binding.value;
  const path = join(project, TEAM);
  const saved = await writeText(project, path, content, previous, python, true);
  if (!saved.ok) return saved;
  const observed = await inspectBmadOutput(project, python);
  return observed.ok && observed.value.kind === "ready" && observed.value.output === output
    ? ok(output) : conflict("BMad's configured output changed during setup or the native readback could not be verified.");
};
