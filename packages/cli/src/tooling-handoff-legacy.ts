import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { object, ok, parseJson, type Result } from "@agent-plugins/project";
import { directory, writeText } from "./tooling-files.js";
import { decodeManifest } from "./tooling-handoff-claims.js";
import { type LivePair } from "./tooling-handoff-pair.js";
import { digest, handoffConflict, handoffMissing, inside, privateEntry, readReceipt, type HandoffPair, type ProjectBinding } from "./tooling-handoff-state.js";
import type { AcceptedPlan } from "./tooling-input.js";

const fingerprint = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const candidateFor = (binding: ProjectBinding, receipt: string): boolean => {
  const decoded = parseJson(receipt);
  return decoded.ok && object(decoded.value) && decoded.value.version === 2
    && decoded.value.project === binding.project && decoded.value.identity === binding.identity && fingerprint(decoded.value.manifest);
};

/** Legacy bytes identify a recovery condition. Only the independently accepted plan can supply tasks. */
export const legacyPair = (binding: ProjectBinding, live: LivePair, plan: AcceptedPlan, path: string): Result<HandoffPair> => {
  const { manifest, receipt } = live;
  if (manifest === null || receipt === null) return handoffMissing(path);
  const decoded = decodeManifest(manifest);
  if (decoded === null) return handoffConflict(path);
  const v1 = fingerprint(receipt);
  const matchingDigest = v1 && receipt === digest(manifest);
  const interruptedLegacy = decoded.tasks.length === 0 && isDeepStrictEqual(decoded.plan, plan) && (v1 || candidateFor(binding, receipt));
  return matchingDigest || interruptedLegacy ? ok({ manifest, receipt }) : handoffConflict(path);
};

export const preserveLegacyPair = async (project: string, receipt: string, pair: HandoffPair, python: string, create = true): Promise<Result<string>> => {
  const state = dirname(receipt);
  if (inside(project, state) || !await privateEntry(state, true)) return handoffConflict(receipt);
  const content = JSON.stringify(pair);
  const archive = `${receipt}.legacy-${digest(content)}.json`;
  const existing = await readReceipt(archive, 3 * 1024 * 1024);
  if (!existing.ok) return existing;
  if (existing.value === content) return ok(archive);
  if (existing.value !== null) return handoffConflict(archive);
  if (!create) return handoffMissing(archive);
  const tools = await directory(state, join(state, ".upf-tools"));
  if (!tools.ok) return tools;
  const saved = await writeText(state, archive, content, null, python);
  if (!saved.ok) return saved;
  const stored = await readReceipt(archive, 3 * 1024 * 1024);
  return stored.ok && stored.value === content ? saved : handoffConflict(archive);
};
