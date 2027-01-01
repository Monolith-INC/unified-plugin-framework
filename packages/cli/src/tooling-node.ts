import type { SkillUpgradeProof, UpgradeJournal } from "./tooling-upgrade-journal.js";
import { dirname, join, resolve } from "node:path";
import { parseRootArgs } from "./plugin-facts.js";
import { NODE_PLUGIN_FACTS_IO } from "./plugin-reader.js";
import { ensureReviewOwner, reviewKnowledgeHost, reviewQuotaReady, type ReviewOwnerContext } from "./tooling-owner-review.js";
import { REVIEW_VERSION, REVIEW_PLUGIN_SHA256 } from "./tooling-review-runtime-pin.js";
import { reviewRuntimeVerified, stageReviewRuntime } from "./tooling-review-runtime.js";
import { configure, fail, flatMap, nodeProjectFiles, nodeProjectIO, object, ok, parseSettings, probeProjectRead, setup, withProjectInstallerProbe, type Result, type ToolingIO, type ToolingObservation, type ToolingStep } from "@agent-plugins/project";
import type { HostEnvironment } from "./host-table.js";
import { requireHost, type BootstrapInput } from "./tooling-input.js";
import { command, scaled } from "./tooling-process.js";
import { readText, setupFailure } from "./tooling-files.js";
import { DISCOVERY_MARKER } from "./tooling-recovery.js";
import { migrateWorkflowsOwner, workflowsIntentForHost } from "./tooling-workflows-migration.js";
import { nativeOwnerApplicable, ownerNativeCodex, requestsNativeWorkflows } from "./tooling-native-codex.js";
import { configureHostDesktop } from "./tooling-azure-desktop.js";
import { installedOrientation, needsOrientation, wireOrientation } from "./tooling-orientation.js";
import { configureBacklogArtifacts, inspectBacklogArtifacts } from "./tooling-backlog.js";
import { configureNativeAgile } from "./tooling-agile-runtime.js";
import { needsAutomaticContinuity } from "./tooling-continuity.js";
import { continuityContext, ensureContinuityOwner, verifyContinuityDriver } from "./tooling-owner-continuity.js";
import { continuityIntentForHost, migrateContinuityOwner } from "./tooling-continuity-migration.js";
import { ensureKnowledgeOwner, verifyKnowledgeInstaller } from "./tooling-owner-knowledge.js";
import { knowledgeContextFor, knowledgeIntentForHost, migrateKnowledgeOwner } from "./tooling-knowledge-migration.js";
import { bmadOutputBinding, bmadRuntimeReady, discoverHost, driftedSkills, FRAMEWORK_PLUGINS, frameworkSkillsMatch, hostRegistered, installHostPlugins, pendingSources, pluginBindings, pluginNames, pluginTarget, recoverBlockedDependencySkills, registerHost, resolvedInput, stageDependencies, stagedBindings, toolsRoot, type DriftedSkill } from "./tooling-host.js";
import { maksPath, configureKnowledge, configureReview, hasStagedMaks, installKnowledge, installSkills, installedCli, installedMaks, installedSkills, reviewBindingsValid, wireCli, wireMaks } from "./tooling-runtime.js";

const ready = (evidence: string): Result<ToolingObservation> => ok({ status: "ready", evidence });
const missing = (recovery: string): Result<ToolingObservation> => ok({ status: "missing", recovery });
const checked = (result: Result<unknown>, evidence: string, recovery: string): Result<ToolingObservation> => result.ok ? ready(evidence) : missing(recovery);
const inputNeeded = (code: string, message: string, recovery: string): Promise<Result<string>> => Promise.resolve(fail(code, message, recovery));

/** A per-host step runs only on one host's view of the plan; a whole plan is refused before any effect. */
const guarded = <A>(input: BootstrapInput, run: () => Promise<Result<A>>): Promise<Result<A>> =>
  ((host: Result<true>) => host.ok ? run() : Promise.resolve(host))(requireHost(input));

