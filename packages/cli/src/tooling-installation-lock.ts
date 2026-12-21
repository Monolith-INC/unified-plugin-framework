import { randomUUID } from "node:crypto";
import { chmod, link, mkdir, readFile, realpath, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { Stats } from "node:fs";
import { safePath } from "./tooling-files.js";

interface LockIO {
  readonly now: () => number;
  readonly processAlive: (pid: number) => boolean;
  readonly sleep: (milliseconds: number) => Promise<unknown>;
}
export interface ProjectLock {
  readonly path: string;
  readonly id: string;
}
interface Owner {
  readonly id: string;
  readonly pid: number;
  readonly startedAt: string;
  readonly childPid?: number | null;
}
interface Claim {
  readonly pid: number;
  readonly token: string;
}
interface Contention {
  readonly path: string;
  readonly deadline: number;
  readonly io: LockIO;
  readonly attempt: () => Promise<ProjectLock>;
}
const processAlive = (pid: number): boolean => {
  try {
    return process.kill(pid, 0);
  } catch (error) {
    return fileCode(error) === "EPERM";
  }
};
const nodeIO: LockIO = { now: Date.now, processAlive, sleep };
const fileCode = (error: unknown): unknown => typeof error === "object" && error !== null && "code" in error ? error.code : null;
const gone = (error: unknown): boolean => fileCode(error) === "ENOENT" || fileCode(error) === "ENOTDIR";
const ignoreGone = (error: unknown): undefined | Promise<never> => gone(error) ? undefined : Promise.reject(error);
const held = Symbol("held");
const lockPath = (project: string): string => join(project, ".upf-tools", "installer.lock");
const readJson = <T>(file: string): Promise<T> => readFile(file, "utf8").then(text => JSON.parse(text) as T);
const readOwner = (file: string): Promise<Owner | null | typeof held> =>
  readFile(file, "utf8").then(text => Promise.resolve(text).then(JSON.parse)
    .then((owner: Owner | null) => Number.isSafeInteger(owner?.pid) && Number(owner?.pid) > 0 ? owner : null, () => null),
  error => gone(error) ? null : held);
const ownerFile = (path: string, info: Stats): string => info.isDirectory() ? join(path, "owner.json") : path;
const graceOver = (file: string, info: Stats, io: LockIO): Promise<boolean> =>
  stat(file).then(record => Math.max(info.mtimeMs, record.mtimeMs), () => info.mtimeMs)
    .then(touched => io.now() - touched > 30_000);
const abandoned = (path: string, info: Stats, io: LockIO): Promise<boolean> => {
  const file = ownerFile(path, info);
  return readOwner(file).then(owner => owner === held ? false : owner === null ? graceOver(file, info, io)
    : !io.processAlive(owner.pid) && (owner.childPid == null || io.processAlive(owner.childPid) === false));
};
const sameLock = (seen: Stats, current: Stats): boolean => seen.dev === current.dev && seen.ino === current.ino;
const discardStaleLock = (path: string): Promise<unknown> => {
  const stale = `${path}.stale-${randomUUID()}`;
  return rename(path, stale).then(() => rm(stale, { recursive: true, force: true }));
};

// A successor hard-links a new claim after the dead claimant. Only the live end can reclaim the lock inode.
const claimLock = (path: string, io: LockIO): Promise<readonly string[] | null> => {
  const token = randomUUID();
  const staging = `${path}.${token}`;
  const take = (chain: readonly string[]): Promise<readonly string[] | null> => {
    const last = chain[chain.length - 1] ?? path;
    return link(staging, last).then(() => chain, error => fileCode(error) === "EEXIST"
      ? readJson<Claim>(last).then(holder => io.processAlive(holder.pid) ? null : take([...chain, `${path}.after-${holder.token}`]),
        error => gone(error) ? null : Promise.reject(error))
      : Promise.reject(error));
  };
  return writeFile(staging, JSON.stringify({ pid: process.pid, token }), { mode: 0o600 }).then(() => take([path]))
    .finally(() => unlink(staging).catch(ignoreGone));
};
const waitOrStop = (context: Contention): Promise<ProjectLock> => context.io.now() >= context.deadline
  ? Promise.reject(new Error(`Another installer holds the project lock at ${context.path}; wait and rerun.`))
  : context.io.sleep(500).then(() => reclaimOrWait(context));
const reclaim = (context: Contention, info: Stats): Promise<ProjectLock> =>
  claimLock(`${context.path}.reclaim-${info.dev}-${info.ino}`, context.io).then(chain => chain === null ? waitOrStop(context)
    : stat(context.path).then(current => sameLock(info, current) && abandoned(context.path, current, context.io))
      .then(stale => stale ? discardStaleLock(context.path) : undefined).catch(ignoreGone)
      .finally(() => Promise.all(chain.map(file => unlink(file).catch(ignoreGone))))
      .then(context.attempt));
const reclaimOrWait = (context: Contention): Promise<ProjectLock> =>
  stat(context.path).then(info => abandoned(context.path, info, context.io).then(stale => stale ? reclaim(context, info) : waitOrStop(context)),
    error => gone(error) ? context.attempt() : Promise.reject(error));

export const acquireProjectLock = async (directory: string, io: LockIO = nodeIO): Promise<ProjectLock> => {
  const project = await realpath(directory);
  const path = lockPath(project);
  const parent = dirname(path);
  if (!await safePath(project, path)) throw new Error(`The installer lock path at ${path} is unsafe.`);
  await mkdir(parent, { recursive: true, mode: 0o700 });
  await chmod(parent, 0o700);
  const id = randomUUID();
  const owner = { id, pid: process.pid, startedAt: new Date(io.now()).toISOString(), childPid: null };
  const deadline = io.now() + 120_000;
  const staging = join(parent, `.installer-lock-${id}`);
  const attempt = (): Promise<ProjectLock> => writeFile(staging, JSON.stringify(owner), { mode: 0o600 })
    .then(() => link(staging, path)).then(() => unlink(staging).catch(ignoreGone)).then(() => ({ path, id }))
    .catch(error => unlink(staging).catch(ignoreGone).then(() => fileCode(error) === "EEXIST"
      ? reclaimOrWait({ path, deadline, io, attempt }) : Promise.reject(error)));
  return attempt();
};

export const releaseProjectLock = ({ path, id }: ProjectLock): Promise<void> =>
  readJson<Owner>(path).then(owner => owner.id === id ? unlink(path) : undefined).catch(() => undefined);

export const verifyProjectLockChild = async (project: string, id: string, attempts = 100): Promise<boolean> => {
  const path = lockPath(project);
  if (!await safePath(project, path)) return false;
  const owner = await readOwner(path);
  if (owner === null || owner === held || owner.id !== id || owner.pid !== process.ppid) return false;
  if (owner.childPid === process.pid) return true;
  return owner.childPid == null && attempts > 0
    ? sleep(25).then(() => verifyProjectLockChild(project, id, attempts - 1)) : false;
};
