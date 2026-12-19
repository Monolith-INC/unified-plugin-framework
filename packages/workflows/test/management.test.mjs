import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { MANAGEMENT_POLICY, extensionRoleDefaults, prepareManagementAssignment, resolveManagementAssignment } from '../dist/index.js';

const profile = (id, tier, cost, overrides = {}) => ({ id, tier, cost, available: true, qualified: true, efforts: ['low', 'medium', 'high'], preference: 0, ...overrides });
const assignment = (role, overrides = {}) => ({ role, effort: 'medium', trivial: false, allowedTiers: ['fast', 'balanced', 'deep'], maximumCost: 10, operations: ['read'], requiredEnforcedControls: [], ...overrides });
const resolve = (profiles, input, enforcedControls = []) => resolveManagementAssignment({ profiles, availableControls: enforcedControls, availableOperations: ['read', 'write', 'knowledge', 'agent-management'] }, input);

test('canonical role defaults match the portable extension', () => {
  const manifest = JSON.parse(readFileSync(new URL('../../../plugin.json', import.meta.url), 'utf8'));
  assert.deepEqual(manifest.extensions['io.github.monolith-inc.agents'].agents, extensionRoleDefaults());
  const policy = JSON.parse(readFileSync(new URL('../../../io.github.monolith-inc.agents/policy.json', import.meta.url), 'utf8'));
  assert.deepEqual(policy, MANAGEMENT_POLICY);
  assert.equal(MANAGEMENT_POLICY.rules.length, 12);
});

test('different adapters resolve through the same policy and unavailable profiles recover', () => {
  const first = [profile('a-fast', 'fast', 1), profile('a-balanced', 'balanced', 3)];
  const second = [profile('b-fast', 'fast', 2), profile('b-balanced', 'balanced', 4)];
  for (const profiles of [first, second]) {
    assert.equal(resolve(profiles, assignment('upf-discovery')).tier, 'fast');
    assert.equal(resolve(profiles, assignment('upf-implementer', { allowedTiers: ['balanced'] })).tier, 'balanced');
    assert.equal(resolve(profiles, assignment('upf-knowledge')).reason, 'profile');
  }
  assert.equal(resolve([profile('x', 'deep', 1, { qualified: false })], assignment('upf-knowledge')).reason, 'profile');
  assert.equal(resolve([profile('x', 'deep', 1, { available: false })], assignment('upf-knowledge')).reason, 'profile');
  assert.equal(resolve([profile('x', 'deep', 1, { efforts: ['low'] })], assignment('upf-knowledge')).reason, 'profile');
});

test('role tier and effort bounds cannot be bypassed', () => {
  const all = [profile('fast', 'fast', 1), profile('balanced', 'balanced', 2), profile('deep', 'deep', 3)];
  assert.equal(resolve(all, assignment('upf-discovery', { allowedTiers: ['balanced'] })).reason, 'profile');
  assert.equal(resolve(all, assignment('upf-implementer', { allowedTiers: ['deep'] })).reason, 'profile');
  assert.equal(resolve(all, assignment('upf-reviewer', { effort: 'low' })).reason, 'effort');
  assert.equal(resolve(all, assignment('upf-knowledge', { effort: 'low' })).reason, 'effort');
  assert.equal(resolve(all, assignment('upf-discovery', { effort: 'low' })).reason, 'effort');
  assert.equal(resolve(all, assignment('upf-discovery', { effort: 'low', trivial: true })).status, 'ready');
  assert.equal(resolve(all, assignment('upf-knowledge')).binding, 'deep');
  assert.equal(resolve(all, assignment('upf-knowledge', { maximumCost: 2 })).reason, 'profile');
});

test('permissions and required enforcement remain distinct', () => {
  const all = [profile('fast', 'fast', 1), profile('deep', 'deep', 3)];
  assert.equal(resolve(all, assignment('upf-discovery', { operations: ['write'] })).reason, 'permission');
  assert.equal(resolve(all, assignment('upf-reviewer', { operations: ['knowledge'] })).reason, 'permission');
  assert.equal(resolve(all, assignment('upf-knowledge', { operations: ['agent-management'] })).reason, 'permission');
  assert.equal(resolve(all, assignment('upf-knowledge', { operations: ['read', 'write', 'knowledge'], ownedResources: ['store'], approvedGrants: [{ operation: 'write', resource: 'store' }, { operation: 'knowledge', resource: 'store' }] })).status, 'ready');
  assert.equal(resolve(all, assignment('upf-discovery', { requiredEnforcedControls: ['read-only'] })).reason, 'control');
  const ready = resolve(all, assignment('upf-discovery', { requiredEnforcedControls: ['read-only'] }), ['read-only']);
  assert.deepEqual(ready.instructionOnly, ['no-agent-management']);
});

test('cost, preference and stable ID determine the binding', () => {
  const profiles = [profile('z', 'fast', 1, { preference: 1 }), profile('b', 'fast', 1), profile('a', 'fast', 1), profile('cheap-unqualified', 'fast', 0, { qualified: false })];
  assert.equal(resolve(profiles, assignment('upf-discovery')).binding, 'a');
  assert.equal(resolve([...profiles].reverse(), assignment('upf-discovery')).binding, 'a');
});

test('implementer prefers qualified balanced and falls back to fast', () => {
  const profiles = [profile('fast', 'fast', 1), profile('balanced', 'balanced', 3)];
  assert.equal(resolve(profiles, assignment('upf-implementer')).binding, 'balanced');
  assert.equal(resolve([profiles[0]], assignment('upf-implementer')).binding, 'fast');
});

