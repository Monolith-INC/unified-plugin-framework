import { realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fail, ok, type Result } from "@agent-plugins/project";
import { directory, writeText } from "./tooling-files.js";
import { planFile, type AcceptedPlan } from "./tooling-input.js";
import { livePair, publishReceipt, readManifest, samePair, trustedPair, type LivePair } from "./tooling-handoff-pair.js";
import {
  digest, encodeReceipt, handoffAccess, handoffConflict, MAX_RECORD_BYTES, PENDING, projectBinding, receiptMatches, receiptPath,
  type HandoffIntent, type HandoffPair, type ProjectBinding,
} from "./tooling-handoff-state.js";
import { claimStore, outstandingTasks } from "./tooling-handoff-claims.js";
import { legacyPair, preserveLegacyPair } from "./tooling-handoff-legacy.js";
import type { TaskKind } from "./tooling-recovery.js";
import { openUpgradeJournal, releaseIdentity, type UpgradeJournal } from "./tooling-upgrade-journal.js";
import { acquireProjectLock, releaseProjectLock } from "./tooling-installation-lock.js";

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
  if (!path.ok) return path;
  const expected = intent.direction === "restore" ? intent.previous : intent.incoming;
  return expected === null ? handoffConflict(path.value) : checkedPair(project, path.value, expected);
};

const changedManifest = (path: string, previous: string | null): Result<never> => fail("modified-file",
  `The handoff manifest at ${path} changed before the writer could replace it. Last verified state: ${previous === null
    ? "the manifest was absent" : "the observed manifest matched the handoff evidence"}.`,
  "Preserve the edited manifest, the private receipt if present, and the upgrade journal. Reconcile the manifest with the recorded handoff state before you rerun the accepted installer.",
  [path]);

const publish = async (project: string, path: string, python: string, observed: LivePair, expected: HandoffPair): Promise<Result<string>> => {
  const manifestPath = join(project, PENDING);
  const saved = observed.manifest === expected.manifest ? ok(manifestPath)
    : await writeText(project, manifestPath, expected.manifest, observed.manifest, python);
  if (!saved.ok) return saved.error.code === "modified-file" ? changedManifest(manifestPath, observed.manifest) : saved;
  const manifest = await readManifest(project);
  if (!manifest.ok) return manifest;
  if (manifest.value !== expected.manifest) return handoffConflict(manifestPath);
  const published = await publishReceipt(path, expected.receipt, observed.receipt);
  return published.ok ? checkedPair(project, path, expected) : published;
};

const recognized = (entry: keyof LivePair, live: LivePair, { previous, incoming, disputed }: HandoffIntent): boolean =>
  [null, previous?.[entry], disputed?.[entry], incoming[entry]].includes(live[entry]);

type HandoffTransition = { readonly next: HandoffIntent; readonly pair: HandoffPair };

const recoverRecognized = (live: LivePair, intent: HandoffIntent): HandoffTransition => {
  const { previous, incoming, direction } = intent;
  const memberMissing = [live.manifest, live.receipt].includes(null);
  switch (previous) {
    case null: return { next: intent, pair: incoming };
    default:
      switch (`${direction}:${memberMissing}` as const) {
        case "publish:false": return { next: intent, pair: incoming };
        case "publish:true": return { next: { ...intent, direction: "restore" }, pair: previous };
        case "restore:false": case "restore:true": return { next: intent, pair: previous };
      }
  }
};

const recoverTransition = (project: string, path: string, live: LivePair, intent: HandoffIntent): Result<HandoffTransition> => {
  const evidence = [recognized("manifest", live, intent), recognized("receipt", live, intent)] as const;
  switch (`${evidence[0]}:${evidence[1]}` as const) {
    case "false:false": case "false:true": return handoffConflict(join(project, PENDING));
    case "true:false": return handoffConflict(path);
    case "true:true": return ok(recoverRecognized(live, intent));
  }
};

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
  const { previous, incoming, disputed } = intent;
  if (disputed !== undefined) {
    const archived = await preserveLegacyPair(project, path, disputed, plan.python, false);
    if (!archived.ok) return archived;
  }
  if (!matches(binding, incoming) || previous !== null && !matches(binding, previous)) return handoffConflict(path);
  const observed = await livePair(project, path);
  if (!observed.ok) return observed;
  const transition = recoverTransition(project, path, observed.value, intent);
  if (!transition.ok) return transition;
  const { next, pair } = transition.value;
  const staged = next === intent ? ok(path) : await journal.stageHandoff(next, intent);
  return staged.ok ? publish(project, path, plan.python, observed.value, pair) : staged;
};