/**
 * Node edge interpreter; setup has one shared lifecycle and no provider-specific workflow logic. Each step sees the
 * accepted input and, once resolved, the same input with fetched dependency roots added.
 */
export const nodeToolingIO = (project: string, input: BootstrapInput, environment: HostEnvironment, journal?: UpgradeJournal,
  readSkillProof?: SkillUpgradeProof): ToolingIO => ({
  prepare: (step) => async () => step !== 'tracker' || input.host !== 'codex'
    || !input.workflows.includes('discovery') || !input.consent.codexQuestions ? ok('No tracker preparation needed.')
    : configureHostDesktop(project,input.python,true).then((result)=>result.ok ? ok('Tracker desktop routing prepared.') : result),
  inspect: (step) => () => Promise.resolve().then(() => guarded(input, () =>
    inspect(project, input, resolvedInput(project, input), environment, step, journal ?? readSkillProof))).catch(() => setupFailure("A tooling capability could not be inspected; configuration is preserved.")),
  configure: (step) => () => Promise.resolve().then(() => guarded(input, () => configureStep(project, input, resolvedInput(project, input), environment, step, journal))).catch(() => setupFailure("A tooling setup step failed; successful configuration is preserved.")),
});
const inspect = async (project: string, input: BootstrapInput, resolved: BootstrapInput, environment: HostEnvironment, step: ToolingStep,
  proof?: SkillUpgradeProof): Promise<Result<ToolingObservation>> => {
  switch (step) {
    case "settings": return inspectSettings(project, input);
    case "cli": return installedCli(project).then((current) => current ? command(process.execPath, [join(toolsRoot(project), "bin/agent-plugin"), "--help"], project, scaled(120_000, environment.patience)) : Promise.resolve(setupFailure("The CLI launcher does not point at this release.")))
      .then((result) => checked(result, "Project CLI runs the shared command entry point.", "Expose the existing framework CLI from the supported installation."));
    case "skills": return inspectSkills(project, input);
    case "dependencies": return inspectDependencies(project, input, resolved, environment, proof);
    case "knowledge-runtime": return command(input.python, ["-c", "import sys; raise SystemExit(0 if sys.version_info >= (3, 12) else 1)"], project, scaled(30_000, environment.patience))
      .then((result) => checked(result, "User-provided Python 3.12+ is available for the standalone knowledge store.", "Install Python 3.12 or newer, or pass --python <executable>, then rerun setup."));
    case "knowledge-settings": return knowledgeSettings(project, input);
    case "knowledge-content": return inspectKnowledgeContent(project, input);
    case "knowledge-server": return inspectServer(project, input, environment, proof);
    case "review": return inspectReview(project, input);
    case "host-discovery": return inspectDiscovery(project, resolved, environment, proof);
    case "tracker": {
      const probe = () => probeProjectRead(project,input.trackerRef)().then(result => result.ok ? ready(result.value) : result);
      return input.host === "codex" ? withProjectInstallerProbe(project, probe) : probe();
    }
  }
};
const inspectSettings = async (project: string, input: BootstrapInput): Promise<Result<ToolingObservation>> => {
  const raw = await nodeProjectIO(project).readSettings();
  const current = raw.ok ? parseSettings(raw.value) : raw;
  const accepted = raw.ok ? configure(raw.value, input.answers ?? {}) : raw;
  return current.ok && accepted.ok && JSON.stringify(current.value) === JSON.stringify(accepted.value)
    ? ready("Saved settings match the accepted project choices.")
    : missing("Collect missing choices or apply the accepted changes to project settings; unrelated keys are preserved.");
};
const configureStep = (project: string, input: BootstrapInput, resolved: BootstrapInput, environment: HostEnvironment, step: ToolingStep, journal?: UpgradeJournal): Promise<Result<string>> => {
  switch (step) {
    case "settings": return input.answers === undefined ? inputNeeded("answers-required", "Project choices are incomplete.", "Collect missing choices and include accepted answers; do not infer a tracker.")
      : setup(nodeProjectIO(project), input.answers)().then((result) => result.ok ? ok("Settings saved.") : result);
    case "cli": return wireCli(project, undefined, input.python);
    case "skills": return installSkills(project, input.host).then((installed) => installed.ok ? installHostPlugins(project, input, environment, FRAMEWORK_PLUGINS, journal) : installed);
    case "dependencies": return installDependencies(project, input, resolved, environment, journal);
    case "knowledge-runtime": return installKnowledge(project, input, environment.patience);
    case "knowledge-settings": return configureKnowledge(project, input);
    case "knowledge-content": return inputNeeded("knowledge-discovery-needed", "Project knowledge has not been populated.", "Run the installed discover-project-knowledge skill on the accepted root, preserving authored decisions and citing source evidence; then rerun bootstrap.");
    case "knowledge-server": return registerHost(project, input, environment).then(async (registered) => {
      if (!registered.ok) return registered;
      const knowledge = input.workflows.includes("knowledge") && await hasStagedMaks(project)
        ? await configureMaks(project, input, journal) : registered;
      if (!knowledge.ok) return knowledge;
      const continuity = needsAutomaticContinuity(input) ? await configureContinuity(project,input,journal) : knowledge;
      if (!continuity.ok) return continuity;
      const orientation = needsOrientation(input) ? await wireOrientation(project, input.python, input.host) : continuity;
      if (!orientation.ok) return orientation;
      const applicable=await nativeOwnerApplicable(project,input);
      if(!applicable.ok)return applicable;
      const workflowIntent=workflowsIntentForHost(journal?.ownerIntents??[],input.host);
      const workflowApproval=input.workflowsRetirements?.find(entry=>entry.host===input.host);
      const workflows = !applicable.value?workflowIntent===undefined?ok(true):ownerRegistrationFailure():workflowIntent!==undefined&&workflowApproval!==undefined&&journal!==undefined
        ? await migrateWorkflowsOwner(project,input.python,workflowApproval,workflowIntent,journal).then(result=>result.ok?ok(true):result)
        : await ownerNativeCodex(project,input.python,input.host,true);
      if (!workflows.ok) return workflows;
      return !workflows.value ? ownerRegistrationFailure() : input.workflows.includes("knowledge") && !await hasStagedMaks(project)
        ? missingMaksOwner() : requestsNativeWorkflows(input) && !applicable.value ? unqualifiedWorkflows() : orientation;
    });
    case "review": return configureReviewOwners(project, input, resolved);
    case "host-discovery": return stagedBindings(project, input).ok
      ? installHostPlugins(project, resolved, environment, [...FRAMEWORK_PLUGINS, ...pluginNames(input)], journal)
      : recoverBlockedDependencySkills(project, resolved, environment, fail("host-activation-needed", "Pinned dependencies have not been staged successfully.", "Complete the dependency source recovery, then repeat fresh host discovery; configuration alone is not proof."), journal);
    case "tracker": return inputNeeded("tracker-attention", "The selected project adapter needs attention.", "Follow its authentication or connection recovery; retain saved project choices and do not put credentials in chat or files.");
  }
};

