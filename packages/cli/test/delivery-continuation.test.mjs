import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { discoveryTestProject } from './discovery-test-project.mjs';
import { advanceDelivery, nativeDeliveryState } from '../dist/delivery-state.js';
import { fetchState, nextState } from '../dist/delivery-continuation.js';
import { NATIVE_CODEX_RELEASE } from '../dist/native-codex-pin.js';
import { readDeliverySession, readDeliveryReceipt, saveDiscovery } from '../dist/question-session.js';
import { discoveryState } from '../dist/question-command.js';

const seed = (root, session, ref, node = 'context', publication) => {
  const directory = join(root, '.upf-tools', 'discovery-sessions', createHash('sha256').update(session).digest('hex'));
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, '000000000000.json'), JSON.stringify({
    state: { phase: 'active', node, session, occurrence: 0, project: root },
    entry: { ref, title: ref, language: 'en', ordinal: 0, step: 'selected', mode: 'discover-quick' },
    ...(publication === undefined ? {} : { publication }),
  }));
  return directory;
};
const publication = { session: 'published', revision: 'design-revision', approval: 'approved', proposal: 'original.json', digest: 'publication-revision', stories: ['original-story'] };
const current = { stage: 'implementation', owner: 'codex-workflows-plugin', ref: 'IDEA-001', sourceRevision: 'design-revision', publicationRevision: 'publication-revision', nativeRef: 'STORY-0001', next: 'implement-work', expectedOutput: 'Implemented Story' };
const verified = { ...current, stage: 'verification', owner: 'monolithic-code-review-toolkit', next: 'review-story-postflight', evidence: 'verified-revision', expectedOutput: 'Verification report' };

test('fetch does not create a missing workflow and corrupt records fail closed', async t => {
  const { root } = discoveryTestProject(t, 'delivery-state-');
  assert.equal((await fetchState(root)).message.code, 'state-missing');
  assert.equal(existsSync(join(root, '.upf-tools')), false);
  const dir = seed(root, 'one', 'IDEA-001');
  const before = readdirSync(dir);
  assert.equal((await fetchState(root)).message.state.stage, 'discovery');
  assert.equal((await nextState(root)).message.code, 'transition-not-ready');
  assert.deepEqual(readdirSync(dir), before);
  writeFileSync(join(dir, '000000000001.json'), '{invalid');
  assert.equal((await fetchState(root)).message.code, 'state-unreadable');
  assert.equal((await nextState(root)).message.code, 'state-unreadable');
  assert.deepEqual(readdirSync(dir), ['000000000000.json', '000000000001.json']);
});

test('fresh session selects the one published record over redundant empty entries but never guesses between distinct work', t => {
  const { root } = discoveryTestProject(t, 'delivery-state-');
  const primary = seed(root, 'published', 'IDEA-001', 'complete', publication);
  seed(root, 'redundant', 'original-story');
  assert.equal(readDeliverySession(root, discoveryState).value.path, primary);
  assert.equal(readDeliverySession(root, discoveryState, undefined, 'original-story').value.path, primary);
  seed(root, 'different', 'IDEA-002');
  assert.equal(readDeliverySession(root, discoveryState).error.code, 'state-ambiguous');
  assert.equal(readDeliverySession(root, discoveryState, 'published').value.path, primary);
});

