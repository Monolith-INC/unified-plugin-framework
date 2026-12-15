import { lstat, mkdir, mkdtemp, readlink, rename, rm, symlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fail, ok } from "@agent-plugins/project";
import { NATIVE_CODEX_RELEASE } from "../dist/native-codex-pin.js";
import { safePath } from "../dist/tooling-files.js";
import { command } from "../dist/tooling-process.js";
import { readNativeCodexRelease } from "./native-codex-release.mjs";

const project = resolve(import.meta.dirname, "../../..");
const runtimeRoot = join(project, ".upf-tools", "codex-workflows-dev");
const runtime = join(runtimeRoot, NATIVE_CODEX_RELEASE.version);
const current = join(runtimeRoot, "current");
const installer = join(import.meta.dirname, "native-codex-bootstrap.py");
const blocked = (message) => fail("developer-workflows-install", message,
  "Check the developer runtime paths and preserve any existing installation before retrying.");

const inspect = (path) => lstat(path).catch((error) =>
  error.code === "ENOENT" ? null : Promise.reject(error));
const verify = (archive, candidate) =>
  command("python3", ["-I", installer, "--verify-developer", archive, candidate], project, 15_000);

const installVersion = async (archive, stage) => {
  const existing = await inspect(runtime);
  if (existing !== null) return existing.isDirectory()
    ? verify(archive, runtime)
    : blocked("The pinned runtime path already exists and is not a directory.");
  const installed = await command("python3", ["-I", installer, archive, stage, project], project, 80_000);
  if (!installed.ok) return installed;
  const candidate = join(stage, "runtime");
  const verified = await verify(archive, candidate);
  return verified.ok ? rename(candidate, runtime).then(() => ok(runtime))
    .catch((error) => ["EEXIST", "ENOTEMPTY"].includes(error.code)
      ? verify(archive, runtime) : Promise.reject(error)) : verified;
};

const selectVersion = async (stage) => {
  const existing = await inspect(current);
  const selected = existing?.isSymbolicLink() ? await readlink(current) : null;
  if (existing !== null && !/^\d+\.\d+\.\d+$/.test(selected ?? ""))
    return blocked("The current path belongs to an unmanaged installation.");
  if (selected === NATIVE_CODEX_RELEASE.version) return ok(runtime);
  const link = join(stage, "current");
  await symlink(NATIVE_CODEX_RELEASE.version, link, "dir");
  return rename(link, current).then(() => ok(runtime));
};

const install = async (localArchive) => {
  if (!await safePath(project, runtimeRoot)) return blocked("The runtime directory is outside the checkout or uses a symbolic link.");
  const release = await readNativeCodexRelease(localArchive);
  if (!release.ok) return release;
  await mkdir(runtimeRoot, { recursive: true });
  const stage = await mkdtemp(join(runtimeRoot, ".install-"));
  return (async () => {
    const archive = join(stage, NATIVE_CODEX_RELEASE.file);
    await writeFile(archive, release.value, { flag: "wx" });
    const installed = await installVersion(archive, stage);
    return installed.ok ? selectVersion(stage) : installed;
  })().finally(() => rm(stage, { recursive: true, force: true }));
};

const result = await install(process.argv[2]).catch((error) => blocked(String(error)));
process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
process.exitCode = result.ok ? 0 : 1;
