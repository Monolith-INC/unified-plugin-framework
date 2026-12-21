import { join } from "node:path";
import { fail, ok, type Result } from "@agent-plugins/project";
import { readConfinedText, writeText } from "./tooling-files.js";
import { releaseIdentity, type OwnerMigrationIntent, type OwnerMigrationRecord,
  type UpgradeJournal, type VerifyOwnerMigration } from "./tooling-upgrade-journal.js";

type Verification = "absent" | "verified" | "conflict";
interface OwnerAdapter {
  readonly id: string;
  // Verified proves complete owner registration and absence of the legacy bridge.
  // Conflict covers partial installation, overlap or disputed owner evidence.
  readonly verify: () => Promise<Result<Verification>>;
  readonly install: () => Promise<Result<unknown>>;
}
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
}
const conflict = (intent: OwnerMigrationIntent): Result<never> =>
  fail("owner-migration-conflict", `The lifecycle configuration at ${intent.path} conflicts with the ${intent.owner} migration.`,
    "Preserve the live configuration and the legacy backup in the private upgrade journal. Reconcile the registrations before resuming.");
const restored = (intent: OwnerMigrationIntent): Result<never> =>
  fail("owner-migration-restored", `The ${intent.owner} migration failed. The verified legacy configuration at ${intent.path} was restored.`,
    "Resolve the owner installer failure before attempting another migration.");
const matches = (a: OwnerMigrationIntent, b: OwnerMigrationIntent): boolean =>
  a.owner === b.owner && a.path === b.path && a.bridge === b.bridge && a.bridgeDigest === b.bridgeDigest && a.retired === b.retired;
export const ownerMigrationIntent = (input: Omit<OwnerMigrationIntent, "bridgeDigest">): OwnerMigrationIntent =>
  ({ ...input, bridgeDigest: releaseIdentity(input.bridge) });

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
  if (state !== "absent") return conflict(recovery.intent);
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
  if (live.value !== recovery.intent.retired) return conflict(recovery.intent);
  const result = await recovery.adapter.install();
  if (!result.ok) return failedInstall(recovery, previous);
  const inspected = await recovery.adapter.verify();
  return inspected.ok ? finishOwner(recovery, previous, inspected.value) : inspected;
};
const retireBridge = async (recovery: Recovery, previous: OwnerMigrationRecord, state: Verification) => {
  if (state !== "absent") return conflict(recovery.intent);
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
  return !live.ok ? live : state === "absent" && live.value === recovery.intent.bridge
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
  if (live.value !== recovery.intent.bridge) return conflict(recovery.intent);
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
  };
  const previous = await journal.owner();
  if (!previous.ok) return previous;
  const result = previous.value === null ? await prepare(recovery)
    : matches(previous.value.intent, intent) ? await recover(recovery, previous.value) : conflict(intent);
  return result.ok ? ok(verifyForCompletion(recovery)) : result;
};
