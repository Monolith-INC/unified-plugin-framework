import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { dependencyMaterializations, materializeSkill } from '../dist/tooling-host.js';
import { WORKFLOWS } from '@agent-plugins/workflows';
import { retiredEarlierBacklogRendering, retiredLatestBacklogRendering } from '../dist/tooling-retired-backlog-renderings.js';

const plugin = 'agile-backlog-toolkit';
const skill = 'generate-work-item';
const spec = dependencyMaterializations([{ adapter: WORKFLOWS['project-tracking'] }]).find(item => item.plugin === plugin && item.sourceSkill === skill);
const raw = `# Generate Work Item
| \`parent\` | when type ≠ epic | Parent id or Azure URL (Epic→Feature, Feature→Story) |
| \`feature\` | Feature | Epic id |
| \`user-story\` | User Story | Feature id |
If \`parent\` is missing when required: STOP and ask once. If parent type mismatches hierarchy: STOP
`;

test('native generator materialization retires exact previous renderings and preserves edited copies', {skip: process.platform === 'win32'}, async t => {
  const project = await mkdtemp(join(tmpdir(), 'upf-backlog-projection-'));
  t.after(() => rm(project, { recursive: true, force: true }));
  const source = join(project, '.upf-tools/plugins', plugin, 'source/skills', skill);
  const folder = join(project, '.agents/skills');
  const target = join(folder, skill);
  await mkdir(source, { recursive: true });
  await writeFile(join(source, 'SKILL.md'), raw);
  await writeFile(join(source, 'reference.txt'), 'original');
  assert.equal(spec.projection, undefined);
  const fresh = await materializeSkill(project, folder, spec, 'python3.12');
  assert.equal(fresh.ok, true, JSON.stringify(fresh));
  assert.equal(await readFile(join(target, 'SKILL.md'), 'utf8'), raw);
  for (const prior of [retiredEarlierBacklogRendering(raw), retiredLatestBacklogRendering(raw)]) {
    await writeFile(join(target, 'SKILL.md'), prior);
    const result = await materializeSkill(project, folder, spec, 'python3.12');
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(await readFile(join(target, 'SKILL.md'), 'utf8'), raw);
  }
  const old = retiredEarlierBacklogRendering(raw);
  await writeFile(join(target, 'SKILL.md'), old + '\nUser edit');
  assert.equal((await materializeSkill(project, folder, spec, 'python3.12')).error.code, 'modified-file');
  await writeFile(join(target, 'SKILL.md'), old);
  await writeFile(join(target, 'reference.txt'), 'user edit');
  assert.equal((await materializeSkill(project, folder, spec, 'python3.12')).error.code, 'modified-file');
  assert.equal(await readFile(join(target, 'reference.txt'), 'utf8'), 'user edit');
  await writeFile(join(target, 'reference.txt'), 'original');
  await writeFile(join(target, '.upf-source'), 'different-owner');
  assert.equal((await materializeSkill(project, folder, spec, 'python3.12')).error.code, 'modified-file');
  assert.equal(await readFile(join(target, 'SKILL.md'), 'utf8'), old);
});
