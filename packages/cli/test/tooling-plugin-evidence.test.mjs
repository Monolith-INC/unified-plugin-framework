import assert from 'node:assert/strict';
import test from 'node:test';
import { pluginChecks, pluginEvidence } from '../dist/tooling-plugin-evidence.js';

const ready = (...steps) => steps.map((step) => ({ step, status: 'ready', evidence: 'fixture' }));

test('Claude-only result keeps installed, configured and live plugin evidence separate', () => {
  const result = pluginChecks({
    hosts: ['claude'],
    workflows: ['knowledge', 'continuity', 'code-review'],
    pluginRoots: [],
  }, {
    project: { status: 'action-required', steps: ready('knowledge-runtime', 'knowledge-settings', 'review') },
    hosts: [{ host: 'claude', tooling: { status: 'ready', steps: ready('dependencies', 'host-discovery', 'knowledge-server') } }],
    events: [],
  }, true);
  assert.deepEqual(result.map(({host}) => host), ['claude']);
  const byName = new Map(result[0].plugins.map((plugin) => [plugin.plugin, plugin]));
  assert.equal(byName.get('monolithic-agent-knowledge-store').installed, 'verified');
  assert.equal(byName.get('monolithic-agent-knowledge-store').configured, 'not-verified');
  assert.equal(byName.get('monolithic-code-review-toolkit').configured, 'verified');
  assert.equal(byName.get('agent-continuity').configured, 'verified');
  assert.ok([...byName.values()].every(({live}) => live === 'not-verified'));
});

test('remote tracker support does not imply a native Start binding', () => {
  const installed = ready('dependencies', 'host-discovery', 'knowledge-server', 'tracker');
  assert.equal(pluginEvidence('codex-workflows-plugin', installed, true).configured, 'verified');
  assert.equal(pluginEvidence('codex-workflows-plugin', installed, false).configured, 'not-supported');
});
