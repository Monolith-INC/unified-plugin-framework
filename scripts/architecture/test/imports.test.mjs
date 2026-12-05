import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { checkWorkspaceImports } from '../imports.mjs';
import { readArchitecturePolicy, readWorkspaceManifests } from '../policy.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const workspace = { '@fixture/a': 'a', '@fixture/b': 'b', '@fixture/c': 'c' };
const policy = {
  packages: [
    { id: '@fixture/a', production: ['@fixture/b'], development: ['@fixture/c'] },
    { id: '@fixture/b', production: [], development: [] },
    { id: '@fixture/c', production: [], development: [] },
  ],
  forbiddenImports: [],
  exceptions: [],
};

const fixture = async (t, contents, selectedPolicy = policy) => {
  const path = await mkdtemp(join(tmpdir(), 'upf-architecture-imports-'));
  t.after(() => rm(path, { recursive: true, force: true }));
  const write = async ([relative, text]) => {
    const file = join(path, relative);
    await mkdir(dirname(file), { recursive: true });
    return writeFile(file, text);
  };
  await Promise.all(Object.entries({
    ...Object.fromEntries(Object.entries(workspace).map(([name, dir]) => [
      `packages/${dir}/package.json`, JSON.stringify({ name, type: 'module' }),
    ])),
    'packages/a/tsconfig.json': JSON.stringify({ compilerOptions: {
      module: 'NodeNext', moduleResolution: 'NodeNext', paths: { '@local/*': ['../b/src/*'], '@fixture/b/*': ['../b/src/*'] },
    } }),
    'packages/b/src/allowed.ts': 'export type Value = string;',
    'packages/b/src/forbidden.ts': 'export const value = 1;',
    'packages/c/src/index.ts': 'export const value = 1;',
    ...contents,
  }).map(write));
  const scope = join(path, 'packages/a/node_modules/@fixture');
  await mkdir(scope, { recursive: true });
  await symlink(join(path, 'packages/b'), join(scope, 'b'), 'junction');
  return checkWorkspaceImports(path, await readWorkspaceManifests(path), selectedPolicy);
};

test('FR-003 permits declared production edges from aliases and relative imports and allows test-only dependencies in tests', async t => {
  assert.deepEqual(await fixture(t, {
    'packages/a/package.json': JSON.stringify({ name: '@fixture/a', type: 'module',
      dependencies: { '@fixture/b': 'workspace:*' }, devDependencies: { '@fixture/c': 'workspace:*' } }),
    'packages/a/src/index.ts': "import type { Value } from '@local/allowed.js';\nexport type { Value as Output } from '../../b/src/allowed.js';\n",
    'packages/a/test/index.test.mjs': "await import('../../c/src/index.js');\nrequire('../../b/src/allowed.js');",
  }), []);
});

test('FR-003 identifies re-exports, type-only references, literal imports and require with rule ID and source location', async t => {
  const result = await fixture(t, {
    'packages/a/package.json': JSON.stringify({ name: '@fixture/a', type: 'module', devDependencies: { '@fixture/c': 'workspace:*' } }),
    'packages/a/src/index.ts': [
      "import type { Value } from '@local/allowed.js';",
      "export { value } from '@fixture/b/forbidden.js';",
      "await import('../../c/src/index.js');",
      "require('../../c/src/index.js');",
      "type T = typeof import('../../b/src/allowed.js');",
      "import '@fixture/missing';",
    ].join('\n'),
  }, { ...policy, forbiddenImports: [{ ruleId: 'FIT-003', from: '@fixture/a', imports: ['@fixture/b'] }] });
  assert.deepEqual(result.map(({ ruleId, path, line }) => [ruleId, path, line]),
    Array.from({ length: 6 }, (_, i) => ['FIT-003', 'packages/a/src/index.ts', i + 1]));
  assert.match(result[1].message, /forbidden/i);
  assert.match(result[2].message, /production/i);
  assert.match(result[5].message, /unresolved/i);
  assert.ok(result.every(entry => entry.column > 0));
});

test('FR-003 checks the real workspace with built package exports', async () => {
  const manifests = await readWorkspaceManifests(root);
  const result = await readArchitecturePolicy(root, manifests, '2026-12-05');
  assert.equal(result.kind, 'valid');
  assert.deepEqual(await checkWorkspaceImports(root, manifests, result.policy), []);
});

test('FR-003 resolves CommonJS static imports and explicit type-import modes using the correct condition', async t => {
  const result = await fixture(t, {
    'packages/a/package.json': JSON.stringify({ name: '@fixture/a', type: 'module',
      imports: { '#boundary': { import: './src/local.mjs', require: '@fixture/b/adapter' } } }),
    'packages/a/src/local.mjs': 'export const value = 1;',
    'packages/a/src/es.mts': "import '#boundary';",
    'packages/a/src/common.cts': "import '#boundary';",
    'packages/a/src/override.mts': "import type { Value } from '#boundary' with { 'resolution-mode': 'require' };",
    'packages/b/package.json': JSON.stringify({ name: '@fixture/b', type: 'module',
      exports: { './adapter': { require: './src/forbidden.cts' } } }),
    'packages/b/src/forbidden.cts': 'export type Value = string;',
  }, { ...policy, forbiddenImports: [{ ruleId: 'FIT-003', from: '@fixture/a', imports: ['@fixture/b'] }] });
  assert.deepEqual(result.map(({ path }) => path), ['packages/a/src/common.cts', 'packages/a/src/override.mts']);
  assert.ok(result.every(({ message }) => message.startsWith('Forbidden import')));
});
