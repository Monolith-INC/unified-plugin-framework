import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { MANAGEMENT_POLICY, extensionRoleDefaults, resolveManagementAssignment } from '../dist/index.js';

const profile = (id, tier, cost, overrides = {}) => ({ id, tier, cost, available: true, qualified: true, efforts: ['low', 'medium', 'high'], preference: 0, ...overrides });
const assignment = (role, overrides = {}) => ({ role, effort: 'medium', trivial: false, allowedTiers: ['fast', 'balanced', 'deep'], maximumCost: 10, operations: ['read'], requiredEnforcedControls: [], ...overrides });
const resolve = (profiles, input, enforcedControls = []) => resolveManagementAssignment({ profiles, enforcedControls }, input);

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
  assert.equal(resolve(all, assignment('upf-knowledge', { operations: ['read', 'write', 'knowledge'] })).status, 'ready');
  assert.equal(resolve(all, assignment('upf-discovery', { requiredEnforcedControls: ['read-only'] })).reason, 'control');
  const ready = resolve(all, assignment('upf-discovery', { requiredEnforcedControls: ['read-only'] }), ['read-only']);
  assert.deepEqual(ready.instructionOnly, ['no-agent-management']);
});

test('cost, preference and stable ID determine the binding', () => {
  const profiles = [profile('z', 'fast', 1, { preference: 1 }), profile('b', 'fast', 1), profile('a', 'fast', 1), profile('cheap-unqualified', 'fast', 0, { qualified: false })];
  assert.equal(resolve(profiles, assignment('upf-discovery')).binding, 'a');
  assert.equal(resolve([...profiles].reverse(), assignment('upf-discovery')).binding, 'a');
});
