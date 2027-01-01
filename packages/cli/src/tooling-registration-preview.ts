import { readWorkflowOwnerRegistration, requestsNativeWorkflows, prepareWorkflowRuntime } from "./tooling-native-codex.js";
import { forHost } from "./tooling-input.js";
import { reviewOwnerProof } from "./tooling-owner-review.js";
import { readConfinedText } from "./tooling-files.js";
import { parseStrictJson } from "./tooling-registration-sources.js";
import { previewWorkflowsRetirement } from "./tooling-workflows-migration.js";
import { continuityContext, ensureContinuityOwner, continuityOwnerGroup } from "./tooling-owner-continuity.js";
import { previewContinuityRetirement } from "./tooling-continuity-migration.js";
import { ensureKnowledgeOwner, knowledgeOwnerGroups } from "./tooling-owner-knowledge.js";
import { knowledgeContextFor, previewKnowledgeRetirement } from "./tooling-knowledge-migration.js";
import { orientationDefinitionDigest, readOrientationReceipt } from "./tooling-registration-receipts.js";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { HOSTS } from "./host-table.js";
import { readContinuityEvidence } from "./tooling-continuity-registration-evidence.js";
import { object, nodeProjectIO, parseSettings, flatMap } from "@agent-plugins/project";
import { stableJson } from "@agent-plugins/compiler";
import { inventoryRegistrations, type Registration, type Provenance } from "./tooling-registration-inventory.js";
import { readReviewEvidence } from "./tooling-review-registration-evidence.js";
import { readClaudeKnowledgeReceipt, readRegistrationSources, selectHookRegistry, type RegistrationSource } from "./tooling-registration-sources.js";
import { mcpExpectations, readExpectationPlan, registrationExpectations } from "./tooling-registration-expectations.js";
import { orientationGroups } from "./tooling-orientation.js";

type Observation = { readonly registration: Registration; readonly display: Record<string, unknown> };
const record = (value: unknown): Record<string, unknown> => object(value) ? value : {};
const list = (value: unknown): readonly unknown[] => Array.isArray(value) ? value : [];
const matcher = (value: unknown): string | undefined => typeof value !== "string" ? undefined
  : ["", "startup", "startup|resume", "Bash"].includes(value) ? value : "[redacted]";
const command = (value: unknown): string | undefined => typeof value !== "string" ? undefined
  : ["node", "python3", "python3.12", "npx"].includes(value) && basename(value) === value ? value : "[redacted]";
