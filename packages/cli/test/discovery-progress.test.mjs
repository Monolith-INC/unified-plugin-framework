import test from 'node:test';
import assert from 'node:assert/strict';
import { discoveryProgress } from '../dist/discovery-progress.js';

test('Discovery accepts only the selected Story and valid workflow stages', () => {
  const base = { kind: 'story-progress', id: 'S-1' };
  assert.deepEqual(discoveryProgress({ ...base, step: 'in-progress', next: 'implement-work' }, 'S-1'),
    { step: 'in-progress', next: 'implement-work', id: 'S-1' });
  assert.equal(discoveryProgress({ ...base, step: 'reviewed', next: 'delivery', evidence: 'r', authorization: 'delivery-required' }, 'S-1').next, 'delivery');
  assert.equal(discoveryProgress({ ...base, step: 'reviewed', next: 'delivery', evidence: 'r' }, 'S-1'), null);
  assert.equal(discoveryProgress({ ...base, step: 'reviewed', next: 'implement-work', evidence: 'r' }, 'S-1'), null);
  assert.equal(discoveryProgress({ ...base, step: 'in-progress', next: 'implement-work' }, 'S-2'), null);
  assert.equal(discoveryProgress({ ...base, step: 'published', next: 'story-readiness' }, 'S-1').next, 'story-readiness');
  assert.equal(discoveryProgress({ ...base, step: 'ready', next: 'start-ticket', evidence: 'r', authorization: 'implementation-start-required' }, 'S-1').next, 'start-ticket');
  assert.equal(discoveryProgress({ ...base, step: 'done', evidence: 'r' }, 'S-1').step, 'done');
});
