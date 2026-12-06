import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { previewReconciliation } from '../dist/reconciliation-preview.js';

const progress = { orientation: ['keep'], decisions: [], evidence: ['keep evidence'], unfinished: ['AGE-10 old'] };
const note = '# Decisions\n- Keep this choice\n# Unfinished\n- AGE-10 old\n- AGE-11 next\n- Unknown work\n';
const file = { path: 'notes.md', kind: 'markdown', content: note, sha256: createHash('sha256').update(note).digest('hex') };
const view = (overrides = {}) => ({ checkout: async () => '/project', settings: async () => ({ journalRoot: 'sessions', sourceRoots: [] }),
  revision: async () => 'a'.repeat(64), sources: async () => ({ files: [file], notes: [{ path: 'sessions', reason: 'missing journal root' }] }),
  journal: async () => ({ revision: 'a'.repeat(64), progress, bad: [] }),
  workItem: async (_, id) => ({ ok: true, value: { id, state: id === 'AGE-10' ? 'done' : 'in_progress' } }), commit: async () => null, ...overrides });

test('proposal preserves progress, cites sources, and separates uncertain claims', async () => {
  const result = await previewReconciliation({ chat: 'calling-chat' }, view());
  assert.equal(result.eligibility, 'applicable');
  assert.equal(result.decisions[0].source.line, 2);
  assert.equal(result.superseded[0].text, 'AGE-10 old');
  assert.equal(result.unresolved[0].text, 'Unknown work');
  assert.deepEqual(result.proposal.progress, { orientation: ['keep'], decisions: ['Keep this choice (notes.md:2)'], evidence: ['keep evidence'], unfinished: ['AGE-11 next (notes.md:5)'] });
  assert.deepEqual(result.proposal.sources, [{ path: 'notes.md', kind: 'markdown', sha256: file.sha256 }]);
  assert.deepEqual(result, await previewReconciliation({ chat: 'calling-chat' }, view()));
});

test('a landed commit supersedes only an explicit request to land it', async () => {
  const commit = 'a'.repeat(40);
  const investigation = `Investigate the regression introduced by ${commit}`;
  const related = 'Investigate the change described in AGE-10';
  const merge = `Merge ${commit}`;
  const content = `# Unfinished\n- ${investigation}\n- ${related}\n- ${merge}\n`;
  const saved = { ...progress, unfinished: [investigation, related, merge] };
  const runtime = view({
    sources: async () => ({ files: [{...file, content}], notes: [] }),
    journal: async () => ({ revision: 'a'.repeat(64), progress: saved, bad: [] }),
    commit: async () => true,
    workItem: async () => assert.fail('a contextual work-item reference is not a status lookup'),
  });
  const result = await previewReconciliation({ chat: 'calling-chat' }, runtime);
  assert.deepEqual(result.unresolved.map(({ text }) => text), [investigation, related]);
  assert.deepEqual(result.superseded.map(({ text }) => text), [merge]);
  assert.deepEqual(result.proposal.progress.unfinished, [investigation, related]);
  assert.deepEqual(result.proposal.authority, [{ reference: commit, state: 'complete' }]);
});

test('moving, unsupported, damaged and incomplete observations have no approval', async () => {
  let calls = 0;
  for (const runtime of [view({ revision: async () => ++calls === 1 ? 'a'.repeat(64) : 'b'.repeat(64) }), view({ revision: async () => null }),
    view({ journal: async () => ({ revision: 'a'.repeat(64), progress, bad: ['bad'] }) }),
    view({ sources: async () => ({ files: [file], notes: [{ path: 'sessions', reason: 'unreadable or unsafe source' }] }) })]) {
    const result = await previewReconciliation({ chat: 'calling-chat' }, runtime);
    assert.equal(result.eligibility, 'read-only');
    assert.equal(result.proposal, null);
  }
});

test('already cited evidence produces no repeat proposal', async () => {
  const saved = { orientation: ['keep'], decisions: ['Keep this choice (notes.md:2)'], evidence: ['keep evidence'], unfinished: ['AGE-11 next (notes.md:5)'] };
  const result = await previewReconciliation({ chat: 'calling-chat', notes: ['notes.md'] }, view({ journal: async () => ({ revision: 'a'.repeat(64), progress: saved, bad: [] }) }));
  assert.equal(result.eligibility, 'read-only');
  assert.equal(result.proposal, null);
  assert.deepEqual(result.decisions, []);
  assert.deepEqual(result.unfinished, []);
});

