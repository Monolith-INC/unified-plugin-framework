import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {cp,mkdir,mkdtemp,readdir,readFile,realpath,rename,rm,stat,utimes,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join,relative} from 'node:path';
import {test} from 'node:test';
import {distributionFiles} from '../dist/distribution.js';
import {readContentTree} from '../dist/plugin-reader.js';
import {inspectSkillEvidence, materializeSkill} from '../dist/tooling-host.js';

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
  // Keep private intent and retained source fixtures on the same canonical
  // project identity as the installer, including aliased system temp roots.
  const project=await realpath(await mkdtemp(join(tmpdir(),'upf-skill-upgrade-')));t.after(()=>rm(project,{recursive:true,force:true}));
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
  assert.match(mismatch.error.message,/cannot be verified/);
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

const childPath = name => fileURLToPath(new URL(name, import.meta.url));
const fresh = (f, boundary = '', timing = '', state) => {
  const { NODE_TEST_CONTEXT, ...environment } = process.env;
  const result = join(f.project, `skill-child-${randomUUID()}.json`);
  const run = spawnSync(process.execPath, [
    '--import', childPath('skill-recovery-interrupt.mjs'), childPath('skill-recovery-child.mjs'), f.project, result,
    ...(state === undefined ? [] : [state]),
  ], { encoding: 'utf8', env: { ...environment, UPF_TEST_SKILL_BOUNDARY: boundary, UPF_TEST_SKILL_TIMING: timing } });
  const interrupted = boundary && boundary !== 'edit-during-staging';
  assert.equal(run.status, interrupted ? 97 : 0, run.stderr + run.stdout);
  return interrupted ? undefined : JSON.parse(readFileSync(result, 'utf8'));
};
const exactSnapshot = async root => Promise.all((await readdir(root, {recursive: true})).sort().map(async path => {
  const file = join(root, path);
  const info = await stat(file);
  return [path, info.mtimeMs, info.isDirectory() ? null : await readFile(file)];
}));
const bytesOnly = async root => (await exactSnapshot(root)).map(([path, , bytes]) => [path, bytes]);
const receipt = async f => JSON.parse(await readFile(f.transaction, 'utf8'));

test('I2–I5 restart across skill staging, backup, promotion and receipt publication', {skip: process.platform === 'win32'}, async t => {
  for (const [id, boundary] of [['I2','stage'], ['I3','backup'], ['I4','promote'], ['I5','complete']]) {
    for (const timing of ['before', 'after']) await t.test(id + ' ' + timing, async sub => {
      const f = await setup(sub);
      const older = await olderBackup(f);
      await Promise.all([f.target, join(f.project,'.upf-tools/retired-dependencies/fixture@1/source/skills/skill')].map(async root => {
        await mkdir(join(root,'support/empty'), {recursive: true});
        await writeFile(join(root,'support/data'), Buffer.from([0, 255, 13, 10]));
      }));
      const distribution = join(f.project,'.upf-tools/distributions/1');
      await rm(distribution,{recursive:true,force:true});
      await retain(f.project,'1');
      const before = await bytesOnly(f.target);
      const olderBefore = await exactSnapshot(older);
      fresh(f,boundary,timing);
      if (id === 'I2' || (id === 'I3' && timing === 'before')) assert.deepEqual(await bytesOnly(f.target),before);
      if (id === 'I2') await assert.rejects(stat(f.transaction),{code:'ENOENT'});
      if (id === 'I3') assert.equal((await receipt(f)).phase,'pending');
      if ((id === 'I3' && timing === 'after') || (id === 'I4' && timing === 'before'))
        await assert.rejects(stat(f.target),{code:'ENOENT'});
      if ((id === 'I3' && timing === 'after') || id === 'I4' || id === 'I5') assert.deepEqual(await bytesOnly(f.backup),before);
      const promoted = (id === 'I4' && timing === 'after') || id === 'I5';
      const promotedBefore = promoted ? await exactSnapshot(f.target) : null;
      if (promoted) assert.equal(await readFile(join(f.target,'.upf-source'),'utf8'),'fixture/skill@0.0.0');
      if (id === 'I5') assert.equal((await receipt(f)).phase, timing === 'before' ? 'pending' : 'complete');
      const resumed = fresh(f);
      assert.equal(resumed.ok,true,JSON.stringify(resumed));
      assert.deepEqual((await bytesOnly(f.target)).map(([path, bytes]) => [path, bytes.toString()]),
        [['.upf-source','fixture/skill@0.0.0'],['SKILL.md','new skill\n']]);
      assert.deepEqual(await bytesOnly(f.backup),before);
      assert.deepEqual(await exactSnapshot(older),olderBefore);
      if (promotedBefore !== null) assert.deepEqual(await exactSnapshot(f.target),promotedBefore);
      assert.equal((await receipt(f)).phase,'complete');
      const saved = await Promise.all([f.target, f.backup, older].map(exactSnapshot));
      const record = await stat(f.transaction);
      assert.equal(fresh(f).ok,true);
      assert.deepEqual(await Promise.all([f.target, f.backup, older].map(exactSnapshot)),saved);
      assert.equal((await stat(f.transaction)).mtimeMs,record.mtimeMs);
      assert.deepEqual((await readdir(join(f.project,'.upf-tools/retired-skills'))).sort(),['0','1']);
    });
  }
});

