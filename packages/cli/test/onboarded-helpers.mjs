// Shared fixtures for the adapter-check and upgrade-check tests.
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { normalizeCanonicalPlugin } from "@agent-plugins/compiler";
import { mappingDigest, reviewToolkitAdapter } from "@agent-plugins/workflows";

import { NODE_PLUGIN_FACTS_IO } from "../dist/plugin-reader.js";


export const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "../../..");
export const framework = repoRoot;

export const TOOLKIT_SKILLS = ["review-task", "review-story-preflight", "review-story-postflight", "review-feature", "review-setup"];

export const writeJson = (path, value) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof value === "string" ? value : JSON.stringify(value));
  return path;
};

export const fakeToolkit = (skills, version = "0.6.0") => {
  const root = mkdtempSync(join(tmpdir(), "upf-toolkit-"));
  writeJson(join(root, "plugin.json"), {
    $schema: "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
    name: "monolithic-code-review-toolkit",
    version,
  });
  skills.map((skill) => writeJson(join(root, "skills", skill, "SKILL.md"), `---\nname: ${skill}\ndescription: Test skill.\n---\n`));
  return root;
};

export const fakeCanvas = () => {
  const root = mkdtempSync(join(tmpdir(), "upf-canvas-"));
  writeJson(join(root, "plugin.json"), {
    $schema: "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
    name: "pr-review-canvas",
    version: "0.0.3",
  });
  writeJson(join(root, "skills", "pr-review-canvas", "SKILL.md"), "---\nname: pr-review-canvas\ndescription: Test skill.\n---\n");
  canvasFiles.map((file) => writeJson(join(root, file), "fixture asset"));
  return root;
};

const canvasFiles = reviewToolkitAdapter.catalog.find(({ plugin }) => plugin === "pr-review-canvas").files;
export const canvasContent = (root) => {
  const result = NODE_PLUGIN_FACTS_IO.readPlugin(root, new Map([["pr-review-canvas", canvasFiles]]));
  assert.equal(result.ok, true);
  return result.value;
};

export const digestOf = (root) => {
  const canonical = normalizeCanonicalPlugin(root);
  assert.equal(canonical.ok, true);
  return canonical.value.sourceDigest;
};

export const copyFrameworkAllowlist = (dest, { unpinned = false } = {}) => {
  mkdirSync(dest, { recursive: true });
  cpSync(join(framework, "plugin.json"), join(dest, "plugin.json"));
  cpSync(join(framework, "skills"), join(dest, "skills"), { recursive: true });
  if (!unpinned) cpSync(join(framework, "io.github.monolith-inc.upf"), join(dest, "io.github.monolith-inc.upf"), { recursive: true });
  return dest;
};

/** A copy of the framework plugin whose lock pins `toolkit` against the current code review mapping. */
export const frameworkPinning = (toolkit, canvas = fakeCanvas()) => {
  const root = copyFrameworkAllowlist(join(mkdtempSync(join(tmpdir(), "upf-framework-")), "unified-plugin-framework"), { unpinned: true });
  // This synthetic toolkit has its own version contract; keep production-pin changes
  // from turning adapter behavior tests into incidental version-mismatch tests.
  const version=JSON.parse(readFileSync(join(toolkit,"plugin.json"),"utf8")).version;
  const manifestPath=join(root,"plugin.json");
  const manifest=JSON.parse(readFileSync(manifestPath,"utf8"));
  const declaration=manifest.extensions["io.github.monolith-inc.upf"].onboardedPlugins.find(plugin=>plugin.name==="monolithic-code-review-toolkit");
  declaration.version="^"+version;
  // Synthetic fixture pins its own release tag, not the production source commit.
  declaration.source=declaration.source.split("#")[0];
  writeJson(manifestPath,manifest);
  writeJson(join(root, "io.github.monolith-inc.upf", "onboarded.lock.json"), {
    lockVersion: 1,
    plugins: [
      {
        plugin: "pr-review-canvas",
        version: "0.0.3",
        checksum: canvasContent(canvas).checksum,
        contentSource: canvasContent(canvas).contentSource,
        adapter: "code-review",
        contractVersion: "1.0.0",
        mappingDigest: mappingDigest(reviewToolkitAdapter),
      },
      {
        plugin: "monolithic-code-review-toolkit",
        version,
        checksum: digestOf(toolkit),
        adapter: "code-review",
        contractVersion: "1.0.0",
        mappingDigest: mappingDigest(reviewToolkitAdapter),
      },
    ],
  });
  return root;
};

/** `review`: a store path, `null`, "absent" (no sources.json), or { raw } for literal file text. */
export const project = ({ review = "knowledge" } = {}) => {
  const root = mkdtempSync(join(tmpdir(), "upf-project-"));
  mkdirSync(join(root, "knowledge"), { recursive: true });
  writeJson(join(root, ".project-knowledge.json"), { schemaVersion: 1, knowledgeRoot: "knowledge" });
  const sources = join(root, ".monolithic-code-review/sources.json");
  if (review !== "absent") writeJson(sources, review?.raw ?? { knowledge: { root: review } });
  return root;
};

/** A recording interpreter for the command's injected effects; reads go to the real temp files. */
export const recordingIo = (base) => {
  const lines = { out: [], err: [] };
  return {
    lines,
    io: { ...base, out: (line) => lines.out.push(line), err: (line) => lines.err.push(line) },
  };
};

export const capture = (action) => {
  const original = { log: console.log, error: console.error };
  const output = { stdout: "", stderr: "" };
  console.log = (value) => {
    output.stdout += `${value}\n`;
  };
  console.error = (value) => {
    output.stderr += `${value}\n`;
  };
  try {
    return { exitCode: action(), ...output };
  } finally {
    console.log = original.log;
    console.error = original.error;
  }
};
