import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cp,mkdir,mkdtemp,readdir,readFile,rename,rm,stat,utimes,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join,relative} from 'node:path';
import {test} from 'node:test';
import {distributionFiles} from '../dist/distribution.js';
import {readContentTree} from '../dist/plugin-reader.js';
import {materializeSkill} from '../dist/tooling-host.js';

const spec={plugin:'fixture',sourceSkill:'skill',targetName:'skill'};
const retain = async (project, version) => {
  const distribution = join(project, '.upf-tools/distributions', version);
  const source = join(distribution, 'dependencies', 'fixture@' + version);
  const wrapper = join(project, '.upf-tools/retired-dependencies', 'fixture@' + version);
  await cp(join(wrapper, 'source'), source, { recursive: true });
  await writeFile(join(distribution, 'distribution.json'), JSON.stringify({ format: 'upf-distribution/1',
    plugins: [{ plugin: spec.plugin, version, files: distributionFiles(source) }] }));
  await writeFile(join(wrapper, 'upf-source.json'), JSON.stringify({ source, version }));
};
const setup=async(t)=>{
  const project=await mkdtemp(join(tmpdir(),'upf-skill-upgrade-'));t.after(()=>rm(project,{recursive:true,force:true}));
  const source=join(project,'.upf-tools/plugins/fixture/source/skills/skill');
  const previous=join(project,'.upf-tools/retired-dependencies/fixture@1/source/skills/skill');
  const folder=join(project,'.codex/skills');const target=join(folder,'skill');
  await Promise.all([source,previous,target].map(p=>mkdir(p,{recursive:true})));
  await writeFile(join(source,'SKILL.md'),'new skill\n');await writeFile(join(previous,'SKILL.md'),'old skill\n');
  await writeFile(join(target,'SKILL.md'),'old skill\n');await writeFile(join(target,'.upf-source'),'fixture/skill@1');
  await retain(project, '1');
  const location=relative(project,target);
  const transaction=join(project,'.upf-tools','skill-upgrades',`${createHash('sha256').update(location).digest('hex')}.json`);
  return {project,source,folder,target,location,transaction,backup:join(project,'.upf-tools/retired-skills/1/codex/skill')};
};
test('upgrades a verified skill and retries an interruption after backup', {skip:process.platform==='win32'},async(t)=>{
  const f=await setup(t);await mkdir(join(f.project,'.upf-tools/retired-skills/1/codex'),{recursive:true});await rename(f.target,f.backup);
  assert.equal((await materializeSkill(f.project,f.folder,spec,'python3.12')).ok,true);
  assert.equal(await readFile(join(f.target,'SKILL.md'),'utf8'),'new skill\n');
  assert.equal(await readFile(join(f.backup,'SKILL.md'),'utf8'),'old skill\n');
  assert.equal(JSON.parse(await readFile(f.transaction,'utf8')).phase,'complete');
  assert.equal((await materializeSkill(f.project,f.folder,spec,'python3.12')).ok,true);
});
const olderBackup=async(f)=>{
  const oldSource=join(f.project,'.upf-tools/retired-dependencies/fixture@0/source/skills/skill');
  const oldBackup=join(f.project,'.upf-tools/retired-skills/0/codex/skill');
  await Promise.all([oldSource,oldBackup].map(path=>mkdir(path,{recursive:true})));
  await writeFile(join(oldSource,'SKILL.md'),'older skill\n');
  await writeFile(join(oldBackup,'SKILL.md'),'older skill\n');
  await writeFile(join(oldBackup,'.upf-source'),'fixture/skill@0');
  await retain(f.project, '0');
  return oldBackup;
};
const interrupted=async(f)=>{
  const receipt={phase:'pending',target:f.location,from:'1',to:'fixture/skill@0.0.0',
    before:readContentTree(f.target).value,after:readContentTree(f.source).value};
  await mkdir(dirname(f.backup),{recursive:true});
  await rename(f.target,f.backup);
  return receipt;
};
test('a pending upgrade selects its exact predecessor and retains older backups', {skip:process.platform==='win32'},async(t)=>{
  const f=await setup(t);const old=await olderBackup(f);const pending=await interrupted(f);
  await mkdir(dirname(f.transaction),{recursive:true});
  await writeFile(f.transaction,JSON.stringify(pending));
  const resumed=await materializeSkill(f.project,f.folder,spec,'python3.12');
  assert.equal(resumed.ok,true,JSON.stringify(resumed));
  assert.equal(await readFile(join(f.target,'SKILL.md'),'utf8'),'new skill\n');
  assert.equal(await readFile(join(f.backup,'SKILL.md'),'utf8'),'old skill\n');
  assert.equal(await readFile(join(old,'SKILL.md'),'utf8'),'older skill\n');
  const completed=await readFile(f.transaction,'utf8');
  assert.deepEqual(JSON.parse(completed),{...pending,phase:'complete'});
  assert.equal((await materializeSkill(f.project,f.folder,spec,'python3.12')).ok,true);
  assert.equal(await readFile(f.transaction,'utf8'),completed);
  await writeFile(f.transaction,JSON.stringify(pending)); // Crash after promotion, before receipt completion.
  assert.equal((await materializeSkill(f.project,f.folder,spec,'python3.12')).ok,true);
  assert.equal(await readFile(f.transaction,'utf8'),completed);
});
test('ambiguous legacy history or a mismatched pending receipt leaves both backups untouched', {skip:process.platform==='win32'},async(t)=>{
  const f=await setup(t);const old=await olderBackup(f);const pending=await interrupted(f);
  const ambiguous=await materializeSkill(f.project,f.folder,spec,'python3.12');
  assert.equal(ambiguous.ok,false);
  assert.match(ambiguous.error.message,/Multiple retained backups/);
  await mkdir(dirname(f.transaction),{recursive:true});
  await writeFile(f.transaction,JSON.stringify({...pending,before:'a'.repeat(64)}));
  const mismatch=await materializeSkill(f.project,f.folder,spec,'python3.12');
  assert.equal(mismatch.ok,false);
  assert.match(mismatch.error.message,/no longer matches/);
  await assert.rejects(readFile(join(f.target,'SKILL.md'),'utf8'),{code:'ENOENT'});
  assert.equal(await readFile(join(old,'SKILL.md'),'utf8'),'older skill\n');
  assert.equal(await readFile(join(f.backup,'SKILL.md'),'utf8'),'old skill\n');
});
test('does not replace user edits or an unverifiable retained backup', {skip:process.platform==='win32'},async(t)=>{
  const f=await setup(t);await writeFile(join(f.target,'SKILL.md'),'user edit\n');
  assert.equal((await materializeSkill(f.project,f.folder,spec,'python3.12')).ok,false);
  assert.equal(await readFile(join(f.target,'SKILL.md'),'utf8'),'user edit\n');
  await mkdir(join(f.project,'.upf-tools/retired-skills/1/codex'),{recursive:true});await rename(f.target,f.backup);
  assert.equal((await materializeSkill(f.project,f.folder,spec,'python3.12')).ok,false);
  assert.equal(await readFile(join(f.backup,'SKILL.md'),'utf8'),'user edit\n');
});
test('reuses an exact edited-skill backup and preserves a disputed backup', {skip: process.platform === 'win32'}, async t => {
  const f = await setup(t);
  const markdown = join(f.target, 'SKILL.md');
  await writeFile(markdown, 'user edit\n');
  const apply = () => materializeSkill(f.project, f.folder, spec, 'python3.12');
  const first = await apply();
  assert.equal(first.ok, false);
  assert.match(first.error.message, /verified backup/);
  const backups = join(f.project, '.upf-tools/modified-skill-backups');
  const paths = (await readdir(backups, { recursive: true })).sort();
  const treeFiles = paths.filter(path => path.endsWith('/SKILL.md'));
  assert.equal(treeFiles.length, 1);
  const backup = join(backups, treeFiles[0]);
  await utimes(backup, 2, 2);
  assert.deepEqual(await apply(), first);
  assert.equal((await stat(backup)).mtimeMs, 2000);
  await writeFile(backup, 'disputed local copy\n');
  const disputed = await apply();
  assert.equal(disputed.ok, false);
  assert.match(disputed.error.message, /Cannot verify the existing modified skill backup/);
  assert.equal(await readFile(backup, 'utf8'), 'disputed local copy\n');
  assert.equal(await readFile(markdown, 'utf8'), 'user edit\n');
  assert.deepEqual((await readdir(backups, { recursive: true })).sort(), paths);
});
test('a staging failure leaves the active skill unchanged and a retry succeeds', {skip:process.platform==='win32'},async(t)=>{
  const f=await setup(t);
  assert.equal((await materializeSkill(f.project,f.folder,spec,'/bin/false')).ok,false);
  assert.equal(await readFile(join(f.target,'SKILL.md'),'utf8'),'old skill\n');
  assert.equal((await materializeSkill(f.project,f.folder,spec,'python3.12')).ok,true);
  assert.equal(await readFile(join(f.target,'SKILL.md'),'utf8'),'new skill\n');
});

