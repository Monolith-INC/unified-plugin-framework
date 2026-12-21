import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { materializeSkill } from '../dist/tooling-host.js';
import { readSkillUpgrade, updateSkill } from '../dist/tooling-skill-upgrade.js';
import { openUpgradeJournal, releaseIdentity } from '../dist/tooling-upgrade-journal.js';
import { parseBootstrap } from '../dist/tooling-input.js';
import { readExactSkillTree } from '../dist/plugin-reader.js';

const [project, output, state] = process.argv.slice(2);
const spec = { plugin: 'fixture', sourceSkill: 'skill', targetName: 'skill' };
const folder = join(project, '.codex/skills');
const run = async () => {
  if (state === undefined) return materializeSkill(project, folder, spec, 'python3.12');
  const plan = parseBootstrap({ host: 'codex', python: 'python3.12', workflows: ['discovery'], pluginRoots: [],
    knowledge: { knowledgeRoot: 'knowledge', documentMode: 'shared', docsRoot: 'docs', vaultRoot: 'docs' } });
  if (!plan.ok) return plan;
  const opened = await openUpgradeJournal(project, state, plan.value, releaseIdentity('skill recovery fixture'), true);
  if (!opened.ok) return opened;
  const prior = join(project, '.upf-tools/retired-dependencies/fixture@1/source/skills/skill');
  const request = {
    project, target: join(folder, 'skill'), spec, python: 'python3.12', journal: opened.value,
    source: join(project, '.upf-tools/plugins/fixture/source/skills/skill'), pin: '0.0.0',
    retained: async () => prior, verifiedIncoming: async () => true,
  };
  const record = await readSkillUpgrade(request);
  if (!record.ok) return record;
  const live = readExactSkillTree(request.target);
  const previous = readExactSkillTree(prior);
  const incoming = readExactSkillTree(request.source);
  const decision = !live.ok ? { kind: 'missing' }
    : previous.ok && live.value === previous.value ? { kind: 'previous', version: '1', digest: live.value }
    : incoming.ok && live.value === incoming.value ? { kind: 'incoming' } : { kind: 'insufficient' };
  return updateSkill(request, record.value, decision);
};
await writeFile(output, JSON.stringify(await run()), { flag: 'wx' });
