import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, open, readFile, realpath, rename, rm } from "node:fs/promises";
import { dirname, isAbsolute, join, relative } from "node:path";
import { fail, object, ok, parseJson, type Result } from "@agent-plugins/project";
import { readContentTree, readExactSkillTree } from "./plugin-reader.js";
import { safePath } from "./tooling-files.js";
import { handoffStateRoot, inside, privateEntry, projectBinding, validHandoffIntent, type HandoffIntent } from "./tooling-handoff-state.js";
import { parseBootstrap, planFile, type AcceptedPlan } from "./tooling-input.js";

export const releaseIdentity = (manifest: string): string => createHash("sha256").update(manifest).digest("hex");
export const upgradeStateRoot = (env?: Readonly<NodeJS.ProcessEnv>): string => join(dirname(handoffStateRoot(env)), "upgrades");

type Snapshot = { readonly owner: string; readonly digest: string };
export interface UpgradeResource {
  readonly target: string;
  readonly previous: { readonly owner: string; readonly digest: string; readonly backup: string; readonly format: "exact" | "canonical" } | null;
  readonly incoming: Snapshot;
}
type Progress = "resource" | "staged" | "verified";
type Resource = UpgradeResource & { readonly progress: Progress };
type Installation = {
  readonly release: string;
  readonly plan: string;
  readonly resources: readonly Resource[];
  readonly ownerHistory?: readonly OwnerMigrationRecord[];
};
export interface OwnerMigrationReceipt {
  readonly path: string;
  readonly before: string | null;
  readonly digest: string | null;
}
export interface OwnerMigrationIntent {
  readonly owner: string;
  readonly path: string;
  readonly bridge: string;
  readonly bridgeDigest: string;
  readonly retired: string;
  readonly receipts?: readonly OwnerMigrationReceipt[];
}
type OwnerPhase = "prepared" | "installing" | "restoring" | "restored" | "complete";
export interface OwnerMigrationRecord {
  readonly intent: OwnerMigrationIntent;
  readonly phase: OwnerPhase;
}
export type VerifyOwnerMigration = (intent: OwnerMigrationIntent) => Promise<Result<unknown>>;
type Transaction = Installation & {
  readonly version: 1;
  readonly project: string;
  readonly identity: string;
  readonly phase: "intent" | "complete";
  readonly previous: Installation | null;
  readonly handoff?: HandoffIntent;
  readonly owner?: OwnerMigrationRecord; // legacy single-record journal; read-only compatibility
  readonly owners?: readonly OwnerMigrationRecord[];
  readonly ownerPlan?: readonly OwnerApproval[];
};
export interface SkillUpgradeProof {
  readonly proof: (target: string, owner: string) => string | undefined;
  readonly pendingSkill: (target: string) => UpgradeResource | undefined;
}
export interface UpgradeJournal extends SkillUpgradeProof {
  readonly phase: Transaction["phase"];
  readonly ownerIntents?: readonly OwnerMigrationIntent[];
  readonly record: (resource: UpgradeResource, progress: Progress, localPending?: boolean) => Promise<Result<string>>;
  readonly verify: () => Promise<Result<string>>;
  readonly handoff: () => Promise<Result<HandoffIntent | null>>;
  readonly stageHandoff: (intent: HandoffIntent, expected: HandoffIntent | null) => Promise<Result<string>>;
  readonly owner: (intent?: OwnerMigrationIntent) => Promise<Result<OwnerMigrationRecord | null>>;
  readonly advanceOwner: (next: OwnerMigrationRecord, expected: OwnerMigrationRecord | null) => Promise<Result<string>>;
  readonly complete: (verifyHandoff?: (intent: HandoffIntent) => Promise<Result<unknown>>, verifyOwner?: VerifyOwnerMigration) => Promise<Result<string>>;
}
const access = (): Result<never> => fail("upgrade-state-access", "Private upgrade state could not be accessed safely.",
  "Restore access to the user-owned installer state outside the project, preserve its files, then repeat the accepted install.");
const conflict = (message: string): Result<never> => fail("upgrade-evidence-conflict", message,
  "Preserve the project and installer evidence. Reconcile the identified record or path before applying the accepted installation.");
const planConflict = (): Result<never> => fail("upgrade-plan-conflict", "An unfinished upgrade belongs to a different accepted plan or release.",
  "Resume the prior accepted plan and release first. Preserve its recorded backups and pending tasks.");
