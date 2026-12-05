import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const cli = fileURLToPath(new URL('../dist/index.js', import.meta.url));
const pullRequest = { provider: 'azure-devops', repository: 'project/repo', ref: '17', revision: 'reviewed-head' };
const run = (root, action, input) => JSON.parse(execFileSync(process.execPath,
  [cli, 'review-walkthrough', action, JSON.stringify(input)], { cwd: root, encoding: 'utf8' }));

test('a walkthrough offer and its answer survive new CLI processes and stay scoped to the same project and pull request', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'upf-walkthrough-'));
  const other = mkdtempSync(join(tmpdir(), 'upf-walkthrough-'));
  t.after(() => rmSync(root, { recursive: true }));
  t.after(() => rmSync(other, { recursive: true }));
  assert.equal(run(root, 'offer', pullRequest).kind, 'offer');
  assert.equal(run(root, 'offer', pullRequest).kind, 'pending');
  assert.equal(run(root, 'answer', { ...pullRequest, answer: 'declined' }).kind, 'declined');
  assert.equal(run(root, 'offer', pullRequest).kind, 'declined');
  assert.equal(run(root, 'offer', { ...pullRequest, revision: 'new-head' }).kind, 'declined');
  assert.equal(run(root, 'answer', { ...pullRequest, answer: 'accepted' }).kind, 'review-changed');
  assert.equal(run(root, 'offer', { ...pullRequest, ref: '18' }).kind, 'offer');
  assert.equal(run(other, 'offer', pullRequest).kind, 'offer');
  assert.equal(run(other, 'answer', { ...pullRequest, answer: 'accepted' }).kind, 'accepted');
  assert.equal(run(other, 'offer', pullRequest).kind, 'accepted');
  const pending = { ...pullRequest, ref: '19' };
  const refreshed = { ...pending, revision: 'new-head' };
  assert.equal(run(other, 'offer', pending).kind, 'offer');
  assert.equal(run(other, 'offer', refreshed).kind, 'pending');
  assert.equal(run(other, 'answer', { ...pending, answer: 'accepted' }).kind, 'review-changed');
  assert.equal(run(other, 'answer', { ...refreshed, answer: 'accepted' }).kind, 'accepted');
});
