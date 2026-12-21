import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";

import {
  canonicalText,
  failure,
  normalizeCanonicalPlugin,
  sha256,
  stableJson,
  success,
  type JsonValue,
  type Result,
} from "@agent-plugins/compiler";
import { loadPluginRoot, type Diagnostic } from "@agent-plugins/core";

import type { JsonFile, PluginFactsIo, PluginRead } from "./plugin-facts.js";

// Edge interpreters: everything here reads the real filesystem. The pure resolution lives in plugin-facts.ts.

export const readJsonFromDisk = (path: string): JsonFile => {
  if (!existsSync(path)) return { kind: "absent" };
  try {
    return { kind: "value", value: JSON.parse(readFileSync(path, "utf8")) as unknown };
  } catch {
    return { kind: "unreadable", path };
  }
};

const readerDiagnostic = (code: string, message: string, path: string): Diagnostic => ({ severity: "error", code, message, path });

/** Names in code-point order, built without sorting in place. */
export const sortedNames = (names: readonly string[]): readonly string[] =>
  names.reduce<readonly string[]>((sorted, name) => [...sorted.filter((x) => x < name), name, ...sorted.filter((x) => x >= name)], []);

interface TreeEntry {
  readonly path: string;
  readonly kind: "file" | "directory" | "unsupported";
}

/** Every entry under `dir`, without following symbolic links. */
const treeEntries = (dir: string): readonly TreeEntry[] =>
  sortedNames(readdirSync(dir)).flatMap((name) => {
    const path = join(dir, name);
    const stat = lstatSync(path);
    return stat.isDirectory() ? [{ path, kind: "directory" as const }, ...treeEntries(path)] : [{ path, kind: stat.isFile() ? "file" : "unsupported" }];
  });

type TreeMode = "canonical" | "exact";
const treePath = (root: string, path: string, mode: TreeMode): string => mode === "exact"
  ? relative(root, path).split(sep).join("/")
  : path.slice(root.length + 1).split("\\").join("/");
const regularPaths = (root: string, entries: readonly TreeEntry[], mode: TreeMode): readonly string[] =>
  entries.filter(({ kind }) => kind === "file").map(({ path }) => treePath(root, path, mode));
const filesUnder = (base: string, dir: string): readonly string[] => regularPaths(base, treeEntries(dir), "canonical");

/** Canonical mode normalises UTF-8 text, and exact mode hashes all content byte for byte. */
const digestBytes = (bytes: Buffer, mode: TreeMode): string => {
  if (mode === "exact") return sha256(bytes);
  const text = bytes.toString("utf8");
  return Buffer.from(text, "utf8").equals(bytes) ? sha256(canonicalText(text)) : sha256(bytes);
};
const fileDigest = (path: string): string => digestBytes(readFileSync(path), "canonical");
const treeFiles = (root: string, paths: readonly string[], mode: TreeMode, overrides?: ReadonlyMap<string, string>) =>
  paths.filter((path) => path !== ".upf-source").map((path) => ({
    path,
    sha256: digestBytes(overrides?.has(path) ? Buffer.from(overrides.get(path) ?? "", "utf8") : readFileSync(join(root, path)), mode),
  }));

interface SkillTreeSnapshot {
  readonly digest: string;
  readonly entries: ReadonlyMap<string, string>;
}

const snapshotSkillTree = (root: string, entries: readonly TreeEntry[], mode: TreeMode,
  overrides?: ReadonlyMap<string, string>): Result<SkillTreeSnapshot> => {
  const paths = regularPaths(root, entries, mode);
  const unsupported = mode === "exact" ? entries.find(({ kind }) => kind === "unsupported") : undefined;
  const directories = mode === "exact"
    ? entries.filter(entry => entry.kind === "directory").map(entry => treePath(root, entry.path, mode)) : [];
  if (unsupported !== undefined) return failure(readerDiagnostic("plugin.skill.unsafe", "The skill contains an unsupported entry.", unsupported.path));
  if (mode === "exact" && !paths.includes("SKILL.md")) return failure(readerDiagnostic("plugin.skill.missing", "The skill has no regular SKILL.md.", root));
  const files = treeFiles(root, paths, mode, overrides);
  const digest = sha256(stableJson(files));
  return success({ digest: mode === "canonical" ? digest : sha256(stableJson({ directories, files: digest })),
    entries: new Map([...directories.map(path => [path, "directory"] as const), ...files.map(file => [file.path, file.sha256] as const)]) });
};

const readSkillSnapshot = (root: string, mode: TreeMode, overrides?: ReadonlyMap<string, string>): Result<SkillTreeSnapshot> => {
  try {
    const stat = lstatSync(root);
    return !stat.isDirectory() || stat.isSymbolicLink() ? failure(readerDiagnostic("plugin.skill.unsafe", "The active skill directory is not a regular directory.", root))
      : snapshotSkillTree(root, treeEntries(root), mode, overrides);
  } catch {
    return failure(readerDiagnostic("plugin.skill.unreadable", "The active skill content cannot be verified.", root));
  }
};