test('applies only appropriate controls and rejects incompatible isolation', () => {
  const profiles = [profile('balanced', 'balanced', 1)];
  const input = assignment('upf-implementer');
  const ready = resolve(profiles, input, ['read-only', 'no-agent-management']);
  assert.deepEqual(ready.controlsToApply, ['no-agent-management']);
  assert.equal(resolve(profiles, { ...input, requiredEnforcedControls: ['read-only'] }, ['read-only']).reason, 'control');
  assert.equal(resolveManagementAssignment({ profiles, availableControls: [], enforcedControls: ['read-only'], availableOperations: ['read'] }, input).reason, 'control');
});

test('mutations require available operation, scoped approval and ownership', () => {
  const profiles = [profile('balanced', 'balanced', 1)];
  const input = assignment('upf-implementer', { operations: ['tracker.update'], ownedResources: ['item:1'], approvedGrants: [{ operation: 'tracker.update', resource: 'item:1' }] });
  const adapter = { profiles, availableControls: [], availableOperations: ['read', 'tracker.update'] };
  assert.equal(resolveManagementAssignment(adapter, input).status, 'ready');
  assert.equal(resolveManagementAssignment({ ...adapter, availableOperations: ['read'] }, input).reason, 'permission');
  assert.equal(resolveManagementAssignment(adapter, { ...input, ownedResources: [] }).reason, 'permission');
  assert.equal(resolveManagementAssignment(adapter, { ...input, approvedGrants: [] }).reason, 'permission');
  assert.equal(resolveManagementAssignment(adapter, { ...input, approvedGrants: [{ operation: 'tracker.update', resource: 'item:2' }] }).reason, 'permission');
});

test('knowledge receives available continuity and arbitrary operations with scoped authority', () => {
  const profiles = [profile('deep', 'deep', 1)];
  const input = assignment('upf-knowledge', { operations: ['continuity.checkpoint'], ownedResources: ['journal:1'], approvedGrants: [{ operation: 'continuity.checkpoint', resource: 'journal:1' }] });
  const adapter = { profiles, availableControls: [], availableOperations: ['continuity.checkpoint', 'agent-management'] };
  assert.equal(resolveManagementAssignment(adapter, input).status, 'ready');
  assert.equal(resolveManagementAssignment(adapter, { ...input, operations: ['agent-management'] }).reason, 'permission');
  assert.equal(resolveManagementAssignment(adapter, { ...input, approvedGrants: [] }).reason, 'permission');
});

test('policy and nested grant arrays are immutable at runtime', () => {
  assert.throws(() => MANAGEMENT_POLICY.roles[0].grants.push('write'), TypeError);
  assert.throws(() => MANAGEMENT_POLICY.roles.push({}), TypeError);
  assert.throws(() => { MANAGEMENT_POLICY.roles[0].access = 'read-write'; }, TypeError);
});


test('portable preparation exposes effective brief and selection for different hosts', () => {
  const brief = { objective: 'Update an item', inputs: ['revision'], exclusions: ['publish'], acceptanceCriteria: ['verified'], limits: ['one item'], reportingContract: ['checks'] };
  const input = assignment('upf-implementer');
  for (const id of ['host-a', 'host-b']) {
    const prepared = prepareManagementAssignment({ observe: () => ({ profiles: [profile(id, 'balanced', 1)], availableControls: [], availableOperations: ['read'] }) }, { assignment: input, brief });
    assert.equal(prepared.selection.binding, id);
    assert.deepEqual(prepared.brief.assignment, input);
    assert.deepEqual(prepared.selection.instructionOnly, ['no-agent-management']);
  }
  assert.equal(prepareManagementAssignment({ observe: () => ({ profiles: [], availableControls: [], availableOperations: ['read'] }) }, { assignment: input, brief }).reason, 'profile');
});


test('preparation rejects incomplete briefs', () => {
  const request = { assignment: assignment('upf-discovery'), brief: { objective: '', inputs: [], exclusions: [], acceptanceCriteria: [], limits: [], reportingContract: [] } };
  assert.equal(prepareManagementAssignment({ observe: () => { throw new Error('must not observe'); } }, request).reason, 'brief');
});

test('read-only roles may use available operations classified as read-only', () => {
  const adapter = { profiles: [profile('fast', 'fast', 1)], availableControls: [], availableOperations: ['catalog.query'], readOperations: ['catalog.query'] };
  assert.equal(resolveManagementAssignment(adapter, assignment('upf-discovery', { operations: ['catalog.query'] })).status, 'ready');
  assert.equal(resolveManagementAssignment({ ...adapter, readOperations: [] }, assignment('upf-discovery', { operations: ['catalog.query'] })).reason, 'permission');
});

test('literal write cannot be classified as read and briefs omit extraneous grants', () => {
  const adapter = { profiles: [profile('fast', 'fast', 1)], availableControls: [], availableOperations: ['write'], readOperations: ['write'] };
  assert.equal(resolveManagementAssignment(adapter, assignment('upf-discovery', { operations: ['write'] })).reason, 'permission');
  const input = assignment('upf-implementer', { operations: ['write'], ownedResources: ['item:1'], approvedGrants: [{ operation: 'write', resource: 'item:1' }, { operation: 'write', resource: 'item:2' }] });
  const brief = { objective: 'Update', inputs: ['item'], exclusions: ['publish'], acceptanceCriteria: ['done'], limits: ['one'], reportingContract: ['report'] };
  const prepared = prepareManagementAssignment({ observe: () => adapter }, { assignment: input, brief });
  assert.deepEqual(prepared.brief.assignment.approvedGrants, [{ operation: 'write', resource: 'item:1' }]);
});
