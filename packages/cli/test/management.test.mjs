import assert from "node:assert/strict";
import test from "node:test";
import { run } from "../dist/index.js";

const request = {
  host: "codex",
  profiles: [{ id: "profile-a", tier: "fast", available: true, qualified: true, efforts: ["medium"], cost: 1, preference: 0 }],
  availableOperations: ["read"],
  readOperations: ["read"],
  managementOperations: [],
  assignment: { role: "upf-discovery", effort: "medium", trivial: false, allowedTiers: ["fast"], maximumCost: 2, operations: ["read"], requiredEnforcedControls: [] },
  brief: { objective: "Inspect the source", inputs: ["source"], exclusions: ["edits"], acceptanceCriteria: ["cite evidence"], limits: ["read only"], reportingContract: ["report findings"] },
};
const prepare = (input) => {
  const output = [];
  const errors = [];
  const code = run(["management", "prepare", JSON.stringify(input)], { out: (x) => output.push(x), err: (x) => errors.push(x), cwd: () => ".", claudeState: () => "." });
  return { code, value: output.length ? JSON.parse(output[0]) : undefined, errors };
};

test("host adapters prepare profile swaps without dispatch and disclose instruction-only limits", () => {
  const first = prepare(request);
  const second = prepare({ ...request, host: "claude", profiles: [{ ...request.profiles[0], id: "profile-b" }] });
  assert.equal(first.code, 0);
  assert.equal(first.value.nativeSettings.model, "profile-a");
  assert.equal(first.value.nativeSettings.model_reasoning_effort, "medium");
  assert.equal(second.code, 0);
  assert.equal(second.value.nativeSettings.model, "profile-b");
  assert.deepEqual(second.value.nativeSettings.disallowedTools, ["Agent"]);
  assert.deepEqual(second.value.nativeSettings.tools, ["Read", "Grep", "Glob"]);
  assert.deepEqual(first.value.brief.instructionOnly, ["no-agent-management", "read-only"]);
  assert.deepEqual(second.value.brief.instructionOnly, first.value.brief.instructionOnly);
});

test("unavailable profiles and required enforcement stop preparation", () => {
  const missing = prepare({ ...request, profiles: [{ ...request.profiles[0], qualified: false }] });
  assert.equal(missing.code, 1);
  assert.equal(missing.value.reason, "profile");
  const control = prepare({ ...request, assignment: { ...request.assignment, requiredEnforcedControls: ["read-only"] } });
  assert.equal(control.value.reason, "control");
  assert.equal(control.value.nativeSettings, undefined);
});

test("invalid external observations fail before reaching the resolver", () => {
  assert.equal(prepare({ ...request, host: "toString" }).code, 2);
  assert.equal(prepare({ ...request, profiles: [{ ...request.profiles[0], tier: "unknown" }] }).code, 2);
  assert.equal(prepare({ ...request, readOperations: ["unknown"] }).code, 2);
});

test("semantic operations and management exclusions pass through the CLI boundary", () => {
  const common = { ...request, availableOperations: ["catalog.query", "tracker.update", "continuity.checkpoint", "agents.spawn"], readOperations: ["catalog.query", "agents.spawn"], managementOperations: ["agents.spawn"] };
  assert.equal(prepare({ ...common, assignment: { ...request.assignment, operations: ["catalog.query"] } }).code, 0);
  assert.equal(prepare({ ...common, assignment: { ...request.assignment, operations: ["agents.spawn"] } }).value.reason, "permission");
  const knowledge = { ...common, host: "claude", profiles: [{ ...request.profiles[0], tier: "deep" }], assignment: { ...request.assignment, role: "upf-knowledge", allowedTiers: ["deep"], operations: ["tracker.update", "continuity.checkpoint"], ownedResources: ["item", "journal"], approvedGrants: [{ operation: "tracker.update", resource: "item" }, { operation: "continuity.checkpoint", resource: "journal" }] } };
  const prepared = prepare(knowledge);
  assert.equal(prepared.code, 0);
  assert.equal(prepared.value.nativeSettings.tools, undefined);
});