const inspectSkills = async (project: string, input: BootstrapInput): Promise<Result<ToolingObservation>> => {
  return await installedSkills(project, input.host)
    ? ready("Verified framework host payload is installed with ownership records.") : missing("Install the shipped framework payload, then activate it through the host plugin mechanism.");
};
const knowledgeSettings = async (project: string, input: BootstrapInput): Promise<Result<ToolingObservation>> => {
  const [visible, legacy] = await Promise.all([
    nodeProjectFiles.read(join(project, "project-knowledge.json"))(),
    nodeProjectFiles.read(join(project, ".project-knowledge.json"))(),
  ]);
  if (!visible.ok) return visible;
  if (!legacy.ok) return legacy;
  const visibleObj = object(visible.value) ? visible.value : null;
  const legacyObj = object(legacy.value) ? legacy.value : null;
  if (visibleObj !== null && legacyObj !== null && visibleObj.knowledgeRoot !== legacyObj.knowledgeRoot) {
    return setupFailure("Conflicting knowledge locators found in project-knowledge.json and .project-knowledge.json; reconcile them explicitly.");
  }
  const visibleMatch = visibleObj !== null
    && visibleObj.knowledgeRoot === input.knowledge.knowledgeRoot
    && Object.entries(input.knowledge).every(([key, value]) => visibleObj[key] === undefined || visibleObj[key] === value);
  const legacyMatch = legacyObj !== null && legacyObj.schemaVersion === 1
    && Object.entries(input.knowledge).every(([key, value]) => legacyObj[key] === value);
  return visibleMatch || legacyMatch
    ? ready("Accepted knowledge/document settings match the saved project configuration.")
    : missing("Create or reconcile the accepted shared knowledge/document settings.");
};
const inspectKnowledgeContent = async (project: string, input: BootstrapInput): Promise<Result<ToolingObservation>> => {
  const root = join(project, input.knowledge.knowledgeRoot);
  const [manifest, marker, catalog] = await Promise.all([readText(join(root, "manifest.md")), readText(join(root, DISCOVERY_MARKER)), readText(join(root, "catalog.tsv"))]);
  return ((manifest.ok && manifest.value !== null) || (marker.ok && marker.value === "verified\n"))
    && catalog.ok && (catalog.value?.trim().split("\n").length ?? 0) > 1
    ? ready(`Knowledge manifest and a nonempty catalog are present; server verification checks retrieval. ${await knowledgeGitVisibility(project, join(input.knowledge.knowledgeRoot, "catalog.tsv"))}`)
    : missing("Run discover-project-knowledge to derive source-backed indexed units, then rerun bootstrap.");
};