const readSkillTree = (root: string, mode: TreeMode, overrides?: ReadonlyMap<string, string>): Result<string> => {
  const snapshot = readSkillSnapshot(root, mode, overrides);
  return snapshot.ok ? success(snapshot.value.digest) : snapshot;
};

export const readExactSkillSnapshot = (root: string, overrides?: ReadonlyMap<string, string>): Result<SkillTreeSnapshot> =>
  readSkillSnapshot(root, "exact", overrides);

/** Reuse canonical path ordering and text normalization to verify a complete active skill tree. */
export const readContentTree = (root: string, overrides?: ReadonlyMap<string, string>): Result<string> =>
  readSkillTree(root, "canonical", overrides);

/** Verify every skill file byte for byte, with unsupported entries rejected. */
export const readExactSkillTree = (root: string, overrides?: ReadonlyMap<string, string>): Result<string> =>
  readSkillTree(root, "exact", overrides);

/** The skill folders under `skills/` that hold a `SKILL.md`, in name order. */
export const skillNames = (skillsDir: string): readonly string[] =>
  existsSync(skillsDir) ? sortedNames(readdirSync(skillsDir).filter((name) => existsSync(join(skillsDir, name, "SKILL.md")))) : [];

const manifestField = (file: JsonFile, key: string): string | undefined => {
  const value = file.kind === "value" && typeof file.value === "object" && file.value !== null ? (file.value as Readonly<Record<string, unknown>>)[key] : undefined;
  return typeof value === "string" ? value : undefined;
};

/**
 * A plugin made of `skills/<name>/` folders, with an optional Claude Code manifest at `.claude-plugin/plugin.json`.
 * The checksum covers the parsed manifest, if any, and every regular file in every skill folder, not only `SKILL.md`.
 */
const readSkillsPlugin = (root: string): Result<PluginRead> => {
  const manifest = readJsonFromDisk(join(root, ".claude-plugin", "plugin.json"));
  const skillsDir = join(root, "skills");
  const skills = skillNames(skillsDir);
  const files = skills.flatMap((skill) => filesUnder(skillsDir, join(skillsDir, skill)));
  return manifest.kind === "unreadable"
    ? failure(readerDiagnostic("plugin.manifest.unreadable", "The Claude Code plugin manifest is not valid JSON.", manifest.path))
    : skills.length === 0
      ? failure(readerDiagnostic("plugin.root.unrecognised", "No plugin manifest and no skills/<name>/SKILL.md were found.", root))
      : success({
          name: manifestField(manifest, "name"),
          version: manifestField(manifest, "version"),
          checksum: sha256(
            stableJson({
              manifest: manifest.kind === "value" ? (manifest.value as JsonValue) : null,
              files: files.map((path) => ({ path, sha256: fileDigest(join(skillsDir, path)) })),
            }),
          ),
          skills,
        });
};

/** A portable plugin, read by the compiler as for payloads; its checksum is the compiler's source digest. */
const readPortablePlugin = (root: string): Result<PluginRead> => {
  const canonical = normalizeCanonicalPlugin(root);
  return canonical.ok
    ? success({
        name: canonical.value.manifest.name,
        version: canonical.value.manifest.version,
        checksum: canonical.value.sourceDigest,
        skills: canonical.value.skills.map(({ path }) => basename(dirname(path))),
      })
    : canonical;
};

/** Reads a plugin root by the layout found there; a filesystem error is a diagnostic, not a crash. */
const readPluginFromDisk = (root: string, publicPaths: ReadonlyMap<string, readonly string[]> = new Map(), name?: string): Result<PluginRead> => {
  try {
    const read = existsSync(join(root, "plugin.json")) ? readPortablePlugin(root) : readSkillsPlugin(root);
    const paths = read.ok ? publicPaths.get(read.value.name ?? name ?? "") ?? [] : [];
    return read.ok && paths.length > 0 ? withPublicFiles(root, read.value, paths) : read;
  } catch (error) {
    return failure(readerDiagnostic("plugin.root.unreadable", error instanceof Error ? error.message : String(error), root));
  }
};

const safePublicFile = (root: string, path: string): boolean => !path.includes("\\") && !path.split("/").includes("..")
  && relative(resolve(root), resolve(root, path)).split("\\").join("/") === path
  && path.split("/").every((_, index, parts) => !lstatSync(join(root, ...parts.slice(0, index + 1))).isSymbolicLink());
const withPublicFiles = (root: string, plugin: PluginRead, paths: readonly string[]): Result<PluginRead> => {
  const safe = paths.every((path) => safePublicFile(root, path));
  const publicFiles = safe ? Object.fromEntries(paths.map((path) => [path, fileDigest(join(root, path))])) : {};
  return safe ? success({ ...plugin, contentSource: { checksum: plugin.checksum, files: publicFiles }, checksum: sha256(stableJson({ sourceChecksum: plugin.checksum, publicFiles })) })
    : failure(readerDiagnostic("plugin.reference.unsafe", "A published content reference leaves the plugin or follows a symbolic link.", root));
};

export const NODE_PLUGIN_FACTS_IO: PluginFactsIo = Object.freeze({
  readJson: readJsonFromDisk,
  inspectPlugin: loadPluginRoot,
  readPlugin: readPluginFromDisk,
});