const next = (input) => {
  const output = []; const errors = [];
  const code = run(['management', 'next', JSON.stringify(input)], { out: (x) => output.push(x), err: (x) => errors.push(x), cwd: () => '.', claudeState: () => '.' });
  return { code, value: output.length ? JSON.parse(output[0]) : undefined, errors };
};
const writeRequest = {
  ...request,
  profiles: [{ ...request.profiles[0], tier: 'balanced' }],
  availableOperations: ['read', 'write'],
  assignment: { ...request.assignment, role: 'upf-implementer', allowedTiers: ['balanced'], operations: ['read', 'write'], ownedResources: ['a', 'b'], approvedGrants: [{ operation: 'write', resource: 'a' }, { operation: 'write', resource: 'b' }] },
};
const authorization = { revision: 'rev-1', grants: writeRequest.assignment.approvedGrants };
const execution = { action: 'dispatch', id: 'task-1', revision: 'rev-1', authorization, active: [], concurrencyLimit: 2 };
const savedAssignment = next({ ...writeRequest, execution }).value.request.assignment;

test('managed dispatch derives preparation and returns native handoff; authority and ownership are checked', () => {
  const result = next({ ...writeRequest, execution });
  assert.equal(result.value.request.kind, 'fresh-assignment');
  assert.equal(result.value.handoff.tool, 'collaboration.spawn_agent');
  assert.equal(result.value.handoff.arguments.task_name, 'upf_task_1');
  assert.equal(result.value.handoff.arguments.fork_turns, 'none');
  assert.equal(result.value.handoff.arguments.agent_type, 'worker');
  assert.equal(next({ ...writeRequest, verifiedRoles: ['upf-implementer'], execution }).value.handoff.arguments.agent_type, 'upf-implementer');
  assert.equal(result.value.handoff.arguments.model, 'profile-a');
  assert.equal(result.value.handoff.arguments.reasoning_effort, 'medium');
  assert.match(result.value.handoff.arguments.message, /Do not delegate/);
  assert.equal(result.value.nativeSettings.model, 'profile-a');
  assert.equal(next({ ...writeRequest, execution: { ...execution, authorization: { ...authorization, revision: 'old' } } }).value.reason, 'permission');
  assert.equal(next({ ...writeRequest, execution: { ...execution, active: [{ id: 'other', resources: ['a'] }] } }).value.reason, 'ownership');
  assert.equal(next({ ...writeRequest, profiles: [], execution }).value.reason, 'profile');
});

test('retry uses owner readback, fresh id and the remaining approved scope', () => {
  const effects = [{ id: 'one', operation: 'write', resource: 'a' }, { id: 'two', operation: 'write', resource: 'b' }];
  const observations = effects.map((item, index) => ({ assignmentId: 'task-1', revision: 'rev-1', effectId: item.id, state: index ? 'missing' : 'complete', owner: 'owner', reference: 'receipt' }));
  const resume = { ...execution, action: 'resume', interrupted: true, retryAssignmentId: 'task-2', effects, observations };
  const result = next({ ...writeRequest, host: 'claude', savedAssignment, execution: resume });
  assert.equal(result.value.handoff.tool, 'Agent');
  assert.equal(result.value.handoff.arguments.subagent_type, 'upf-implementer');
  assert.match(result.value.handoff.arguments.prompt, /write.*b/);
  assert.deepEqual(result.value.request.effects, [effects[1]]);
  assert.deepEqual(result.value.request.assignment.prepared.brief.assignment.ownedResources, ['b']);
  assert.equal(next({ ...writeRequest, savedAssignment, execution: { ...resume, observations: observations.slice(0, 1) } }).value.reason, 'readback');
  assert.equal(next({ ...writeRequest, savedAssignment, execution: { ...resume, retryAssignmentId: 'task-1' } }).value.reason, 'assignment');
  const complete = observations.map((item) => ({ ...item, state: 'complete' }));
  assert.equal(next({ ...writeRequest, profiles: [], savedAssignment, execution: { ...resume, observations: complete } }).value.status, 'reconciled');
  assert.equal(next({ ...writeRequest, profiles: [], savedAssignment, execution: resume }).value.reason, 'profile');
});