/** A local shared root is not evidence that the catalog is distributed through Git. */
export const knowledgeGitVisibility = async (project: string, catalog: string): Promise<string> => {
  const tracked = await command("git", ["ls-files", "--", catalog], project, 10_000);
  if (!tracked.ok) return "Catalog Git visibility is unverified.";
  if (tracked.value.trim() !== "") return "Catalog is tracked by Git; publication to a remote is unverified.";
  const ignored = await command("git", ["check-ignore", "--", catalog], project, 10_000);
  return ignored.ok && ignored.value.trim() !== "" ? "Catalog is ignored by Git and is not tracked."
    : "Catalog is not tracked by Git; ignore status and team distribution are unverified.";
};
const knowledgeContext = (project: string,input: BootstrapInput) => knowledgeContextFor(project,input.host,input.python);
const configureMaks = async (project: string, input: BootstrapInput, journal?: UpgradeJournal): Promise<Result<string>> => {
  const context = knowledgeContext(project,input);
  const intent = knowledgeIntentForHost(journal?.ownerIntents??[],input.host);
  const observed = intent===undefined ? await ensureKnowledgeOwner(context,false) : await verifyKnowledgeInstaller(context);
  if (!observed.ok) return observed;
  const launcher = await installedMaks(project,input.python) ? ok(project) : await wireMaks(project,input.python);
  if (!launcher.ok) return launcher;
  if (intent!==undefined && journal!==undefined) {
    const migrated = await migrateKnowledgeOwner(context,intent,journal);
    return migrated.ok ? ok("MAKS legacy retirement and owner hooks verified.") : migrated;
  }
  const native = await ensureKnowledgeOwner(context,true);
  return native.ok && native.value ? ok("MAKS owner hooks verified.") : native.ok ? ownerRegistrationFailure() : native;
};
const configureContinuity = async(project:string,input:BootstrapInput,journal?:UpgradeJournal):Promise<Result<string>>=>{
  const context=await continuityContext(project,input.host,input.python);
  if(!context.ok)return context;
  const intent=continuityIntentForHost(journal?.ownerIntents??[],input.host);
  if(intent!==undefined&&journal!==undefined){
    const approval=input.continuityRetirements?.find(entry=>entry.host===input.host);
    if(approval?.journalRoot!==context.value.root)return fail("owner-migration-conflict","The approved Continuity journal root changed.","Preserve the current journal and registrations.");
    const driver=await verifyContinuityDriver(context.value);
    if(!driver.ok)return driver;
    const migrated=await migrateContinuityOwner(context.value,intent,journal);
    return migrated.ok?ok("Agent Continuity legacy retirement and native registrations verified."):migrated;
  }
  const owner=await ensureContinuityOwner(context.value,true);
  return owner.ok&&owner.value?ok("Agent Continuity native lifecycle verified."):owner.ok?ownerRegistrationFailure():owner;
};
const missingMaksOwner=():Result<never>=>fail("knowledge-owner-script-unverified","The selected MAKS owner runtime is not staged.","Stage the exact pinned MAKS release, then install and verify its native hooks.");
const unqualifiedWorkflows=():Result<never>=>fail("workflows-owner-unqualified","Native Codex Workflows registration is not qualified for the selected tracker or platform.","Keep the existing tracker binding unchanged. Use a qualified native owner configuration before treating implementation setup as ready.");
const ownerRegistrationFailure = (): Result<never> => fail("owner-registration-pending",
  "Plugin-owned hook and service registration has not been verified through its owner.",
  "Use the supported plugin owner installers and verify their registrations before marking this step ready.");

