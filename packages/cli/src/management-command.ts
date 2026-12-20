import { codexManagementObservation, codexManagementSettings, codexManagementHandoff } from "@agent-plugins/adapter-codex";
import { claudeManagementObservation, claudeManagementSettings, claudeManagementHandoff } from "@agent-plugins/adapter-claude";
import { prepareManagementAssignment, decideManagementExecution, renderImplementationMode, type ManagementExecutionInput, type ManagementAssignment, type ManagementBrief, type ManagementOperation, type ManagementProfile } from "@agent-plugins/workflows";
import { parseJson } from "@agent-plugins/project";
import type { CliIo } from "./index.js";

const HOSTS = { codex: { observe: codexManagementObservation, settings: codexManagementSettings, handoff: codexManagementHandoff }, claude: { observe: claudeManagementObservation, settings: claudeManagementSettings, handoff: claudeManagementHandoff } } as const;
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

type Host = keyof typeof HOSTS;
type PreparationInput = { readonly host: Host; readonly profiles: ManagementProfile[]; readonly availableOperations: string[]; readonly readOperations: string[]; readonly managementOperations: string[]; readonly assignment: ManagementAssignment; readonly brief: ManagementBrief };
const preparationInput = (input: unknown): input is PreparationInput => object(input) && string(input.host) && Object.hasOwn(HOSTS, input.host) && Array.isArray(input.profiles) && input.profiles.every(profile)
  && strings(input.availableOperations) && strings(input.readOperations) && strings(input.managementOperations) && input.readOperations.every((operation) => (input.availableOperations as string[]).includes(operation)) && input.managementOperations.every((operation) => (input.availableOperations as string[]).includes(operation)) && assignment(input.assignment) && brief(input.brief);
const prepare = (input: PreparationInput) => {
  const host = HOSTS[input.host];
  const excluded = ["agent-management", ...input.managementOperations];
  const available = input.availableOperations.filter((operation) => !excluded.includes(operation));
  const reads = input.readOperations.filter((operation) => available.includes(operation));
  return prepareManagementAssignment({ observe: () => host.observe(input.profiles, available as ManagementOperation[], reads as ManagementOperation[]) }, { assignment: input.assignment, brief: input.brief });
};
const entries = (value: unknown, predicate: (entry: Record<string, unknown>) => boolean): boolean => Array.isArray(value) && value.every((entry) => object(entry) && predicate(entry));
const authorization = (x: unknown): boolean => object(x) && string(x.revision) && entries(x.grants, (g) => string(g.operation) && string(g.resource));
const executionFields = (x: Record<string, unknown>): boolean => {
  switch (x.action) {
    case "dispatch": return Number.isSafeInteger(x.concurrencyLimit) && entries(x.active, (a) => string(a.id) && strings(a.resources));
    case "clarify": return object(x.original) && string(x.original.id) && string(x.original.revision) && authorization(x.original.authorization) && preparationInput(x.original.preparation) && string(x.sessionId) && typeof x.unfinished === "boolean" && string(x.reason);
    case "assess": return object(x.report) && string(x.report.assignmentId) && string(x.report.revision) && member(["complete", "partial", "blocked", "cancelled"])(x.report.status) && [x.report.sources, x.report.effects, x.report.checks, x.report.uncertainty].every(strings) && string(x.report.nextAction)
      && entries(x.evidence, (e) => string(e.assignmentId) && string(e.revision) && string(e.criterion) && typeof e.accepted === "boolean" && string(e.owner) && string(e.reference))
      && object(x.review) && string(x.review.assignmentId) && string(x.review.reviewerAssignmentId) && string(x.review.revision) && member(["complete", "partial", "blocked", "cancelled"])(x.review.status) && member(["pass", "fail"])(x.review.verdict) && string(x.review.reference);
    case "resume": return typeof x.interrupted === "boolean" && string(x.retryAssignmentId) && Number.isSafeInteger(x.concurrencyLimit) && entries(x.active, (a) => string(a.id) && strings(a.resources)) && entries(x.effects, (e) => string(e.id) && string(e.operation) && string(e.resource)) && entries(x.observations, (o) => string(o.assignmentId) && string(o.revision) && string(o.effectId) && member(["complete", "missing", "unknown"])(o.state) && string(o.owner) && string(o.reference));
    default: return false;
  }
};

/** Parse observations and return a host handoff, never execute a worker or advance a checkpoint. */
export const runManagement = (args: readonly string[], io: CliIo): number => {
  const usage = "Usage: agent-plugin management mode [inline|managed] | prepare <json> | next <json>. prepare fields: host, profiles, availableOperations, readOperations, managementOperations, assignment, brief. next adds execution: {action, id, revision, authorization, ...observations}. Actions: dispatch (active, concurrencyLimit), clarify (original, sessionId, unfinished, reason), assess (report, evidence, review), resume (interrupted, retryAssignmentId, active, concurrencyLimit, effects, observations). original contains id, revision and preparation (the original prepare fields).";
  if (args[0] === "mode" && args.length <= 2 && (args[1] === undefined || args[1] === "inline" || args[1] === "managed")) {
    const mode = args[1] ?? "inline";
    io.out(JSON.stringify({ mode, guidance: renderImplementationMode(mode) })); return 0;
  }
  const parsed = args.length === 2 && (args[0] === "prepare" || args[0] === "next") ? parseJson(args[1] ?? "") : null;
  const input = parsed?.ok ? parsed.value : null;
  const next = object(input) ? input.execution : undefined;
  if (!preparationInput(input) || args[0] === "next" && (!object(next) || !string(next.id) || !string(next.revision) || !authorization(next.authorization) || !executionFields(next))) {
    io.err(usage); return 2;
  }
  const prepared = prepare(input);
  if (prepared.status !== "ready") { io.out(JSON.stringify(prepared)); return 1; }
  const host = HOSTS[input.host];
  if (args[0] === "prepare") { io.out(JSON.stringify({ ...prepared, nativeSettings: host.settings(prepared.selection) })); return 0; }
  const execution = (input as PreparationInput & { readonly execution: Record<string, unknown> }).execution;
  const current = { id: execution.id, revision: execution.revision, authorization: execution.authorization, prepared };
  const originalInput = object(execution.original) ? execution.original : null;
  const originalPreparation = originalInput && preparationInput(originalInput.preparation) ? prepare(originalInput.preparation) : null;
  if (originalPreparation?.status === "unavailable") { io.out(JSON.stringify(originalPreparation)); return 1; }
  const original = originalInput && originalPreparation ? { id: originalInput.id, revision: originalInput.revision, authorization: originalInput.authorization, prepared: originalPreparation } : undefined;
  const decision = decideManagementExecution({ ...execution, assignment: current, ...(original === undefined ? {} : { original }) } as unknown as ManagementExecutionInput);
  const request = decision.status === "request" ? decision.request : undefined;
  io.out(JSON.stringify(decision.status === "request" && request ? { status: "request", request, ...(request.kind === "retry-remaining" && request.effects.length === 0 ? { handoff: { context: "No effects remain to retry; collect the report and verify acceptance evidence." } } : { nativeSettings: host.settings(prepared.selection), handoff: host.handoff(request) }) } : decision));
  return decision.status === "blocked" ? 1 : 0;
};
