import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { HOSTS } from "./host-table.js";
import { readContinuityEvidence } from "./tooling-continuity-registration-evidence.js";
import { object } from "@agent-plugins/project";
import { stableJson } from "@agent-plugins/compiler";
import { inventoryRegistrations, type Registration, type Provenance } from "./tooling-registration-inventory.js";
import { readReviewEvidence } from "./tooling-review-registration-evidence.js";
import { readRegistrationSources, type RegistrationSource } from "./tooling-registration-sources.js";
import { mcpExpectations, readExpectationPlan, registrationExpectations } from "./tooling-registration-expectations.js";

type Observation = { readonly registration: Registration; readonly display: Record<string, unknown> };
const record = (value: unknown): Record<string, unknown> => object(value) ? value : {};
const list = (value: unknown): readonly unknown[] => Array.isArray(value) ? value : [];
const anchor = (definition: string): string | undefined => {
  const value = record(JSON.parse(definition));
  const handler = record(value.handler);
  return typeof handler.command === "string" && typeof handler.type === "string" && (typeof value.matcher === "string" || value.matcher === null)
    ? stableJson({ command: handler.command, type: handler.type, matcher: value.matcher }) : undefined;
};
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
  const allowed = /^(?:\.upf-tools\/bin\/maks|\.upf-tools\/distributions\/[0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?\/(?:packages\/cli\/scripts\/codex-(?:orientation|continuity)\.py|dependencies\/(?:monolithic-code-review-toolkit@[0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?\/adapters\/codex\/mcrt_review_hook\.py|agent-continuity@[0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?\/skills\/session-continue\/scripts\/lifecycle\.py))|\.upf-tools\/native-codex-workflows\/[0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?\/(?:upf-gateway\.py|upf-integrations\.json|scripts\/(?:orchestrator\/run_mcp_server|integrations\/run_gateway)\.py))$/u;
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
export const registrationPreview = async (project: string, python: string): Promise<unknown> => {
  const sources = (await Promise.all((["codex", "claude"] as const).map((host) => readRegistrationSources(project, host, python)))).flat();
  const receipt = await readReviewEvidence(project, python);
  const continuity = await Promise.all((["codex", "claude"] as const).map((host) => readContinuityEvidence(project, host, python)));
  const rawEntries = sources.flatMap((source) => observations(project, source));
  const competing = sources.some((source) => source.host === "codex" && source.format !== "toml" && source.status === "parsed" && Object.keys(record(record(source.value).hooks)).length > 0);
  const currentGroups = sources.flatMap((source) => source.host === "codex" && source.format === "toml" && source.status === "parsed" ? Object.entries(record(record(source.value).hooks)).flatMap(([event, groups]) => list(groups).map (group => ({ event, group: stableJson(group as Parameters<typeof stableJson>[0]) }))) : []);
  const entries = rawEntries.map((entry) => {
    const { identity, definition } = entry.registration;
    const matches = receipt.evidence.filter((item) => item.event === identity.name && item.definition === definition && currentGroups.filter((group) => group.event === item.event && group.group === item.group).length === 1);
    const current = rawEntries.filter((item) => item.registration.identity.host === "codex" && item.registration.identity.format === "toml" && item.registration.identity.kind === "hook" && item.registration.identity.name === identity.name && item.registration.definition === definition);
    const scoped = identity.host === "codex" && identity.layer === "project" && identity.format === "toml" && identity.kind === "hook";
    const token = anchor(definition);
    const historical = token === undefined || competing ? [] : receipt.evidence.filter((item) => item.event === identity.name && anchor(item.definition) === token);
    const live = token === undefined ? [] : rawEntries.filter((item) => item.registration.identity.host === "codex" && item.registration.identity.format === "toml" && item.registration.identity.kind === "hook" && item.registration.identity.name === identity.name && anchor(item.registration.definition) === token);
    const proved = !competing && matches.length === 1 && current.length === 1 ? matches[0] : historical.length === 1 && live.length === 1 ? historical[0] : undefined;
    const ownerReceipt = continuity.find((item) => item.path === join(project, `.agent-continuity/project-hooks-${identity.host}.json`));
    const source = sources.find((item) => item.path === entry.display.source && item.host === identity.host && item.path === join(project, HOSTS[item.host].hooksFile) && item.status === "parsed");
    const groups = source?.status === "parsed" ? list(record(record(source.value).hooks)[identity.name]) : [];
    const exact = ownerReceipt?.status === "parsed" && ["SessionStart", "Stop"].includes(identity.name) && identity.kind === "hook" && identity.format === "json" && ownerReceipt.definition === definition && groups.filter((group) => stableJson(group as Parameters<typeof stableJson>[0]) === ownerReceipt.group).length === 1;
    const provenance = exact ? [{ owner: "owner" as const, definition, receipt: true }] : scoped && proved !== undefined ? [{ owner: "owner" as const, definition: proved.definition, receipt: true }] : [];
    return { ...entry, registration: { ...entry.registration, provenance } };
  });
  const inventory = inventoryRegistrations(entries.map((entry) => entry.registration), []);
  const codexHookSources = sources.filter((source) => source.host === "codex" && source.status === "parsed" && Object.keys(record(record(source.value).hooks)).length > 0);
  const competingHookFormatSources = new Set(codexHookSources.map((source) => source.format)).size > 1 ? codexHookSources.map((source) => source.path) : [];
  const plan = await readExpectationPlan(project, python);
  return { expectedHooks: registrationExpectations(project, python, sources, plan), expectedMcp: mcpExpectations(project, python, sources, plan), reviewReceipt: { path: receipt.path, status: receipt.status }, continuityReceipts: continuity.map(({ path, status }) => ({ path, status })), sources: sources.map(({ host, path, format, status, ...rest }) => ({ host, path, format, status, ...(status === "failure" && "reason" in rest ? { reason: rest.reason } : {}) })),
    entries: entries.map((entry, index) => ({ ...entry.display, ...inventory.registrations[index] })),
    duplicateIndexes: inventory.duplicateIndexes, competingHookFormatIndexes: inventory.competingHookFormatIndexes, competingHookFormatSources };
};