test('F6 distinguishes an expected fresh install from unexplained completed removal', {skip: process.platform === 'win32'}, async t => {
  const f = await setup(t);
  await rm(f.target,{recursive:true});
  assert.equal(fresh(f).ok,true);
  assert.equal((await receipt(f)).phase,'complete');
  await rm(f.target,{recursive:true});
  const removed = fresh(f);
  assert.equal(removed.ok,false);
  assert.match(removed.error.message,/completed.*missing/i);
  await assert.rejects(stat(f.target),{code:'ENOENT'});
  assert.deepEqual(fresh(f),removed);
});

test('I10 restores a verified predecessor without consuming its backup', {skip: process.platform === 'win32'}, async t => {
  for (const timing of ['before','after']) await t.test(timing,async sub => {
    const f = await setup(sub);
    fresh(f,'backup','after');
    const backup = await exactSnapshot(f.backup);
    await rename(f.source,f.source + '-unavailable');
    fresh(f,'restore',timing);
    if (timing === 'before') await assert.rejects(stat(f.target),{code:'ENOENT'});
    if (timing === 'after') assert.deepEqual(await bytesOnly(f.target),await bytesOnly(f.backup));
    const recovered = fresh(f);
    assert.equal(recovered.ok,false);
    assert.deepEqual(await bytesOnly(f.target),await bytesOnly(f.backup));
    assert.deepEqual(await exactSnapshot(f.backup),backup);
    const restored = await exactSnapshot(f.target);
    assert.deepEqual(fresh(f),recovered);
    assert.deepEqual(await exactSnapshot(f.target),restored);
    assert.equal((await receipt(f)).phase,'pending');
    if (timing === 'after') await writeFile(join(f.target,'SKILL.md'),'later local edit\n');
    await rename(f.source + '-unavailable',f.source);
    assert.equal(fresh(f).ok,timing === 'before');
    assert.equal(await readFile(join(f.target,'SKILL.md'),'utf8'),timing === 'before' ? 'new skill\n' : 'later local edit\n');
    assert.deepEqual(await exactSnapshot(f.backup),backup);
  });
});

test('I3 and I10 restore from private release intent after backup and restore interruptions', {
  skip: process.platform === 'win32',
}, async t => {
  for (const timing of ['before', 'after']) await t.test(timing, async sub => {
    const f = await setup(sub);
    const state = await realpath(await mkdtemp(join(tmpdir(), 'upf-private-skill-recovery-')));
    sub.after(() => rm(state, {recursive: true, force: true}));
    const prior = await bytesOnly(f.target);
    fresh(f, 'backup', 'after', state);
    assert.deepEqual(await bytesOnly(f.backup), prior);
    const savedBackup = await exactSnapshot(f.backup);
    const savedReceipt = await readFile(f.transaction);
    const wrapper = join(f.project, '.upf-tools/retired-dependencies/fixture@1');
    const displaced = f.source + '-unavailable';
    await Promise.all([rename(f.source, displaced), rename(wrapper, wrapper + '-unavailable')]);
    fresh(f, 'restore', timing, state);
    if (timing === 'before') await assert.rejects(stat(f.target), {code: 'ENOENT'});
    assert.equal(fresh(f, '', '', state).ok, false);
    assert.deepEqual(await bytesOnly(f.target), prior);
    const restored = await exactSnapshot(f.target);
    assert.equal(fresh(f, '', '', state).ok, false);
    assert.deepEqual(await exactSnapshot(f.target), restored);
    if (timing === 'after') await writeFile(join(f.target, 'SKILL.md'), 'later local edit\n');
    await rename(displaced, f.source);
    assert.equal(fresh(f, '', '', state).ok, timing === 'before');
    assert.equal(await readFile(join(f.target, 'SKILL.md'), 'utf8'),
      timing === 'before' ? 'new skill\n' : 'later local edit\n');
    assert.deepEqual(await exactSnapshot(f.backup), savedBackup);
    if (timing === 'after') assert.deepEqual(await readFile(f.transaction), savedReceipt);
  });
});

