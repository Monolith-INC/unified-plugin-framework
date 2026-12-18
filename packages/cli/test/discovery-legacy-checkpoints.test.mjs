import test from 'node:test';
import assert from 'node:assert/strict';
import { legacyCheckpointGuidance } from '../dist/discovery-runtime.js';

const artifact = (kind, value, revision = 'sha256:old') => ({ kind, title: 'Evidence', revision, content: JSON.stringify(value) });
const cases = [
  ['ready', 'readiness_changed', artifact('upf-ready-checkpoint', { id: 'S-1', files: [], coverage: [], artifacts: [] })],
  ['in_progress', 'start_unconfirmed', artifact('upf-start-checkpoint', { id: 'S-1', branch: 'story/S-1-work', readyRevision: 'sha256:old' })],
  ['done', 'delivery_unconfirmed', artifact('upf-delivery-checkpoint', { id: 'S-1', review: 'r', verification: 'v', reviewedSha: 'a', landedSha: 'b', destination: 'main', baseSha: 'c' })],
];

test('legacy checkpoint shapes offer reconciliation without accepting evidence', () => {
  for (const [state, code, row] of cases) {
    const guidance = legacyCheckpointGuidance(state, 'S-1', code, [row]);
    assert.match(guidance, /may be a UPF 0\.14\.8/);
    assert.match(guidance, /Preserve the original tracker/);
    assert.match(guidance, /do not recreate approval, repeat Start or infer delivery/);
    assert.equal(legacyCheckpointGuidance(state, 'other', code, [row]), undefined);
    assert.equal(legacyCheckpointGuidance(state, 'S-1', 'authentication-needed', [row]), undefined);
    assert.equal(legacyCheckpointGuidance(state, 'S-1', code, [row, row]), undefined);
  }
});

test('new, malformed and mismatched receipts are not classified as legacy', () => {
  assert.equal(legacyCheckpointGuidance('ready', 'S-1', 'readiness_changed', [artifact('upf-ready-checkpoint', { id: 'S-1', proposal: {}, files: [], coverage: [], artifacts: [] })]), undefined);
  assert.equal(legacyCheckpointGuidance('in_progress', 'S-1', 'start_unconfirmed', [artifact('upf-start-checkpoint', { id: 'S-1', branch: 'story/S-1-work', readyRevision: 'other' })]), undefined);
  assert.equal(legacyCheckpointGuidance('done', 'S-1', 'delivery_unconfirmed', [artifact('upf-delivery-checkpoint', { id: 'S-1', proposal: {} })]), undefined);
  assert.equal(legacyCheckpointGuidance('done', 'S-1', 'delivery_unconfirmed', [{ ...cases[2][2], content: '{' }]), undefined);
});