import { cp, mkdtemp, mkdir, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { nodePreviewRuntime } from '../dist/reconciliation-runtime.js';
import { run } from '../dist/index.js';
// Set UPF_TEST_CONTINUITY_RUNTIME to the installed scripts directory to run this smoke test.
const upstream = process.env.UPF_TEST_CONTINUITY_RUNTIME ?? '';
const tree = async (root, relative = '') => Object.fromEntries((await Promise.all((await readdir(join(root, relative), { withFileTypes: true })).map(async (entry) => {
  const path = join(relative, entry.name);
  return entry.isDirectory() ? Object.entries(await tree(root, path)) : [[path, (await readFile(join(root, path))).toString('base64')]];
}))).flat());

test('installed runtime preserves fresh and seeded calling-chat journals byte for byte', { skip: upstream === '' || !existsSync(join(upstream, 'session.py')) }, async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'reconcile-runtime-')));
  try {
    const scripts = join(root, '.upf-tools/plugins/agent-continuity/source/skills/session-continue/scripts');
    await mkdir(dirname(scripts), { recursive: true });
    await cp(upstream, scripts, { recursive: true });
    await writeFile(join(root, '.unified-plugin-framework.json'), JSON.stringify({ schemaVersion: 1, language: 'en', artifactsPath: 'docs', tracker: { adapter: 'local', values: {} }, continuity: { journalRoot: 'sessions' } }));
    await writeFile(join(root, 'note.md'), '# Decisions\n- Keep this choice\n');
    await writeFile(join(root, 'request.json'), JSON.stringify({ chat: 'first', notes: ['note.md'] }));
    const runtime = nodePreviewRuntime(root);
    const beforeFresh = await tree(root);
    const fresh = await previewReconciliation({ chat: 'first', notes: ['note.md'] }, runtime);
    assert.equal(fresh.eligibility, 'applicable');
    const output = [];
    assert.equal(await run(['reconcile', 'preview', '--input', 'request.json'], { cwd: () => root, out: (line) => output.push(line), err: (line) => output.push(line), claudeState: () => '' }), 0);
    assert.deepEqual(JSON.parse(output[0]), fresh);
    assert.deepEqual(await tree(root), beforeFresh);
    const session = (request) => JSON.parse(execFileSync('python3', ['-E', '-s', '-X', 'utf8', join(scripts, 'session.py'), '--project', root, '--root', 'sessions'], { input: JSON.stringify(request), encoding: 'utf8' }));
    session({ operation: 'checkpoint', chat: 'first', checkout: root, event: { id: 'task:1', kind: 'task', outcome: 'succeeded', progress: { orientation: ['preserved'], decisions: [], evidence: [], unfinished: [] } } });
    session({ operation: 'continue', chat: 'second', checkout: root });
    const before = await tree(root);
    const second = await previewReconciliation({ chat: 'second', notes: ['note.md'] }, runtime);
    assert.equal(second.eligibility, 'applicable', JSON.stringify(second));
    assert.deepEqual(second.proposal.progress.orientation, ['preserved']);
    assert.deepEqual(await tree(root), before);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('preserves duplicate unrelated progress', async () => {
  const saved = { ...progress, decisions: ['same', 'same'], unfinished: ['keep', 'keep', 'AGE-10 old'] };
  const result = await previewReconciliation({ chat: 'calling-chat' }, view({ journal: async () => ({ revision: 'a'.repeat(64), progress: saved, bad: [] }) }));
  assert.deepEqual(result.proposal.progress.decisions.slice(0, 2), ['same', 'same']);
  assert.deepEqual(result.proposal.progress.unfinished.slice(0, 2), ['keep', 'keep']);
});

test('installed runtime applies and retries after later progress in two chats', { skip: upstream === '' || !existsSync(join(upstream, 'session.py')) }, async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'reconcile-apply-')));
  try {
    const scripts = join(root, '.upf-tools/plugins/agent-continuity/source/skills/session-continue/scripts');
    await mkdir(dirname(scripts), { recursive: true });
    await cp(upstream, scripts, { recursive: true });
    await writeFile(join(root, '.unified-plugin-framework.json'), JSON.stringify({ schemaVersion: 1, language: 'en', artifactsPath: 'docs', tracker: { adapter: 'local', values: {} }, continuity: { journalRoot: 'sessions' } }));
    await writeFile(join(root, 'note.md'), '# Decisions\n- Keep this choice\n');
    const session = (request) => JSON.parse(execFileSync('python3', ['-E', '-s', '-X', 'utf8', join(scripts, 'session.py'), '--project', root, '--root', 'sessions'], { input: JSON.stringify(request), encoding: 'utf8' }));
    for (const chat of ['first', 'second']) {
      const initial = { orientation: ['preserved'], decisions: [], evidence: ['proof'], unfinished: ['later'] };
      session({ operation: 'checkpoint', chat, checkout: root, event: { id: `initial:${chat}`, kind: 'task', outcome: 'succeeded', progress: initial } });
      const preview = await previewReconciliation({ chat, notes: ['note.md'] }, nodePreviewRuntime(root));
      assert.equal(preview.eligibility, 'applicable', JSON.stringify(preview));
      await writeFile(join(root, 'proposal.json'), JSON.stringify(preview.proposal));
      const output = [];
      const call = () => run(['reconcile', 'apply', '--input', 'proposal.json', '--approve', preview.proposal.approvalId, '--chat', chat], { cwd: () => root, out: (line) => output.push(JSON.parse(line)), err: (line) => { throw Error(line); }, claudeState: () => '' });
      assert.equal(await call(), 0, JSON.stringify(output));
      assert.equal(output.at(-1).disposition, 'recorded');
      session({ operation: 'checkpoint', chat, checkout: root, event: { id: `later:${chat}`, kind: 'task', outcome: 'succeeded', progress: { ...preview.proposal.progress, unfinished: ['later progress'] } } });
      const before = await tree(root);
      assert.equal(await call(), 0, JSON.stringify(output));
      assert.equal(output.at(-1).disposition, 'already-recorded');
      assert.deepEqual(await tree(root), before);
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});