const safeToken = (project: string, value: unknown): string => {
  if (typeof value !== "string") return "[redacted]";
  if (["node", "python3", "python3.12", "-I", "--project", "--root", "--host", "orient", "inject", "gate", "session-end"].includes(value)) return value;
  const path = resolve(project, value);
  if (path === resolve(project)) return "<project>";
  const rel = relative(resolve(project), path).replaceAll("\\", "/");
  const allowed = /^(?:\.upf-tools\/bin\/maks|\.upf-tools\/native-review-toolkit\/0\.6\.(?:[12]|3(?:-dev\.3)?)\/adapters\/(?:codex\/mcrt_review_hook|claude\/mcrt_poster_guard_hook|knowledge\/mcrt_knowledge_mcp)\.py|\.upf-tools\/distributions\/[0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?\/(?:packages\/cli\/scripts\/codex-(?:orientation|continuity)\.py|dependencies\/(?:monolithic-code-review-toolkit@[0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?\/adapters\/codex\/mcrt_review_hook\.py|agent-continuity@[0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?\/skills\/session-continue\/scripts\/lifecycle\.py))|\.upf-tools\/native-codex-workflows\/[0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?\/(?:upf-gateway\.py|upf-integrations\.json|scripts\/(?:orchestrator\/run_mcp_server|integrations\/run_gateway)\.py))$/u;
  return !rel.startsWith("../") && !isAbsolute(rel) && allowed.test(rel) ? `<project>/${rel}` : "[redacted]";
};
const hookDetail = (project: string, value: unknown): Record<string, unknown> => {
  const handler = record(value);
  const raw = typeof handler.command === "string" ? handler.command : "";
  const words = /^(?:'[^'\\]*'|"[^"\\$`]*"|[A-Za-z0-9_./-]+)(?: +(?:'[^'\\]*'|"[^"\\$`]*"|[A-Za-z0-9_./-]+))*$/u.test(raw)
    ? (raw.match(/'[^']*'|"[^"]*"|[^ ]+/gu) ?? []).map((word) => /^["']/.test(word) ? word.slice(1, -1) : word) : [];
  return { type: handler.type === "command" ? "command" : undefined, timeout: typeof handler.timeout === "number" && Number.isFinite(handler.timeout) ? handler.timeout : undefined,
    command: words.length ? safeToken(project, words[0]) : "[redacted]", arguments: words.length ? words.slice(1).map((word) => safeToken(project, word)) : undefined };
};
// This seam will accept identity-scoped evidence when provenance becomes available.
const evidence = (): readonly Provenance[] => [];
const observation = (source: RegistrationSource, kind: "hook" | "mcp", name: string, definition: unknown, detail: Record<string, unknown>): Observation => ({
  registration: { identity: { host: source.host, layer: source.host === "claude" && source.path.endsWith("settings.local.json") ? "local" : "project", kind, name, format: source.format }, definition: stableJson(definition as Parameters<typeof stableJson>[0]), provenance: evidence() },
  display: { host: source.host, source: source.path, kind, name, ...detail },
});
const hookGroup = (project: string, source: RegistrationSource, event: string, group: unknown, groupIndex: number): readonly Observation[] => {
  const data = record(group);
  const handlers = list(data.hooks);
  return handlers.map((handler, handlerIndex) => observation(source, "hook", event, { matcher: data.matcher ?? null, handler }, {
    groupIndex, handlerIndex, matcher: matcher(data.matcher),
    ...hookDetail(project, handler),
  }));
};
const observations = (project: string, source: RegistrationSource): readonly Observation[] => {
  if (source.status !== "parsed") return [];
  const doc = record(source.value);
  const hooks = Object.entries(record(doc.hooks)).flatMap(([event, groups]) => list(groups).flatMap((group, i) => hookGroup(project, source, event, group, i)));
  const servers = record(source.host === "codex" ? doc.mcp_servers : doc.mcpServers);
  return [...hooks, ...Object.entries(servers).map(([name, value], position) => {
    const server = record(value);
    return observation(source, "mcp", name, value, { position, command: command(server.command), arguments: Array.isArray(server.args) ? server.args.map((arg) => safeToken(project, arg)) : undefined, argumentCount: Array.isArray(server.args) ? server.args.length : undefined });
  })];
};
const unavailable = (source: RegistrationSource): readonly Record<string, unknown>[] => {
  if (source.status !== "parsed") return [];
  const issue = (part: string, position: Record<string, number> = {}): Record<string, unknown> => ({ host: source.host, source: source.path, part, status: "unavailable", ...position });
  if (!object(source.value)) return [issue("document")];
  const doc = source.value;
  const hooks = doc.hooks;
  const hookIssues = hooks === undefined ? [] : !object(hooks) ? [issue("hooks")] : Object.values(hooks).flatMap((groups, eventIndex) =>
    !Array.isArray(groups) ? [issue("hook-groups", { eventIndex })] : groups.flatMap((group, groupIndex) =>
      !object(group) || !Array.isArray(group.hooks) ? [issue("hook-group", { eventIndex, groupIndex })] : group.hooks.flatMap((handler, handlerIndex) =>
        object(handler) ? [] : [issue("hook-handler", { eventIndex, groupIndex, handlerIndex })])));
  const servers = source.host === "codex" ? doc.mcp_servers : doc.mcpServers;
  const serverIssues = servers === undefined ? [] : !object(servers) ? [issue("mcp-registry")] : Object.values(servers).flatMap((server, position) => object(server) ? [] : [issue("mcp-entry", { position })]);
  return [...hookIssues, ...serverIssues];
};
const hookIdentity = (definition: string): string | null => {
  const value = record(JSON.parse(definition));
  const handler = record(value.handler);
  return typeof handler.command === "string" && handler.command.length > 0
    ? stableJson({ matcher: value.matcher, type: handler.type, command: handler.command } as Parameters<typeof stableJson>[0]) : null;
};
export const registrationPreview = async (project: string, python: string): Promise<unknown> => {
  const sources = (await Promise.all((["codex", "claude"] as const).map((host) => readRegistrationSources(project, host, python)))).flat();
  const receipt = await readReviewEvidence(project, python);
  const knowledgeReceipt = await readClaudeKnowledgeReceipt(project, python);
  const continuity = await Promise.all((["codex", "claude"] as const).map((host) => readContinuityEvidence(project, host, python)));
  const orientation = await Promise.all((["codex", "claude"] as const).map(async (host) => ({ host, entries: await readOrientationReceipt(project, host, python) })));
  const knowledgeOwners = await Promise.all((["codex","claude"] as const).map(async host=>{
    const context=knowledgeContextFor(project,host,python);
    const result=await ensureKnowledgeOwner(context,false);
    return {host,verified:result.ok&&result.value,context};
  }));
  const continuityOwners=await Promise.all((["codex","claude"] as const).map(async host=>{
    const context=await continuityContext(project,host,python);
    const result=context.ok?await ensureContinuityOwner(context.value,false):context;
    return {host,context:context.ok?context.value:null,verified:result.ok&&result.value===true};
  }));
  const reviewSources=await readConfinedText(project,join(project,".monolithic-code-review/sources.json"),python);
  const reviewRoot=reviewSources.ok&&reviewSources.value!==null?record(record(await parseStrictJson(python,reviewSources.value).catch(()=>null)).knowledge).root:undefined;
  const nativeReview=typeof reviewRoot!=="string"?[]:(await Promise.all((["codex","claude"] as const).flatMap(host=>(["review","knowledge"] as const).map(kind=>reviewOwnerProof({project,python,host,kind,root:resolve(project,reviewRoot)}))))).flat();
  const rawEntries = sources.flatMap((source) => observations(project, source));
  const codexRegistry = selectHookRegistry(project, "codex", sources);
  const competingHookFormatSources = codexRegistry.status === "conflict" ? codexRegistry.paths : [];
  const blockedCodex = codexRegistry.status !== "available";
  const knownOrientation = orientationGroups(project, python);
  const entries = rawEntries.map((entry) => {
    const { identity, definition } = entry.registration;
    const matches = receipt.evidence.filter((item) => item.event === identity.name && (item.definition === definition || hookIdentity(definition) !== null && hookIdentity(item.definition) === hookIdentity(definition)));
    const current = rawEntries.filter((item) => item.registration.identity.host === "codex" && item.registration.identity.format === "toml" && item.registration.identity.kind === "hook" && item.registration.identity.name === identity.name && (item.registration.definition === definition || hookIdentity(definition) !== null && hookIdentity(item.registration.definition) === hookIdentity(definition)));
    const scoped = identity.host === "codex" && identity.layer === "project" && identity.format === "toml" && identity.kind === "hook";
    const proved = !blockedCodex && matches.length === 1 && current.length === 1 ? matches[0] : undefined;
    const knowledge = identity.host === "claude" && identity.layer === "project" && identity.format === "json" && identity.kind === "mcp" && identity.name === "mcrt-knowledge" && entry.display.source === join(project, ".mcp.json") && knowledgeReceipt === definition && rawEntries.filter((item) => item.registration.identity.host === "claude" && item.registration.identity.kind === "mcp" && item.registration.identity.name === identity.name).length === 1;
    const orientationSource = sources.find((item) => item.path === entry.display.source && item.host === identity.host && item.status === "parsed");
    const orientationRows = orientationSource?.status === "parsed" ? list(record(record(orientationSource.value).hooks)[identity.name]) : [];
    const orientationGroup = knownOrientation.find((group) => group.event === identity.name);
    const orientationProof = identity.kind === "hook" && !(identity.host === "codex" && blockedCodex) && typeof entry.display.groupIndex === "number"
      && orientationGroup?.owns(orientationRows[entry.display.groupIndex]) === true && orientation.find((item) => item.host === identity.host)?.entries.filter((item) => item.format === identity.format && item.registry === entry.display.source && item.event === identity.name && item.groupIndex === entry.display.groupIndex && item.handlerIndex === entry.display.handlerIndex && item.definitionDigest === orientationDefinitionDigest(definition)).length === 1 && rawEntries.filter((item) => item.registration.identity.host === identity.host && item.registration.identity.kind === "hook" && item.registration.identity.name === identity.name && item.registration.definition === definition).length === 1;
    const maks=knowledgeOwners.find(item=>item.host===identity.host&&item.verified);
    const active=maks===undefined?undefined:selectHookRegistry(project,maks.host,sources);
    const nativeGroup=maks===undefined?undefined:knowledgeOwnerGroups(maks.context.launcher,maks.host).find(item=>item.event===identity.name);
    const nativeProof=identity.kind==="hook" && active?.status==="available" && active.source.path===entry.display.source &&
      nativeGroup!==undefined && active.source.status==="parsed" && typeof entry.display.groupIndex==="number" &&
      stableJson(list(record(record(active.source.value).hooks)[identity.name])[entry.display.groupIndex] as Parameters<typeof stableJson>[0])===stableJson(nativeGroup.group);
    const continuityOwner=continuityOwners.find(item=>item.host===identity.host&&item.verified);
    const continuityActive=continuityOwner===undefined?undefined:selectHookRegistry(project,continuityOwner.host,sources);
    const continuityNative=identity.kind==="hook"&&["SessionStart","Stop"].includes(identity.name)&&continuityOwner?.context!==null&&continuityOwner?.context!==undefined&&
      continuityActive?.status==="available"&&continuityActive.source.path===entry.display.source&&continuityActive.source.status==="parsed"&&typeof entry.display.groupIndex==="number"&&
      stableJson(list(record(record(continuityActive.source.value).hooks)[identity.name])[entry.display.groupIndex] as Parameters<typeof stableJson>[0])===stableJson(continuityOwnerGroup(continuityOwner.context));
    const reviewNative=nativeReview.some(item=>item.host===identity.host&&item.path===entry.display.source&&item.kind===identity.kind&&item.name===identity.name&&stableJson(item.definition as Parameters<typeof stableJson>[0])===definition)&&rawEntries.filter(item=>item.display.source===entry.display.source&&item.registration.identity.name===identity.name&&item.registration.definition===definition).length===1;
    const provenance = [...(knowledge || nativeProof || continuityNative || reviewNative ? [{ owner: "owner" as const, definition, receipt: true }] : []), ...(scoped && proved !== undefined ? [{ owner: "owner" as const, definition: proved.definition, receipt: true }] : []), ...(orientationProof ? [{ owner: "upf" as const, definition, receipt: true }] : [])];
    return { ...entry, registration: { ...entry.registration, provenance } };
  });
  const inventory = inventoryRegistrations(entries.map((entry) => entry.registration), []);
  const plan = await readExpectationPlan(project, python);
  const settings=flatMap(await nodeProjectIO(project).readSettings(),parseSettings);
  const nativeApplicable=!settings.ok||settings.value.tracker.adapter==="local";
  const prepared=plan?.ok&&settings.ok&&nativeApplicable&&plan.value.hosts.some(host=>requestsNativeWorkflows(forHost(plan.value,host)))?await prepareWorkflowRuntime(project,python,false):null;
  const preparedPython=prepared?.ok&&typeof prepared.value==="string"?prepared.value:null;
  const workflowProof=plan?.ok&&preparedPython!==null?await Promise.all(plan.value.hosts.filter(host=>requestsNativeWorkflows(forHost(plan.value,host))).map(async host=>{
    const observed=await readWorkflowOwnerRegistration(project,preparedPython,host);
    return observed.ok&&Object.values(observed.value.states).every(state=>state==="verified")?host:null;
  })):[];
  const verifiedWorkflowHosts=workflowProof.filter((host):host is NonNullable<typeof host>=>host!==null);

  const knowledgeRetirements = (await Promise.all((["codex","claude"] as const).map(host=>previewKnowledgeRetirement(project,host,python)))).filter(value=>value!==null);
  const continuityRetirements=(await Promise.all((["codex","claude"] as const).map(host=>previewContinuityRetirement(project,host,python)))).filter(value=>value!==null);
  const workflowsRetirements=!nativeApplicable?[]:(await Promise.all((["codex","claude"] as const).map(host=>previewWorkflowsRetirement(project,host,python)))).filter(value=>value!==null);
  return { workflowsRetirements:{candidates:workflowsRetirements,approvalRequired:true,instruction:"Confirm the exact legacy service definitions and specify a known item ref for read-only old/new identity equivalence."},continuityRetirements: {candidates:continuityRetirements,approvalRequired:true,instruction:"Confirm the exact legacy bridge and the existing journal root before accepting retirement."},
    knowledgeRetirements: { candidates: knowledgeRetirements, approvalRequired: true,
      instruction: "Only if you confirm these exact groups are legacy UPF-generated, add the candidate to knowledgeRetirements in the accepted setup plan. No entries are retired by preview." },
    unavailable: sources.flatMap(unavailable), expectedHooks: registrationExpectations(project, python, sources, plan, continuityOwners.flatMap(item=>item.verified&&item.context!==null?[item.context]:[]), knowledgeOwners.filter(item=>item.verified).map(item=>item.host)), expectedMcp: mcpExpectations(project, python, sources, plan, nativeApplicable, verifiedWorkflowHosts), reviewReceipt: { path: receipt.path, status: receipt.status, nativeVerified: nativeReview.map(({host,kind,name,path})=>({host,kind,name,path})) }, continuityReceipts: continuity.map(({ path, status }) => ({ path, status })), sources: sources.map(({ host, path, format, status, ...rest }) => ({ host, path, format, status, ...(status === "failure" && "reason" in rest ? { reason: rest.reason } : {}) })),
    entries: entries.map((entry, index) => ({ ...entry.display, ...inventory.registrations[index] })),
    duplicateIndexes: inventory.duplicateIndexes, competingHookFormatIndexes: inventory.competingHookFormatIndexes, competingHookFormatSources,
    codexHookRegistry: codexRegistry.status === "available" ? { status: codexRegistry.status, path: codexRegistry.source.path, format: codexRegistry.source.format } : { status: codexRegistry.status, paths: codexRegistry.paths } };
};
