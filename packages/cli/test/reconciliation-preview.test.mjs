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
const upstream = '/tmp/upf-age-235-pin/unified-plugin-framework-0.9.0/dependencies/agent-continuity@0.14.0/skills/session-continue/scripts';
const tree = async (root, relative = '') => Object.fromEntries((await Promise.all((await readdir(join(root, relative), { withFileTypes: true })).map(async (entry) => {
  const path = join(relative, entry.name);
  return entry.isDirectory() ? Object.entries(await tree(root, path)) : [[path, (await readFile(join(root, path))).toString('base64')]];
}))).flat());

test('installed runtime preserves fresh and seeded calling-chat journals byte for byte', { skip: !existsSync(join(upstream, 'session.py')) }, async () => {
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
