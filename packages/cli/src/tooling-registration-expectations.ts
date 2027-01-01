import type { HostName } from "./host-names.js";
import { isDeepStrictEqual } from "node:util";
import { continuityOwnerGroup, type ContinuityOwnerContext } from "./tooling-owner-continuity.js";
import { join } from "node:path";
import { object, parseJson } from "@agent-plugins/project";
import { readConfinedText } from "./tooling-files.js";
import { forHost, parseBootstrap } from "./tooling-input.js";
import { needsOrientation, orientationGroups } from "./tooling-orientation.js";
import { continuityGroups, needsAutomaticContinuity } from "./tooling-continuity.js";
import { maksGroups, maksPath } from "./tooling-runtime.js";
import { selectHookRegistry, type RegistrationSource } from "./tooling-registration-sources.js";
import { WORKFLOW_SERVERS, needsNativeCodex, requestsNativeWorkflows } from "./tooling-native-codex.js";
import { codexDiscoveryRegistration } from "@agent-plugins/adapter-codex";

export const readExpectationPlan = async (project: string, python: string) => {
  const raw = await readConfinedText(project, join(project, ".upf-tools/setup-plan.json"), python);
  const json = raw.ok && raw.value !== null ? parseJson(raw.value) : null;
  return json?.ok ? parseBootstrap(json.value) : null;
};

type ExpectationPlan = Awaited<ReturnType<typeof readExpectationPlan>>;

export const mcpExpectations = (project: string, python: string, sources: readonly RegistrationSource[], plan: ExpectationPlan, applicable = true, verifiedWorkflowHosts: readonly HostName[] = []) => {
  if (!plan?.ok) return { status: "unavailable", expectations: [] };
  return { status: "available", expectations: plan.value.hosts.flatMap((host) => {
    const input = forHost(plan.value, host);
    const names = [...(requestsNativeWorkflows(input) ? WORKFLOW_SERVERS : []),
      ...(host === "codex" && input.workflows.includes("discovery") && input.consent.codexQuestions ? [codexDiscoveryRegistration(project, process.execPath, join(project, ".upf-tools/bin/agent-plugin"), python).name] : [])];
    const source = sources.find((item) => item.host === host && item.path === join(project, host === "codex" ? ".codex/config.toml" : ".mcp.json"));
    const key = host === "codex" ? "mcp_servers" : "mcpServers";
    const document = source?.status === "parsed" && object(source.value) ? source.value : null;
    const registry = document && object(document[key]) ? document[key] : {};
    const valid = source?.status === "absent" || (document !== null && (document[key] === undefined || object(document[key])));
    return names.map((name) => {
      const owner=WORKFLOW_SERVERS.some(server=>server===name);
      const supported=!owner||applicable&&needsNativeCodex(input);
      const state=!supported?"not-supported":!valid?"unavailable":Object.hasOwn(registry,name)?"present":"missing";
      return {host,name,state,...(owner?{ownerVerified:supported&&state==="present"&&verifiedWorkflowHosts.includes(host)}:{})};
    });
  }) };
};

export const registrationExpectations = (project: string, python: string, sources: readonly RegistrationSource[], plan: ExpectationPlan, nativeContinuity: readonly ContinuityOwnerContext[] = [], verifiedKnowledgeHosts: readonly HostName[] = []) => {
  if (!plan?.ok) return { status: "unavailable", expectations: [] };
  return { status: "available", expectations: plan.value.hosts.flatMap((host) => {
    const input = forHost(plan.value, host);
    const registry = selectHookRegistry(project, host, sources);
    const source = registry.status === "available" ? registry.source : undefined;
    const hooks = source?.status === "parsed" && object(source.value) && object(source.value.hooks) ? source.value.hooks : {};
    const groups = [
      ...(needsOrientation(input) ? orientationGroups(project, python).map((group) => ({ name: "orientation", group })) : []),
      ...(needsAutomaticContinuity(input) ? continuityGroups(project, python, host).map((group) => {
        const native=nativeContinuity.find(context=>context.host===host);
        return {name:"continuity",group:native===undefined?group:{...group,owns:(candidate:unknown)=>isDeepStrictEqual(candidate,continuityOwnerGroup(native))}};
      }) : []),
      ...(input.workflows.includes("knowledge") ? maksGroups(maksPath(project),host).map((group) => ({ name: "knowledge", group })) : []),
    ];
    return groups.map(({ name, group }) => {
      const candidates = hooks[group.event];
      const matches = Array.isArray(candidates) ? candidates.filter(group.owns).length : 0;
      const state=registry.status !== "available" || (candidates !== undefined && !Array.isArray(candidates)) || matches > 1 ? "unavailable" : matches === 1 ? "present" : "missing";
      return {name,host,event:group.event,state,...(name==="orientation"?{}:{ownerVerified:state==="present"&&(name==="knowledge"?verifiedKnowledgeHosts.includes(host):nativeContinuity.some(context=>context.host===host))})};
    });
  }) };
};
