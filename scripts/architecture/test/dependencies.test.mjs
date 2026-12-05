import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { analyzeDependencies } from '../dependencies.mjs';
import { readArchitecturePolicy, readWorkspaceManifests } from '../policy.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const row = (name, fields = {}) => ({ path: `packages/${name}/package.json`, manifest: { name, ...fields } });
const result = (rows, allowed) => analyzeDependencies(rows, {
  packages: rows.map(({ manifest }) => ({ id: manifest.name, production: [], development: [], ...allowed?.[manifest.name] })),
});

test('FR-002 accepts the current workspace and distinguishes development from production', async () => {
  const rows = await readWorkspaceManifests(root);
  const policy = await readArchitecturePolicy(root, rows, '2026-12-05');
  assert.equal(policy.kind, 'valid');
  const checked = analyzeDependencies(rows, policy.policy);
  assert.equal(checked.kind, 'valid');
  assert.equal(checked.production.has('@agent-plugins/core'), true);
  assert.equal(checked.production.get('@agent-plugins/adapter-claude').includes('@agent-plugins/testing'), false);
  assert.equal(checked.combined.get('@agent-plugins/adapter-claude').includes('@agent-plugins/testing'), true);
});

test('FR-002 reports the same exact production cycle regardless of manifest or key order', () => {
  const a = row('a', { dependencies: { c: 'workspace:*', b: 'workspace:*' } });
  const b = row('b', { optionalDependencies: { a: 'workspace:*' } });
  const c = row('c', { peerDependencies: { a: 'workspace:*' } });
  const expected = { kind: 'invalid', ruleId: 'FIT-001', graph: 'production', cycle: ['a', 'b', 'a'],
    message: 'Workspace dependency cycle (production): a -> b -> a' };
  assert.deepEqual(result([c, b, a]), expected);
  assert.deepEqual(result([row('a', { dependencies: { b: 'workspace:*', c: 'workspace:*' } }), c, b]), expected);
});

test('FR-002 detects cycles introduced by development dependencies and preserves their exact path', () => {
  const rows = [row('b', { devDependencies: { c: 'workspace:*' } }), row('c', { dependencies: { a: 'workspace:*' } }),
    row('a', { dependencies: { b: 'workspace:*' } })];
  const checked = result(rows);
  assert.equal(checked.kind, 'invalid');
  assert.equal(checked.graph, 'combined');
  assert.deepEqual(checked.cycle, ['a', 'b', 'c', 'a']);
});

test('declared workspace edges have category-specific allowances and unresolved workspace links fail', () => {
  const rows = [row('a', { peerDependencies: { b: 'workspace:*' } }), row('b')];
  const forbidden = result(rows, { a: { development: ['b'] } });
  assert.equal(forbidden.ruleId, 'FIT-002');
  assert.match(forbidden.message, /production allowance.*b/);
  const missing = result([row('a', { dependencies: { missing: 'workspace:*' } })]);
  assert.equal(missing.ruleId, 'FIT-002');
  assert.match(missing.message, /unknown workspace package missing/i);
});

test('FR-002 exits unsuccessfully for a cycle when run from the command line', t => {
  const fixture = mkdtempSync(join(tmpdir(), 'upf-cycle-'));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  const writeJson = (relative, value) => {
    const file = join(fixture, relative);
    mkdirSync(dirname(file), { recursive: true });
    return writeFileSync(file, JSON.stringify(value));
  };
  writeJson('packages/a/package.json', { name: 'a', dependencies: { b: 'workspace:*' } });
  writeJson('packages/b/package.json', { name: 'b', devDependencies: { a: 'workspace:*' } });
  writeJson('docs/architecture/policy.json', {
    schemaVersion: 1, ruleIds: ['FIT-001'], pureModules: [], forbiddenImports: [], exceptions: [],
    packages: [{ id: 'a', production: ['b'], development: [] }, { id: 'b', production: [], development: ['a'] }],
  });
  const result = spawnSync(process.execPath, [fileURLToPath(new URL('../dependencies.mjs', import.meta.url)), fixture],
    { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /FIT-001.*combined.*a -> b -> a/);
});
