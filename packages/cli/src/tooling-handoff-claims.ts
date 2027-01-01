import { randomUUID } from "node:crypto";
import { lstat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fail, object, ok, parseJson, type Failure, type Result } from "@agent-plugins/project";
import { directory, readText, safePath, writeText } from "./tooling-files.js";
import { parseBootstrap, planFile, type AcceptedPlan } from "./tooling-input.js";
import { requiredSetupLabels, TASK_KINDS, type TaskKind } from "./tooling-recovery.js";
import { digest, MAX_RECORD_BYTES, projectBinding, readReceipt, receiptPath } from "./tooling-handoff-state.js";

const CLAIMS = ".upf-tools/handoff-claims";
const LEASE_MS = 30 * 60 * 1000;

export interface Manifest {
  readonly plan: AcceptedPlan;
  readonly tasks: readonly TaskKind[];
  readonly identity: string;
}
type Claim = { readonly status: "active"; readonly token: string; readonly expires: number }
  | { readonly status: "done"; readonly reason?: "no-evidence" | "handled" };
export type HandoffAction = { readonly kind: "list" } | { readonly kind: "claim"; readonly task: TaskKind }
  | { readonly kind: "finish"; readonly task: TaskKind; readonly token: string };
export type HandoffReply = { readonly status: "pending"; readonly tasks: readonly TaskKind[]; readonly requiredSetup: readonly string[] }
  | { readonly status: "claimed"; readonly token: string; readonly hosts: AcceptedPlan["hosts"] }
  | { readonly status: "ignored"; readonly code: string; readonly message: string; readonly recovery: string }
  | { readonly status: "ready" | "busy" | "done" | "not-claimed" | "not-ready"; readonly reason?: "no-evidence" | "handled" };
export type Ready = (task: TaskKind, plan: AcceptedPlan) => Promise<boolean>;

export const isTaskKind = (value: unknown): value is TaskKind => TASK_KINDS.some((task) => task === value);
export const invalid = (): Result<never> => fail("handoff-storage", "The installer could not verify or store the pending tasks.",
  "Preserve existing task files and rerun the accepted installation plan after checking its receipt and permissions.");

const readRecord = async (project: string, path: string): Promise<Result<string | null>> => {
  if (!await safePath(project, path)) return invalid();
  return lstat(path).then((entry) => entry.isFile() && entry.size <= MAX_RECORD_BYTES ? readText(path) : invalid())
    .catch((error: unknown) => object(error) && error.code === "ENOENT" ? ok(null) : invalid());
};
export const decodeManifest = (text: string): Manifest | null => {
  const data = parseJson(text);
  if (!data.ok || !object(data.value) || data.value.version !== 1 || !Array.isArray(data.value.tasks)) return null;
  const tasks: readonly unknown[] = data.value.tasks;
  if (!tasks.every(isTaskKind) || new Set(tasks).size !== tasks.length) return null;
  const plan = parseBootstrap(data.value.plan);
  return plan.ok ? { tasks, plan: plan.value, identity: digest(JSON.stringify(planFile(plan.value))) } : null;
};
const claimPath = (project: string, manifest: Manifest, task: TaskKind): string => join(project, CLAIMS, `${task === "reconciliation-offer" ? "first-run" : manifest.identity}-${task}.json`);
const readClaim = (text: string | null): Claim | null => {
  const parsed = parseJson(text ?? "");
  if (!parsed.ok || !object(parsed.value)) return null;
  switch (parsed.value.status) {
    case "done": return { status: "done", ...(parsed.value.reason === "no-evidence" || parsed.value.reason === "handled" ? { reason: parsed.value.reason } : {}) };
    case "active": return typeof parsed.value.token === "string" && typeof parsed.value.expires === "number"
      ? { status: "active", token: parsed.value.token, expires: parsed.value.expires } : null;
    default: return null;
  }
};
type ClaimStore = { readonly project: string; readonly receipt: string; readonly identity: string };
type StoredClaim = { readonly privateText: string | null; readonly claim: Claim | null; readonly legacy: boolean };

