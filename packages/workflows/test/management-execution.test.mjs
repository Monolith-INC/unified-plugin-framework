import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { decideManagementExecution, prepareManagementAssignment } from '../dist/index.js';

const prepared = prepareManagementAssignment({ observe: () => ({
  profiles: [{ id: 'qualified', tier: 'balanced', available: true, qualified: true, efforts: ['medium'], cost: 1, preference: 1 }],
  availableControls: [], availableOperations: ['read', 'write'],
}) }, { assignment: { role: 'upf-implementer', effort: 'medium', trivial: false, allowedTiers: ['balanced'], maximumCost: 2, operations: ['read', 'write'], requiredEnforcedControls: [], ownedResources: ['a', 'b'], approvedGrants: [{ operation: 'write', resource: 'a' }, { operation: 'write', resource: 'b' }] }, brief: { objective: 'Implement plan', inputs: ['approved plan'], exclusions: ['publish'], acceptanceCriteria: ['criterion'], limits: ['two workers'], reportingContract: ['evidence'] } });
assert.equal(prepared.status, 'ready');
const assignment = { id: 'task-1', revision: 'rev-1', authorization: { revision: 'rev-1', grants: [{ operation: 'write', resource: 'a' }, { operation: 'write', resource: 'b' }] }, prepared };
const decide = (input) => decideManagementExecution(input);

test('fresh dispatch respects resource ownership and concurrency; only unchanged unfinished work can continue', () => {
  const dispatch = { action: 'dispatch', assignment, active: [], concurrencyLimit: 2 };
  assert.equal(decide(dispatch).request.kind, 'fresh-assignment');
  assert.equal(decide({ ...dispatch, active: [{ id: 'other', resources: ['a'] }] }).reason, 'ownership');
  assert.equal(decide({ ...dispatch, concurrencyLimit: 1, active: [{ id: 'other', resources: ['c'] }] }).reason, 'concurrency');
  const clarify = { action: 'clarify', original: assignment, assignment, sessionId: 'session', unfinished: true, reason: 'resolve ambiguity' };
  assert.equal(decide(clarify).request.kind, 'clarification');
  assert.equal(decide({ ...clarify, assignment: { ...assignment, revision: 'rev-2' } }).reason, 'scope-changed');
  assert.equal(decide({ ...clarify, unfinished: false }).reason, 'clarification');
});

test('checkpoint advances only with a complete report, independent passing review and native acceptance of the same revision', () => {
  const report = { assignmentId: 'task-1', revision: 'rev-1', status: 'complete', sources: ['plan'], effects: ['a'], checks: ['tests'], uncertainty: ['none'], nextAction: 'review' };
  const review = { assignmentId: 'task-1', reviewerAssignmentId: 'review-1', revision: 'rev-1', status: 'complete', verdict: 'pass', reference: 'review receipt' };
  const evidence = [{ assignmentId: 'task-1', revision: 'rev-1', criterion: 'criterion', accepted: true, owner: 'checkpoint adapter', reference: 'receipt' }];
  const input = { action: 'assess', assignment, report, review, evidence };
  assert.equal(decide(input).status, 'advance');
  assert.equal(decide({ ...input, report: { ...report, revision: 'old' } }).reason, 'report');
  assert.equal(decide({ ...input, review: { ...review, reviewerAssignmentId: 'task-1' } }).reason, 'review');
  assert.equal(decide({ ...input, review: { ...review, verdict: 'fail' } }).reason, 'review');
  assert.equal(decide({ ...input, evidence: [{ ...evidence[0], revision: 'old' }] }).reason, 'acceptance');
});

test('after interruption the host reads back each write and retries only missing authorized effects', () => {
  const effects = [{ id: 'write-a', operation: 'write', resource: 'a' }, { id: 'write-b', operation: 'write', resource: 'b' }];
  const observations = effects.map((effect, index) => ({ assignmentId: 'task-1', revision: 'rev-1', effectId: effect.id, state: index === 0 ? 'complete' : 'missing', owner: 'native adapter', reference: 'readback' }));
  const input = { action: 'resume', assignment, interrupted: true, retryAssignmentId: 'task-2', active: [], concurrencyLimit: 1, effects, observations };
  assert.deepEqual(decide(input).request.effects, [effects[1]]);
  assert.equal(decide(input).request.assignment.id, 'task-2');
  assert.deepEqual(decide(input).request.assignment.prepared.brief.assignment.ownedResources, ['b']);
  assert.deepEqual(decide(input).request.assignment.authorization.grants, [{ operation: 'write', resource: 'b' }]);
  assert.equal(decide({ ...input, retryAssignmentId: 'task-1' }).reason, 'assignment');
  assert.equal(decide({ ...input, active: [{ id: 'other', resources: ['b'] }], concurrencyLimit: 2 }).reason, 'ownership');
  assert.equal(decide({ ...input, observations: observations.slice(0, 1) }).reason, 'readback');
  assert.equal(decide({ ...input, observations: observations.map((item) => ({ ...item, revision: 'old' })) }).reason, 'readback');
  assert.equal(decide({ ...input, effects: [...effects, { id: 'write-c', operation: 'write', resource: 'c' }] }).reason, 'permission');
  assert.equal(decide({ ...input, assignment: { ...assignment, revision: 'rev-2' } }).reason, 'permission');
});
