import { randomUUID } from "node:crypto";
import { lstat, open, readFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { object, ok, type Result } from "@agent-plugins/project";
import { safePath } from "./tooling-files.js";
import {
  handoffAccess, handoffConflict, handoffMissing, MAX_RECORD_BYTES, PENDING, projectBinding,
  readReceipt, receiptMatches, receiptPath, type HandoffPair, type ProjectBinding,
} from "./tooling-handoff-state.js";

export type LivePair = { readonly manifest: string | null; readonly receipt: string | null };
export const samePair = (left: LivePair, right: LivePair | null): boolean =>
  left.manifest === (right?.manifest ?? null) && left.receipt === (right?.receipt ?? null);

export const readManifest = async (project: string): Promise<Result<string | null>> => {
  const path = join(project, PENDING);
  try {
    if (!await safePath(project, path)) return handoffConflict(path);
    const entry = await lstat(path);
    if (!entry.isFile() || entry.size > MAX_RECORD_BYTES) return handoffConflict(path);
    const bytes = await readFile(path);
    const value = bytes.toString("utf8");
    return Buffer.from(value).equals(bytes) ? ok(value) : handoffConflict(path);
  } catch (error) {
    return object(error) && error.code === "ENOENT" ? ok(null) : handoffAccess(path);
  }
};

export const livePair = async (project: string, path: string): Promise<Result<LivePair>> => {
  const [manifest, receipt] = await Promise.all([readManifest(project), readReceipt(path)]);
  return !manifest.ok ? manifest : !receipt.ok ? receipt : ok({ manifest: manifest.value, receipt: receipt.value });
};

export const trustedPair = (binding: ProjectBinding, live: LivePair, path: string): Result<HandoffPair | null> => {
  if (live.manifest === null && live.receipt === null) return ok(null);
  if (live.manifest === null || live.receipt === null) return handoffMissing(path);
  return receiptMatches(binding, live.manifest, live.receipt)
    ? ok({ manifest: live.manifest, receipt: live.receipt }) : handoffConflict(path);
};

export const verifiedHandoff = async (project: string, state: string): Promise<Result<string | null>> => {
  const manifest = await readManifest(project);
  if (!manifest.ok) return manifest;
  const path = await receiptPath(project, state);
  if (!path.ok) return manifest.value === null && path.error.code === "handoff-evidence-missing" ? ok(null) : path;
  const receipt = await readReceipt(path.value);
  if (!receipt.ok) return receipt;
  const verified = trustedPair(await projectBinding(project), { manifest: manifest.value, receipt: receipt.value }, path.value);
  return verified.ok ? ok(verified.value?.manifest ?? null) : verified;
};

export const publishReceipt = async (path: string, content: string, expected: string | null): Promise<Result<string>> => {
  if (content === expected) return ok(path);
  const stage = `${path}.${randomUUID()}`;
  try {
    const file = await open(stage, "wx", 0o600);
    await file.writeFile(content).then(() => file.sync()).finally(() => file.close());
    const current = await readReceipt(path);
    if (!current.ok) return current;
    if (current.value !== expected) return handoffConflict(path);
    await rename(stage, path);
    return ok(path);
  } catch {
    return handoffAccess(path);
  } finally {
    await rm(stage, { force: true }).catch(() => undefined);
  }
};
