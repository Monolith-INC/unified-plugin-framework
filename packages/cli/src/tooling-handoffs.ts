import { collectReconciliationSources } from "./reconciliation-sources.js";
import { extractReconciliationEvidence } from "./reconciliation-evidence.js";
import { nodePreviewRuntime } from "./reconciliation-runtime.js";
import { continuityJournalReady } from "./tooling-continuity.js";
import { randomUUID } from "node:crypto";
import { lstat, realpath } from "node:fs/promises";
import { join } from "node:path";
import { fail, object, ok, parseJson, type Result, type ToolingStep } from "@agent-plugins/project";
import { bootstrapHosts } from "./tooling-bootstrap.js";
import { directory, readText, safePath, writeText } from "./tooling-files.js";
import { forHost, parseBootstrap, planFile, type AcceptedPlan } from "./tooling-input.js";
import { nodeToolingIO } from "./tooling-node.js";
import { prepareHostCli } from "./tooling-host-cli.js";
import { requiredSetupLabels, TASK_KINDS, type TaskKind } from "./tooling-recovery.js";
import { digest, handoffConflict, MAX_RECORD_BYTES, PENDING } from "./tooling-handoff-state.js";
import { verifiedHandoff } from "./tooling-handoff-pair.js";
export { handoffStateRoot, inside, privateEntry } from "./tooling-handoff-state.js";
export { recordHandoffs, recoverHandoffs } from "./tooling-handoff-transaction.js";
import type { HostEnvironment } from "./host-table.js";

const CLAIMS = ".upf-tools/handoff-claims";
const LEASE_MS = 30 * 60 * 1000;

interface Manifest {
  readonly plan: AcceptedPlan;
  readonly tasks: readonly TaskKind[];
  readonly identity: string;
}
type Claim = { readonly status: "active"; readonly token: string; readonly expires: number }
  | { readonly status: "done"; readonly reason?: "no-evidence" | "handled" };
export type HandoffAction = { readonly kind: "list" } | { readonly kind: "claim"; readonly task: TaskKind }
  | { readonly kind: "finish"; readonly task: TaskKind; readonly token: string };
type HandoffReply = { readonly status: "pending"; readonly tasks: readonly TaskKind[]; readonly requiredSetup: readonly string[] }
  | { readonly status: "claimed"; readonly token: string; readonly hosts: AcceptedPlan["hosts"] }
  | { readonly status: "ignored"; readonly code: string; readonly message: string; readonly recovery: string }
  | { readonly status: "ready" | "busy" | "done" | "not-claimed" | "not-ready"; readonly reason?: "no-evidence" | "handled" };
type Ready = (task: TaskKind, plan: AcceptedPlan) => Promise<boolean>;

export const isTaskKind = (value: unknown): value is TaskKind => TASK_KINDS.some((task) => task === value);
const invalid = (): Result<never> => fail("handoff-storage", "The installer could not verify or store the pending tasks.",
  "Preserve existing task files and rerun the accepted installation plan after checking its receipt and permissions.");

