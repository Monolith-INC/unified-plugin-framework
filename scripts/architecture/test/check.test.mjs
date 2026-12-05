import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { loadPluginRoot } from '../../../packages/core/dist/index.js';
import { LOCK_FILE, WORKFLOWS } from '../../../packages/workflows/dist/index.js';
import { checkWorkflowContracts, runVerificationSuites } from '../check.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const baseline = JSON.parse(readFileSync(join(root, 'docs/architecture/generated/baseline-inventory.json'), 'utf8')).workflows;
const lock = JSON.parse(readFileSync(join(root, LOCK_FILE), 'utf8'));
const declarations = loadPluginRoot(root).onboardedPlugins;
const results = (overrides = {}) => checkWorkflowContracts({ workflows: WORKFLOWS, baseline, lock, declarations, ...overrides });
const review = WORKFLOWS['code-review'];
const changed = overrides => ({ ...WORKFLOWS, 'code-review': { ...review, ...overrides } });

test('FR-005 accepts the real workflow catalog and all active pinned bindings', () => {
  assert.deepEqual(results(), []);
});

test('FR-005 rejects lost fulfillment and incompatible contract versions', () => {
  const empty = changed({ fulfil: { ...review.fulfil, 'review-task': [] } });
  assert.ok(results({ workflows: empty }).some(({ ruleId, message }) =>
    ruleId === 'FIT-005' && message.includes('review-task') && message.includes('nonempty')));
  assert.ok(results({ workflows: changed({ contractVersion: '2.0.0' }) }).some(({ ruleId, message }) =>
    ruleId === 'FIT-005' && message.includes('2.0.0')));
});

test('FR-005 rejects a syntactically valid but stale lock binding', () => {
  const plugins = lock.plugins.map(pin => pin.plugin !== 'pr-review-canvas' ? pin : {
    ...pin, bindings: pin.bindings.map(binding => ({ ...binding, mappingDigest: '0'.repeat(64) })),
  });
  assert.ok(results({ lock: { ...lock, plugins } }).some(({ ruleId, message }) =>
    ruleId === 'FIT-008' && message.includes('pr-review-canvas')));
});

test('FR-005 reuses compiler and workflow suites and reports a failing law test as a failed invariant', () => {
  const calls = [];
  const success = runVerificationSuites(args => {
    calls.push(args.join(' '));
    return { status: 0 };
  });
  assert.deepEqual(success, []);
  assert.ok(calls.some(command => command.includes('workflows/test/tsconfig.json')));
  assert.ok(calls.some(command => command.includes('compiler/test/')));
  assert.ok(calls.some(command => command.includes('workflows/test/')));
  const failed = runVerificationSuites(args => args.some(arg => arg.includes('workflows/test/') && arg.endsWith('.mjs'))
    ? { status: 1, stdout: 'not ok - associativity' } : { status: 0 });
  assert.equal(failed.length, 1);
  assert.equal(failed[0].ruleId, 'FIT-005');
  assert.match(failed[0].message, /associativity/);
});

test('FR-005 rejects a plugin declaration that no longer serves a workflow with an existing lock binding', () => {
  const discoveryOnly = declarations.map(entry => entry.name === 'superpowers' ? { ...entry, adapter: 'discovery' } : entry);
  assert.ok(results({ declarations: discoveryOnly }).some(({ ruleId, message }) =>
    ruleId === 'FIT-008' && message.includes('superpowers') && message.includes('implementation')));
});
