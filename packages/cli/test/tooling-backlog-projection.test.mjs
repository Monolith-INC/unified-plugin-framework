import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { materializeSkill } from '../dist/tooling-host.js';
import { previousBacklogDraftSkill, projectBacklogDraftSkill } from '../dist/tooling-backlog-projection.js';

const plugin = 'agile-backlog-toolkit';
const skill = 'generate-work-item';
const spec = { plugin, sourceSkill: skill, targetName: skill,
  projection: { render: projectBacklogDraftSkill, prior: [previousBacklogDraftSkill] } };
const raw = `# Generate Work Item
| \`parent\` | when type ≠ epic | Parent id or Azure URL (Epic→Feature, Feature→Story) |
| \`feature\` | Feature | Epic id |
| \`user-story\` | User Story | Feature id |
If \`parent\` is missing when required: STOP and ask once. If parent type mismatches hierarchy: STOP
`;

test('upgrade accepts exact preceding and raw projections only, with ownership and full-tree checks', {skip: process.platform === 'win32'}, async t => {
  const project = await mkdtemp(join(tmpdir(), 'upf-backlog-projection-'));
  t.after(() => rm(project, { recursive: true, force: true }));
  const source = join(project, '.upf-tools/plugins', plugin, 'source/skills', skill);
  const folder = join(project, '.agents/skills');
  const target = join(folder, skill);
  await mkdir(source, { recursive: true });
  await mkdir(target, { recursive: true });
  await writeFile(join(source, 'SKILL.md'), raw);
  await writeFile(join(source, 'reference.txt'), 'original');
  await writeFile(join(target, '.upf-source'), `${plugin}/${skill}@0.13.0`);
  await writeFile(join(target, 'reference.txt'), 'original');
  for (const prior of [raw, previousBacklogDraftSkill(raw)]) {
    await writeFile(join(target, 'SKILL.md'), prior);
    const result = await materializeSkill(project, folder, spec, 'python3.12');
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(await readFile(join(target, 'SKILL.md'), 'utf8'), projectBacklogDraftSkill(raw));
  }
  const old = previousBacklogDraftSkill(raw);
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
