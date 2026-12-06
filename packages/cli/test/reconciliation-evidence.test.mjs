import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, symlink, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectReconciliationSources } from '../dist/reconciliation-sources.js';
import { extractReconciliationEvidence, classifyReconciliationEvidence, readReconciliationAuthority } from '../dist/reconciliation-evidence.js';

test('collects bounded local evidence without modifying sources and classifies only verified claims', async () => {
  const root = await mkdtemp(join(tmpdir(), 'reconcile-'));
  try {
    await mkdir(join(root, 'notes'));
    const chat = 'chat';
    const folder = createHash('sha256').update(chat).digest('hex');
    await mkdir(join(root, 'sessions', folder), { recursive: true });
    const note = '# Decisions\n- Keep the design\n# Unfinished\n- AGE-261 finish work\n- AGE-262 check work\n- No identity\n';
    const journal = JSON.stringify({ schema: 1, checkout: root, chat, id: 'one', previous: '', intention: '', started_at: 1, observed_at: 1, state: { kind: 'active' }, events: [], receipts: [], issues: [], notes: [], progress: { orientation: [], decisions: ['Another decision'], evidence: [], unfinished: [] } });
    await writeFile(join(root, 'notes', 'one.md'), note);
    await writeFile(join(root, 'explicit.md'), '# Decisions\n- Explicit choice\n');
    await writeFile(join(root, 'sessions', folder, 'one.json'), journal);
    await symlink(join(root, 'notes'), join(root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
    const sources = await collectReconciliationSources({ checkout: root, journalRoot: 'sessions', sourceRoots: ['notes', 'linked', '../escape'], notes: ['explicit.md', 'missing.md'] });
    assert.deepEqual(sources.files.map((file) => file.path), ['explicit.md', 'notes/one.md', `sessions/${folder}/one.json`]);
    assert.equal(sources.notes.length, 3);
    const extracted = extractReconciliationEvidence(sources, root);
    assert.deepEqual(extracted.evidence.find((item) => item.text === 'Keep the design').source, { path: 'notes/one.md', line: 2 });
    const active = { orientation: [], decisions: [], evidence: [], unfinished: ['AGE-261 finish work'] };
    const result = classifyReconciliationEvidence(extracted.evidence, active, [{ reference: 'AGE-261', state: 'complete' }, { reference: 'AGE-262', state: 'open' }, { reference: 'AGE-262', state: 'complete' }]);
    assert.equal(result.find((item) => item.text === 'Keep the design').status, 'proposed');
    assert.equal(result.find((item) => item.text === 'AGE-261 finish work').status, 'superseded');
    assert.equal(result.find((item) => item.text === 'AGE-262 check work').status, 'unresolved');
    assert.equal(result.find((item) => item.text === 'No identity').status, 'unresolved');
    assert.equal(await readFile(join(root, 'notes', 'one.md'), 'utf8'), note);
    assert.equal(await readFile(join(root, 'sessions', folder, 'one.json'), 'utf8'), journal);
    const authority = await readReconciliationAuthority(['AGE-261', 'AGE-262'], (id) => async () => id === 'AGE-261' ? { ok: true, value: { id, state: 'done' } } : { ok: false, error: {} });
    assert.deepEqual(authority, [{ reference: 'AGE-261', state: 'complete' }, { reference: 'AGE-262', state: 'unavailable' }]);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('rejects unsafe and malformed journal identities and reports bounded scans', async () => {
  const root = await mkdtemp(join(tmpdir(), 'reconcile-limits-'));
  try {
    const folder = createHash('sha256').update('other').digest('hex');
    await mkdir(join(root, 'sessions', folder), { recursive: true });
    const invalid = JSON.stringify({ schema: 1, checkout: root, chat: 'chat', id: 'one', previous: '', intention: '', started_at: 1, observed_at: 1, state: { kind: 'active' }, events: [], receipts: [], issues: [], notes: [], progress: { orientation: [], decisions: ['Do not trust'], evidence: [], unfinished: [] } });
    await writeFile(join(root, 'sessions', folder, 'one.json'), invalid);
    await writeFile(join(root, 'large.md'), 'x'.repeat(256 * 1024 + 1));
    const sources = await collectReconciliationSources({ checkout: root, journalRoot: 'sessions', notes: ['large.md', '../outside.md'] });
    assert.ok(sources.notes.some((note) => note.path === 'large.md' && note.reason.includes('limit')));
    assert.ok(sources.notes.some((note) => note.path === '../outside.md' && note.reason.includes('unsafe')));
    const extracted = extractReconciliationEvidence(sources, root);
    assert.equal(extracted.evidence.length, 0);
    assert.ok(extracted.notes.some((note) => note.path.endsWith('/one.json')));
    assert.equal(await readFile(join(root, 'sessions', folder, 'one.json'), 'utf8'), invalid);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('tracker failures and lookup limits stay unresolved, and canceled is identified correctly', async () => {
  let calls = 0;
  const references = Array.from({ length: 101 }, (_, index) => `AGE-${index}`);
  const authority = await readReconciliationAuthority(references, () => async () => { calls += 1; throw Error('offline'); });
  assert.equal(calls, 100);
  assert.ok(authority.every((item) => item.state === 'unavailable'));
  const item = { kind: 'unfinished', text: 'AGE-3 work', source: { path: 'notes.md', line: 1 }, references: ['AGE-3'] };
  const progress = { orientation: [], decisions: [], evidence: [], unfinished: ['AGE-3 work'] };
  const [result] = classifyReconciliationEvidence([item], progress, [{ reference: 'AGE-3', state: 'canceled' }]);
  assert.equal(result.status, 'superseded');
  assert.match(result.reason, /canceled/);
});