const inspectServer = async (project: string, input: BootstrapInput, environment: HostEnvironment, proof?: SkillUpgradeProof): Promise<Result<ToolingObservation>> => {
  const registered = await hostRegistered(project, input, environment);
  if (!registered.ok) return registered;
  if (!registered.value) return missing("Record the pinned host specification receipt in .agent-plugins/host-specs.json.");
  const needsMaks = input.workflows.includes("knowledge") && await hasStagedMaks(project);
  if (needsMaks) {
    if (!await installedMaks(project, input.python)) return missing("Wire the .upf-tools/bin/maks launcher.");
    const catalog=await command(process.execPath,[maksPath(project),"catalog","--project",project],
      project,scaled(10_000,environment.patience));
    if (!catalog.ok) return fail("knowledge-catalog-unavailable","The installed knowledge launcher could not read the configured store.",
      "Reconcile the accepted knowledge locator and rerun the installed read-only catalog check.");
    const journal = proof!==undefined && "ownerIntents" in proof ? proof as UpgradeJournal : undefined;
    const intent = knowledgeIntentForHost(journal?.ownerIntents??[],input.host);
    // An approved retirement must reach the journal recovery operation before declaring readiness.
    if (intent!==undefined && journal!==undefined) {
      const entry=await journal.owner(intent);
      if (!entry.ok) return entry;
      if (entry.value?.phase!=="complete") return missing("Resume the approved MAKS legacy retirement.");
    }
    const owner = await ensureKnowledgeOwner(knowledgeContext(project,input),false);
    if (!owner.ok) return owner;
    if (!owner.value) return missing("Install the pinned MAKS hooks through its owner installer.");
  }
  if(needsAutomaticContinuity(input)){
    const context=await continuityContext(project,input.host,input.python);
    if(!context.ok)return context;
    const journal=proof!==undefined&&"ownerIntents" in proof?proof as UpgradeJournal:undefined;
    const intent=continuityIntentForHost(journal?.ownerIntents??[],input.host);
    if(intent!==undefined&&journal!==undefined){
      const entry=await journal.owner(intent);
      if(!entry.ok)return entry;
      if(entry.value?.phase!=="complete")return missing("Resume the approved Agent Continuity legacy retirement.");
    }
    const owner=await ensureContinuityOwner(context.value,false);
    if(!owner.ok)return owner;
    if(!owner.value)return missing("Install or repair the pinned Agent Continuity owner hooks.");
  }
  if (needsOrientation(input)) {
    const hooks = await installedOrientation(project, input.python, input.host);
    if (!hooks.ok) return hooks;
    if (!hooks.value) return missing("Wire the guidance-only UPF SessionStart hook, then review it through normal host hook trust.");
  }
  const applicable=await nativeOwnerApplicable(project,input);
  if(!applicable.ok)return applicable;
  if (applicable.value) {
    const journal=proof!==undefined&&"ownerIntents" in proof?proof as UpgradeJournal:undefined;
    const intent=workflowsIntentForHost(journal?.ownerIntents??[],input.host);
    if(intent!==undefined&&journal!==undefined){
      const entry=await journal.owner(intent);
      if(!entry.ok)return entry;
      if(entry.value?.phase!=="complete")return missing("Resume the approved Workflows legacy MCP retirement.");
    }
    const workflows = await ownerNativeCodex(project,input.python,input.host,false);
    if (!workflows.ok) return workflows;
    if (!workflows.value) return missing("Install and verify the owner Workflows services for the selected project tracker.");
  }
  return input.workflows.includes("knowledge") && !needsMaks ? missingMaksOwner() : requestsNativeWorkflows(input) && !applicable.value ? unqualifiedWorkflows()
    : ready("Verified selected host registration, native owner registrations and UPF orientation; live host trust and dispatch are not verified.");
};
const reviewContexts = async(project:string,input:BootstrapInput):Promise<Result<readonly ReviewOwnerContext[]>>=>{
  const hosts=input.reviewHosts??[input.host];
  const knowledge=await reviewKnowledgeHost(project,input.python,hosts);
  if(!knowledge.ok)return knowledge;
  const root=resolve(project,input.knowledge.knowledgeRoot);
  return ok([...hosts.map(host=>({project,python:input.python,host,root,kind:"review" as const})),
    {project,python:input.python,host:knowledge.value,root,kind:"knowledge" as const}]);
};
const reviewOwnerStatus = async(project:string,input:BootstrapInput,apply:boolean):Promise<Result<boolean>>=>{
  const contexts=await reviewContexts(project,input);
  if(!contexts.ok)return contexts;
  return contexts.value.reduce<Promise<Result<boolean>>>((pending,context)=>pending.then(async previous=>{
    if(!previous.ok)return previous;
    const observed=await ensureReviewOwner(context,apply);
    return observed.ok?ok(previous.value&&observed.value):observed;
  }),Promise.resolve(ok(true)));
};
const reviewSource=(project:string,input:BootstrapInput):string|null=>{
  const roots=parseRootArgs(project,input.pluginRoots);
  if(!roots.ok)return null;
  const root=roots.roots.find(item=>{
    const plugin=NODE_PLUGIN_FACTS_IO.readPlugin(item.path);
    return plugin.ok&&plugin.value.name==="monolithic-code-review-toolkit"&&plugin.value.version===REVIEW_VERSION&&
      plugin.value.checksum===REVIEW_PLUGIN_SHA256;
  });
  return root===undefined?null:dirname(dirname(root.path));
};
const configureReviewOwners=async(project:string,input:BootstrapInput,resolved:BootstrapInput):Promise<Result<string>>=>{
  if(!input.workflows.includes("code-review"))return configureReview(project,input);
  const source=reviewSource(project,resolved);
  const staged=await reviewRuntimeVerified(project)?ok(project):source===null?
    fail("review-owner-source","The verified Review Toolkit release source is missing.","Stage the pinned dependency before retrying review setup."):
    await stageReviewRuntime(project,input.python,source);
  if(!staged.ok)return staged;
  const quota=await reviewQuotaReady({project,python:input.python,host:(input.reviewHosts??[input.host]).includes("codex")?"codex":"claude",root:resolve(project,input.knowledge.knowledgeRoot),kind:"review"});
  if(!quota.ok)return quota;
  const bindings=await configureReview(project,input);
  if(!bindings.ok)return bindings;
  const owners=await reviewOwnerStatus(project,input,true);
  return owners.ok&&owners.value?bindings:owners.ok?setupFailure("Native Review Toolkit registration is not verified."):owners;
};
const inspectReview = async (project: string, input: BootstrapInput): Promise<Result<ToolingObservation>> => {
  const raw = await nodeProjectFiles.read(join(project, ".monolithic-code-review/sources.json"))();
  if(!raw.ok||!reviewBindingsValid(raw.value)||!object(raw.value.knowledge)||raw.value.knowledge.root!==input.knowledge.knowledgeRoot)
    return missing("Run review-setup for provider bindings if absent, then point review knowledge to the accepted project root.");
  if(!input.workflows.includes("code-review"))return ready("Review bindings are configured for the project's knowledge root.");
  if(!await reviewRuntimeVerified(project))return missing("Stage the pinned Review Toolkit native owner runtime before verifying review registration.");
  const owners=await reviewOwnerStatus(project,input,false);
  if(!owners.ok)return owners;
  if(!owners.value)return missing("Run the Review Toolkit native installers for missing or repairable registrations.");
  const knowledge=await reviewKnowledgeHost(project,input.python,input.reviewHosts??[input.host]);
  return knowledge.ok?ready(`Review Toolkit native review adapters verified; one project knowledge registration on ${knowledge.value}. Host trust, agent loading and live provider reads remain unverified.`):knowledge;
};
const formatDrift = (drifted: readonly DriftedSkill[]): string =>
  drifted.map(({ name, status, paths }) => `${name}: ${status}${paths.length > 0 ? ` (${paths.join(", ")})` : ""}`).join("; ");

