import { collectReconciliationSources } from "./reconciliation-sources.js";
import { extractReconciliationEvidence } from "./reconciliation-evidence.js";
import { nodePreviewRuntime } from "./reconciliation-runtime.js";
import { continuityJournalReady } from "./tooling-continuity.js";
import { realpath } from "node:fs/promises";
import { join } from "node:path";
import { ok, type Result, type ToolingStep } from "@agent-plugins/project";
import { bootstrapHosts } from "./tooling-bootstrap.js";
import { forHost } from "./tooling-input.js";
import { nodeToolingIO } from "./tooling-node.js";
import { prepareHostCli } from "./tooling-host-cli.js";
import { type TaskKind } from "./tooling-recovery.js";
import { handoffConflict, PENDING } from "./tooling-handoff-state.js";
import { claimStore, decodeManifest, invalid, pending, perform, type HandoffAction, type HandoffReply, type Ready } from "./tooling-handoff-claims.js";
export { isTaskKind, type HandoffAction } from "./tooling-handoff-claims.js";
import { verifiedHandoff } from "./tooling-handoff-pair.js";
export { handoffStateRoot, inside, privateEntry } from "./tooling-handoff-state.js";
export { recordHandoffs, recoverHandoffs } from "./tooling-handoff-transaction.js";
import type { HostEnvironment } from "./host-table.js";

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
    const store = await claimStore(project, state);
    if (!store.ok) return ok({ status: "ignored", ...store.error });
    if (action.kind === "list") return await pending(store.value, manifest);
    const reply = await perform(store.value, manifest, action, ready, now);
    if (!reply.ok || reply.value.status !== "claimed") return reply;
    const current = await verifiedHandoff(project, state);
    return current.ok && current.value === verified.value ? reply : handoffConflict(join(project, PENDING));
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
