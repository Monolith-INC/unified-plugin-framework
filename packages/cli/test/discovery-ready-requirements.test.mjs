import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { readyRequirementsView } from '../dist/discovery-ready-requirements.js';

test('Ready projection records the digest of the exact source', () => {
  const source = 'DISC-E01: Keep scope.\n';
  const result = readyRequirementsView(source, ['DISC-E01']);
  assert.equal(result.content, 'DISC-E-01: Keep scope.\n');
  assert.equal(result.sourceRevision, 'sha256:' + createHash('sha256').update(source).digest('hex'));
});
