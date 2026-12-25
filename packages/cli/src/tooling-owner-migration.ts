import { join } from "node:path";
import { fail, ok, type Result } from "@agent-plugins/project";
import { readConfinedText, writeText } from "./tooling-files.js";
import { releaseIdentity, projectPath, type OwnerMigrationIntent, type OwnerMigrationRecord,
  type UpgradeJournal, type VerifyOwnerMigration } from "./tooling-upgrade-journal.js";

import type { OwnerMigrationVerification as Verification, OwnerMigrationPort as OwnerAdapter } from "./tooling-owner-lifecycle.js";
interface Migration {
  readonly project: string;
  readonly intent: OwnerMigrationIntent;
  readonly python: string;
  readonly adapter: OwnerAdapter;
  readonly journal: Pick<UpgradeJournal, "owner" | "advanceOwner">;
}
interface Recovery {
  readonly intent: OwnerMigrationIntent;
  readonly adapter: OwnerAdapter;
  readonly journal: Migration["journal"];
  readonly read: () => Promise<Result<string | null>>;
  readonly replace: (next: string, expected: string) => Promise<Result<string>>;
  readonly receiptsUnchanged: () => Promise<boolean>;
}
const conflict = (intent: OwnerMigrationIntent): Result<never> =>
  fail("owner-migration-conflict", `The lifecycle configuration at ${intent.path} conflicts with the ${intent.owner} migration.`,
    "Preserve the live configuration and the legacy backup in the private upgrade journal. Reconcile the registrations before resuming.");
const restored = (intent: OwnerMigrationIntent): Result<never> =>
  fail("owner-migration-restored", `The ${intent.owner} migration failed. The verified legacy configuration at ${intent.path} was restored.`,
    "Resolve the owner installer failure before attempting another migration.");
const matches = (a: OwnerMigrationIntent, b: OwnerMigrationIntent): boolean =>
  a.owner === b.owner && a.path === b.path && a.bridge === b.bridge && a.bridgeDigest === b.bridgeDigest && a.retired === b.retired
  && (a.receipts ?? []).length === (b.receipts ?? []).length
  && (a.receipts ?? []).every((receipt,index) => {
    const other=b.receipts?.[index];
    return other!==undefined && receipt.path===other.path && receipt.before===other.before && receipt.digest===other.digest;
  });
export const ownerMigrationIntent = (input: Omit<OwnerMigrationIntent, "bridgeDigest">): OwnerMigrationIntent =>
  ({ ...input, bridgeDigest: releaseIdentity(input.bridge) });

/** Capture only an already approved retirement of proven UPF registrations. No mutation occurs here. */
export interface ApprovedOwnerRetirement {
  readonly owner: string;
  readonly path: string;
  readonly beforeDigest: string;
  readonly retired: string;
  readonly retiredDigest: string;
  readonly receiptPaths: readonly string[];
}
export const captureOwnerMigrationIntent = async (project: string, python: string,
  approved: ApprovedOwnerRetirement): Promise<Result<OwnerMigrationIntent>> => {
  if (!approved.owner.trim() || !projectPath(approved.path) || !approved.receiptPaths.every(projectPath))
    return fail("owner-migration-conflict", "The owner retirement paths are not confined to the accepted project.", "Preserve configuration and use project-relative registry and receipt paths.");
  const bridge = await readConfinedText(project, join(project, approved.path), python);
  if (!bridge.ok) return bridge;
  if (bridge.value === null || releaseIdentity(bridge.value) !== approved.beforeDigest
    || releaseIdentity(approved.retired) !== approved.retiredDigest || approved.retired === bridge.value
    || new Set(approved.receiptPaths).size !== approved.receiptPaths.length || approved.receiptPaths.includes(approved.path))
    return fail("owner-migration-conflict", "The observed legacy configuration or approved retirement does not match.", "Preserve the current configuration and reconcile the approved owner retirement before applying it.");
  const observed = await Promise.all(approved.receiptPaths.map(async path => {
    const result = await readConfinedText(project, join(project, path), python);
    return result.ok ? ok({ path, before: result.value, digest: result.value === null ? null : releaseIdentity(result.value) }) : result;
  }));
  const failures = observed.filter(result => !result.ok);
  if (failures.length > 0) return failures[0]!;
  const receipts = observed.flatMap(result => result.ok ? [result.value] : []);
  return ok(ownerMigrationIntent({ owner: approved.owner, path: approved.path, bridge: bridge.value, retired: approved.retired, receipts }));
};