/** Classify live state before the release bootstrap can perform any setup effects. */
export const inspectLegacyHandoff = async (directoryPath: string, state: string, plan: AcceptedPlan): Promise<Result<HandoffPair | null>> => {
  try {
    const project = await realpath(directoryPath);
    const manifest = await readManifest(project);
    if (!manifest.ok) return manifest;
    const path = await receiptPath(project, state);
    if (!path.ok) return manifest.value === null && path.error.code === "handoff-evidence-missing" ? ok(null) : path;
    const observed = await livePair(project, path.value);
    if (!observed.ok) return observed;
    const binding = await projectBinding(project);
    const verified = trustedPair(binding, observed.value, path.value);
    return verified.ok ? ok(null) : legacyPair(binding, observed.value, plan, path.value);
  } catch {
    return handoffAccess(state);
  }
};

/** Issue or retire trusted handoffs. A ready setup keeps an absent pair absent. */
export const recordHandoffs = async (directoryPath: string, state: string, plan: AcceptedPlan, tasks: readonly TaskKind[],
  journal?: UpgradeJournal, legacy?: HandoffPair): Promise<Result<string | null>> => {
  try {
    const project = await realpath(directoryPath);
    return journal === undefined ? await recordStandalone(project, state, plan, tasks, legacy)
      : await recordPublication(project, state, plan, tasks, journal, legacy);
  } catch {
    return handoffAccess(state);
  }
};

const recordStandalone = async (project: string, state: string, plan: AcceptedPlan, tasks: readonly TaskKind[], legacy?: HandoffPair): Promise<Result<string | null>> => {
  const lock = await acquireProjectLock(project);
  try {
    // Explicit publication requests without an installation own a separate private record.
    const intent = await openUpgradeJournal(project, `${resolve(state)}-publications`, plan,
      releaseIdentity(`handoff-publication/1:${JSON.stringify(tasks)}`), true);
    if (!intent.ok) return intent;
    const journal = intent.value;
    const recovered = await recoverHandoffs(project, state, plan, journal);
    if (!recovered.ok || journal.phase === "complete") return recovered;
    const recorded = await recordPublication(project, state, plan, tasks, journal, legacy);
    if (!recorded.ok) return recorded;
    const completed = await journal.complete(staged => verifyPublishedHandoff(project, state, staged));
    return completed.ok ? recorded : completed;
  } finally {
    await releaseProjectLock(lock);
  }
};

const recordPublication = async (project: string, state: string, plan: AcceptedPlan, tasks: readonly TaskKind[],
  journal: UpgradeJournal, legacy?: HandoffPair): Promise<Result<string | null>> => {
  const manifest = await readManifest(project);
  if (!manifest.ok) return manifest;
  const empty = tasks.length === 0 && manifest.value === null;
  const receipt = await receiptPath(project, state, !empty);
  if (!receipt.ok) return empty && receipt.error.code === "handoff-evidence-missing" ? ok(null) : receipt;
  const storedPlan = planFile(plan);
  const store = await claimStore(project, state);
  if (!store.ok) return store;
  const outstanding = await outstandingTasks(store.value, { plan, tasks, identity: digest(JSON.stringify(storedPlan)) });
  if (!outstanding.ok) return outstanding;
  const content = JSON.stringify({ version: 1, tasks: outstanding.value, plan: storedPlan });
  return Buffer.byteLength(content) <= MAX_RECORD_BYTES
    ? stagePublication(project, receipt.value, plan, content, empty, journal, legacy) : handoffConflict(join(project, PENDING));
};

const stagePublication = async (project: string, path: string, plan: AcceptedPlan, content: string, empty: boolean,
  journal: UpgradeJournal, legacy?: HandoffPair): Promise<Result<string | null>> => {
  const observed = await livePair(project, path);
  if (!observed.ok) return observed;
  const binding = await projectBinding(project);
  const legacySnapshot = legacy !== undefined;
  if (legacySnapshot && !samePair(observed.value, legacy)) return handoffConflict(path);
  const verified = legacySnapshot ? legacyPair(binding, observed.value, plan, path) : trustedPair(binding, observed.value, path);
  if (!verified.ok) return verified;
  if (legacySnapshot) {
    const retained = await preserveLegacyPair(project, path, legacy, plan.python);
    if (!retained.ok) return retained;
  }
  if (empty && verified.value === null) return ok(null);
  const local = await directory(project, join(project, ".upf-tools"));
  if (!local.ok) return local;
  const incoming = { manifest: content, receipt: encodeReceipt(binding, content) };
  if (journal.phase === "complete") return fail("upgrade-plan-conflict", "The upgrade is already complete.",
    "Resume the completed installation to verify its published handoffs.");
  const existing = await journal.handoff();
  if (!existing.ok) return existing;
  const prior = existing.value;
  const intent = prior?.direction === "publish" && samePair(incoming, prior.incoming) ? prior
    : { previous: legacySnapshot ? null : verified.value, incoming, direction: "publish" as const, ...(legacySnapshot ? { disputed: legacy } : {}) };
  const staged = await journal.stageHandoff(intent, prior);
  return staged.ok ? publish(project, path, plan.python, observed.value, incoming) : staged;
};