const missing = (): Result<never> => fail("upgrade-evidence-missing", "The accepted upgrade has no private installer intent.",
  "Run the release installer and accept the plan to establish a verified intent before continuing.");
const ownerRequired = (): Result<never> => fail("upgrade-owner-required", "The accepted upgrade requires owner migration verification.",
  "Resume the original accepted plan with the owner migration adapter and preserve the private upgrade journal.");
const enoent = (error: unknown): boolean => object(error) && error.code === "ENOENT";
const fingerprint = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/u.test(value);
export const projectPath = (path: unknown): path is string => typeof path === "string" && !isAbsolute(path)
  && path.split(/[\\/]/u).every((segment) => segment !== "" && segment !== ".." && segment !== ".");
const snapshot = (value: unknown): value is Snapshot => object(value) && typeof value.owner === "string" && fingerprint(value.digest);
const resource = (value: unknown): value is Resource => object(value) && projectPath(value.target) && snapshot(value.incoming)
  && (value.previous === null || object(value.previous) && projectPath(value.previous.backup)
    && (value.previous.format === "exact" || value.previous.format === "canonical") && snapshot(value.previous))
  && (value.progress === "resource" || value.progress === "staged" || value.progress === "verified");
const validPlan = (value: unknown): value is string => typeof value === "string" && (() => {
  const parsed = parseJson(value);
  return parsed.ok && parseBootstrap(parsed.value).ok;
})();
const installation = (value: unknown): value is Installation => object(value) && fingerprint(value.release) && validPlan(value.plan)
  && Array.isArray(value.resources) && value.resources.every(resource)
  && new Set(value.resources.map(({ target }) => target)).size === value.resources.length
  && (value.ownerHistory === undefined || Array.isArray(value.ownerHistory) && value.ownerHistory.every(validOwner)
    && uniqueOwners(value.ownerHistory) && value.ownerHistory.every(record => record.phase === "complete"));
const ownerTransitions: Readonly<Record<OwnerPhase, readonly OwnerPhase[]>> = {
  prepared: ["installing"],
  installing: ["complete", "restoring"],
  restoring: ["restored"],
  restored: [],
  complete: [],
};
const validOwnerPhase = (phase: unknown): phase is OwnerPhase =>
  typeof phase === "string" && Object.hasOwn(ownerTransitions, phase);
const validOwnerIntent = (value: unknown): value is OwnerMigrationIntent =>
  object(value) && typeof value.owner === "string" && value.owner !== "" && projectPath(value.path)
  && typeof value.bridge === "string" && releaseIdentity(value.bridge) === value.bridgeDigest
  && typeof value.retired === "string" && value.retired !== value.bridge
  && (value.receipts === undefined || Array.isArray(value.receipts) && value.receipts.every(receipt =>
    object(receipt) && projectPath(receipt.path) && receipt.path !== value.path
    && (receipt.before === null ? receipt.digest === null : typeof receipt.before === "string" && releaseIdentity(receipt.before) === receipt.digest))
    && new Set(value.receipts.map(receipt => receipt.path)).size === value.receipts.length);
const validOwner = (value: unknown): value is OwnerMigrationRecord =>
  object(value) && validOwnerPhase(value.phase) && validOwnerIntent(value.intent);
const ownerAdvanceAllowed = (next: OwnerMigrationRecord, previous: OwnerMigrationRecord | null): boolean =>
  validOwner(next) && (previous === null ? next.phase === "prepared"
    : serialize(next.intent) === serialize(previous.intent) && ownerTransitions[previous.phase].includes(next.phase));
const ownerKey = (intent: OwnerMigrationIntent): string => JSON.stringify([intent.owner, intent.path]);
type OwnerApproval = { readonly key: string; readonly digest: string };
const ownerApproval = (intent: OwnerMigrationIntent): OwnerApproval => ({ key: ownerKey(intent), digest: releaseIdentity(serialize(intent)) });
const ownerPlanOf = (intents: readonly OwnerMigrationIntent[]): readonly OwnerApproval[] =>
  intents.map(ownerApproval).sort((a, b) => a.key.localeCompare(b.key));
const validOwnerPlan = (value: unknown): value is readonly OwnerApproval[] =>
  Array.isArray(value) && value.every(entry => object(entry) && typeof entry.key === "string" && fingerprint(entry.digest))
  && new Set(value.map(entry => entry.key)).size === value.length;