test('native identity and revision bound transitions reject stale evidence and never advance on incomplete work', () => {
  assert.equal(nativeDeliveryState({ kind: 'story-progress', id: 'OTHER', step: 'in-progress', next: 'implement-work' }, 'original-story', 'design-revision', 'head').error.code, 'native-evidence-invalid');
  const native = nativeDeliveryState({ kind: 'story-progress', id: 'STORY-0001', previousId: 'original-story', migrationDigest: 'migration-revision', step: 'in-progress', next: 'implement-work' }, 'original-story', 'design-revision', 'head');
  assert.equal(native.value.nativeRef, 'STORY-0001');
  assert.equal(native.value.migrationRevision, 'migration-revision');
  const started = advanceDelivery(undefined, current, 'request-1').value;
  assert.equal(advanceDelivery(started, current, 'request-2').error.code, 'transition-not-ready');
  assert.equal(advanceDelivery(started, { ...verified, sourceRevision: 'changed' }, 'request-2').error.code, 'state-evidence-changed');
  assert.deepEqual(advanceDelivery(started, verified, 'request-1').value, started);
  assert.equal(advanceDelivery(started, verified, 'request-2').value.state.stage, 'verification');
  const backlog = advanceDelivery(undefined, { ...current, stage: 'backlog-refinement', owner: 'agile-backlog-toolkit', next: 'resume-native-agile' }, 'backlog').value;
  const planning = advanceDelivery(backlog, verified, 'planning').value;
  assert.equal(planning.state.stage, 'implementation-planning');
  assert.equal(planning.state.next, 'next-state');
  assert.equal(advanceDelivery(planning, verified, 'implementation').value.state.stage, 'implementation');
});

test('durable receipt survives newer numbered snapshots and a lost response', async t => {
  const { root } = discoveryTestProject(t, 'delivery-state-');
  const dir = seed(root, 'one', 'IDEA-001');
  const first = readDeliverySession(root, discoveryState).value;
  const started = advanceDelivery(undefined, current, 'request-1').value;
  assert.equal(saveDiscovery(first, { ...first.record, delivery: started }, discoveryState), undefined);
  const second = readDeliverySession(root, discoveryState).value;
  const reviewed = advanceDelivery(started, verified, 'request-2').value;
  assert.equal(saveDiscovery(second, { ...second.record, delivery: reviewed }, discoveryState), undefined);
  const third = readDeliverySession(root, discoveryState).value;
  assert.deepEqual(readDeliveryReceipt(third, 'request-1', discoveryState).value, started);
  assert.equal(readDeliverySession(root, discoveryState, undefined, 'STORY-0001').value.path, dir);
  const before = readdirSync(dir);
  const retry = await nextState(root, undefined, undefined, 'request-1');
  assert.equal(retry.message.replayed, true);
  assert.equal(retry.message.entryPoint, `.upf-tools/native-codex-workflows/${NATIVE_CODEX_RELEASE.version}/skills/codex_workflows/SKILL.md`);
  assert.equal(retry.message.receipt, started.receipt);
  assert.deepEqual(readdirSync(dir), before);
  assert.equal(readDeliverySession(root, discoveryState).value.record.delivery.state.stage, 'verification');
});

test('fetch returns current same-stage briefing without a receipt for different recorded state', async t => {
  const { root } = discoveryTestProject(t, 'delivery-state-');
  const dir = seed(root, 'one', 'IDEA-001');
  const original = (await fetchState(root)).message.state;
  const opened = readDeliverySession(root, discoveryState).value;
  const checkpoint = advanceDelivery(undefined, { ...original, next: 'previous-briefing' }, 'request-1').value;
  assert.equal(saveDiscovery(opened, { ...opened.record, delivery: checkpoint }, discoveryState), undefined);
  const before = readdirSync(dir);
  const fetched = await fetchState(root);
  assert.equal(fetched.message.kind, 'success');
  assert.deepEqual(fetched.message.state, original);
  assert.equal(fetched.message.receipt, undefined);
  assert.deepEqual(readDeliverySession(root, discoveryState).value.record.delivery, checkpoint);
  assert.deepEqual(readdirSync(dir), before);
  const current = readDeliverySession(root, discoveryState).value;
  const exact = advanceDelivery(undefined, original, 'request-2').value;
  assert.equal(saveDiscovery(current, { ...current.record, delivery: exact }, discoveryState), undefined);
  assert.equal((await fetchState(root)).message.receipt, exact.receipt);
});
