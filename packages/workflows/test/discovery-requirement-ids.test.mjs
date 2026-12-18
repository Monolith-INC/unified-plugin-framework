import assert from 'node:assert/strict';
import test from 'node:test';
import { projectDiscoveryRequirementIds } from '../dist/discovery-requirement-ids.js';

test('projects only leading IDs and rejects unknown, missing and duplicate requirements', () => {
  const source = '# Scope\r\n\r\nDISC-B01: text cites DISC-B01.\r\n- DISC-E02: next\r\n';
  const expected = ['DISC-B01', 'DISC-E02'];
  const result = projectDiscoveryRequirementIds(source, expected);
  assert.deepEqual(result, { ok: true, ids: expected, content: '# Scope\r\n\r\nDISC-B-01: text cites DISC-B01.\r\n- DISC-E-02: next\r\n' });
  assert.equal(projectDiscoveryRequirementIds(source, ['DISC-B01']).reason, 'unknown-id');
  assert.equal(projectDiscoveryRequirementIds(source, [...expected, 'DISC-C01']).reason, 'missing-id');
  assert.equal(projectDiscoveryRequirementIds(source + 'DISC-B01: repeated\n', expected).reason, 'duplicate-id');
});
