import { codexManagementObservation, codexManagementSettings, codexManagementHandoff } from "@agent-plugins/adapter-codex";
import { claudeManagementObservation, claudeManagementSettings, claudeManagementHandoff } from "@agent-plugins/adapter-claude";
import { prepareManagementAssignment, decideManagementExecution, renderImplementationMode, renderManagedHandoff, type ManagementExecutionInput, type ManagementAssignment, type ManagementBrief, type ManagementOperation, type ManagementProfile, type PreparedManagementAssignment } from "@agent-plugins/workflows";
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
const completeBrief = (x: unknown): x is ManagementBrief => brief(x)
  && [x.inputs, x.exclusions, x.acceptanceCriteria, x.limits, x.reportingContract].every((items) => items.length > 0);

type Host = keyof typeof HOSTS;
type PreparationInput = { readonly host: Host; readonly profiles: ManagementProfile[]; readonly availableOperations: string[]; readonly readOperations: string[]; readonly managementOperations: string[]; readonly assignment: ManagementAssignment; readonly brief: ManagementBrief; readonly savedAssignment?: unknown; readonly verifiedRoles?: unknown };
const preparationInput = (input: unknown): input is PreparationInput => object(input) && string(input.host) && Object.hasOwn(HOSTS, input.host) && Array.isArray(input.profiles) && input.profiles.every(profile)
  && strings(input.availableOperations) && strings(input.readOperations) && strings(input.managementOperations) && input.readOperations.every((operation) => (input.availableOperations as string[]).includes(operation)) && input.managementOperations.every((operation) => (input.availableOperations as string[]).includes(operation)) && assignment(input.assignment) && brief(input.brief);
const prepare = (input: PreparationInput) => {
  const host = HOSTS[input.host];
  const excluded = ["agent-management", ...input.managementOperations];
  const available = input.availableOperations.filter((operation) => !excluded.includes(operation));
  const reads = input.readOperations.filter((operation) => available.includes(operation));
  return prepareManagementAssignment({ observe: () => host.observe(input.profiles, available as ManagementOperation[], reads as ManagementOperation[]) }, { assignment: input.assignment, brief: input.brief });
};
const savedPrepared = (x: unknown): x is PreparedManagementAssignment => object(x) && x.status === "ready"
  && object(x.brief) && completeBrief(x.brief) && assignment(x.brief.assignment)
  && [x.brief.controlsToApply, x.brief.enforcedControls, x.brief.instructionOnly].every(strings)
  && object(x.selection) && x.selection.status === "ready" && string(x.selection.binding) && tier(x.selection.tier)
  && effort(x.selection.effort) && member(["read-only", "read-write"])(x.selection.access)
  && [x.selection.operations, x.selection.controlsToApply, x.selection.enforcedControls, x.selection.instructionOnly].every(strings)
  && string(x.selection.rationale);
const entries = (value: unknown, predicate: (entry: Record<string, unknown>) => boolean): boolean => Array.isArray(value) && value.every((entry) => object(entry) && predicate(entry));
const authorization = (x: unknown): boolean => object(x) && string(x.revision) && entries(x.grants, (g) => string(g.operation) && string(g.resource));
const sameAuthorization = (a: unknown, b: unknown): boolean => object(a) && object(b) && authorization(a) && authorization(b) && a.revision === b.revision
  && JSON.stringify((a.grants as Record<string, string>[]).map((g) => [g.operation, g.resource]).sort()) === JSON.stringify((b.grants as Record<string, string>[]).map((g) => [g.operation, g.resource]).sort());
const savedAssignment = (x: unknown, execution: Record<string, unknown>, currentBrief: ManagementBrief): x is { readonly prepared: PreparedManagementAssignment } => object(x) && x.id === execution.id && x.revision === execution.revision
  && sameAuthorization(x.authorization, execution.authorization) && savedPrepared(x.prepared)
  && JSON.stringify(x.prepared.brief.acceptanceCriteria) === JSON.stringify(currentBrief.acceptanceCriteria);
const executionFields = (x: Record<string, unknown>): boolean => {
  switch (x.action) {
    case "dispatch": return Number.isSafeInteger(x.concurrencyLimit) && entries(x.active, (a) => string(a.id) && strings(a.resources));
    case "clarify": return object(x.original) && string(x.original.id) && string(x.original.revision) && authorization(x.original.authorization) && preparationInput(x.original.preparation) && string(x.original.host) && string(x.original.sessionId) && string(x.sessionId) && typeof x.unfinished === "boolean" && string(x.reason);
    case "assess": return string(x.changeRevision) && object(x.report) && string(x.report.assignmentId) && string(x.report.revision) && member(["complete", "partial", "blocked", "cancelled"])(x.report.status) && [x.report.sources, x.report.effects, x.report.checks, x.report.uncertainty].every(strings) && string(x.report.nextAction)
      && entries(x.evidence, (e) => string(e.assignmentId) && string(e.revision) && string(e.criterion) && typeof e.accepted === "boolean" && string(e.owner) && string(e.reference))
      && object(x.review) && string(x.review.assignmentId) && string(x.review.reviewerAssignmentId) && string(x.review.revision) && member(["complete", "partial", "blocked", "cancelled"])(x.review.status) && member(["pass", "fail"])(x.review.verdict) && string(x.review.reference);
    case "resume": return typeof x.interrupted === "boolean" && string(x.retryAssignmentId) && Number.isSafeInteger(x.concurrencyLimit) && entries(x.active, (a) => string(a.id) && strings(a.resources)) && entries(x.effects, (e) => string(e.id) && string(e.operation) && string(e.resource)) && entries(x.observations, (o) => string(o.assignmentId) && string(o.revision) && string(o.effectId) && member(["complete", "missing", "unknown"])(o.state) && string(o.owner) && string(o.reference));
    default: return false;
  }
};

