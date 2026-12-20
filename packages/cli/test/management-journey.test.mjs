import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { run } from '../dist/index.js';

const invoke = (root, action, input) => {
  const output = [];
  const errors = [];
  const code = run(['management', action, JSON.stringify(input)], { out: (line) => output.push(line), err: (line) => errors.push(line), cwd: () => root, claudeState: () => root });
  return { code, value: output.length ? JSON.parse(output[0]) : undefined, errors };
};
const contents = { 'first.txt': 'first approved effect\n', 'second.txt': 'second approved effect\n' };
const effects = Object.keys(contents).map((resource, index) => ({ id: `effect-${index + 1}`, operation: 'write', resource }));
const grants = effects.map(({ operation, resource }) => ({ operation, resource }));
const planRevision = 'approved-plan-1';
const authorization = { revision: planRevision, grants };
const input = {
  host: 'codex',
  profiles: [{ id: 'worker-profile', tier: 'balanced', available: true, qualified: true, efforts: ['medium'], cost: 1, preference: 0 }],
  availableOperations: ['read', 'write'], readOperations: ['read'], managementOperations: [],
  assignment: { role: 'upf-implementer', effort: 'medium', trivial: false, allowedTiers: ['balanced'], maximumCost: 2, operations: ['read', 'write'], requiredEnforcedControls: [], ownedResources: effects.map(({ resource }) => resource), approvedGrants: grants },
  brief: { objective: 'Write two bounded files', inputs: ['approved plan'], exclusions: ['other writes'], acceptanceCriteria: ['both files have approved content'], limits: ['only approved resources'], reportingContract: ['report observed effects'] },
};
const execution = { id: 'task-1', revision: planRevision, authorization, active: [], concurrencyLimit: 1 };
const revisionOf = (root) => createHash('sha256').update(effects.map(({ resource }) => `${resource}\0${readFileSync(join(root, resource), 'utf8')}`).join('\0')).digest('hex');

// This is a simulated host: it consumes the returned scope; no agent is dispatched.
const writeEffect = (root, effect) => writeFileSync(join(root, effect.resource), contents[effect.resource], { flag: 'wx' });
const observe = (root, effect) => ({ assignmentId: 'task-1', revision: planRevision, effectId: effect.id, state: existsSync(join(root, effect.resource)) && readFileSync(join(root, effect.resource), 'utf8') === contents[effect.resource] ? 'complete' : 'missing', owner: 'file-owner', reference: join(root, effect.resource) });

