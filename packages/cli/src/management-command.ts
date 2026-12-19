import { codexManagementObservation, codexManagementSettings } from "@agent-plugins/adapter-codex";
import { claudeManagementObservation, claudeManagementSettings } from "@agent-plugins/adapter-claude";
import { prepareManagementAssignment, type ManagementAssignment, type ManagementBrief, type ManagementOperation, type ManagementProfile } from "@agent-plugins/workflows";
import { parseJson } from "@agent-plugins/project";
import type { CliIo } from "./index.js";

const HOSTS = { codex: { observe: codexManagementObservation, settings: codexManagementSettings }, claude: { observe: claudeManagementObservation, settings: claudeManagementSettings } } as const;
const object = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const string = (x: unknown): x is string => typeof x === "string" && x.trim().length > 0;
const strings = (x: unknown): x is string[] => Array.isArray(x) && x.every(string);
const member = (values: readonly string[]) => (x: unknown): x is string => string(x) && values.includes(x);
const members = (values: readonly string[]) => (x: unknown): boolean => Array.isArray(x) && x.every(member(values));
const tier = member(["fast", "balanced", "deep"]);
const effort = member(["low", "medium", "high"]);
const profile = (x: unknown): x is ManagementProfile => object(x) && string(x.id) && tier(x.tier)
  && typeof x.available === "boolean" && typeof x.qualified === "boolean" && members(["low", "medium", "high"])(x.efforts)
  && typeof x.cost === "number" && Number.isFinite(x.cost) && x.cost >= 0 && typeof x.preference === "number" && Number.isFinite(x.preference);
const assignment = (x: unknown): x is ManagementAssignment => object(x) && member(["upf-discovery", "upf-implementer", "upf-reviewer", "upf-knowledge"])(x.role)
  && effort(x.effort) && typeof x.trivial === "boolean" && members(["fast", "balanced", "deep"])(x.allowedTiers)
  && typeof x.maximumCost === "number" && Number.isFinite(x.maximumCost) && x.maximumCost >= 0 && strings(x.operations)
  && strings(x.requiredEnforcedControls) && (x.ownedResources === undefined || strings(x.ownedResources))
  && (x.approvedGrants === undefined || Array.isArray(x.approvedGrants) && x.approvedGrants.every((g: unknown) => object(g) && string(g.operation) && string(g.resource)));
const brief = (x: unknown): x is ManagementBrief => object(x) && string(x.objective)
  && [x.inputs, x.exclusions, x.acceptanceCriteria, x.limits, x.reportingContract].every(strings);

/** Parse caller-supplied observations at the CLI boundary and prepare without dispatch. */
export const runManagement = (args: readonly string[], io: CliIo): number => {
  const usage = "Usage: agent-plugin management prepare <json> (fields: host, profiles, availableOperations, readOperations, managementOperations, assignment, brief)";
  const parsed = args.length === 2 && args[0] === "prepare" ? parseJson(args[1] ?? "") : null;
  const input = parsed?.ok ? parsed.value : null;
  if (!object(input) || !string(input.host) || !Object.hasOwn(HOSTS, input.host) || !Array.isArray(input.profiles) || !input.profiles.every(profile)
    || !strings(input.availableOperations) || !strings(input.readOperations) || !strings(input.managementOperations) || !input.readOperations.every((operation) => (input.availableOperations as string[]).includes(operation)) || !input.managementOperations.every((operation) => (input.availableOperations as string[]).includes(operation)) || !assignment(input.assignment) || !brief(input.brief)) {
    io.err(usage); return 2;
  }
  const host = HOSTS[input.host as keyof typeof HOSTS];
  const excluded = ["agent-management", ...input.managementOperations];
  const available = input.availableOperations.filter((operation) => !excluded.includes(operation));
  const reads = input.readOperations.filter((operation) => available.includes(operation));
  const result = prepareManagementAssignment({ observe: () => host.observe(input.profiles as ManagementProfile[], available as ManagementOperation[], reads as ManagementOperation[]) }, { assignment: input.assignment, brief: input.brief });
  io.out(JSON.stringify(result.status === "ready" ? { ...result, nativeSettings: host.settings(result.selection) } : result));
  return result.status === "ready" ? 0 : 1;
};
