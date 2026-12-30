import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { findDraftPath, findDraftSources, verifyDraftSource } from '../dist/discovery-draft-source.js';

const project = () => { const root = mkdtempSync(join(tmpdir(), 'draft-source-')); mkdirSync(join(root, 'backlog')); writeFileSync(join(root, 'backlog', 'README.md'), '| ID |\n| --- |\n| DAY-002 |\n| DAY-003 |\n| DAY-004 |\n'); return root; };
test('exact key, title, provenance, and changed source', () => {
  const root = project();
  const path = join(root, 'backlog', 'DAY-002-due-dates.md');
  writeFileSync(path, '# DAY-002 — Add due dates\nDescription');
  const found = findDraftSources(root, 'DAY-002');
  assert.equal(found.kind, 'complete');
  assert.equal(found.candidates[0].title, 'Add due dates');
  assert.equal(found.candidates[0].draft.path, 'backlog/DAY-002-due-dates.md');
  assert.equal(verifyDraftSource(root, 'DAY-002', found.candidates[0].draft), true);
  assert.deepEqual(findDraftSources(root, 'DAY-00').candidates, []);
  assert.equal(verifyDraftSource(project(), 'DAY-002', found.candidates[0].draft), false);
  writeFileSync(path, '# Changed');
  assert.equal(verifyDraftSource(root, 'DAY-002', found.candidates[0].draft), false);
});
test('duplicates, traversal, symlinks and oversized files fail safely', () => {
  const root = project();
  writeFileSync(join(root, 'backlog', 'DAY-002-a.md'), '# DAY-002: One');
  writeFileSync(join(root, 'backlog', 'DAY-002-b.md'), '# DAY-002: Two');
  assert.equal(findDraftSources(root, 'DAY-002').candidates.length, 2);
  assert.equal(findDraftSources(root, '../DAY-002').kind, 'incomplete');
  symlinkSync('/etc/passwd', join(root, 'backlog', 'DAY-003-a.md'));
  assert.equal(findDraftSources(root, 'DAY-003').kind, 'incomplete');
  writeFileSync(join(root, 'backlog', 'DAY-004-a.md'), 'x'.repeat(256 * 1024 + 1));
  assert.equal(findDraftSources(root, 'DAY-004').kind, 'incomplete');
});
test('the bounded project index is checked and candidate-set changes invalidate resume', () => {
  const root = project();
  const index = join(root, 'backlog', 'README.md');
  writeFileSync(index, '# Backlog\n\n| ID | Summary |\n| --- | --- |\n| DAY-002 | Due dates |\n');
  writeFileSync(join(root, 'backlog', 'DAY-002-one.md'), '# DAY-002: Due dates');
  const result = findDraftSources(root, 'DAY-002');
  assert.equal(result.kind, 'complete');
  const saved = result.candidates[0].draft;
  writeFileSync(join(root, 'backlog', 'DAY-002-two.md'), '# DAY-002: Alternative');
  assert.equal(verifyDraftSource(root, 'DAY-002', saved), false);
  writeFileSync(index, '# Not an index');
  assert.equal(findDraftSources(root, 'DAY-002').kind, 'incomplete');
  writeFileSync(index, 'x'.repeat(256 * 1024 + 1));
  assert.equal(findDraftSources(root, 'DAY-002').kind, 'incomplete');
});
test('a filename cannot disguise a conflicting heading key', () => {
  const root = project();
  writeFileSync(join(root, 'backlog', 'DAY-002-due-dates.md'), '# DAY-003: Other item');
  assert.equal(findDraftSources(root, 'DAY-002').kind, 'incomplete');
});

test('a file alone or a partial key cannot resolve a draft', () => {
  const root = project();
  writeFileSync(join(root, 'backlog', 'DAY-002-next.md'), '# Another item');
  assert.equal(findDraftSources(root, 'DAY-002').kind, 'incomplete');
  writeFileSync(join(root, 'backlog', 'DAY-002-next.md'), '# DAY-002-next: Another item');
  assert.equal(findDraftSources(root, 'DAY-002').kind, 'incomplete');
  assert.equal(findDraftSources(root, 'DAY-002-next').kind, 'incomplete');
  const empty = mkdtempSync(join(tmpdir(), 'draft-no-index-'));
  mkdirSync(join(empty, 'backlog'));
  writeFileSync(join(empty, 'backlog', 'DAY-002.md'), '# DAY-002: Unindexed');
  assert.equal(findDraftSources(empty, 'DAY-002').kind, 'incomplete');
});

test('exact indexed backlog path selects only the requested original candidate', () => {
  const root = project();
  writeFileSync(join(root, 'backlog', 'DAY-002-one.md'), '# DAY-002: One');
  writeFileSync(join(root, 'backlog', 'DAY-002-two.md'), '# DAY-002: Two');
  const found = findDraftPath(root, 'backlog/DAY-002-two.md');
  assert.equal(found.kind, 'complete');
  assert.deepEqual(found.candidates.map(item => item.title), ['Two']);
  assert.equal(verifyDraftSource(root, 'DAY-002', found.candidates[0].draft), true);
  assert.equal(findDraftPath(root, 'backlog/../DAY-002-two.md').kind, 'incomplete');
  assert.equal(findDraftPath(root, 'backlog/README.md').kind, 'incomplete');
  assert.equal(findDraftPath(root, 'backlog/DAY-002-missing.md').kind, 'incomplete');
});