export const claimStore = async (project: string, state: string): Promise<Result<ClaimStore>> => {
  const receipt = await receiptPath(project, state);
  return receipt.ok ? ok({ project, receipt: receipt.value, identity: (await projectBinding(project)).identity }) : receipt;
};
const privateClaimPath = (store: ClaimStore, manifest: Manifest, task: TaskKind): string =>
  `${store.receipt}-${digest(JSON.stringify([store.identity, task === "reconciliation-offer" ? "first-run" : manifest.identity]))}-${task}.json`;
const checkedClaim = async (store: ClaimStore, manifest: Manifest, task: TaskKind): Promise<Result<StoredClaim>> => {
  const saved = await readReceipt(privateClaimPath(store, manifest, task));
  if (!saved.ok) return saved;
  if (saved.value !== null) {
    const claim = readClaim(saved.value);
    return claim === null ? invalid() : ok({ privateText: saved.value, claim, legacy: false });
  }
  const legacy = await readRecord(store.project, claimPath(store.project, manifest, task));
  if (!legacy.ok) return legacy;
  const claim = readClaim(legacy.value);
  return legacy.value !== null && claim === null ? invalid() : ok({ privateText: null, claim, legacy: claim !== null });
};
type ClaimAction = Exclude<HandoffAction, { kind: "list" }>;
const HANDOFF_COMMAND = "node .upf-tools/bin/agent-plugin project handoffs --project .";
const claimWriteFailure = (store: ClaimStore, action: ClaimAction, error: Failure): Result<never> => {
  const retry = action.kind === "claim" ? `${HANDOFF_COMMAND} --claim ${action.task}`
    : `${HANDOFF_COMMAND} --task ${action.task} --finish <original-claim-token>`;
  const fromProject = `From the same project root (${store.project}), retry \`${retry}\`${action.kind === "finish" ? " with the original token" : ""}.`;
  const verify = `Check \`${HANDOFF_COMMAND}\`; only the original task's ready or done result verifies completion. If a finish reply was lost and retry returns not-claimed, verify with \`${HANDOFF_COMMAND} --claim ${action.task}\`. If busy, let the existing claim finish or expire. Do not repeat the task while its outcome is uncertain.`;
  const message = `${error.message} The private handoff state is at ${dirname(store.receipt)}, outside the project.`;
  switch (error.code) {
    case "write-denied": return fail(error.code, message,
      `${fromProject} Use the host's supported permission/approval mechanism for that exact command, or give it to the user to run in their terminal if unavailable. Preserve the original state; do not change permissions or HOME/XDG_STATE_HOME to bypass the sandbox. ${verify}`);
    case "tooling-storage": return fail(error.code, message,
      `The write outcome is not verified. Read \`${HANDOFF_COMMAND}\` first and check the original task. ${fromProject} Preserve existing claims and use the original token for finish. If the retry is denied, follow its specific host recovery. ${verify}`);
    default: return { ok: false, error };
  }
};
const updateClaim = async (store: ClaimStore, manifest: Manifest, action: ClaimAction, content: Claim, previous: string | null,
  result: HandoffReply): Promise<Result<HandoffReply>> => {
  const base = dirname(store.receipt);
  const root = await directory(base, join(base, ".upf-tools"));
  if (!root.ok) return claimWriteFailure(store, action, root.error);
  const path = privateClaimPath(store, manifest, action.task);
  const bytes = JSON.stringify(content);
  const saved = await writeText(base, path, bytes, previous, manifest.plan.python);
  if (saved.ok) return ok(result);
  if (saved.error.code === "write-busy" || saved.error.code === "modified-file") return ok({ status: "busy" });
  // The atomic writer may have published the claim before losing its response.
  // Recover only exact private bytes, including the original token for a new claim.
  const boundary = ["tooling-storage", "write-denied"].includes(saved.error.code) ? await receiptPath(store.project, base) : saved;
  const observed = boundary.ok && boundary.value === store.receipt ? await readReceipt(path) : saved;
  return observed.ok && observed.value === bytes ? ok(result) : claimWriteFailure(store, action, saved.error);
};
const uncertain = (task: TaskKind): Result<never> => fail("handoff-task-uncertain",
  `A previous claim or legacy task record for ${task} exists, and the capability could not be verified.`,
  "Preserve the task evidence. Verify the capability at its owner, then rerun the handoff check or finish with the original claim token.");