const ownerRecords = (transaction: Pick<Transaction, "owner" | "owners">): readonly OwnerMigrationRecord[] =>
  transaction.owners ?? (transaction.owner === undefined ? [] : [transaction.owner]);
const uniqueOwners = (records: readonly OwnerMigrationRecord[]): boolean =>
  new Set(records.map(({ intent }) => ownerKey(intent))).size === records.length;
const validOwners = (value: Record<string, unknown>): boolean => {
  const records = value.owners === undefined ? value.owner === undefined ? [] : [value.owner] : value.owners;
  const plan = value.ownerPlan;
  return !(value.owner !== undefined && value.owners !== undefined)
    && Array.isArray(records) && records.every(validOwner) && uniqueOwners(records)
    && (plan === undefined || validOwnerPlan(plan)
      && records.every(record => plan.some(approval => serialize(approval) === serialize(ownerApproval(record.intent))))
      && (value.phase !== "complete" || plan.length === records.length))
    && (value.phase !== "complete" || records.every(record => record.phase === "complete"));
};
const decode = (raw: string): Transaction | null => {
  const parsed = parseJson(raw);
  const value = parsed.ok ? parsed.value : null;
  if (!object(value) || value.version !== 1 || typeof value.project !== "string" || typeof value.identity !== "string"
    || (value.phase !== "intent" && value.phase !== "complete")
    || (value.handoff !== undefined && !validHandoffIntent(value.handoff))
    || !validOwners(value)
    || (value.previous !== null && !installation(value.previous)) || !installation(value)) return null;
  return value as unknown as Transaction;
};
const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical) : object(value)
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const serialize = (value: unknown): string => JSON.stringify(canonical(value));

const load = async (path: string): Promise<Result<string | null>> => {
  const entry = await lstat(path).catch((error: unknown) => enoent(error) ? null : Promise.reject(error));
  if (entry === null) return ok(null);
  if (!await privateEntry(path, false)) return access();
  if (entry.size > 8 * 1024 * 1024) return conflict("The private upgrade record exceeds its supported size.");
  return ok(await readFile(path, "utf8"));
};
const persist = async (path: string, next: Transaction, expected: string | null, event: string): Promise<Result<string>> => {
  const stage = `${path}.${randomUUID()}.${event}`;
  const data = serialize(next);
  if (data === expected) return ok(path);
  if (Buffer.byteLength(data) > 8 * 1024 * 1024) return conflict("The private upgrade record exceeds its supported size.");
  try {
    const file = await open(stage, "wx", 0o600);
    await file.writeFile(data).then(() => file.sync()).finally(() => file.close());
    const current = await load(path);
    if (!current.ok) return current;
    if (current.value !== expected) return conflict("Private upgrade evidence changed while staging an update.");
    await rename(stage, path);
    const stored = await load(path);
    return stored.ok && stored.value === data ? ok(path) : access();
  } catch {
    return access();
  } finally {
    await rm(stage, { force: true }).catch(() => undefined);
  }
};
const skipTo = (entries: readonly Resource[], target: string): Resource | undefined => entries.find(entry => entry.target === target);
const facts = ({ progress: _progress, ...facts }: Resource): UpgradeResource => facts;
const installationOf = (transaction: Transaction): Installation => {
  const currentOwners = ownerRecords(transaction);
  const history = [...(transaction.previous?.ownerHistory ?? []).filter(previous =>
    !currentOwners.some(record => ownerKey(record.intent) === ownerKey(previous.intent))), ...currentOwners];
  return { release: transaction.release, plan: transaction.plan,
    resources: [
      ...(transaction.previous?.resources ?? []).filter(previous => skipTo(transaction.resources, previous.target) === undefined),
      ...transaction.resources,
    ],
    ...(history.length === 0 ? {} : { ownerHistory: history }),
  };
};
const observed = async (project: string, target: string, expected: Snapshot, canonical: boolean): Promise<boolean> => {
  const folder = join(project, target);
  const marker = join(folder, ".upf-source");
  if (!await safePath(project, marker)) return false;
  const owner = await readFile(marker, "utf8").catch(() => null);
  const tree = canonical ? readContentTree(folder) : readExactSkillTree(folder);
  return owner === expected.owner && tree.ok && tree.value === expected.digest;
};
const resourceVerified = async (project: string, entry: Resource): Promise<boolean> =>
  entry.progress !== "resource" && await observed(project, entry.target, entry.incoming, false)
  && (entry.previous === null || await observed(project, entry.previous.backup, entry.previous, entry.previous.format === "canonical"));

