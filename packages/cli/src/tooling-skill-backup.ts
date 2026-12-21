import { cp, lstat, mkdir, rename } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { object, ok, type Result } from "@agent-plugins/project";
import { directory, readConfinedText, safePath, setupFailure, withSetupStage } from "./tooling-files.js";
import { sameSkillTree } from "./tooling-skill-evidence.js";

interface BackupRequest {
  readonly project: string;
  readonly target: string;
  readonly marker: string;
  readonly version: string;
  readonly digest: string;
  readonly python: string;
}

const matchesSnapshot = async ({ project, marker, digest, python }: BackupRequest, path: string): Promise<boolean> => {
  if (!await safePath(project, path)) return false;
  const saved = await readConfinedText(project, join(path, ".upf-source"), python);
  return saved.ok && saved.value === marker && sameSkillTree(path, digest);
};

const absent = (path: string): Promise<boolean> => lstat(path).then(() => false)
  .catch((error: unknown) => object(error) && error.code === "ENOENT");

const verifiedBackup = async (request: BackupRequest, backup: string): Promise<Result<string>> =>
  await matchesSnapshot(request, backup) ? ok(backup)
    : setupFailure(`Cannot verify the existing modified skill backup at ${relative(request.project, backup)}.`);

const stageBackup = (request: BackupRequest, reservation: string, backup: string): Promise<Result<string>> =>
  withSetupStage(request.project, request.python, async stage => {
    const copy = join(stage, "tree");
    try {
      if (!await matchesSnapshot(request, request.target))
        return setupFailure("The modified skill changed before backup. Retry to verify its current contents.");
      await cp(request.target, copy, { recursive: true, force: false, errorOnExist: true });
      if (!await matchesSnapshot(request, copy) || !await matchesSnapshot(request, request.target))
        return setupFailure("The modified skill changed during backup. Retry to verify its current contents.");
      if (!await safePath(request.project, reservation))
        return setupFailure("The modified skill backup path changed during staging.");
      // Reserve this snapshot exclusively. Only the installer that creates it may publish its tree.
      const reserved = await mkdir(reservation, { mode: 0o700 }).then(() => true).catch((error: unknown) =>
        object(error) && error.code === "EEXIST" ? false : Promise.reject(error));
      if (!reserved) return verifiedBackup(request, backup);
      if (!await safePath(request.project, backup) || !await absent(backup))
        return setupFailure("The modified skill backup path changed before publication.");
      await rename(copy, backup);
      return verifiedBackup(request, backup);
    } catch {
      return setupFailure(`Could not save the modified skill backup at ${relative(request.project, backup)}.`);
    }
  });

/** Preserve local edits separately from trusted predecessors used by replacement recovery. */
export const preserveModifiedSkill = async (request: BackupRequest): Promise<Result<string>> => {
  const { project, target, digest, version } = request;
  const parent = join(project, ".upf-tools/modified-skill-backups", relative(project, target), version);
  const reservation = join(parent, digest);
  const backup = join(reservation, "tree");
  if (!await absent(reservation)) return verifiedBackup(request, backup);
  const ready = await directory(project, parent);
  return ready.ok ? stageBackup(request, reservation, backup) : ready;
};