/** Parse observations and return a host handoff, never execute a worker or advance a checkpoint. */
export const runManagement = (args: readonly string[], io: CliIo): number => {
  const usage = "Usage: agent-plugin management mode [inline|managed] | prepare <json> | next <json>. prepare fields: host, profiles, availableOperations, readOperations, managementOperations, assignment, brief. next adds execution: {action, id, revision, authorization, ...observations}. Actions: dispatch (active, concurrencyLimit), clarify (original, sessionId, unfinished, reason), assess (changeRevision, report, evidence, review), resume (interrupted, retryAssignmentId, active, concurrencyLimit, effects, observations). original contains id, revision, host, sessionId and preparation. assess and resume require top-level savedAssignment from the recorded dispatch or retry request. Optional verifiedRoles lists available Codex custom roles.";
  if (args[0] === "mode" && args.length <= 2 && (args[1] === undefined || args[1] === "inline" || args[1] === "managed")) {
    const mode = args[1] ?? "inline";
    io.out(JSON.stringify({ mode, guidance: renderImplementationMode(mode) })); return 0;
  }
  if (args[0] === "handoff" && args.length === 2 && string(args[1])) {
    const result = renderManagedHandoff(args[1]);
    io.out(JSON.stringify(result)); return result.ok ? 0 : 1;
  }
  const parsed = args.length === 2 && (args[0] === "prepare" || args[0] === "next") ? parseJson(args[1] ?? "") : null;
  const input = parsed?.ok ? parsed.value : null;
  const next = object(input) ? input.execution : undefined;
  if (!preparationInput(input) || args[0] === "next" && (!object(next) || !string(next.id) || !string(next.revision) || !authorization(next.authorization) || !executionFields(next) || (["assess", "resume"].includes(String(next.action)) && !savedAssignment(input.savedAssignment, next, input.brief))) || (object(input) && input.verifiedRoles !== undefined && !strings(input.verifiedRoles))) {
    io.err(usage); return 2;
  }
  const execution = object(next) ? next : undefined;
  const historical = execution && (execution.action === "assess" || execution.action === "resume");
  const prepared = historical && execution && savedAssignment(input.savedAssignment, execution, input.brief) ? input.savedAssignment.prepared : prepare(input);
  if (prepared.status !== "ready") { io.out(JSON.stringify(prepared)); return 1; }
  const host = HOSTS[input.host];
  if (args[0] === "prepare") { io.out(JSON.stringify({ ...prepared, nativeSettings: host.settings(prepared.selection) })); return 0; }
  if (!execution) { io.err(usage); return 2; }
  const current = { id: execution.id, revision: execution.revision, authorization: execution.authorization, prepared };
  const originalInput = object(execution.original) ? execution.original : null;
  if (originalInput && (originalInput.host !== input.host || originalInput.sessionId !== execution.sessionId || !object(originalInput.preparation) || originalInput.preparation.host !== originalInput.host)) {
    io.out(JSON.stringify({ status: "blocked", reason: "session", recovery: "Use the recorded host and session for clarification." })); return 1;
  }
  const originalPreparation = originalInput && preparationInput(originalInput.preparation) ? prepare(originalInput.preparation) : null;
  if (originalPreparation?.status === "unavailable") { io.out(JSON.stringify(originalPreparation)); return 1; }
  const original = originalInput && originalPreparation ? { id: originalInput.id, revision: originalInput.revision, authorization: originalInput.authorization, prepared: originalPreparation } : undefined;
  const decision = decideManagementExecution({ ...execution, assignment: current, ...(original === undefined ? {} : { original }) } as unknown as ManagementExecutionInput);
  if (decision.status !== "request") { io.out(JSON.stringify(decision)); return decision.status === "blocked" ? 1 : 0; }
  const request = decision.request;
  const fresh = request.kind === "retry-remaining" ? prepare({ ...input, assignment: request.assignment.prepared.brief.assignment, brief: request.assignment.prepared.brief }) : prepared;
  if (fresh.status !== "ready") { io.out(JSON.stringify(fresh)); return 1; }
  const handoffRequest = request.kind === "retry-remaining" ? { ...request, assignment: { ...request.assignment, prepared: fresh } } : request;
  const handoff = input.host === "codex" ? codexManagementHandoff(handoffRequest, strings(input.verifiedRoles) ? input.verifiedRoles : []) : claudeManagementHandoff(handoffRequest);
  io.out(JSON.stringify({ status: "request", request: handoffRequest, nativeSettings: host.settings(fresh.selection), handoff }));
  return 0;
};