const targetMissing = async (project: string, target: string): Promise<boolean> =>
  await safePath(project, join(project, target))
  && await lstat(join(project, target)).then(() => false).catch(enoent);
const recoverableResource = async (project: string, entry: Resource): Promise<boolean> => {
  if (await resourceVerified(project, entry)) return true;
  if (entry.progress === "verified") return false;
  const previous = entry.previous;
  return previous === null ? targetMissing(project, entry.target)
    : await observed(project, entry.target, previous, previous.format === "canonical")
      || await targetMissing(project, entry.target) && await observed(project, previous.backup, previous, previous.format === "canonical");
};
const verify = async (transaction: Transaction, check = resourceVerified): Promise<Result<string>> => {
  const results = await Promise.all(transaction.resources.map(async (entry) =>
    await check(transaction.project, entry) ? null
      : `${join(transaction.project, entry.target)} (last recorded state: ${entry.progress}${
        entry.previous === null ? "" : `; predecessor backup: ${join(transaction.project, entry.previous.backup)}`})`));
  const changed = results.filter(target => target !== null);
  return changed.length === 0 ? ok(transaction.project)
    : conflict(`The active replacement or retained backup does not match upgrade evidence for ${changed.join(", ")}.`);
};
const sameInstallation = (stored: Installation, plan: string, release: string | undefined): boolean =>
  stored.plan === plan && stored.release === release;
const verifyCurrentInstallation = (stored: Transaction): Promise<Result<string>> =>
  verify(stored, stored.phase === "intent" ? recoverableResource : resourceVerified).catch(access);

const rank: Readonly<Record<Progress, number>> = { resource: 0, staged: 1, verified: 2 };
const withResource = (current: Transaction, entry: UpgradeResource, progress: Progress, localPending: boolean): Result<Transaction> => {
  const prior = skipTo(current.resources, entry.target);
  switch (true) {
    case prior === undefined && (localPending || progress !== "resource"): return missing();
    case prior !== undefined && serialize(facts(prior)) !== serialize(entry): return conflict(`The intended replacement changed for ${entry.target}.`);
    case prior !== undefined && rank[prior.progress] >= rank[progress]: return ok(current);
    case current.phase === "complete": return planConflict();
    default: return ok({ ...current, resources: [...current.resources.filter(resource => resource.target !== entry.target), { ...entry, progress }] });
  }
};

const skillProof = (start: Transaction): SkillUpgradeProof => ({
  proof: (target, owner) => {
    const key = relative(start.project, target);
    const entry = [skipTo(start.resources, key), skipTo(start.previous?.resources ?? [], key)]
      .find(entry => entry?.progress === "verified" && entry.incoming.owner === owner);
    return entry?.incoming.digest;
  },
  pendingSkill: (target) => {
    const entry = start.phase === "intent" ? skipTo(start.resources, relative(start.project, target)) : undefined;
    return entry === undefined ? undefined : facts(entry);
  },
});
const noSkillProof: SkillUpgradeProof = { proof: () => undefined, pendingSkill: () => undefined };

