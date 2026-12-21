import { randomUUID } from "node:crypto";
import { cp, lstat, readdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { sha256 } from "@agent-plugins/compiler";
import { fail, object, ok, parseJson, type Result } from "@agent-plugins/project";
import { readContentTree, readExactSkillSnapshot, readExactSkillTree } from "./plugin-reader.js";
import { directory, readConfinedText, safePath, setupFailure, withSetupStage, writeText } from "./tooling-files.js";
import { changedSkillPaths, matchesRendering, skillRendering, skillSnapshots, type SkillRendering } from "./tooling-skill-evidence.js";
import { skillOwner, versionSegment } from "./tooling-skill-ownership.js";
import type { SkillUpgradeProof, UpgradeJournal, UpgradeResource } from "./tooling-upgrade-journal.js";
import type { MaterializedSkillSpec } from "./tooling-host.js";

type Predecessor = { readonly from: string; readonly before: string } | { readonly from: null; readonly before: null };
type Upgrade = Predecessor & {
  readonly format?: "exact";
  readonly phase: "pending" | "complete";
  readonly target: string;
  readonly to: string;
  readonly after: string;
};
type Record = { readonly path: string; readonly raw: string | null; readonly upgrade: Upgrade | null };
type PendingRecord = Record & { readonly upgrade: Upgrade };

interface Location {
  readonly project: string;
  readonly target: string;
  readonly spec: MaterializedSkillSpec;
  readonly python: string;
}

interface Inspection extends Location {
  readonly proof?: SkillUpgradeProof;
  readonly source: string;
  readonly pin: string;
  readonly verifiedIncoming: () => Promise<boolean>;
  readonly retained: (version: string) => Promise<string | undefined>;
}

interface Request extends Inspection {
  readonly journal?: UpgradeJournal;
}

type Decision = { readonly kind: "previous"; readonly version: string; readonly digest: string }
  | { readonly kind: "incoming" | "missing" | "insufficient" };

type Candidate = {
  readonly rendering: SkillRendering;
  readonly to: string;
  readonly exact: string;
  readonly canonical: string;
};

const absent = (path: string): Promise<boolean> => lstat(path).then(() => false)
  .catch((error: unknown) => object(error) && error.code === "ENOENT");
const digest = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{64}$/u.test(value);
const retired = ({ project }: Location) => join(project, ".upf-tools", "retired-skills");
const backupLocation = (location: Location, root: string, from: string) =>
  join(root, from, dirname(relative(location.project, location.target)) === join(".claude", "skills") ? "claude" : "codex",
    location.spec.targetName);

const backupPath = (location: Location, from: string, upgrade?: Upgrade) =>
  upgrade?.format === "exact" && upgrade.to === skillOwner(location.spec) + from && upgrade.before !== null
    ? join(backupLocation(location, join(location.project, ".upf-tools", "retired-skill-renderings"), from), upgrade.before)
    : backupLocation(location, retired(location), from);

const previousFacts = (request: Location, upgrade: Upgrade): UpgradeResource["previous"] =>
  upgrade.from === null ? null : {
    owner: skillOwner(request.spec) + upgrade.from, digest: upgrade.before,
    backup: relative(request.project, backupPath(request, upgrade.from, upgrade)),
    format: upgrade.format ?? "canonical",
  };

const journalFacts = (request: Location, upgrade: Upgrade, incoming: Candidate): UpgradeResource => ({
  target: relative(request.project, request.target),
  incoming: { owner: incoming.to, digest: incoming.exact },
  previous: previousFacts(request, upgrade),
});

const matchingIntent = (request: Location, upgrade: Upgrade, intent: UpgradeResource | undefined): boolean => {
  if (intent === undefined || intent.target !== upgrade.target || intent.incoming.owner !== upgrade.to
    || (upgrade.format === "exact" && intent.incoming.digest !== upgrade.after)) return false;
  const expected = previousFacts(request, upgrade);
  const { previous } = intent;
  return expected === null ? previous === null : previous?.owner === expected.owner
    && previous.digest === expected.digest && previous.backup === expected.backup && previous.format === expected.format;
};

const untrustedPending = (request: Location, record: Record): Result<never> => fail("upgrade-evidence-conflict",
  `The pending skill upgrade at ${record.path} has no matching private intent for ${request.target}.`,
  "Preserve the active skill, backup and pending receipt. Resume the accepted release and reconcile the private intent with the pending receipt.");

const privatePendingUpgrade = (request: Location, intent: UpgradeResource): Upgrade | null => {
  const owner = skillOwner(request.spec);
  const fields = { target: relative(request.project, request.target), phase: "pending", format: "exact",
    to: intent.incoming.owner, after: intent.incoming.digest } as const;
  if (!fields.to.startsWith(owner) || !versionSegment(fields.to.slice(owner.length))) return null;
  const previous = intent.previous;
  if (previous === null) return matchingIntent(request, { ...fields, from: null, before: null }, intent)
    ? { ...fields, from: null, before: null } : null;
  const from = previous.owner.slice(owner.length);
  const upgrade = { ...fields, from, before: previous.digest };
  return previous.owner.startsWith(owner) && versionSegment(from) && matchingIntent(request, upgrade, intent) ? upgrade : null;
};

const pendingUpgrade = (request: Inspection, record: Record, intent: UpgradeResource | undefined): Result<Upgrade | null> => {
  if (record.upgrade?.phase === "pending") return request.proof === undefined || matchingIntent(request, record.upgrade, intent)
    ? ok(record.upgrade) : untrustedPending(request, record);
  if (intent === undefined || (record.upgrade !== null && matchingIntent(request, record.upgrade, intent))) return ok(null);
  const upgrade = privatePendingUpgrade(request, intent);
  return upgrade === null ? fail("upgrade-evidence-conflict",
    `The private intent for ${request.target} cannot reconstruct a verified pending receipt at ${record.path}.`,
    "Preserve the active skill and backup. Recover the missing predecessor or matching project upgrade receipt from the accepted installation.")
    : ok(upgrade);
};
const journalProgress = (request: Request, upgrade: Upgrade, incoming: Candidate,
  progress: "resource" | "staged" | "verified", localPending = false): Promise<Result<string>> =>
  request.journal?.record(journalFacts(request, upgrade, incoming), progress, localPending) ?? Promise.resolve(ok(request.target));

const parseUpgrade = (raw: string, target: string, owner: string): Upgrade | null => {
  const parsed = parseJson(raw);
  const value = parsed.ok ? parsed.value : null;
  if (!object(value) || value.target !== target || (value.phase !== "pending" && value.phase !== "complete")
    || typeof value.to !== "string" || !value.to.startsWith(owner) || !versionSegment(value.to.slice(owner.length))
    || !digest(value.after) || (value.format !== undefined && value.format !== "exact")) return null;
  const fields = { phase: value.phase, target, to: value.to, after: value.after } as const;
  if (value.format === "exact" && value.from === null && value.before === null)
    return { ...fields, from: null, before: null, format: "exact" };
  if (!versionSegment(value.from) || !digest(value.before)) return null;
  return value.format === "exact" ? { ...fields, from: value.from, before: value.before, format: "exact" }
    : { phase: fields.phase, target, from: value.from, to: fields.to, before: value.before, after: fields.after };
};

export const readSkillUpgrade = async (location: Location): Promise<Result<Record>> => {
  const { project, target, spec, python } = location;
  const key = relative(project, target);
  const path = join(project, ".upf-tools", "skill-upgrades", `${sha256(key)}.json`);
  const loaded = await readConfinedText(project, path, python);
  if (!loaded.ok) return loaded;
  if (loaded.value === null) return ok({ path, raw: null, upgrade: null });
  const upgrade = parseUpgrade(loaded.value, key, skillOwner(spec));
  return upgrade === null ? setupFailure(`The saved ${spec.targetName} skill upgrade cannot be verified at ${path}.`)
    : ok({ path, raw: loaded.value, upgrade });
};

const save = async ({ project, python }: Location, record: Record, upgrade: Upgrade): Promise<Result<PendingRecord>> => {
  const raw = JSON.stringify(upgrade);
  const written = await writeText(project, record.path, raw, record.raw, python);
  if (!written.ok) return written;
  const observed = await readConfinedText(project, record.path, python);
  return observed.ok && observed.value === raw ? ok({ path: record.path, raw, upgrade })
    : setupFailure("The skill upgrade record could not be read back.");
};

const pendingUnchanged = async (request: Location, record: Record): Promise<boolean> => {
  const observed = await readConfinedText(request.project, record.path, request.python);
  return observed.ok && observed.value === record.raw;
};

const begin = async (request: Request, record: Record, upgrade: Upgrade): Promise<Result<PendingRecord>> => {
  if (record.upgrade?.phase !== "pending") return save(request, record, upgrade);
  return await pendingUnchanged(request, record) ? ok({ ...record, upgrade })
    : setupFailure(`The pending skill upgrade changed at ${record.path}.`);
};

const snapshot = async ({ project, python }: Location, path: string, owner: string, expected: string,
  format: Upgrade["format"]): Promise<boolean> => {
  if (!await safePath(project, path)) return false;
  const marker = await readConfinedText(project, join(path, ".upf-source"), python);
  const contents = format === "exact" ? readExactSkillTree(path) : readContentTree(path);
  return marker.ok && marker.value === owner && contents.ok && contents.value === expected;
};

const predecessorSource = async (request: Inspection, version: string): Promise<string | undefined> =>
  await request.retained(version) ?? (version === request.pin && await request.verifiedIncoming() ? request.source : undefined);

const knownPredecessor = async (request: Inspection, path: string, version: string): Promise<string | undefined> => {
  if (!await safePath(request.project, path)) return undefined;
  const proof = request.proof?.proof(request.target, skillOwner(request.spec) + version);
  if (proof !== undefined && await snapshot(request, path, skillOwner(request.spec) + version, proof, "exact")) return proof;
  const source = await predecessorSource(request, version);
  if (source === undefined) return undefined;
  const rendering = await skillRendering(source, request.spec, "retained");
  const exact = readExactSkillTree(path);
  return rendering !== null && exact.ok && matchesRendering(source, path, [rendering.current, ...rendering.previous])
    && await snapshot(request, path, skillOwner(request.spec) + version, exact.value, "exact") ? exact.value : undefined;
};

const validPredecessor = async (request: Inspection, path: string, upgrade: Upgrade): Promise<boolean> =>
  upgrade.from !== null && await snapshot(request, path, skillOwner(request.spec) + upgrade.from, upgrade.before, upgrade.format)
  && (matchingIntent(request, upgrade, request.proof?.pendingSkill(request.target))
    || await knownPredecessor(request, path, upgrade.from) !== undefined);

const recoverLegacyBackup = async (request: Request): Promise<Result<Predecessor>> => {
  const versions = await readdir(retired(request)).catch((error: unknown) =>
    object(error) && error.code === "ENOENT" ? [] : null);
  if (versions === null) return setupFailure("The skill backup history is unreadable.");
  const candidates = (await Promise.all(versions.filter(versionSegment).map(async from => {
    const path = backupPath(request, from);
    return await absent(path) ? [] : [{ from, before: await knownPredecessor(request, path, from) }];
  }))).flat();
  if (candidates.some(({ before }) => before === undefined))
    return setupFailure(`A retained ${request.spec.targetName} backup was modified or cannot be verified.`);
  if (candidates.length > 1) return setupFailure(`Multiple retained backups for ${request.spec.targetName} need reconciliation.`);
  const prior = candidates[0];
  return ok(prior?.before === undefined ? { from: null, before: null } : { from: prior.from, before: prior.before });
};

const candidate = async (request: Inspection): Promise<Candidate | null> => {
  if (!await request.verifiedIncoming()) return null;
  const rendering = await skillRendering(request.source, request.spec);
  if (rendering === null) return null;
  const exact = readExactSkillTree(request.source, rendering.current);
  const canonical = readContentTree(request.source, rendering.current);
  return exact.ok && canonical.ok
    ? { rendering, to: skillOwner(request.spec) + request.pin, exact: exact.value, canonical: canonical.value } : null;
};

const stageCandidate = async (request: Request, incoming: Candidate, stage: string): Promise<boolean> => {
  await cp(request.source, stage, { recursive: true, force: false, errorOnExist: true });
  const markdown = incoming.rendering.current?.get("SKILL.md");
  if (markdown !== undefined) await writeFile(join(stage, "SKILL.md"), markdown, "utf8");
  await writeFile(join(stage, ".upf-source"), incoming.to, { encoding: "utf8", flag: "wx" });
  return snapshot(request, stage, incoming.to, incoming.exact, "exact");
};

const validBackup = async (request: Inspection, upgrade: Upgrade): Promise<boolean> =>
  upgrade.from === null || await validPredecessor(request, backupPath(request, upgrade.from, upgrade), upgrade);

const blockedBackup = async (request: Inspection, upgrade: Upgrade): Promise<Result<never>> => {
  const backup = upgrade.from === null ? null : backupPath(request, upgrade.from, upgrade);
  const missing = backup !== null && await absent(backup);
  return fail("skill-backup-conflict",
    `The recorded predecessor backup ${backup ?? "(unrecorded)"} for the pending replacement at ${request.target} ${missing ? "is missing" : "cannot be verified"}.`,
    "Preserve the active skill, backup evidence and pending receipt. Restore a copy matching the recorded predecessor, then rerun the accepted installation.");
};

const predecessorChanges = async (request: Inspection, upgrade: Upgrade & { readonly from: string }): Promise<readonly string[]> => {
  const { target } = request;
  const source = upgrade.format === "exact" ? await predecessorSource(request, upgrade.from) : undefined;
  if (source === undefined || !await safePath(request.project, target)) return [target];
  const rendering = await skillRendering(source, request.spec, "retained");
  const live = readExactSkillSnapshot(target);
  if (rendering === null || !live.ok) return [target];
  const predecessors = skillSnapshots(source, [rendering.current, ...rendering.previous]).filter(tree => tree.digest === upgrade.before);
  return changedSkillPaths(target, live.value, predecessors);
};

const changedSkill = async (request: Inspection, upgrade: Upgrade & { readonly from: string }, timing: string): Promise<Result<never>> => {
  const paths = await predecessorChanges(request, upgrade);
  const owner = skillOwner(request.spec) + upgrade.from;
  return fail("modified-file",
    `The previous skill at ${request.target} changed ${timing}. Affected paths: ${paths.join(", ")}. Last verified state: the recorded ${owner} predecessor.`,
    `Preserve the edited skill and any retained backup. Reconcile ${paths.join(", ")} with the verified predecessor before you rerun setup.`, paths);
};

type PendingAction =
  | { readonly kind: "restore"; readonly upgrade: Upgrade }
  | { readonly kind: "install" | "finalize"; readonly upgrade: Upgrade; readonly incoming: Candidate };

const pendingCandidate = async (request: Inspection, upgrade: Upgrade, intent: UpgradeResource | undefined): Promise<Candidate | null> => {
  const incoming = await candidate(request);
  const digest = upgrade.format === "exact" ? incoming?.exact : incoming?.canonical;
  return incoming?.to === upgrade.to && digest === upgrade.after
    && (intent === undefined || incoming.exact === intent.incoming.digest) ? incoming : null;
};

const backupState = async (request: Inspection, upgrade: Upgrade): Promise<"absent" | "verified" | "disputed"> => {
  if (upgrade.from === null || await validBackup(request, upgrade)) return "verified";
  return await absent(backupPath(request, upgrade.from, upgrade)) ? "absent" : "disputed";
};

type PendingSnapshots = readonly [
  incoming: Candidate | null,
  backup: Awaited<ReturnType<typeof backupState>>,
  target: "vacant" | "previous" | "incoming" | "changed",
];

const observePending = async (request: Inspection, upgrade: Upgrade, intent: UpgradeResource | undefined): Promise<PendingSnapshots> => {
  const [incoming, backup, vacant, previous] = await Promise.all([
    pendingCandidate(request, upgrade, intent), backupState(request, upgrade),
    absent(request.target), validPredecessor(request, request.target, upgrade),
  ]);
  const target = vacant ? "vacant" : previous ? "previous"
    : incoming !== null && await snapshot(request, request.target, incoming.to, incoming.exact, "exact") ? "incoming" : "changed";
  return [incoming, backup, target];
};

type PendingDecision = PendingAction | { readonly kind: "backup-conflict" | "incoming-unverified" | "target-changed" };
type PendingRule = readonly [
  withoutCandidate: "backup-conflict" | "incoming-unverified" | "restore",
  withCandidate: "backup-conflict" | "install" | "finalize" | "target-changed",
];

const pendingRule = (backup: PendingSnapshots[1], target: PendingSnapshots[2]): PendingRule => {
  switch (`${backup}:${target}` as const) {
    case "disputed:vacant": case "disputed:previous": case "disputed:incoming": case "disputed:changed":
    case "absent:vacant": case "absent:incoming":
      return ["backup-conflict", "backup-conflict"];
    case "absent:previous": return ["backup-conflict", "install"];
    case "absent:changed": return ["backup-conflict", "target-changed"];
    case "verified:vacant": case "verified:previous": return ["restore", "install"];
    case "verified:incoming": return ["incoming-unverified", "finalize"];
    case "verified:changed": return ["incoming-unverified", "target-changed"];
  }
};

const withoutPendingCandidate = (upgrade: Upgrade, rule: PendingRule[0]): PendingDecision => {
  switch (`${rule}:${upgrade.from !== null}` as const) {
    case "backup-conflict:false": case "backup-conflict:true": return { kind: "backup-conflict" };
    case "incoming-unverified:false": case "incoming-unverified:true": case "restore:false":
      return { kind: "incoming-unverified" };
    case "restore:true": return { kind: "restore", upgrade };
  }
};

const decidePending = (upgrade: Upgrade, [incoming, backup, target]: PendingSnapshots): PendingDecision => {
  const [withoutCandidate, withCandidate] = pendingRule(backup, target);
  switch (incoming) {
    case null: return withoutPendingCandidate(upgrade, withoutCandidate);
    default:
      switch (withCandidate) {
        case "install": case "finalize": return { kind: withCandidate, upgrade, incoming };
        case "backup-conflict": case "target-changed": return { kind: withCandidate };
      }
  }
};

/** Read the pending receipt and its actual trees before deciding if an effect is safe. */
export const inspectPendingSkill = async (request: Inspection, record: Record): Promise<Result<PendingAction | null>> => {
  const intent = request.proof?.pendingSkill(request.target);
  const pending = pendingUpgrade(request, record, intent);
  if (!pending.ok || pending.value === null) return pending.ok ? ok(null) : pending;
  const upgrade = pending.value;
  const action = decidePending(upgrade, await observePending(request, upgrade, intent));
  switch (action.kind) {
    case "restore": case "install": case "finalize": return ok(action);
    case "backup-conflict": return blockedBackup(request, upgrade);
    case "incoming-unverified":
      return setupFailure(`Cannot finish the pending replacement at ${request.target} from verified incoming evidence. The existing skill and its backup were retained.`);
    case "target-changed": return upgrade.from === null ? setupFailure(`The pending skill location at ${request.target} is occupied.`)
      : changedSkill(request, { ...upgrade, from: upgrade.from }, "since the pending upgrade");
  }
};

const finalize = async (request: Request, record: PendingRecord, incoming: Candidate): Promise<Result<string>> => {
  if (!await snapshot(request, request.target, incoming.to, incoming.exact, "exact"))
    return setupFailure(`The replacement at ${request.target} could not be verified.`);
  if (!await validBackup(request, record.upgrade)) return blockedBackup(request, record.upgrade);
  const saved = await save(request, record, { ...record.upgrade, phase: "complete" });
  return saved.ok ? journalProgress(request, record.upgrade, incoming, "verified") : saved;
};

const restore = async (request: Request, upgrade: Upgrade, expected?: Record): Promise<Result<never>> => {
  const { target, project, python } = request;
  const message = `Cannot finish the pending replacement at ${target} from verified incoming evidence.`;
  if (upgrade.from === null) return setupFailure(message);
  const backup = backupPath(request, upgrade.from, upgrade);
  const restored = () => setupFailure(`${message} The prior skill is active and its backup remains at ${backup}.`);
  if (!await validBackup(request, upgrade)) return blockedBackup(request, upgrade);
  if (!await absent(target)) return await validPredecessor(request, target, upgrade) ? restored()
    : setupFailure(`${message} The existing skill and backup at ${backup} were retained.`);
  return withSetupStage(project, python, async stage => {
    const copy = join(stage, "restore");
    try {
      await cp(backup, copy, { recursive: true, force: false, errorOnExist: true });
      if (!await validPredecessor(request, copy, upgrade) || !await validBackup(request, upgrade)
        || (expected !== undefined && !await pendingUnchanged(request, expected))
        || !await safePath(project, target) || !await absent(target)) return setupFailure(message);
      await rename(copy, target);
      return await validPredecessor(request, target, upgrade) ? restored() : setupFailure(message);
    } catch {
      return setupFailure(`${message} The retained copy is at ${backup}.`);
    }
  });
};

const movePredecessor = async (request: Request, upgrade: Upgrade): Promise<Result<string | null>> => {
  if (upgrade.from === null) return await absent(request.target) ? ok(null) : setupFailure("The fresh skill location is occupied.");
  const backup = backupPath(request, upgrade.from, upgrade);
  if (!await safePath(request.project, backup)) return blockedBackup(request, upgrade);
  if (await absent(request.target)) return await validBackup(request, upgrade) ? ok(null) : blockedBackup(request, upgrade);
  if (!await validPredecessor(request, request.target, upgrade))
    return changedSkill(request, upgrade, "during staging");
  const backupExists = !await absent(backup);
  if (backupExists && !await validBackup(request, upgrade)) return blockedBackup(request, upgrade);
  const made = await directory(request.project, dirname(backup));
  if (!made.ok) return made;
  // Keep a changed copy outside staging so cleanup cannot destroy it after an interrupted rename.
  const moved = backupExists ? `${backup}.disputed-${randomUUID()}` : backup;
  if (!await absent(moved) || !await safePath(request.project, moved)
    || !await snapshot(request, request.target, skillOwner(request.spec) + upgrade.from, upgrade.before, upgrade.format))
    return changedSkill(request, upgrade, "before replacement");
  await rename(request.target, moved);
  if (!await validPredecessor(request, moved, upgrade) || !await validBackup(request, upgrade))
    return setupFailure(`The moved predecessor at ${moved} needs reconciliation.`);
  return ok(backupExists ? moved : null);
};

const promote = async (request: Request, record: PendingRecord, incoming: Candidate, staged: string): Promise<Result<string>> => {
  const moved = await movePredecessor(request, record.upgrade);
  if (!moved.ok) return moved;
  if (moved.value !== null) await rm(moved.value, { recursive: true });
  if (!await safePath(request.project, request.target) || !await absent(request.target))
    return setupFailure(`The active skill at ${request.target} reappeared during replacement.`);
  await rename(staged, request.target);
  return finalize(request, record, incoming);
};

const install = async (request: Request, record: Record, upgrade: Upgrade, incoming: Candidate): Promise<Result<string>> => {
  const intended = await journalProgress(request, upgrade, incoming, "resource", record.upgrade?.phase === "pending");
  if (!intended.ok) return intended;
  const parent = await directory(request.project, dirname(request.target));
  if (!parent.ok) return parent;
  return withSetupStage(request.project, request.python, async stage => {
    const staged = join(stage, "candidate");
    try {
      if (!await stageCandidate(request, incoming, staged)) return record.upgrade?.phase === "pending"
        ? restore(request, upgrade) : setupFailure(`The staged replacement for ${request.target} could not be verified.`);
      const verifiedStage = await journalProgress(request, upgrade, incoming, "staged");
      if (!verifiedStage.ok) return verifiedStage;
      const begun = await begin(request, record, upgrade);
      return begun.ok ? await promote(request, begun.value, incoming, staged) : begun;
    } catch {
      return restore(request, upgrade);
    }
  });
};

const actOnPending = async (request: Request, record: Record, pending: PendingAction): Promise<Result<string>> => {
  const { upgrade } = pending;
  switch (pending.kind) {
    case "restore": return restore(request, upgrade, record);
    case "install": return install(request, record, upgrade, pending.incoming);
    case "finalize": {
      const intended = await journalProgress(request, upgrade, pending.incoming, "resource", true);
      return intended.ok ? finalize(request, { ...record, upgrade }, pending.incoming) : intended;
    }
  }
};

export const updateSkill = async (request: Request, record: Record, decision: Decision, restoreOnly = false): Promise<Result<string>> => {
  const inspected = request.journal === undefined ? request : { ...request, proof: request.journal };
  const pending = await inspectPendingSkill(inspected, record);
  if (!pending.ok) return pending;
  if (restoreOnly && pending.value?.kind !== "restore")
    return setupFailure(`Restoration at ${request.target} is no longer required. Recheck the accepted dependency sources.`);
  if (pending.value !== null) return actOnPending(inspected, record, pending.value);
  if (decision.kind === "incoming") return ok(request.target);
  if (record.upgrade?.phase === "complete" && decision.kind === "missing")
    return setupFailure(`The completed ${request.spec.targetName} skill is missing at ${request.target}. Preserve its backups and reconcile the removal.`);
  const incoming = await candidate(inspected);
  if (incoming === null || decision.kind === "insufficient")
    return setupFailure(`Cannot verify the pinned source or current skill at ${request.target}.`);
  const prior = decision.kind === "previous" ? ok({ from: decision.version, before: decision.digest } as const) : await recoverLegacyBackup(inspected);
  return prior.ok ? install(inspected, record, { ...prior.value, format: "exact", phase: "pending",
    target: relative(request.project, request.target), to: incoming.to, after: incoming.exact }, incoming) : prior;
};
