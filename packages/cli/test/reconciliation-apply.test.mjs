import test from 'node:test';
import assert from 'node:assert/strict';
import { applyReconciliation } from '../dist/reconciliation-apply.js';
import { hashProposal, previewReconciliation } from '../dist/reconciliation-preview.js';

const progress = { orientation: ['keep'], decisions: ['choice'], evidence: ['proof'], unfinished: ['later'] };
const payload = { checkout: '/project', chat: 'chat', revision: 'a'.repeat(64), journalRoot: 'sessions', sourceRoots: ['notes'], notes: [], sources: [{ path: 'notes/a.md', kind: 'markdown', sha256: 'b'.repeat(64) }], authority: [], progress };
const proposal = { ...payload, approvalId: hashProposal(payload) };
const setup = (overrides = {}) => {
  const calls = [];
  const runtime = { checkout: async () => '/project', settings: async () => ({ journalRoot: 'sessions', sourceRoots: ['notes'] }), revision: async () => 'a'.repeat(64), replay: async () => null, sources: async () => ({ files: [{ ...payload.sources[0], content: 'data' }], notes: [] }), checkpoint: async (...args) => { calls.push(args); return { ok: true, disposition: calls.length === 1 ? 'recorded' : 'already-recorded', session: { id: 'session', chat: 'chat', checkout: '/project' } }; }, ...overrides };
  return { calls, runtime };
};
test('conditional checkpoint binds the approved revision and replays without calling the writer again', async () => {
  const { calls, runtime } = setup({
    revision: async () => (calls.length ? 'c' : 'a').repeat(64),
    replay: async (...args) => {
      assert.deepEqual(args.slice(3), [payload.revision, proposal.approvalId, progress, 'python3']);
      return 'session';
    },
  });
  assert.equal((await applyReconciliation(proposal, proposal.approvalId, 'chat', runtime)).disposition, 'recorded');
  assert.equal((await applyReconciliation(proposal, proposal.approvalId, 'chat', runtime)).disposition, 'already-recorded');
  assert.deepEqual(calls, [['/project', { journalRoot: 'sessions', sourceRoots: ['notes'] }, 'chat', payload.revision, proposal.approvalId, progress, 'python3']]);
});
test('invalid consent, checkout, runtime, or evidence never calls the writer', async () => {
  for (const [input, approval, chat, overrides] of [[proposal, 'bad', 'chat', {}], [proposal, proposal.approvalId, 'other', {}], [{ ...proposal, progress: {} }, proposal.approvalId, 'chat', {}], [proposal, proposal.approvalId, 'chat', { checkout: async () => '/other' }], [proposal, proposal.approvalId, 'chat', { revision: async () => null }], [proposal, proposal.approvalId, 'chat', { sources: async () => ({ files: [], notes: [] }) }], [proposal, proposal.approvalId, 'chat', { sources: async () => ({ files: [], notes: [{ path: 'notes', reason: 'unreadable' }] }) }]]) {
    const { calls, runtime } = setup(overrides);
    assert.equal((await applyReconciliation(input, approval, chat, runtime)).ok, false);
    assert.equal(calls.length, 0);
  }
});
test('structured stale result is reported without a receipt', async () => {
  const { runtime } = setup({ checkpoint: async () => ({ ok: false, code: 'stale-revision' }) });
  assert.deepEqual(await applyReconciliation(proposal, proposal.approvalId, 'chat', runtime), { ok: false, reason: 'stale-revision' });
});
test('accepts an approved removal leaving no progress and uses the selected interpreter', async () => {
  const empty = { ...payload, progress: { orientation: [], decisions: [], evidence: [], unfinished: [] } };
  const approved = { ...empty, approvalId: hashProposal(empty) };
  const { calls, runtime } = setup();
  assert.equal((await applyReconciliation(approved, approved.approvalId, 'chat', runtime, '/private/python')).ok, true);
  assert.equal(calls[0][6], '/private/python');
});

test('apply refuses a changed work status and preserves a confirmed replay after that status changes', async () => {
  const active = {...progress, unfinished: ['AGE-10 work']};
  let status = 'done';
  const content = '# Unfinished\n- AGE-10 work\n';
  const { calls, runtime } = setup({
    sources: async () => ({ files: [{ ...payload.sources[0], content }], notes: [] }),
    journal: async () => ({ revision: payload.revision, progress: active, bad: [] }),
    workItem: async (_, id) => ({ok: true, value: {id, state: status}}),
    revision: async () => (calls.length ? 'c' : 'a').repeat(64),
    replay: async () => 'session',
  });
  const {proposal: approved} = await previewReconciliation({chat: 'chat'}, runtime);
  assert.deepEqual(approved.authority, [{ reference: 'AGE-10', state: 'complete' }]);

  status = 'in_progress';
  assert.match((await applyReconciliation(approved, approved.approvalId, 'chat', runtime)).reason, /work status changed/);
  assert.equal(calls.length, 0);
  status = 'done';
  assert.equal((await applyReconciliation(approved, approved.approvalId, 'chat', runtime)).disposition, 'recorded');
  status = 'in_progress';
  assert.equal((await applyReconciliation(approved, approved.approvalId, 'chat', runtime)).disposition, 'already-recorded');
  assert.equal(calls.length, 1);
});