const driftRecovery = (drifted: readonly DriftedSkill[], instruction: string): string =>
  [...drifted.flatMap(({ recovery }) => recovery === undefined ? [] : [recovery]), instruction].join(" ");

const inspectDiscovery = async (project: string, input: BootstrapInput, environment: HostEnvironment, proof?: SkillUpgradeProof): Promise<Result<ToolingObservation>> => {
  const specOk = await hostRegistered(project, input, environment);
  if (!specOk.ok) return specOk;
  if (!specOk.value) return missing("Record the pinned host specification receipt (.agent-plugins/host-specs.json) and materialize host skills.");
  const result = await discoverHost(project, input, environment);
  if (!result.ok) return result;
  const frameworkReady = await frameworkSkillsMatch(result.value, input.host);
  const staged = stagedBindings(project, input);
  const drifted = await driftedSkills(project, input, result.value, proof);
  const edited = drifted.some(({ status }) => status === "modified");
  const restorable = drifted.some(({ status }) => status === "restorable");
  if (!staged.ok) {
    if (edited || restorable) return missing(`${staged.error.message} Dependency skills: ${formatDrift(drifted)}. ${driftRecovery(drifted, staged.error.recovery)}`);
    return drifted.length === 0 ? staged : fail(staged.error.code,
      `${staged.error.message} Dependency skills: ${formatDrift(drifted)}.`, driftRecovery(drifted, staged.error.recovery), drifted);
  }
  const repairable = edited || restorable || drifted.some(({ status }) => status === "upgradeable" || status === "missing");
  const frameworkRecovery = frameworkReady ? "" : "Re-materialize framework skills so active copies match the verified release bundle. ";
  if (repairable || !frameworkReady) {
    const detail = drifted.length === 0 ? "" : `Dependency skills: ${formatDrift(drifted)}. ${driftRecovery(drifted, "Apply the safe changes and preserve any modified or uncertain copies.")}`;
    return missing(`${frameworkRecovery}${detail}`.trim());
  }
  return drifted.length > 0
    ? fail("active-skill-drift", `Dependency skills: ${formatDrift(drifted)}.`,
        driftRecovery(drifted, "Preserve the reported copies and repeat verification after reconciling the evidence."), drifted)
    : ready("Verified the host specification receipt and installed project skill files. To identify the copy used by a host session, run project skill-source with its observed SKILL.md path.");
};
const withBacklog = (input: BootstrapInput): boolean => pluginNames(input).includes("agile-backlog-toolkit");