const readRecord = async (project: string, path: string): Promise<Result<string | null>> => {
  if (!await safePath(project, path)) return invalid();
  return lstat(path).then((entry) => entry.isFile() && entry.size <= MAX_RECORD_BYTES ? readText(path) : invalid())
    .catch((error: unknown) => object(error) && error.code === "ENOENT" ? ok(null) : invalid());
};
const decodeManifest = (text: string): Manifest | null => {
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
const checkedClaim = (project: string, manifest: Manifest, task: TaskKind): Promise<Result<string | null>> =>
  readRecord(project, claimPath(project, manifest, task));
const updateClaim = async (project: string, manifest: Manifest, task: TaskKind, content: Claim, previous: string | null,
  result: HandoffReply): Promise<Result<HandoffReply>> => {
  const root = await directory(project, join(project, CLAIMS));
  if (!root.ok) return root;
  const saved = await writeText(project, claimPath(project, manifest, task), JSON.stringify(content), previous, manifest.plan.python);
  return saved.ok ? ok(result) : saved.error.code === "write-busy" || saved.error.code === "modified-file" ? ok({ status: "busy" }) : saved;
};
const active = (claim: Claim | null, now: number): claim is Extract<Claim, { status: "active" }> =>
  claim?.status === "active" && claim.expires > now;
const perform = async (project: string, manifest: Manifest, action: Exclude<HandoffAction, { kind: "list" }>,
  ready: Ready, now: number): Promise<Result<HandoffReply>> => {
  if (!manifest.tasks.includes(action.task)) return ok({ status: "not-claimed" });
  const previous = await checkedClaim(project, manifest, action.task);
  if (!previous.ok) return previous;
  const claim = readClaim(previous.value);
  if (previous.value !== null && claim === null) return invalid();
  if (action.kind === "finish") {
    if (!active(claim, now) || claim.token !== action.token) return ok({ status: "not-claimed" });
    return action.task === "reconciliation-offer" || await ready(action.task, manifest.plan)
      ? updateClaim(project, manifest, action.task, { status: "done", ...(action.task === "reconciliation-offer" ? { reason: "handled" as const } : {}) }, previous.value,
        { status: "done", ...(action.task === "reconciliation-offer" ? { reason: "handled" as const } : {}) })
      : ok({ status: "not-ready" });
  }
  if (claim?.status === "done") return ok({ status: "ready", ...(claim.reason === undefined ? {} : { reason: claim.reason }) });
  if (active(claim, now)) return ok({ status: "busy" });
  if (action.task === "reconciliation-offer" && manifest.tasks.includes("review-setup")) {
    const review = await checkedClaim(project, manifest, "review-setup");
    if (!review.ok) return review;
    if (readClaim(review.value)?.status !== "done") return ok({ status: "not-ready" });
  }
  if (action.task === "reconciliation-offer" && !await ready("knowledge-discovery", manifest.plan)) return ok({ status: "not-ready" });
  if (await ready(action.task, manifest.plan)) {
    const reason = action.task === "reconciliation-offer" ? "no-evidence" as const : undefined;
    return updateClaim(project, manifest, action.task, { status: "done", ...(reason === undefined ? {} : { reason }) }, previous.value,
      { status: "ready", ...(reason === undefined ? {} : { reason }) });
  }
  const token = randomUUID();
  return updateClaim(project, manifest, action.task, { status: "active", token, expires: now + LEASE_MS },
    previous.value, { status: "claimed", token, hosts: manifest.plan.hosts });
};
const pending = async (project: string, manifest: Manifest): Promise<Result<HandoffReply>> => {
  const entries = await Promise.all(manifest.tasks.map(async (task) => ({ task, claim: await checkedClaim(project, manifest, task) })));
  if (entries.some(({ claim }) => !claim.ok)) return invalid();
  const tasks = entries.flatMap(({ task, claim }) => claim.ok && readClaim(claim.value)?.status !== "done" ? [task] : []);
  return ok({ status: "pending", tasks, requiredSetup: requiredSetupLabels(tasks) });
};

/** Verify the receipt before reading plan inputs or taking any task effect. */
export const manageHandoffs = async (directoryPath: string, state: string, action: HandoffAction, ready: Ready,
  now = Date.now()): Promise<Result<HandoffReply>> => {
  try {
    const project = await realpath(directoryPath);
    const verified = await verifiedHandoff(project, state);
    if (!verified.ok) return ok({ status: "ignored", ...verified.error });
    if (verified.value === null) return ok({ status: "pending", tasks: [], requiredSetup: [] });
    const manifest = decodeManifest(verified.value);
    if (manifest === null) {
      const conflict = handoffConflict(join(project, PENDING));
      return conflict.ok ? invalid() : ok({ status: "ignored", ...conflict.error });
    }
    return action.kind === "list" ? await pending(project, manifest) : await perform(project, manifest, action, ready, now);
  } catch {
    return invalid();
  }
};

/** Inspect only the accepted project's configured reconciliation sources. */
const reconciliationEvidence = async (project: string, python: string): Promise<"present" | "empty" | "unavailable"> => {
  const settings = await nodePreviewRuntime(project).settings(project);
  if (settings === null) return "unavailable";
  const sources = await collectReconciliationSources({ checkout: project, ...settings, python });
  return extractReconciliationEvidence(sources, project).evidence.length > 0 ? "present"
    : sources.notes.some((note) => note.reason !== "missing journal root") ? "unavailable" : "empty";
};
export const reconciliationEvidenceAvailable = async (project: string, python: string): Promise<boolean> =>
  await reconciliationEvidence(project, python) === "present";

const PROBES: Readonly<Record<TaskKind, readonly ToolingStep[]>> = {
  "knowledge-discovery": ["knowledge-runtime", "knowledge-content", "knowledge-server"],
  "review-setup": ["review"],
  "continuity-setup": ["settings"],
  "host-sign-in": ["host-discovery"],
  "reconciliation-offer": [],
};
export const handoffReady = (project: string, environment: HostEnvironment): Ready => async (task, plan) => {
  if (task === "continuity-setup") return continuityJournalReady(project, plan.python);
  if (task === "reconciliation-offer") return await reconciliationEvidence(project, plan.python) === "empty";
  const steps = PROBES[task];
  const programs = new Map(task === "review-setup" ? [] : await Promise.all(plan.hosts.map(async (host) =>
    [host, await prepareHostCli(project, host, plan.python, false)] as const)));
  const report = await bootstrapHosts((host) => {
    const hostCli = programs.get(host);
    return nodeToolingIO(project, forHost(plan, host), hostCli === undefined ? environment : { ...environment, hostCli });
  }, false, { ...plan, steps })();
  return report.ok && report.value.project.status === "ready" && report.value.hosts.every(({ tooling }) => tooling.status === "ready");
};