const active = (claim: Claim | null, now: number): claim is Extract<Claim, { status: "active" }> =>
  claim?.status === "active" && claim.expires > now;
export const perform = async (store: ClaimStore, manifest: Manifest, action: ClaimAction,
  ready: Ready, now: number): Promise<Result<HandoffReply>> => {
  if (!manifest.tasks.includes(action.task)) return ok({ status: "not-claimed" });
  const previous = await checkedClaim(store, manifest, action.task);
  if (!previous.ok) return previous;
  const { claim, privateText, legacy } = previous.value;
  if (action.kind === "finish") {
    if (claim?.status !== "active" || claim.token !== action.token) return ok({ status: "not-claimed" });
    return action.task === "reconciliation-offer" && !legacy || await ready(action.task, manifest.plan)
      ? updateClaim(store, manifest, action, { status: "done", ...(action.task === "reconciliation-offer" ? { reason: "handled" as const } : {}) }, privateText,
        { status: "done", ...(action.task === "reconciliation-offer" ? { reason: "handled" as const } : {}) })
      : ok({ status: "not-ready" });
  }
  if (claim?.status === "done" && !legacy) return ok({ status: "ready", ...(claim.reason === undefined ? {} : { reason: claim.reason }) });
  if (active(claim, now)) return ok({ status: "busy" });
  if (action.task === "reconciliation-offer" && manifest.tasks.includes("review-setup")) {
    const review = await checkedClaim(store, manifest, "review-setup");
    if (!review.ok) return review;
    if (review.value.claim?.status !== "done" || review.value.legacy) return ok({ status: "not-ready" });
  }
  if (action.task === "reconciliation-offer" && !await ready("knowledge-discovery", manifest.plan)) return ok({ status: "not-ready" });
  if (await ready(action.task, manifest.plan)) {
    const reason = action.task === "reconciliation-offer" ? "no-evidence" as const : undefined;
    return updateClaim(store, manifest, action, { status: "done", ...(reason === undefined ? {} : { reason }) }, privateText,
      { status: "ready", ...(reason === undefined ? {} : { reason }) });
  }
  if (claim !== null) return uncertain(action.task);
  const token = randomUUID();
  return updateClaim(store, manifest, action, { status: "active", token, expires: now + LEASE_MS },
    privateText, { status: "claimed", token, hosts: manifest.plan.hosts });
};
export const outstandingTasks = async (store: ClaimStore, manifest: Manifest): Promise<Result<readonly TaskKind[]>> => {
  const entries = await Promise.all(manifest.tasks.map(async (task) => ({ task, claim: await checkedClaim(store, manifest, task) })));
  const failure = entries.find(({ claim }) => !claim.ok)?.claim;
  if (failure !== undefined && !failure.ok) return failure;
  return ok(entries.flatMap(({ task, claim }) =>
    claim.ok && (claim.value.claim?.status !== "done" || claim.value.legacy) ? [task] : []));
};
export const pending = async (store: ClaimStore, manifest: Manifest): Promise<Result<HandoffReply>> => {
  const tasks = await outstandingTasks(store, manifest);
  return tasks.ok ? ok({ status: "pending", tasks: tasks.value, requiredSetup: requiredSetupLabels(tasks.value) }) : tasks;
};

/** A legacy marker can block replay but cannot establish completion. */
export const hasTaskEvidence = async (project: string, state: string, plan: AcceptedPlan, task: TaskKind): Promise<boolean> => {
  const binding = await claimStore(project, state);
  const manifest = { plan, identity: digest(JSON.stringify(planFile(plan))), tasks: [task] };
  if (!binding.ok) {
    const local = await readRecord(project, claimPath(project, manifest, task));
    return binding.error.code !== "handoff-evidence-missing" || !local.ok || local.value !== null;
  }
  const saved = await checkedClaim(binding.value, manifest, task);
  return !saved.ok || saved.value.claim !== null;
};
