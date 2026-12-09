import { join, resolve } from "node:path";
import { fail, nodeProjectIO, object, ok, parseJson, parseSettings, type Result } from "@agent-plugins/project";
import { readConfinedText, safePath, writeText } from "./tooling-files.js";

const ARTIFACT_OVERRIDES = ["AGILE_WORKFLOW_ARTIFACTS_PATH", "AGILE_WORKFLOW_ARTIFACTS"] as const;
const conflict = (message: string): Result<never> => fail("backlog-artifacts-conflict", message,
  "Reconcile Agile Backlog Toolkit with the accepted UPF artifacts path, then rerun setup. Existing settings are preserved.");

type Binding =
  | { readonly kind: "ready"; readonly path: string }
  | { readonly kind: "configure"; readonly path: string; readonly raw: string | null; readonly config: Readonly<Record<string, unknown>>; readonly artifacts: string };

const parseBinding = (project: string, path: string, raw: string | null, artifacts: string): Result<Binding> => {
  const parsed = raw === null ? ok({}) : parseJson(raw);
  if (!parsed.ok || !object(parsed.value)) return conflict("The native backlog configuration is not a readable JSON object.");
  const saved = parsed.value.artifacts_path;
  switch (true) {
    case saved === undefined || saved === null:
      return ok({ kind: "configure", path, raw, config: parsed.value, artifacts });
    case typeof saved === "string" && saved.trim() === saved && saved.length > 0 && resolve(project, saved) === resolve(project, artifacts):
      return ok({ kind: "ready", path });
    default: return conflict("The native backlog configuration points to a different artifacts path.");
  }
};

const inspect = async (project: string, python: string): Promise<Result<Binding>> => {
  const raw = await nodeProjectIO(project).readSettings();
  const settings = raw.ok ? parseSettings(raw.value) : raw;
  if (!settings.ok) return settings;
  const { artifactsPath } = settings.value;
  const target = resolve(project, artifactsPath);
  if (artifactsPath.trim() !== artifactsPath || /[\r\n\0]/u.test(artifactsPath)
    || (target !== resolve(project) && !await safePath(project, target))) {
    return conflict("The accepted backlog artifacts path must be inside the project and not follow a link.");
  }
  const override = ARTIFACT_OVERRIDES.map((key) => process.env[key]?.trim()).find(Boolean); // Environment is read at the setup boundary.
  if (override !== undefined && resolve(project, override) !== target) {
    return conflict("A native backlog artifacts environment override conflicts with the accepted UPF setting.");
  }
  const path = join(project, ".agile-backlog-toolkit", "config.json");
  const config = await readConfinedText(project, path, python);
  return config.ok ? parseBinding(project, path, config.value, artifactsPath) : config;
};

/** Mirror only the accepted document path into the existing native project settings contract. */
export const inspectBacklogArtifacts = inspect;
export const configureBacklogArtifacts = async (project: string, python: string): Promise<Result<string>> => {
  const binding = await inspect(project, python);
  if (!binding.ok) return binding;
  const value = binding.value;
  return value.kind === "ready" ? ok(value.path)
    : writeText(project, value.path, JSON.stringify({ ...value.config, artifacts_path: value.artifacts }, null, 2) + "\n",
        value.raw, python, true);
};
