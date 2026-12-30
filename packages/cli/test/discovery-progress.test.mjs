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
  assert.equal(discoveryProgress({ ...base, step: 'implementation-verified', next: 'review-story-preflight', evidence: 'r' }, 'S-1').next, 'review-story-preflight');
  assert.equal(discoveryProgress({ ...base, step: 'implementation-verified', next: 'review-story-postflight', evidence: 'r' }, 'S-1').next, 'review-story-postflight');
  assert.equal(discoveryProgress({ ...base, step: 'implementation-verified', next: 'review-story-preflight' }, 'S-1'), null);
  assert.equal(discoveryProgress({ ...base, step: 'done', evidence: 'r' }, 'S-1').step, 'done');
});

test('Discovery reports a concise transition only when the stage changes', async () => {
  const { discoveryTransition } = await import('../dist/discovery-progress.js');
  const previous = { session: 's', node: 'context', phase: 'waiting', occurrence: 0 };
  const current = { session: 's', node: 'conversation', phase: 'active', occurrence: 1 };
  assert.deepEqual(discoveryTransition(previous, current), {
    completed: 'Context step completed.', current: 'Discuss the request.', next: 'Choose the next focused question or play back understanding.',
  });
  assert.equal(discoveryTransition(current, current), null);
});
