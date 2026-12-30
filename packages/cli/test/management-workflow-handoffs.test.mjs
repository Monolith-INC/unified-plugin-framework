import assert from 'node:assert/strict';
import test from 'node:test';
import { run } from '../dist/index.js';

const invoke = (...args) => {
  const output = [];
  const errors = [];
  const code = run(['management', ...args], { out: (line) => output.push(line), err: (line) => errors.push(line), cwd: () => '.', claudeState: () => '.' });
  return { code, value: output.length ? JSON.parse(output[0]) : undefined, errors };
};

// These are CLI routing and adapter-contract checks, not live agent executions.
const cases = [
  ['discover-quick', 'discovery', /approved design revision/i, 'upf-discovery', 'fast', false],
  ['track-from-design', 'project-tracking', /Reuse item IDs/i, 'upf-implementer', 'balanced', true],
  ['review-task', 'code-review', /publication approval/i, 'upf-reviewer', 'deep', false],
  ['continuity-checkpoint', 'continuity', /journal identity/i, 'upf-knowledge', 'deep', true],
  ['knowledge-query', 'knowledge', /store locator and revision/i, 'upf-knowledge', 'deep', false],
];

test('remaining framework workflow routes reach the CLI and both host adapters with their bounded role', () => {
  cases.forEach(([operation, workflow, evidence, role, tier, writes]) => {
    const routing = invoke('handoff', operation);
    assert.equal(routing.code, 0, operation);
    assert.match(routing.value.guidance, new RegExp(`workflow: ${workflow}\\.`));
    assert.match(routing.value.guidance, evidence);
    assert.match(routing.value.guidance, /pinned binding/);
    ['codex', 'claude'].forEach((host) => {
      const grants = writes ? [{ operation, resource: `${workflow}-resource` }] : [];
      const input = {
        host, profiles: [{ id: 'qualified-profile', tier, available: true, qualified: true, efforts: ['medium'], cost: 1, preference: 0 }],
        availableOperations: [operation], readOperations: writes ? [] : [operation], managementOperations: [],
        assignment: { role, effort: 'medium', trivial: false, allowedTiers: [tier], maximumCost: 1, operations: [operation], requiredEnforcedControls: [], ownedResources: grants.map(({ resource }) => resource), approvedGrants: grants },
        brief: { objective: `Carry out ${operation}`, inputs: ['verified project binding', routing.value.workerGuidance[role]], exclusions: ['unapproved effects'], acceptanceCriteria: ['owner evidence'], limits: ['no delegation'], reportingContract: ['report evidence'] },
        execution: { action: 'dispatch', id: `${workflow}-1`, revision: 'approved-revision', authorization: { revision: 'approved-revision', grants }, active: [], concurrencyLimit: 1 },
      };
      const result = invoke('next', JSON.stringify(input));
      assert.equal(result.code, 0, `${operation} ${host}: ${JSON.stringify(result)}`);
      assert.equal(result.value.handoff.tool, host === 'codex' ? 'collaboration.spawn_agent' : 'Agent');
      assert.equal(result.value.request.assignment.prepared.brief.assignment.role, role);
      assert.match(JSON.stringify(result.value.handoff.arguments), /Do not delegate/);
      const worker = host === 'codex' ? result.value.handoff.arguments.message : result.value.handoff.arguments.prompt;
      assert.ok(worker.includes(routing.value.workerGuidance[role]));
      assert.doesNotMatch(worker, /prepare and supervise|Adapter binding candidates|executing-plans|decompose-backlog|brainstorming|party-mode/i);
    });
  });
  const missing = invoke('handoff', 'unknown-workflow-operation');
  assert.equal(missing.code, 1);
  assert.equal(missing.value.ok, false);
});

 test('retired implementation projection cannot be invoked as a managed handoff',()=>{
   assert.notEqual(invoke('handoff','implement-work').code,0);
 });
