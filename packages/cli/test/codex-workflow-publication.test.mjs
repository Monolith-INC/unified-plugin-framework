import assert from 'node:assert/strict';
import test from 'node:test';
import { resolve } from 'node:path';
import { assessCodexPublication, inspectCodexWorkflowPublication } from '../dist/codex-workflow-publication.js';

test('read bindings and checkpoint configuration never qualify keyed publication', () => {
  const project = resolve('example');
  const config = { tracker: { adapter: 'local_tracker', root: '.unified-plugin-framework',
    connection: { command: resolve(project, '.upf-tools', 'bin', 'agent-plugin'), args: ['project', 'serve-local-tracker-reads', '--project', project] },
    bindings: { get_work_item: 'get_work_item', list_artifacts: 'list_artifacts', checkpoint_scope: 'checkpoint_scope' } } };
  const result = assessCodexPublication(project, 'local', config);
  assert.equal(result.configuration, 'verified');
  assert.deepEqual(result.bindings, { create: false, findCreate: false, read: true, listArtifacts: true, publishArtifact: false });
  assert.equal(result.status, 'not-qualified');
  assert.equal(result.writer, 'existing-upf-route');
  assert.equal(result.missingEvidence.length, 8);
  assert.equal(assessCodexPublication('/other', 'local', config).configuration, 'mismatch');
  assert.equal(assessCodexPublication(project, 'azure_devops', config).configuration, 'mismatch');
});

test('a missing installed runtime is reported unavailable without attempting a write', async () => {
  const result = await inspectCodexWorkflowPublication('/nonexistent-project', 'local');
  assert.equal(result.configuration, 'unavailable');
  assert.equal(result.status, 'not-qualified');
});
