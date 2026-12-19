import assert from 'node:assert/strict';
import { cp, mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { copyAssembledAgentResources } from '../scripts/release-plugin-source.mjs';
import { copyReleaseDocuments } from '../scripts/release-documentation.mjs';

test('release resources include assembled skills, policy and all role templates', async () => {
  const source = await mkdtemp(join(tmpdir(), 'upf-assembled-'));
  const destination = await mkdtemp(join(tmpdir(), 'upf-archive-'));
  const paths = [
    'skills/agent-management/SKILL.md',
    'io.github.monolith-inc.agents/host-profiles.json',
    'io.github.monolith-inc.agents/policy.json',
    ...['discovery', 'implementer', 'reviewer', 'knowledge'].map((role) =>
      `io.github.monolith-inc.agents/templates/upf-${role}.template.md`),
  ];
  await Promise.all(paths.map(async (path) => {
    await mkdir(join(source, path, '..'), { recursive: true });
    await writeFile(join(source, path), path);
  }));
  await copyAssembledAgentResources(source, destination);
  assert.deepEqual(await Promise.all(paths.map((path) => readFile(join(destination, path), 'utf8'))), paths);
});

test('release documentation links resolve with the files present at the documentation copy step', async () => {
  const repository = resolve(import.meta.dirname, '../../..');
  const destination = await mkdtemp(join(tmpdir(), 'upf-archive-'));
  await Promise.all(['LICENSE', 'NOTICE', 'io.github.monolith-inc.upf'].map((path) =>
    cp(join(repository, path), join(destination, path), { recursive: true })));
  await copyReleaseDocuments(repository, destination);
  assert.match(await readFile(join(destination, 'docs/architecture/mamt.md'), 'utf8'), /plugin\.json/);
});