const liveOwner = async (recovery: Recovery, state: Verification): Promise<Result<unknown>> => {
  if (state !== "verified") return conflict(recovery.intent);
  const live = await recovery.read();
  return !live.ok ? live : live.value === null || live.value === recovery.intent.bridge || live.value === recovery.intent.retired
    ? conflict(recovery.intent) : ok(live.value);
};
const verifyForCompletion = (recovery: Recovery): VerifyOwnerMigration => async intent => {
  if (!matches(intent, recovery.intent)) return conflict(intent);
  const inspected = await recovery.adapter.verify();
  return inspected.ok ? liveOwner(recovery, inspected.value) : inspected;
};
const finishOwner = async (recovery: Recovery, previous: OwnerMigrationRecord, state: Verification) => {
  const verified = await liveOwner(recovery, state);
  return verified.ok ? recovery.journal.advanceOwner({ ...previous, phase: "complete" }, previous) : verified;
};
const restoreBridge = async (recovery: Recovery, previous: OwnerMigrationRecord, state: Verification): Promise<Result<never>> => {
  if (state !== "absent" || !await recovery.receiptsUnchanged()) return conflict(recovery.intent);
  const { bridge, retired } = recovery.intent;
  const live = await recovery.read();
  if (!live.ok) return live;
  if (live.value !== bridge && live.value !== retired) return conflict(recovery.intent);
  const replaced = live.value === retired ? await recovery.replace(bridge, retired) : ok(bridge);
  if (!replaced.ok) return replaced;
  const saved = await recovery.journal.advanceOwner({ ...previous, phase: "restored" }, previous);
  return saved.ok ? restored(recovery.intent) : saved;
};
const failedInstall = async (recovery: Recovery, previous: OwnerMigrationRecord) => {
  const next = { ...previous, phase: "restoring" } as const;
  const recorded = await recovery.journal.advanceOwner(next, previous);
  return recorded.ok ? recover(recovery, next) : recorded;
};
const install = async (recovery: Recovery, previous: OwnerMigrationRecord) => {
  const live = await recovery.read();
  if (!live.ok) return live;
  if (live.value !== recovery.intent.retired || !await recovery.receiptsUnchanged()) return conflict(recovery.intent);
  const result = await recovery.adapter.install();
  if (!result.ok) return failedInstall(recovery, previous);
  const inspected = await recovery.adapter.verify();
  return inspected.ok ? finishOwner(recovery, previous, inspected.value) : inspected;
};
const retireBridge = async (recovery: Recovery, previous: OwnerMigrationRecord, state: Verification) => {
  if (state !== "absent" || !await recovery.receiptsUnchanged()) return conflict(recovery.intent);
  const { bridge, retired } = recovery.intent;
  const live = await recovery.read();
  if (!live.ok) return live;
  if (live.value !== bridge && live.value !== retired) return conflict(recovery.intent);
  const displaced = live.value === bridge ? await recovery.replace(retired, bridge) : ok(retired);
  if (!displaced.ok) return displaced;
  const next = { ...previous, phase: "installing" } as const;
  const recorded = await recovery.journal.advanceOwner(next, previous);
  return recorded.ok ? recover(recovery, next) : recorded;
};
const checkRestored = async (recovery: Recovery, state: Verification): Promise<Result<never>> => {
  const live = await recovery.read();
  return !live.ok ? live : state === "absent" && live.value === recovery.intent.bridge && await recovery.receiptsUnchanged()
    ? restored(recovery.intent) : conflict(recovery.intent);
};
const recover = async (recovery: Recovery, previous: OwnerMigrationRecord): Promise<Result<unknown>> => {
  const inspected = await recovery.adapter.verify();
  if (!inspected.ok) return inspected;
  const state = inspected.value;
  switch (previous.phase) {
    case "prepared": return retireBridge(recovery, previous, state);
    case "installing": return state === "absent" ? install(recovery, previous) : finishOwner(recovery, previous, state);
    case "restoring": return restoreBridge(recovery, previous, state);
    case "restored": return checkRestored(recovery, state);
    case "complete": return liveOwner(recovery, state);
  }
};
const prepare = async (recovery: Recovery): Promise<Result<unknown>> => {
  const live = await recovery.read();
  if (!live.ok) return live;
  if (live.value !== recovery.intent.bridge || !await recovery.receiptsUnchanged()) return conflict(recovery.intent);
  // The private intent retains the exact legacy text and verifies its digest on every read.
  const next = { intent: recovery.intent, phase: "prepared" } as const;
  const saved = await recovery.journal.advanceOwner(next, null);
  return saved.ok ? recover(recovery, next) : saved;
};

/** Run under the installer project lock against the accepted plan's journal. */
export const recoverOwnerMigration = async ({
  project, intent, python, adapter, journal,
}: Migration): Promise<Result<VerifyOwnerMigration>> => {
  if (adapter.id !== intent.owner) return conflict(intent);
  const target = join(project, intent.path);
  const recovery: Recovery = {
    intent, adapter, journal,
    read: () => readConfinedText(project, target, python),
    replace: (next, expected) => writeText(project, target, next, expected, python, true),
    receiptsUnchanged: async () => (await Promise.all((intent.receipts ?? []).map(async receipt => {
      const result = await readConfinedText(project, join(project, receipt.path), python);
      return result.ok && result.value === receipt.before;
    }))).every(Boolean),
  };
  const previous = await journal.owner(intent);
  if (!previous.ok) return previous;
  const result = previous.value === null ? await prepare(recovery)
    : matches(previous.value.intent, intent) ? await recover(recovery, previous.value) : conflict(intent);
  return result.ok ? ok(verifyForCompletion(recovery)) : result;
};
