import { realpath } from "node:fs/promises";
import { join } from "node:path";
import { fail, ok, type Result } from "@agent-plugins/project";
import { directory, writeText } from "./tooling-files.js";
import { planFile, type AcceptedPlan } from "./tooling-input.js";
import { livePair, publishReceipt, readManifest, samePair, trustedPair, type LivePair } from "./tooling-handoff-pair.js";
import {
  encodeReceipt, handoffAccess, handoffConflict, MAX_RECORD_BYTES, PENDING, projectBinding, receiptMatches, receiptPath,
  type HandoffIntent, type HandoffPair, type ProjectBinding,
} from "./tooling-handoff-state.js";
import type { TaskKind } from "./tooling-recovery.js";
import type { UpgradeJournal } from "./tooling-upgrade-journal.js";

const matches = (binding: ProjectBinding, pair: HandoffPair): boolean => receiptMatches(binding, pair.manifest, pair.receipt);
const checkedPair = async (project: string, path: string, expected: HandoffPair): Promise<Result<string>> => {
  const observed = await livePair(project, path);
  if (!observed.ok) return observed;
  return samePair(observed.value, expected) && matches(await projectBinding(project), expected)
    ? ok(join(project, PENDING)) : handoffConflict(path);
};

export const verifyPublishedHandoff = async (directoryPath: string, state: string, intent: HandoffIntent): Promise<Result<string>> => {
  const project = await realpath(directoryPath);
  const path = await receiptPath(project, state);
  return path.ok ? checkedPair(project, path.value, intent.incoming) : path;
};

const publish = async (project: string, path: string, python: string, observed: LivePair, expected: HandoffPair): Promise<Result<string>> => {
  const manifestPath = join(project, PENDING);
  const saved = observed.manifest === expected.manifest ? ok(manifestPath)
    : await writeText(project, manifestPath, expected.manifest, observed.manifest, python);
  if (!saved.ok) return saved;
  const published = await publishReceipt(path, expected.receipt, observed.receipt);
  return published.ok ? checkedPair(project, path, expected) : published;
};

const recognized = (live: LivePair, { previous, incoming }: HandoffIntent): boolean =>
  (live.manifest === null || live.manifest === previous?.manifest || live.manifest === incoming.manifest)
  && (live.receipt === null || live.receipt === previous?.receipt || live.receipt === incoming.receipt);

export const recoverHandoffs = async (directoryPath: string, state: string, plan: AcceptedPlan, journal: UpgradeJournal): Promise<Result<string | null>> => {
  try {
    const staged = await journal.handoff();
    if (!staged.ok) return staged;
    if (staged.value === null) return ok(null);
    if (journal.phase === "complete") return await verifyPublishedHandoff(directoryPath, state, staged.value);
    const project = await realpath(directoryPath);
    const path = await receiptPath(project, state);
    return path.ok ? await recoverPair(project, path.value, plan, journal, staged.value) : path;
  } catch {
    return handoffAccess(state);
  }
};

const recoverPair = async (project: string, path: string, plan: AcceptedPlan, journal: UpgradeJournal, intent: HandoffIntent): Promise<Result<string>> => {
  const binding = await projectBinding(project);
  const { previous, incoming, direction } = intent;
  if (!matches(binding, incoming) || previous !== null && !matches(binding, previous)) return handoffConflict(path);
  const observed = await livePair(project, path);
  if (!observed.ok) return observed;
  if (!recognized(observed.value, intent)) return handoffConflict(path);
  // Restore the last verified pair if a previously present record disappeared during publication.
  const restore = previous !== null && (direction === "restore" || observed.value.manifest === null || observed.value.receipt === null);
  const staged = restore && direction !== "restore" ? await journal.stageHandoff({ ...intent, direction: "restore" }, intent) : ok(path);
  return staged.ok ? publish(project, path, plan.python, observed.value, restore ? previous : incoming) : staged;
};

/** Issue or retire trusted handoffs. A ready setup keeps an absent pair absent. */
export const recordHandoffs = async (directoryPath: string, state: string, plan: AcceptedPlan, tasks: readonly TaskKind[],
  journal?: UpgradeJournal): Promise<Result<string | null>> => {
  try {
    const project = await realpath(directoryPath);
    const manifestPath = join(project, PENDING);
    const content = JSON.stringify({ version: 1, tasks, plan: planFile(plan) });
    if (Buffer.byteLength(content) > MAX_RECORD_BYTES) return handoffConflict(manifestPath);
    const manifest = await readManifest(project);
    if (!manifest.ok) return manifest;
    const empty = tasks.length === 0 && manifest.value === null;
    const receipt = await receiptPath(project, state, !empty);
    if (!receipt.ok) return empty && receipt.error.code === "handoff-evidence-missing" ? ok(null) : receipt;
    return await stagePublication(project, receipt.value, plan, content, empty, journal);
  } catch {
    return handoffAccess(state);
  }
};

const stagePublication = async (project: string, path: string, plan: AcceptedPlan, content: string, empty: boolean,
  journal?: UpgradeJournal): Promise<Result<string | null>> => {
  const observed = await livePair(project, path);
  if (!observed.ok) return observed;
  const binding = await projectBinding(project);
  const verified = trustedPair(binding, observed.value, path);
  if (!verified.ok) return verified;
  if (empty && verified.value === null) return ok(null);
  const local = await directory(project, join(project, ".upf-tools"));
  if (!local.ok) return local;
  const incoming = { manifest: content, receipt: encodeReceipt(binding, content) };
  if (journal === undefined) return publish(project, path, plan.python, observed.value, incoming);
  if (journal.phase === "complete") return fail("upgrade-plan-conflict", "The upgrade is already complete.",
    "Resume the completed installation to verify its published handoffs.");
  const existing = await journal.handoff();
  if (!existing.ok) return existing;
  const prior = existing.value;
  const intent = prior?.direction === "publish" && samePair(incoming, prior.incoming) ? prior
    : { previous: verified.value, incoming, direction: "publish" as const };
  const staged = await journal.stageHandoff(intent, prior);
  return staged.ok ? publish(project, path, plan.python, observed.value, incoming) : staged;
};