test('I2 resumes from exact private intent when the prior source and local receipt are unavailable', {
  skip: process.platform === 'win32',
}, async t => {
  const f = await setup(t);
  const state = await realpath(await mkdtemp(join(tmpdir(), 'upf-private-skill-intent-')));
  t.after(() => rm(state, {recursive: true, force: true}));
  const prior = await bytesOnly(f.target);
  fresh(f, 'stage', 'after', state);
  await assert.rejects(stat(f.transaction), {code: 'ENOENT'});
  const wrapper = join(f.project, '.upf-tools/retired-dependencies/fixture@1');
  await rename(wrapper, wrapper + '-unavailable');
  const result = fresh(f, '', '', state);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(await readFile(join(f.target, 'SKILL.md'), 'utf8'), 'new skill\n');
  assert.deepEqual(await bytesOnly(f.backup), prior);
  assert.equal((await receipt(f)).phase, 'complete');
});

test('R4 does not publish or complete when a required predecessor backup is unavailable or corrupt', {skip: process.platform === 'win32'}, async t => {
  for (const [state, boundary] of [['missing','backup'], ['corrupt','complete']]) await t.test(state,async sub => {
    const f = await setup(sub);
    fresh(f,boundary,state === 'corrupt' ? 'before' : 'after');
    if (state === 'missing') await rename(f.backup,f.backup + '-unavailable');
    if (state === 'corrupt') await writeFile(join(f.backup,'SKILL.md'),'old skill\r\n');
    const path = state === 'missing' ? f.backup + '-unavailable' : f.backup;
    const disputed = await exactSnapshot(path);
    const saved = await readFile(f.transaction);
    const blocked = fresh(f);
    assert.equal(blocked.ok,false);
    assert.equal(blocked.error.code, 'skill-backup-conflict');
    assert.ok(blocked.error.message.includes(f.backup));
    assert.ok(blocked.error.message.includes(f.target));
    assert.match(blocked.error.message, state === 'missing' ? /is missing/ : /cannot be verified/);
    assert.match(blocked.error.recovery, /Restore a copy matching the recorded predecessor/);
    assert.deepEqual(fresh(f),blocked);
    assert.deepEqual(await exactSnapshot(path),disputed);
    assert.deepEqual(await readFile(f.transaction),saved);
    if (state === 'missing') await assert.rejects(stat(f.target),{code:'ENOENT'});
    if (state === 'corrupt') assert.equal(await readFile(join(f.target,'SKILL.md'),'utf8'),'new skill\n');
  });
});

test('F7 detects an auxiliary edit during staging and preserves the live skill', {skip: process.platform === 'win32'}, async t => {
  const f = await setup(t);
  const blocked = fresh(f, 'edit-during-staging');
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error.code, 'modified-file');
  assert.deepEqual(blocked.error.details, [join(f.target, 'notes.txt')]);
  assert.ok(blocked.error.message.includes(join(f.target, 'notes.txt')));
  assert.match(blocked.error.message, /previous skill .* changed during staging/i);
  assert.match(blocked.error.message, /Last verified state:.*fixture\/skill@1/);
  assert.match(blocked.error.recovery, /Preserve .*notes\.txt.* verified predecessor .* rerun/i);
  assert.equal(await readFile(join(f.target, 'notes.txt'), 'utf8'), 'local during stage\n');
  assert.equal(await readFile(join(f.target, 'SKILL.md'), 'utf8'), 'old skill\n');
  await assert.rejects(stat(f.backup), {code: 'ENOENT'});
});

test('F7 recomputes preview evidence before applying after an auxiliary edit', {skip: process.platform === 'win32'}, async t => {
  const f = await setup(t);
  const inspect = () => inspectSkillEvidence({
    project: f.project, source: f.source, spec, python: 'python3.12', discovered: [], host: 'codex', legacyCodex: true,
  });
  assert.equal((await inspect()).kind, 'previous');
  const edited = join(f.target, 'notes.txt');
  await writeFile(edited, 'local after preview\n');
  const result = fresh(f);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'modified-file');
  assert.deepEqual(result.error.details, [edited]);
  assert.ok(result.error.message.includes(edited));
  assert.match(result.error.message, /Last verified state:.*fixture\/skill@1/);
  assert.match(result.error.recovery, /Preserve the existing skill.*notes\.txt.* verified predecessor .* rerun/i);
  assert.equal(await readFile(edited, 'utf8'), 'local after preview\n');
  const modified = join(f.project, '.upf-tools/modified-skill-backups');
  const backups = (await readdir(modified, {recursive: true})).filter(path => path.endsWith('/tree/notes.txt'));
  assert.equal(backups.length, 1);
  assert.equal(await readFile(join(modified, backups[0]), 'utf8'), 'local after preview\n');
  assert.equal(await readFile(join(f.target, 'SKILL.md'), 'utf8'), 'old skill\n');
  await assert.rejects(stat(f.backup), {code: 'ENOENT'});
});
