import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { readWorkspaceManifests, validatePolicy } from '../policy.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const names = ['@fixture/a', '@fixture/b'];
const today = '2026-12-05';
const policy = {
  schemaVersion: 1,
  packages: [
    { id: names[0], production: [], development: [names[1]] },
    { id: names[1], production: [], development: [] },
  ],
  ruleIds: ['FIT-003', 'FIT-004'],
  pureModules: ['packages/a/src/domain.ts'],
  forbiddenImports: [{ ruleId: 'FIT-003', from: names[0], imports: [names[1]] }],
  exceptions: [],
};
const exception = {
  ruleId: 'FIT-004', path: 'packages/a/src/domain.ts', fingerprint: 'sha256:' + 'a'.repeat(64),
  rationale: 'Replace the legacy boundary', owner: 'maintainer', expiresOn: '2026-12-07', workItemRef: 'AGE-256',
};
const expectInvalid = (candidate, message) => {
  const result = validatePolicy(candidate, names, today);
  assert.equal(result.kind, 'invalid');
  assert.match(result.message, message);
};

test('FR-001 accepts the checked-in policy and its categorized manifest edges', async () => {
  const entries = await readWorkspaceManifests(root);
  const checkedIn = JSON.parse(await readFile(new URL('../../../docs/architecture/policy.json', import.meta.url), 'utf8'));
  const ids = entries.map(({ manifest }) => manifest.name);
  assert.deepEqual(validatePolicy(checkedIn, ids, today), { kind: 'valid', policy: checkedIn });
  const edges = (manifest, keys) => [...new Set(keys.flatMap(key =>
    Object.keys(manifest[key] ?? {}).filter(id => ids.includes(id))))].sort();
  const observed = entries.map(({ manifest }) => ({
    id: manifest.name,
    production: edges(manifest, ['dependencies', 'optionalDependencies', 'peerDependencies']),
    development: edges(manifest, ['devDependencies']),
  })).sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(checkedIn.packages, observed);
});

test('FR-001 requires an explicit policy entry for every real package', () => {
  assert.equal(validatePolicy(policy, names, today).kind, 'valid');
  expectInvalid({ ...policy, schemaVersion: 2 }, /schemaVersion/);
  expectInvalid({ ...policy, packages: policy.packages.slice(1) }, /missing.*@fixture\/a/i);
  expectInvalid({ ...policy, packages: [...policy.packages, policy.packages[0]] }, /duplicate.*@fixture\/a/i);
  expectInvalid({ ...policy, packages: [...policy.packages, { id: '@fixture/c', production: [], development: [] }] }, /unknown.*@fixture\/c/i);
  expectInvalid({ ...policy, packages: [...policy.packages, { id: '@fixture/*', production: [], development: [] }] }, /packages/);
});

test('FR-001 validates production and development allowances separately', () => {
  expectInvalid({ ...policy, packages: [{ id: names[0], development: [] }, policy.packages[1]] }, /production/);
  expectInvalid({ ...policy, packages: [{ ...policy.packages[0], development: ['*'] }, policy.packages[1]] }, /development/);
  expectInvalid({ ...policy, packages: [{ ...policy.packages[0], production: [names[1], names[1]] }, policy.packages[1]] }, /production/);
});

test('FR-001 accepts exact live exceptions and rejects expired, broad, and incomplete ones', () => {
  assert.equal(validatePolicy({ ...policy, exceptions: [exception] }, names, today).kind, 'valid');
  const withException = overrides => ({ ...policy, exceptions: [{ ...exception, ...overrides }] });
  expectInvalid(withException({ expiresOn: today }), /expir/i);
  expectInvalid(withException({ expiresOn: '2027-02-30' }), /expiresOn/);
  expectInvalid(withException({ path: 'packages/a/**' }), /path/);
  expectInvalid(withException({ path: 'packages/a' }), /path/);
  expectInvalid(withException({ path: '../outside.ts' }), /path/);
  expectInvalid(withException({ owner: '' }), /owner/);
  expectInvalid(withException({ fingerprint: 'anything' }), /fingerprint/);
  expectInvalid(withException({ ruleId: 'FIT-999' }), /ruleId/);
});
