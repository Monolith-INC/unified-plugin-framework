import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { copyAssembledAgentResources } from '../scripts/release-plugin-source.mjs';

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
