import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { checkPureModules, inspectPureModule } from '../functional-rules.mjs';
import { readArchitecturePolicy, readWorkspaceManifests } from '../policy.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const pure = 'src/domain.ts';
const source = text => inspectPureModule(root, join(root, pure), text);

test('FR-004 rejects direct I/O, ambient effects, and computed module loading inside a designated module', () => {
  const found = source([
    "import { readFile } from 'node:fs/promises';",
    "const x = require('http');",
    'const clock = Date.now();',
    'const entropy = Math.random();',
    'const fetcher = globalThis.fetch;',
    'const proc = process.stdin;',
    'await import(candidate);',
  ].join('\n'));
  assert.deepEqual(found.map(({ ruleId, path, line }) => [ruleId, path, line]),
    Array.from({ length: 7 }, (_, i) => ['FIT-004', pure, i + 1]));
  assert.ok(found.every(({ column, fingerprint }) => column > 0 && /^sha256:[a-f0-9]{64}$/.test(fingerprint)));
});

test('FR-004 detects direct mutations and empty catches and accepts ordinary transformations', () => {
  const found = source('let local = 0;\nobj.count += 1;\nlist.push(1);\n++obj.count;\ndelete obj.old;\ntry { run(); } catch {}');
  assert.deepEqual(found.map(({ ruleId, line }) => [ruleId, line]),
    Array.from({ length: 6 }, (_, i) => ['FIT-006', i + 1]));
  assert.deepEqual(source('const next = xs => xs.toSorted().map(x => ({ ...x, count: x.count + 1 }));'), []);
});

test('FR-004 enforces only the selected files and applies only exact reviewed exceptions', async t => {
  const fixture = await mkdtemp(join(tmpdir(), 'upf-architecture-purity-'));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  await mkdir(join(fixture, 'src'));
  const file = join(fixture, pure);
  const reason = 'const fallback = Math.random();';
  await writeFile(file, reason);
  await writeFile(join(fixture, 'src/io.ts'), "import 'node:fs';");
  const [finding] = await checkPureModules(fixture, { pureModules: [pure], exceptions: [] });
  assert.equal(finding.path, pure);
  assert.deepEqual(await checkPureModules(fixture, { pureModules: [pure], exceptions: [finding] }), []);
  await writeFile(file, reason.replace('fallback', 'result'));
  const [different] = await checkPureModules(fixture, { pureModules: [pure], exceptions: [finding] });
  assert.notEqual(different.fingerprint, finding.fingerprint);
});

test('FR-004 checks the configured workspace modules and leaves established I/O boundaries available', async () => {
  const entries = await readWorkspaceManifests(root);
  const policy = await readArchitecturePolicy(root, entries, '2026-12-05');
  assert.equal(policy.kind, 'valid');
  assert.deepEqual(await checkPureModules(root, policy.policy), []);
});

test('FR-004 recognizes qualified ambient access and respects local bindings', () => {
  const found = source([
    'const clock = globalThis.Date.now();',
    "const entropy = globalThis['Math']['random']();",
    'export const choose = (process: { readonly value: number }) => process.value;',
    'export const local = (Math: { random: () => number }) => Math.random();',
  ].join('\n'));
  assert.deepEqual(found.map(({ ruleId, line }) => [ruleId, line]), [['FIT-004', 1], ['FIT-004', 2]]);
});
