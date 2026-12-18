import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,rename,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {materializeSkill} from '../dist/tooling-host.js';

const spec={plugin:'fixture',sourceSkill:'skill',targetName:'skill'};
const setup=async(t)=>{
  const project=await mkdtemp(join(tmpdir(),'upf-skill-upgrade-'));t.after(()=>rm(project,{recursive:true,force:true}));
  const source=join(project,'.upf-tools/plugins/fixture/source/skills/skill');
  const previous=join(project,'.upf-tools/retired-dependencies/fixture@1/source/skills/skill');
  const folder=join(project,'.codex/skills');const target=join(folder,'skill');
  await Promise.all([source,previous,target].map(p=>mkdir(p,{recursive:true})));
  await writeFile(join(source,'SKILL.md'),'new skill\n');await writeFile(join(previous,'SKILL.md'),'old skill\n');
  await writeFile(join(target,'SKILL.md'),'old skill\n');await writeFile(join(target,'.upf-source'),'fixture/skill@1');
  return {project,source,folder,target,backup:join(project,'.upf-tools/retired-skills/1/codex/skill')};
};
test('upgrades a verified skill and retries an interruption after backup', {skip:process.platform==='win32'},async(t)=>{
  const f=await setup(t);await mkdir(join(f.project,'.upf-tools/retired-skills/1/codex'),{recursive:true});await rename(f.target,f.backup);
  assert.equal((await materializeSkill(f.project,f.folder,spec,'python3.12')).ok,true);
  assert.equal(await readFile(join(f.target,'SKILL.md'),'utf8'),'new skill\n');
  assert.equal(await readFile(join(f.backup,'SKILL.md'),'utf8'),'old skill\n');
  assert.equal((await materializeSkill(f.project,f.folder,spec,'python3.12')).ok,true);
});
test('does not replace user edits or an unverifiable retained backup', {skip:process.platform==='win32'},async(t)=>{
  const f=await setup(t);await writeFile(join(f.target,'SKILL.md'),'user edit\n');
  assert.equal((await materializeSkill(f.project,f.folder,spec,'python3.12')).ok,false);
  assert.equal(await readFile(join(f.target,'SKILL.md'),'utf8'),'user edit\n');
  await mkdir(join(f.project,'.upf-tools/retired-skills/1/codex'),{recursive:true});await rename(f.target,f.backup);
  assert.equal((await materializeSkill(f.project,f.folder,spec,'python3.12')).ok,false);
  assert.equal(await readFile(join(f.backup,'SKILL.md'),'utf8'),'user edit\n');
});
test('a staging failure leaves the active skill unchanged and a retry succeeds', {skip:process.platform==='win32'},async(t)=>{
  const f=await setup(t);
  assert.equal((await materializeSkill(f.project,f.folder,spec,'/bin/false')).ok,false);
  assert.equal(await readFile(join(f.target,'SKILL.md'),'utf8'),'old skill\n');
  assert.equal((await materializeSkill(f.project,f.folder,spec,'python3.12')).ok,true);
  assert.equal(await readFile(join(f.target,'SKILL.md'),'utf8'),'new skill\n');
});
