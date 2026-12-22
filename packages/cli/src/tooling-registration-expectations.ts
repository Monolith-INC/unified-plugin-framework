import { join } from "node:path";
import { object, parseJson } from "@agent-plugins/project";
import { HOSTS } from "./host-table.js";
import { readConfinedText } from "./tooling-files.js";
import { forHost, parseBootstrap } from "./tooling-input.js";
import { needsOrientation, orientationGroups } from "./tooling-orientation.js";
import { continuityGroups, needsAutomaticContinuity } from "./tooling-continuity.js";
import { maksGroups, maksPath } from "./tooling-runtime.js";
import type { RegistrationSource } from "./tooling-registration-sources.js";
import { nativeCodexServers, needsNativeCodex } from "./tooling-native-codex.js";
import { codexDiscoveryRegistration } from "@agent-plugins/adapter-codex";

export const readExpectationPlan = async (project: string, python: string) => {
  const raw = await readConfinedText(project, join(project, ".upf-tools/setup-plan.json"), python);
  const json = raw.ok && raw.value !== null ? parseJson(raw.value) : null;
  return json?.ok ? parseBootstrap(json.value) : null;
};

type ExpectationPlan = Awaited<ReturnType<typeof readExpectationPlan>>;

export const mcpExpectations = (project: string, python: string, sources: readonly RegistrationSource[], plan: ExpectationPlan) => {
  if (!plan?.ok) return { status: "unavailable", expectations: [] };
  return { status: "available", expectations: plan.value.hosts.flatMap((host) => {
    const input = forHost(plan.value, host);
    const names = [...(needsNativeCodex(input) ? nativeCodexServers(project, python).map((server) => server.name) : []),
      ...(host === "codex" && input.workflows.includes("discovery") && input.consent.codexQuestions ? [codexDiscoveryRegistration(project, process.execPath, join(project, ".upf-tools/bin/agent-plugin"), python).name] : [])];
    const source = sources.find((item) => item.host === host && item.path === join(project, host === "codex" ? ".codex/config.toml" : ".mcp.json"));
    const key = host === "codex" ? "mcp_servers" : "mcpServers";
    const document = source?.status === "parsed" && object(source.value) ? source.value : null;
    const registry = document && object(document[key]) ? document[key] : {};
    const valid = source?.status === "absent" || (document !== null && (document[key] === undefined || object(document[key])));
    return names.map((name) => ({ host, name, state: !valid ? "unavailable" : Object.hasOwn(registry, name) ? "present" : "missing" }));
  }) };
};

export const registrationExpectations = (project: string, python: string, sources: readonly RegistrationSource[], plan: ExpectationPlan) => {
  if (!plan?.ok) return { status: "unavailable", expectations: [] };
  return { status: "available", expectations: plan.value.hosts.flatMap((host) => {
    const input = forHost(plan.value, host);
    const source = sources.find((item) => item.host === host && item.path === join(project, HOSTS[host].hooksFile));
    const hooks = source?.status === "parsed" && object(source.value) && object(source.value.hooks) ? source.value.hooks : {};
    const validRegistry = source?.status === "absent" || (source?.status === "parsed" && object(source.value) && (source.value.hooks === undefined || object(source.value.hooks)));
    const groups = [
      ...(needsOrientation(input) ? orientationGroups(project, python).map((group) => ({ name: "orientation", group })) : []),
      ...(needsAutomaticContinuity(input) ? continuityGroups(project, python, host).map((group) => ({ name: "continuity", group })) : []),
      ...(input.workflows.includes("knowledge") ? maksGroups(maksPath(project)).map((group) => ({ name: "knowledge", group })) : []),
    ];
    return groups.map(({ name, group }) => {
      const candidates = hooks[group.event];
      return { name, host, event: group.event, state: !validRegistry || (candidates !== undefined && !Array.isArray(candidates)) ? "unavailable" : Array.isArray(candidates) && candidates.some(group.owns) ? "present" : "missing" };
    });
  }) };
};