test('assessment requires a passing independent review and accepted evidence', () => {
  const report = { assignmentId: 'task-1', revision: 'change-1', status: 'complete', sources: ['plan'], effects: ['a'], checks: ['test'], uncertainty: ['none'], nextAction: 'review' };
  const review = { assignmentId: 'task-1', reviewerAssignmentId: 'review-1', revision: 'change-1', status: 'complete', verdict: 'pass', reference: 'review' };
  const evidence = [{ assignmentId: 'task-1', revision: 'change-1', criterion: 'cite evidence', accepted: true, owner: 'checkpoint', reference: 'receipt' }];
  const assess = { ...execution, action: 'assess', changeRevision: 'change-1', report, review, evidence };
  assert.equal(next({ ...writeRequest, savedAssignment, profiles: [], execution: assess }).value.status, 'advance');
  assert.equal(next({ ...writeRequest, savedAssignment, execution: { ...assess, review: { ...review, verdict: 'fail' } } }).value.reason, 'review');
  assert.equal(next({ ...writeRequest, savedAssignment, execution: { ...assess, evidence: [] } }).value.reason, 'acceptance');
  assert.equal(next({ ...writeRequest, savedAssignment, execution: { ...assess, review: { ...review, revision: 'rev-1' } } }).value.reason, 'review');
  assert.equal(next({ ...writeRequest, savedAssignment: {}, execution: assess }).code, 2);
  assert.equal(next({ ...writeRequest, savedAssignment, execution: { ...assess, authorization: { ...authorization, revision: 'old' } } }).code, 2);
  assert.equal(next({ ...writeRequest, savedAssignment: { ...savedAssignment, id: 'other' }, execution: assess }).code, 2);
  assert.equal(next({ ...writeRequest, savedAssignment: { ...savedAssignment, revision: 'old' }, execution: assess }).code, 2);
  assert.equal(next({ ...writeRequest, savedAssignment: { ...savedAssignment, authorization: { ...authorization, grants: [] } }, execution: assess }).code, 2);
  assert.equal(next({ ...writeRequest, savedAssignment: { ...savedAssignment, prepared: { ...savedAssignment.prepared, brief: { ...savedAssignment.prepared.brief, acceptanceCriteria: [] } } }, execution: assess }).code, 2);
  assert.equal(next({ ...writeRequest, savedAssignment: { ...savedAssignment, prepared: { ...savedAssignment.prepared, brief: { ...savedAssignment.prepared.brief, inputs: [] } } }, execution: assess }).code, 2);
  assert.equal(next({ ...writeRequest, brief: { ...writeRequest.brief, acceptanceCriteria: ['different'] }, savedAssignment, execution: assess }).code, 2);
});

test('clarification targets only an unchanged unfinished assignment', () => {
  const clarify = { ...execution, action: 'clarify', original: { id: execution.id, revision: execution.revision, authorization, preparation: writeRequest, host: 'codex', sessionId: 'agent-1' }, sessionId: 'agent-1', unfinished: true, reason: 'Clarify scope' };
  const result = next({ ...writeRequest, execution: clarify });
  assert.equal(result.value.handoff.tool, 'collaboration.followup_task');
  assert.equal(result.value.handoff.arguments.target, 'agent-1');
  assert.equal(next({ ...writeRequest, execution: { ...clarify, original: { ...clarify.original, revision: 'old' } } }).value.reason, 'scope-changed');
  assert.equal(next({ ...writeRequest, host: 'claude', execution: clarify }).value.reason, 'session');
  assert.equal(next({ ...writeRequest, execution: { ...clarify, sessionId: 'other' } }).value.reason, 'session');
  const claude = next({ ...writeRequest, host: 'claude', execution: { ...clarify, original: { ...clarify.original, host: 'claude', preparation: { ...writeRequest, host: 'claude' } } } });
  assert.equal(claude.value.handoff.tool, 'SendMessage');
  assert.equal(claude.value.handoff.arguments.to, 'agent-1');
  assert.equal(typeof claude.value.handoff.arguments.message, 'string');
});

test('mode defaults to inline and selects managed guidance explicitly', () => {
  const output = [];
  const io = { out: (x) => output.push(x), err: () => {}, cwd: () => '.', claudeState: () => '.' };
  assert.equal(run(['management', 'mode'], io), 0);
  assert.equal(JSON.parse(output.pop()).mode, 'inline');
  assert.equal(run(['management', 'mode', 'managed'], io), 0);
  assert.equal(JSON.parse(output.pop()).mode, 'managed');
});