test('managed journey resumes only the missing write and verifies the resulting change', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'upf-management-journey-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const prepared = invoke(root, 'prepare', input);
  assert.equal(prepared.code, 0, prepared.errors.join('\n'));
  const dispatch = invoke(root, 'next', { ...input, execution: { ...execution, action: 'dispatch' } });
  assert.equal(dispatch.value.request.kind, 'fresh-assignment');
  assert.equal(dispatch.value.handoff.tool, 'collaboration.spawn_agent');
  assert.deepEqual(dispatch.value.request.assignment.prepared.brief.assignment.ownedResources, effects.map(({ resource }) => resource));
  writeEffect(root, effects[0]);
  // The test's checkpoint owner records the interruption; file readback is authoritative for effects.
  const checkpointPath = join(root, 'interruption.json');
  writeFileSync(checkpointPath, JSON.stringify({ assignmentId: execution.id, revision: planRevision, interrupted: true, effects }));
  const checkpoint = JSON.parse(readFileSync(checkpointPath, 'utf8'));
  const observations = checkpoint.effects.map((effect) => observe(root, effect));
  assert.deepEqual(observations.map(({ state }) => state), ['complete', 'missing']);
  const resumeExecution = { ...execution, action: 'resume', interrupted: checkpoint.interrupted, retryAssignmentId: 'task-2', effects: checkpoint.effects, observations };
  const retry = invoke(root, 'next', { ...input, savedAssignment: dispatch.value.request.assignment, execution: resumeExecution });
  assert.equal(retry.code, 0, JSON.stringify(retry));
  assert.equal(retry.value.request.kind, 'retry-remaining');
  assert.deepEqual(retry.value.request.effects, [effects[1]]);
  assert.deepEqual(retry.value.request.assignment.prepared.brief.assignment.ownedResources, ['second.txt']);
  retry.value.request.effects.forEach((effect) => writeEffect(root, effect));
  assert.equal(readFileSync(join(root, 'first.txt'), 'utf8'), contents['first.txt']);
  assert.equal(readFileSync(join(root, 'second.txt'), 'utf8'), contents['second.txt']);
  const reconciled = invoke(root, 'next', { ...input, savedAssignment: dispatch.value.request.assignment, execution: { ...resumeExecution, observations: effects.map((effect) => observe(root, effect)) } });
  assert.equal(reconciled.value.status, 'reconciled');

  const changeRevision = revisionOf(root);
  assert.notEqual(changeRevision, planRevision);
  // The reviewer and acceptance owner independently read both resulting files.
  const reviewed = effects.every((effect) => observe(root, effect).state === 'complete');
  assert.equal(reviewed, true);
  const report = { assignmentId: 'task-2', revision: changeRevision, status: 'complete', sources: ['approved plan'], effects: ['second.txt'], checks: ['file readback'], uncertainty: ['none'], nextAction: 'verify acceptance' };
  const review = { assignmentId: 'task-2', reviewerAssignmentId: 'review-1', revision: changeRevision, status: 'complete', verdict: reviewed ? 'pass' : 'fail', reference: 'independent file review' };
  const evidence = [{ assignmentId: 'task-2', revision: changeRevision, criterion: input.brief.acceptanceCriteria[0], accepted: effects.every((effect) => observe(root, effect).state === 'complete'), owner: 'file-owner', reference: 'independent file readback' }];
  const retryAssignment = retry.value.request.assignment;
  const assessExecution = { action: 'assess', id: retryAssignment.id, revision: planRevision, authorization: retryAssignment.authorization, changeRevision, report, review, evidence };
  const assessment = invoke(root, 'next', { ...input, savedAssignment: retryAssignment, execution: assessExecution });
  assert.equal(assessment.value.status, 'advance', JSON.stringify(assessment));
  assert.equal(assessment.value.revision, changeRevision);
  const staleReview = invoke(root, 'next', { ...input, savedAssignment: retryAssignment, execution: { ...assessExecution, review: { ...review, revision: planRevision } } });
  assert.equal(staleReview.value.reason, 'review');
});

// Optional integration with the installed Agent Continuity runtime, without a Git checkout.
test('installed Continuity records and restores an interrupted assignment', { skip: !process.env.UPF_TEST_CONTINUITY_RUNTIME }, (t) => {
  const root = mkdtempSync(join(tmpdir(), 'upf-management-continuity-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const script = join(process.env.UPF_TEST_CONTINUITY_RUNTIME, 'session.py');
  const session = (request) => JSON.parse(execFileSync('python3', ['-E', '-s', '-X', 'utf8', script, '--project', root, '--root', 'sessions'], { input: JSON.stringify(request), encoding: 'utf8' }));
  const progress = { orientation: ['task-1 interrupted'], decisions: [], evidence: ['first.txt written'], unfinished: ['second.txt'] };
  const saved = session({ operation: 'checkpoint', chat: 'journey', checkout: root, event: { id: 'task-1:interrupted', kind: 'task', outcome: 'failed', progress } });
  assert.equal(saved.ok, true, JSON.stringify(saved));
  const restored = session({ operation: 'continue', chat: 'journey', checkout: root });
  assert.equal(restored.ok, true, JSON.stringify(restored));
  assert.match(JSON.stringify(restored), /second\.txt/);
});