const forTransaction = (path: string, start: Transaction, approvedOwners: readonly OwnerMigrationIntent[]): UpgradeJournal => {
  const read = async () => {
    const raw = await load(path);
    if (!raw.ok) return raw;
    if (raw.value === null) return missing();
    const current = decode(raw.value);
    if (current === null) return conflict("The private upgrade record is malformed.");
    if (current.project !== start.project || current.identity !== start.identity) return conflict("Private evidence belongs to another project.");
    return current.plan === start.plan && current.release === start.release ? ok({ current, raw: raw.value }) : planConflict();
  };
  // Each mutation reads back the private record. Installer serialization covers the enclosing operation.
  const update = async (change: (current: Transaction) => Promise<Result<Transaction>>, event: string): Promise<Result<string>> => {
    try {
      const loaded = await read();
      if (!loaded.ok) return loaded;
      const { current, raw } = loaded.value;
      const next = await change(current);
      return next.ok ? persist(path, next.value, raw, event) : next;
    } catch {
      return access();
    }
  };
  const record = (entry: UpgradeResource, progress: Progress, localPending = false) =>
    update(async current => withResource(current, entry, progress, localPending), progress);
  const handoff = () => read().then(loaded => loaded.ok ? ok(loaded.value.current.handoff ?? null) : loaded).catch(access);
  const stageHandoff: UpgradeJournal["stageHandoff"] = (intent, expected) => update(async current =>
    current.phase === "complete" || serialize(current.handoff ?? null) !== serialize(expected)
      ? conflict("The private handoff intent changed while staging publication.")
      : ok({ ...current, handoff: intent }), "handoff");
  const owner: UpgradeJournal["owner"] = (intent) => read().then(loaded => {
    if (!loaded.ok) return loaded;
    const records = ownerRecords(loaded.value.current);
    if (intent === undefined) return records.length <= 1 ? ok(records[0] ?? null) : ownerRequired();
    const matched = records.find(record => ownerKey(record.intent) === ownerKey(intent));
    return matched === undefined || serialize(matched.intent) === serialize(intent) ? ok(matched ?? null) : ownerRequired();
  }).catch(access);
  const advanceOwner: UpgradeJournal["advanceOwner"] = (next, expected) => update(async current => {
    const records = ownerRecords(current);
    const key = ownerKey(next.intent);
    const matched = records.find(record => ownerKey(record.intent) === key) ?? null;
    const competing = records.some(record => ownerKey(record.intent) !== key && record.intent.path === next.intent.path && record.phase !== "complete");
    if (current.phase !== "intent" || competing || !approvedOwners.some(intent => serialize(intent) === serialize(next.intent))
      || serialize(matched) !== serialize(expected) || !ownerAdvanceAllowed(next, expected)) return conflict("The private owner migration cannot advance from its recorded state.");
    const { owner: _legacy, owners: _prior, ...rest } = current;
    return ok({ ...rest, owners: [...records.filter(record => ownerKey(record.intent) !== key), next] });
  }, `owner-${next.phase}`);
  const complete: UpgradeJournal["complete"] = (verifyHandoff, verifyOwner) => update(async current => {
    const checked = await verify(current);
    if (!checked.ok) return checked;
    if (current.handoff !== undefined) {
      if (verifyHandoff === undefined) return missing();
      const pair = await verifyHandoff(current.handoff);
      if (!pair.ok) return pair;
    }
    const owners = ownerRecords(current);
    if (owners.length !== approvedOwners.length || owners.some(record => record.phase !== "complete")
      || approvedOwners.some(intent => !owners.some(record => serialize(record.intent) === serialize(intent)))) return ownerRequired();
    if (owners.length > 0 && verifyOwner === undefined) return ownerRequired();
    const checks = verifyOwner === undefined ? [] : await Promise.all(owners.map(record => verifyOwner(record.intent)));
    const failed = checks.find(result => !result.ok);
    if (failed !== undefined) return failed;
    return ok({ ...current, phase: "complete", resources: current.resources.map(entry => ({ ...entry, progress: "verified" })) });
  }, "complete");
  return { phase: start.phase, ownerIntents: approvedOwners, record, ...skillProof(start), verify: () => verify(start), handoff, stageHandoff, owner, advanceOwner, complete };
};

const readUpgradeState = async (directory: string, state: string, accept: boolean) => {
  try {
    const project = await realpath(directory);
    const { identity } = await projectBinding(project);
    // Reject a private-state location below the checkout before creating it, including through a linked parent.
    if (inside(project, state)) return access();
    const created = await realpath(state).catch((error: unknown) => enoent(error) ? null : Promise.reject(error));

    const resolved = created ?? await nearestParent(state);
    if (inside(project, resolved)) return access();
    if (created === null && !accept) return ok(null);
    if (created === null) await mkdir(state, { recursive: true, mode: 0o700 });
    const root = await realpath(state);
    if (inside(project, root) || !await privateEntry(state, true)) return access();
    const path = join(root, `${releaseIdentity(project)}.json`);
    const previous = await load(path);
    if (!previous.ok) return previous;
    const stored = previous.value === null ? null : decode(previous.value);
    if (stored === null && previous.value !== null) return conflict("The private upgrade record is malformed.");
    if (stored !== null && (stored.project !== project || stored.identity !== identity)) return conflict("Private evidence belongs to another project.");
    return ok({ project, identity, path, stored, previous: previous.value });
  } catch {
    return access();
  }
};

