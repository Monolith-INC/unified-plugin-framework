import { supportsNativeTracker } from "./story-readiness.js";
import { lstat, readFile, readdir, realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { bootstrapTooling, fail, flatMap, nodeProjectIO, object, ok, operate, parseJson, parseRequest, parseSettings, resumeTooling, TOOLING_STEPS, type Request, type Result, type ToolingIO, type ToolingReport } from "@agent-plugins/project";
import type { CliIo } from "./index.js";
import { forHost, parseBootstrap, type AcceptedPlan } from "./tooling-input.js";
import { nodeToolingIO } from "./tooling-node.js";
import { finishKnowledge } from "./tooling-acquisition.js";
import { sweepSetupWrites } from "./tooling-files.js";
import { exitCodeOf, recoveryFor } from "./tooling-recovery.js";
import { bootstrapHosts, HOST_STEPS, pendingTasks, summarizeSteps, type HostRun, type HostSetup } from "./tooling-bootstrap.js";
import type { HostName } from "./host-names.js";
import { writeInstallLog } from "./install-log.js";
import { handoffStateRoot, manageHandoffs, reconciliationEvidenceAvailable, recordHandoffs, recoverHandoffs } from "./tooling-handoffs.js";
import { hasTaskEvidence } from "./tooling-handoff-claims.js";
import type { HandoffPair } from "./tooling-handoff-state.js";
import { inspectLegacyHandoff, verifyPublishedHandoff } from "./tooling-handoff-transaction.js";
import { pluginChecks } from "./tooling-plugin-evidence.js";
import { prepareHostCli, type HostCli } from "./tooling-host-cli.js";
import { setupProgress } from "./tooling-progress.js";
import { openUpgradeJournal, readSkillUpgradeProof, releaseIdentity, upgradeStateRoot, type SkillUpgradeProof, type UpgradeJournal } from "./tooling-upgrade-journal.js";
import { acquireProjectLock, releaseProjectLock, verifyProjectLockChild } from "./tooling-installation-lock.js";
import { distributionFiles } from "./distribution.js";
import { knowledgeApprovalMatchesIntent, knowledgeContextFor, knowledgeMigrationIntents, knowledgeMigrationPort } from "./tooling-knowledge-migration.js";

const USAGE = "agent-plugin project bootstrap --input <accepted-plan.json> [--apply] [--resume <request.json>] [--project <directory>] [--log <path>]";
const pairs = (args: readonly string[]): readonly string[] => args.filter((entry) => entry !== "--apply");
const option = (args: readonly string[], key: string): string | undefined => args.includes(key) ? args[args.indexOf(key) + 1] : undefined;
const valid = (args: readonly string[]): boolean => args.filter((entry) => entry === "--apply").length <= 1
  && pairs(args).length % 2 === 0 && pairs(args).every((entry, index) => index % 2 === 0
    ? ["--input", "--resume", "--project", "--log"].includes(entry) : entry.length > 0 && !entry.startsWith("--"))
  && new Set(pairs(args).filter((_, index) => index % 2 === 0)).size === pairs(args).length / 2 && option(args, "--input") !== undefined;
const inputFile = (project: string, path: string): Promise<Result<unknown>> => readFile(resolve(project, path), "utf8").then(parseJson)
  .catch(() => fail("unreadable-input", "Bootstrap input could not be read.", "Preserve the accepted setup plan and original request; correct the input path and retry."));
const output = (io: CliIo, result: Result<unknown>, code = result.ok ? 0 : 1): number => {
  io.out(JSON.stringify(result, null, 2)); // fp-allow: no-void-return -- CLI output boundary
  return code;
};

/** Read-only planning is the default. --apply materializes only the user's accepted setup input. */
export const runTooling = (args: readonly string[], io: CliIo, release?: string, lockId?: string): Promise<number> => valid(args)
  ? runInput(args, io, release, lockId) : Promise.resolve(output(io, fail("usage", USAGE, "Provide one input plan; use --apply only after the user accepts its settings and installations.")));
const runInput = async (args: readonly string[], io: CliIo, release?: string, lockId?: string): Promise<number> => {
  const project = resolve(io.cwd(), option(args, "--project") ?? ".");
  const input = await inputFile(project, option(args, "--input") ?? "");
  const parsed = flatMap(input, parseBootstrap);
  const resumePath = option(args, "--resume");
  const request = resumePath === undefined ? ok(null) : await inputFile(project, resumePath).then((value) => flatMap(value, parseRequest));
  return !parsed.ok ? output(io, parsed) : !request.ok ? output(io, request)
    : runAccepted(project, parsed.value, args.includes("--apply"), request.value, io, option(args, "--log"), release, lockId);
};
const unavailableRelease = (): Result<never> => fail("distribution-incomplete", "The running CLI's release identity could not be verified.",
  "Rerun the installer for the accepted release. Preserve the project and existing installer evidence.");
const sourceRelease = async (): Promise<Result<string>> => {
  const workspace = await lstat(new URL("../../../pnpm-workspace.yaml", import.meta.url));
  return workspace.isFile()
    ? ok(releaseIdentity(`upf-source/1:${JSON.stringify(distributionFiles(fileURLToPath(new URL("./", import.meta.url))))}`))
    : unavailableRelease();
};
const runningRelease = async (): Promise<Result<string>> => {
  const missing = (error: unknown) => object(error) && error.code === "ENOENT" ? null : Promise.reject(error);
  try {
    const manifest = new URL("../../../distribution.json", import.meta.url);
    const file = await lstat(manifest).catch(missing);
    if (file === null) return await sourceRelease();
    if (!file.isFile()) return unavailableRelease();
    const raw = await readFile(manifest, "utf8");
    const data = parseJson(raw);
    return data.ok && object(data.value) && data.value.format === "upf-distribution/1" && typeof data.value.version === "string"
      ? ok(releaseIdentity(raw)) : unavailableRelease();
  } catch {
    return unavailableRelease();
  }
};
const runAccepted = async (directory: string, plan: AcceptedPlan, apply: boolean, request: Request | null, io: CliIo,
  log: string | undefined, release: string | undefined, lockId: string | undefined): Promise<number> => {
  const runtime = release === undefined ? await runningRelease() : ok(release);
  if (!runtime.ok) return output(io, runtime);
  if (!apply) {
    const proof = await readSkillUpgradeProof(directory, upgradeStateRoot(), plan, runtime.value);
    return proof.ok ? execute(directory, plan, false, request, io, log, { proof: proof.value }) : output(io, proof);
  }
  const unavailable = (detail: string) => output(io, fail("project-busy", detail,
    "Wait for the project installer to finish. Preserve the setup files and rerun the accepted plan."));
  const project = await realpath(directory).catch(() => null);
  if (project === null) return unavailable(`Cannot resolve the setup project at ${directory}.`);
  const applyPlan = () => executeAccepted(project, plan, request, io, log, runtime.value, release === undefined);
  if (lockId !== undefined) return await verifyProjectLockChild(project, lockId)
    ? applyPlan() : unavailable(`Could not verify launcher ownership of the installer lock for ${project}.`);
  // A release worker without an owning launcher must check intent before creating project files.
  const owners = release === undefined ? ok([]) : await knowledgeMigrationIntents(project,upgradeStateRoot(),plan,release);
  if (!owners.ok) return output(io,owners);
  const intent = release === undefined ? ok(null) : await openUpgradeJournal(project, upgradeStateRoot(), plan, release, false, owners.value);
  if (!intent.ok) return output(io, intent);
  const acquired = await acquireProjectLock(project).then(ok, (error: unknown) => fail("project-busy",
    error instanceof Error ? error.message : `Could not acquire the installer lock for ${project}.`, "Wait for the installer and retry."));
  if (!acquired.ok) return unavailable(acquired.error.message);
  try {
    return await applyPlan();
  } finally {
    await releaseProjectLock(acquired.value);
  }
};
const executeAccepted = async (project: string, plan: AcceptedPlan, request: Request | null, io: CliIo,
  logPath: string | undefined, release: string, direct: boolean): Promise<number> => {
  const owners = await knowledgeMigrationIntents(project,upgradeStateRoot(),plan,release);
  if (!owners.ok) return output(io,owners);
  const journal = await openUpgradeJournal(project, upgradeStateRoot(), plan, release, direct, owners.value, direct ? "direct" : undefined);
  if (!journal.ok) return output(io, journal);
  if (journal.value.phase === "complete" && request !== null) {
    const { onFailure } = recoveryFor("launcher", "bootstrap-request-unverified");
    return output(io, fail("bootstrap-request-unverified",
      "Setup already completed. Bootstrap cannot verify whether this request ran.", onFailure.instruction), exitCodeOf(onFailure.class));
  }
  const recovered = await recoverHandoffs(project, handoffStateRoot(), plan, journal.value);
  if (!recovered.ok) return output(io, recovered);
  const legacy = await inspectLegacyHandoff(project, handoffStateRoot(), plan);
  if (!legacy.ok) return output(io, legacy);
  const intent = await journal.value.handoff();
  return intent.ok ? execute(project, plan, true, request, io, logPath, {
    journal: journal.value, direct, legacy: legacy.value ?? undefined, recoveringLegacy: legacy.value !== null || intent.value?.disputed !== undefined,
  }) : output(io, intent);
};
const projectProbeNeeded = (apply: boolean, plan: AcceptedPlan): boolean =>
  apply && plan.consent.headlessDiscovery && plan.steps.includes("knowledge-content");

type BootstrapEvidence = { readonly proof: SkillUpgradeProof } | {
  readonly journal: UpgradeJournal;
  readonly direct: boolean;
  readonly legacy: HandoffPair | undefined;
  readonly recoveringLegacy: boolean;
};
const execute = async (project: string, plan: AcceptedPlan, apply: boolean, request: Request | null, io: CliIo,
  logPath: string | undefined, evidence: BootstrapEvidence): Promise<number> => {
  const journal = "journal" in evidence ? evidence.journal : undefined;
  const legacy = "legacy" in evidence ? evidence.legacy : undefined;
  const configure = "journal" in evidence && (evidence.direct || evidence.journal.phase !== "complete");
  const probe = projectProbeNeeded(configure && journal?.phase !== "complete", plan) && !("recoveringLegacy" in evidence && evidence.recoveringLegacy)
    && !await hasTaskEvidence(project, handoffStateRoot(), plan, "knowledge-discovery");
  const progress = apply ? setupProgress(io.err, probe, undefined, io.installerProgress) : undefined;
  const track = progress?.track ?? ((_label, task) => task());
  const setup = await track({group:"setup",key:"prepare",label:"Prepare project"}, async () => {
    const swept = configure ? await sweepSetupWrites(project, plan.python) : ok(project);
    // Host CLIs are probed only when optional headless knowledge discovery is enabled.
    const hostClis = new Map<HostName, HostCli>(swept.ok && probe
      ? await Promise.all(plan.hosts.map(async (host) => [host, await prepareHostCli(project, host, plan.python, false)] as const))
      : []);
    return { swept, hostClis };
  }, ({ swept }) => swept.ok ? "ready" : "not ready; see setup summary");
  const { swept, hostClis } = setup;
  const claudeState = io.claudeState();
  const ioFor = (host: HostName, patience?: number) => {
    const hostCli = hostClis.get(host);
    return nodeToolingIO(project, forHost(plan, host), { claudeState, ...(hostCli === undefined ? {} : { hostCli }), ...(patience === undefined ? {} : { patience }) },
      journal, "proof" in evidence ? evidence.proof : undefined);
  };
  const result = swept.ok ? await bootstrapHosts(ioFor, configure, plan, progress?.observer)() : swept;
  const finalize = {group:"setup",key:"finalize",label:"Finalize setup and write report"};
  if (!result.ok) return track(finalize, () => reportSweepFailure(project, apply, logPath, io, result), finalStatus);
  const collectKnowledge = () => acquire(result.value, project,
    probe ? plan : { ...plan, consent: { ...plan.consent, headlessDiscovery: false } }, ioFor, hostClis);
  const acquired = probe ? await track({group:"project",key:"discover",label:"Discover project knowledge"}, collectKnowledge, knowledgeStatus)
    : configure ? await collectKnowledge() : result.value;
  return track(finalize, () => respond(project, plan, apply, request, io, acquired, hostClis, logPath, journal, legacy), finalStatus);
};
const knowledgeStatus = ({ project }: HostSetup): string => project.steps.some(({ step, status }) =>
  step === "knowledge-content" && status === "action-required") ? "action needed; see setup summary" : "ready";
const finalStatus = (exit: number): string => exit === 0 ? "finished"
  : exit === 2 ? "finished with follow-up; see setup summary" : "stopped; see setup summary";

const reportSweepFailure = (project: string, apply: boolean, logPath: string | undefined, io: CliIo,
  result: Extract<Result<unknown>, { ok: false }>): Promise<number> =>
  (apply || logPath !== undefined ? writeInstallLog(project, [{ type: "bootstrap-failure", failure: result.error }], logPath) : Promise.resolve(null))
    .then((log) => {
      io.out(JSON.stringify({ ...result, log }, null, 2)); // fp-allow: no-void-return -- CLI output boundary
      return 1;
    });

const refreshServer = async (run: HostRun, ioFor: (host: HostName) => ToolingIO): Promise<HostRun> => {
  const verify = run.tooling.steps.some((step) => step.step === "knowledge-server" && step.status === "action-required");
  const refreshed = verify ? await bootstrapTooling(ioFor(run.host), false, ["knowledge-server"])() : undefined;
  return refreshed?.ok ? { ...run, tooling: summarizeSteps(run.tooling.steps.map((step) =>
    step.step === "knowledge-server" ? refreshed.value.steps[0] ?? step : step)) } : run;
};

const acquire = async (setup: HostSetup, project: string, plan: AcceptedPlan, ioFor: (host: HostName) => ToolingIO,
  hostClis: ReadonlyMap<HostName, HostCli>): Promise<HostSetup> => {
  const candidates = setup.hosts.filter(({ tooling }) => tooling.steps.some((step) =>
    step.step === "host-discovery" && step.status === "ready")).map(({ host }) => host);
  const privatePrograms = new Map([...hostClis].flatMap(([host, cli]) => cli.kind === "available" && cli.source === "private"
    ? [[host, cli.program] as const] : []));
  const shared = await finishKnowledge(setup.project, project, plan, ioFor(plan.hosts[0]), candidates, privatePrograms);
  const acquired = shared !== setup.project && shared.steps.some((step) => step.step === "knowledge-content" && step.status === "ready");
  return { ...setup, project: shared, hosts: acquired ? await Promise.all(setup.hosts.map((run) => refreshServer(run, ioFor))) : setup.hosts };
};

const reportExit = (report: ToolingReport, apply: boolean): number => {
  const codes = report.steps.flatMap((step) => step.status === "ready" ? [] : [exitCodeOf(recoveryFor(step.step, step.failure.code).onFailure.class)]);
  return !apply ? 0 : codes.includes(1) ? 1 : codes.includes(2) ? 2 : 0;
};
const classified = (report: ToolingReport) => ({ ...report, steps: report.steps.map((step) => step.status === "ready" ? step
  : { ...step, failure: { ...step.failure, class: recoveryFor(step.step, step.failure.code).onFailure.class } }) });
const backupPaths = (project: string): Promise<readonly string[]> => readdir(join(project, ".upf-tools", "bin"), { withFileTypes: true })
  .then((entries) => [...entries.filter((entry) => entry.isFile() && entry.name.startsWith("agent-plugin.upf-backup-"))
    .map((entry) => join(project, ".upf-tools", "bin", entry.name))].sort())
  .catch(() => []);
const fullHost = (run: HostRun) => HOST_STEPS.every((step) => run.tooling.steps.some((entry) => entry.step === step));
/** Read-only or incomplete setup must not retire a record from an earlier full run. */
export const shouldPublishHandoffs = (apply: boolean, hasTasks: boolean, complete: boolean,
  status: ToolingReport["status"]): boolean => apply && (hasTasks || (complete && status === "ready"));

const respond = async (project: string, plan: AcceptedPlan, apply: boolean, request: Request | null, io: CliIo,
  setup: HostSetup, hostClis: ReadonlyMap<HostName, HostCli>, logPath?: string, journal?: UpgradeJournal, legacy?: HandoffPair): Promise<number> => {
  const report = summarizeSteps([...setup.project.steps, ...setup.hosts.flatMap(({ tooling }) => tooling.steps)]);
  const backups = await backupPaths(project);
  const settings = flatMap(await nodeProjectIO(project).readSettings(), parseSettings);
  const nativeTracker = settings.ok && supportsNativeTracker(settings.value.tracker.adapter);
  const complete = TOOLING_STEPS.every((step) => plan.steps.includes(step));
  const reportedHandoffs = apply ? pendingTasks(report) : [];
  const tasks = apply && complete && plan.workflows.includes("continuity") && plan.workflows.includes("knowledge")
    ? [...reportedHandoffs, "reconciliation-offer" as const] : reportedHandoffs;
  const replay = journal?.phase === "complete";
  const publishTasks = !replay && (legacy !== undefined || shouldPublishHandoffs(apply, tasks.length > 0, complete, report.status));
  const handoff = publishTasks && journal !== undefined ? await recordHandoffs(project, handoffStateRoot(), plan, tasks, journal, legacy)
    : replay && complete ? await checkExistingHandoffs(project) : ok(null);
  const pending = handoff.ok && handoff.value !== null
    ? await manageHandoffs(project, handoffStateRoot(), { kind: "list" }, async () => false) : null;
  const handoffs = pending?.ok === true && pending.value.status === "pending"
    ? pending.value.tasks.filter((task) => task !== "reconciliation-offer") : reportedHandoffs;
  const optionalHandoff = pending?.ok === true && pending.value.status === "pending"
    && pending.value.tasks.includes("reconciliation-offer")
    && setup.project.steps.some((step) => step.step === "knowledge-content" && step.status === "ready")
    && setup.hosts.every(({ tooling }) => tooling.steps.some((step) => step.step === "knowledge-server" && step.status === "ready"))
    && await reconciliationEvidenceAvailable(project, plan.python);
  const common = { mode: apply ? "apply" : "plan", host: plan.hosts[0], workflows: plan.workflows, tooling: classified(report), request,
    project: classified(setup.project), backups, hosts: setup.hosts.map((run) => ({ ...run, tooling: classified(run.tooling), status: run.tooling.status === "action-required" || fullHost(run) ? run.tooling.status : "not-verified" })),
    pluginChecks: pluginChecks(plan,setup,nativeTracker), handoffs, optionalHandoff, pendingTasks: handoff.ok ? handoff.value : null, events: setup.events,
    hostCliPaths: [...hostClis].flatMap(([host, cli]) => cli.kind === "available" && cli.source === "private" ? [{ host, path: cli.program }] : []),
    status: report.status === "action-required" || complete ? report.status : "not-verified",
    next: !handoff.ok ? handoff.error.recovery : handoffs.includes("knowledge-discovery") ? recoveryFor("knowledge-content", "knowledge-discovery-needed").onFailure.instruction
      : report.status === "action-required" ? "Complete the reported recoveries and rerun this accepted plan. Successful capabilities are reused."
        : complete ? "Installation and configuration checks passed. Verify host and remote capabilities in a live session before relying on them." : "The selected steps passed. Other setup capabilities were not verified." };
  const committed = journal !== undefined && !replay && handoff.ok && report.status === "ready"
    ? await journal.complete((intent) => verifyPublishedHandoff(project, handoffStateRoot(), intent), async intent=>{
      const approval=plan.knowledgeRetirements?.find(entry=>knowledgeApprovalMatchesIntent(intent,entry));
      if (intent.owner!=="knowledge" || approval===undefined) return fail("owner-migration-conflict","No matching approved native owner verification.","Preserve the owner migration record.");
      const state=await knowledgeMigrationPort(knowledgeContextFor(project,approval.host,plan.python),intent).verify();
      return state.ok && state.value==="verified" ? ok(state.value) : state.ok ? fail("owner-verification-failed","MAKS owner verification did not establish readiness.","Preserve and reconcile the registrations.") : state;
    }) : ok(null);
  const resumed = committed.ok && handoff.ok && apply && request !== null && report.status === "ready" && report.steps.length > 0
    ? await resumeTooling(report, operate(nodeProjectIO(project), request))() : null;
  const result = !committed.ok ? committed : !handoff.ok ? handoff
    : resumed === null ? ok(common) : resumed.ok ? ok({ ...common, ...resumed.value }) : resumed;
  const stored = apply || logPath !== undefined ? await writeInstallLog(project, [
    ...setup.events.map((event) => ({ type: "recovery", ...event })),
    ...[...hostClis].map(([host, cli]) => ({ type: "host-cli", host, ...cli })),
    { type: "bootstrap", mode: common.mode, status: common.status, project: common.project, hosts: common.hosts, pluginChecks: common.pluginChecks, handoffs: common.handoffs },
    ...(result.ok ? [] : [{ type: handoff.ok ? "resume-failure" : "handoff-failure", failure: result.error }]),
  ], logPath) : null;
  const response = result.ok ? ok({ ...result.value, ...(stored === null ? {} : { log: stored }) })
    : { ...result, ...(stored === null ? {} : { log: stored }) };
  const exit = result.ok ? reportExit(report, apply) : exitCodeOf(recoveryFor("launcher", result.error.code).onFailure.class);
  return output(io, response, exit);
};

const checkExistingHandoffs = async (project: string): Promise<Result<string | null>> => {
  const existing = await manageHandoffs(project, handoffStateRoot(), { kind: "list" }, async () => false);
  if (!existing.ok) return existing;
  if (existing.value.status === "ignored") return fail(existing.value.code, existing.value.message, existing.value.recovery);
  return ok(existing.value.status === "pending" && existing.value.tasks.length > 0
    ? join(project, ".upf-tools", "pending-tasks.json") : null);
};