test('a matching edited wrapper cannot authorize replacing local work', {skip:process.platform==='win32'}, async t => {
  const f = await setup(t);
  const wrapper = join(f.project, '.upf-tools/retired-dependencies/fixture@1/source/skills/skill');
  await Promise.all([wrapper, f.target].map(root => writeFile(join(root, 'SKILL.md'), 'local work')));
  assert.equal((await materializeSkill(f.project, f.folder, spec, 'python3.12')).ok, false);
  assert.equal(await readFile(join(f.target, 'SKILL.md'), 'utf8'), 'local work');
  await assert.rejects(readFile(f.transaction), {code:'ENOENT'});
});

test('materialization detects a byte-only edit even with the current marker', {skip:process.platform==='win32'}, async t => {
  const f = await setup(t);
  await writeFile(join(f.target,'.upf-source'), 'fixture/skill@0.0.0');
  await writeFile(join(f.target,'SKILL.md'), 'new skill\n');
  await writeFile(join(f.source,'notes.txt'), 'generated\n');
  await writeFile(join(f.target,'notes.txt'), 'generated\r\n');
  assert.equal((await materializeSkill(f.project,f.folder,spec,'python3.12')).ok, false);
  assert.equal(await readFile(join(f.target,'notes.txt'),'utf8'), 'generated\r\n');
});