/** Read the same installer-bound skill evidence as apply without creating private or project state. */
export const readSkillUpgradeProof = async (directory: string, state: string, plan: AcceptedPlan,
  release?: string): Promise<Result<SkillUpgradeProof>> => {
  const loaded = await readUpgradeState(directory, state, false);
  if (!loaded.ok) return loaded;
  const stored = loaded.value?.stored;
  if (stored == null) return ok(noSkillProof);
  if (stored.owner !== undefined && stored.phase === "intent") return ownerRequired();
  if (!sameInstallation(stored, serialize(planFile(plan)), release))
    return stored.phase === "complete" ? ok(skillProof(stored)) : planConflict();
  const checked = await verifyCurrentInstallation(stored);
  return checked.ok ? ok(skillProof(stored)) : checked;
};

/** Read only the owner records of this exact accepted transaction for an interrupted migration. */
export const readBoundOwnerIntents = async (directory: string,state: string,plan: AcceptedPlan,release: string): Promise<Result<readonly OwnerMigrationIntent[]>> => {
  const loaded = await readUpgradeState(directory,state,false);
  if (!loaded.ok) return loaded;
  const stored = loaded.value?.stored;
  return ok(stored !== null && stored !== undefined && sameInstallation(stored,serialize(planFile(plan)),release)
    ? ownerRecords(stored).map(record=>record.intent) : []);
};

export const openUpgradeJournal = async (directory: string, state: string, plan: AcceptedPlan, release: string,
  accept: boolean, ownerMigration?: OwnerMigrationIntent | readonly OwnerMigrationIntent[], mode?: "direct"): Promise<Result<UpgradeJournal>> => {
  try {
    if (!fingerprint(release)) return conflict("The intended release has no valid fingerprint.");
    const loaded = await readUpgradeState(directory, state, accept);
    if (!loaded.ok) return loaded;
    if (loaded.value === null) return missing();
    const { project, identity, path, stored, previous } = loaded.value;
    const accepted = serialize(planFile(plan));
    const same = stored !== null && sameInstallation(stored, accepted, release);
    const approvedOwners: readonly OwnerMigrationIntent[] = ownerMigration === undefined ? [] : Array.isArray(ownerMigration) ? ownerMigration : [ownerMigration as OwnerMigrationIntent];
    if (!approvedOwners.every(validOwnerIntent) || new Set(approvedOwners.map(ownerKey)).size !== approvedOwners.length) return ownerRequired();
    const approvedPlan = ownerPlanOf(approvedOwners);
    const storedOwners = stored === null ? [] : ownerRecords(stored);
    if (same && stored?.ownerPlan !== undefined && serialize(stored.ownerPlan) !== serialize(approvedPlan)) return ownerRequired();
    if (same && storedOwners.some(record => !approvedOwners.some(intent => serialize(intent) === serialize(record.intent)))) return ownerRequired();
    if (same) {
      const checked = await verifyCurrentInstallation(stored);
      if (!checked.ok) return checked;
      if (stored.ownerPlan === undefined && approvedPlan.length > 0) {
        const legacyPlan = ownerPlanOf(storedOwners.map(record => record.intent));
        if (!accept || (storedOwners.length > 0 && serialize(legacyPlan) !== serialize(approvedPlan))) return ownerRequired();
        const bound = { ...stored, ownerPlan: approvedPlan };
        const saved = await persist(path, bound, previous, "owner-plan");
        return saved.ok ? ok(forTransaction(path, bound, approvedOwners)) : saved;
      }
      return ok(forTransaction(path, stored, approvedOwners));
    }
    if (stored !== null && (!accept || stored.phase !== "complete" || mode === "direct" && stored.release !== release)) return planConflict();
    if (!accept) return missing();
    const prior = stored === null ? null : installationOf(stored);
    const next: Transaction = { version: 1, project, identity, release, plan: accepted, previous: prior, phase: "intent", resources: [], ownerPlan: approvedPlan };
    const saved = await persist(path, next, previous, "intent");
    return saved.ok ? ok(forTransaction(path, next, approvedOwners)) : saved;
  } catch {
    return access();
  }
};
const nearestParent = (path: string): Promise<string> =>
  realpath(path).catch((error: unknown) => enoent(error) && dirname(path) !== path ? nearestParent(dirname(path)) : Promise.reject(error));