const installDependencies = async (project: string, input: BootstrapInput, resolved: BootstrapInput, environment: HostEnvironment, journal?: UpgradeJournal): Promise<Result<string>> => {
  const staged = await stageDependencies(project, input);
  if (!staged.ok) return recoverBlockedDependencySkills(project, resolved, environment, staged, journal);
  const configured = withBacklog(input) ? await configureBacklogArtifacts(project, input.python) : staged;
  if (!configured.ok) return configured;
  const installed = await installHostPlugins(project, resolved, environment, pluginNames(input), journal);
  if (!installed.ok || !withBacklog(input) || input.host !== "codex") return installed;
  const agile = await configureNativeAgile(project,input.python,true);
  return agile.ok ? installed : agile;
};

const inspectBacklogDependency = async (project: string, input: BootstrapInput): Promise<Result<ToolingObservation>> => {
  const binding = withBacklog(input) ? await inspectBacklogArtifacts(project, input.python) : null;
  switch (binding?.ok) {
    case false: return binding;
    case true: {
      if (binding.value.kind === "configure") return missing("Connect the native backlog toolkit to the accepted UPF artifacts path.");
      const native = input.host === "codex"
        ? await configureNativeAgile(project,input.python,false) : ok(true);
      return !native.ok ? native : native.value
        ? ready("Pinned dependency sources and required runtimes are ready; native backlog artifacts use the accepted project path.")
        : missing("Register the pinned native Agile MCP server.");
    }
    case undefined: return ready("Selected dependency sources pass the existing binding gate, staged wrappers are present and required project runtimes are initialized.");
  }
};

const blockedDependencyObservation = async <A>(project: string, input: BootstrapInput, environment: HostEnvironment,
  blocked: Extract<Result<A>, { readonly ok: false }>, proof?: SkillUpgradeProof): Promise<Result<ToolingObservation>> => {
  if (proof === undefined) return blocked;
  const discovered = await discoverHost(project, input, environment);
  if (!discovered.ok) return blocked;
  const drifted = await driftedSkills(project, input, discovered.value, proof);
  const restorable = drifted.filter(({ status }) => status === "restorable");
  return restorable.length === 0 ? blocked : missing(driftRecovery(restorable, blocked.error.recovery));
};

const inspectDependencies = async (project: string, input: BootstrapInput, resolved: BootstrapInput,
  environment: HostEnvironment, proof?: SkillUpgradeProof): Promise<Result<ToolingObservation>> => {
  const pending = await pendingSources(project, input);
  const bindings = pluginBindings(project, resolved);
  const staged = stagedBindings(project, input);
  const markers = await Promise.all(pluginNames(input).map((name) => readText(join(pluginTarget(project, name), "upf-source.json"))));
  const bmadReady = await bmadRuntimeReady(project, input);
  return !pending.ok ? blockedDependencyObservation(project, resolved, environment, pending, proof) : pending.value.length > 0
    ? missing(`Fetch and verify the pinned sources of ${pending.value.map(({ plugin }) => plugin).join(", ")}, then stage and activate them.`)
    : !bindings.ok ? blockedDependencyObservation(project, resolved, environment, bindings, proof)
      : !staged.ok || !markers.every((marker) => marker.ok && marker.value !== null)
        ? missing("Stage the accepted clean pinned dependency sources and activate them through the host plugin installer.")
        : !bmadReady
          ? missing("Initialize the BMad project runtime (_bmad/scripts and _bmad/config.toml) from the staged bmad skill, then rerun setup.")
          : inspectNativeDependencies(project, input);
};

/** Respect explicit BMad overrides; only an unconfigured default needs setup. */
const inspectNativeDependencies = async (project: string, input: BootstrapInput): Promise<Result<ToolingObservation>> => {
  const bmad = await bmadOutputBinding(project, input);
  if (!bmad.ok) return bmad;
  if (bmad.value?.kind === "configure") return missing("Connect native BMad output to the accepted project artifacts folder.");
  const backlog = await inspectBacklogDependency(project, input);
  return backlog.ok && backlog.value.status === "ready" && bmad.value !== null
    ? ready(`${backlog.value.evidence} BMad's native resolver confirms ${bmad.value.output}; existing ${bmad.value.source} configuration is preserved.`) : backlog;
};
