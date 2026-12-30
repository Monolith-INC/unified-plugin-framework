import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readlink, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { HOSTS } from '../dist/host-table.js';
import { HOST_SPECS } from '../dist/host-specs.js';
import { installSkills, installedSkills } from '../dist/tooling-runtime.js';
import { skillSource } from '../dist/skill-source.js';

test('both hosts install and verify the same physical framework skills without rewriting the Claude alias', {skip:process.platform==='win32'},async(t)=>{
  const root=await mkdtemp(join(tmpdir(),'upf-shared-skills-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await mkdir(join(root,'.claude'));
  const alias=join(root,HOST_SPECS.claude.skillsDir);
  await symlink('../.agents/skills',alias);
  assert.equal((await installSkills(root,'codex')).ok,true);
  const marker=join(root,HOST_SPECS.codex.skillsDir,'project-bootstrap','.upf-source');
  const before=await readFile(marker,'utf8');
  assert.equal((await installSkills(root,'claude')).ok,true);
  assert.equal(await installedSkills(root,'codex'),true);
  assert.equal(await installedSkills(root,'claude'),true);
  assert.equal(await readlink(alias),'../.agents/skills');
  assert.equal(await readFile(marker,'utf8'),before);
  const resolve=await skillSource(root,'claude',join(alias,'project-bootstrap','SKILL.md'));
  assert.equal(resolve.value.status,'project');
  assert.equal(resolve.value.matchesRelease,true);
});

test('Claude skills alias refuses unsafe upstream components and non-canonical links', {skip:process.platform==='win32'},async(t)=>{
  const root=await mkdtemp(join(tmpdir(),'upf-unsafe-skills-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await mkdir(join(root,'.claude'));
  const alias=join(root,HOST_SPECS.claude.skillsDir);
  await symlink('../.agents/skills',alias);
  const other=join(root,'unrelated');
  await mkdir(other);
  await symlink(other,join(root,'.agents'));
  assert.equal((await HOSTS.claude.skillsFolder(root)).error.code,'symlink-escape');
  await rm(alias);
  await symlink(other,alias);
  assert.equal((await HOSTS.claude.skillsFolder(root)).error.code,'symlink-escape');
});

test('retired UPF implementation skill is archived on upgrade but unmanaged names are preserved',async(t)=>{
  const root=await mkdtemp(join(tmpdir(),'upf-retired-implementation-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const old=join(root,HOST_SPECS.codex.skillsDir,'implement-work');
  await mkdir(old,{recursive:true});
  await writeFile(join(old,'SKILL.md'),'old implementation projection');
  assert.equal(await installedSkills(root,'codex'),false);
  assert.equal((await installSkills(root,'codex')).error.code,'unmanaged-file');
  assert.equal(await readFile(join(old,'SKILL.md'),'utf8'),'old implementation projection');
  await writeFile(join(old,'.upf-source'),'unified-plugin-framework/implement-work@'+'a'.repeat(64));
  assert.equal((await installSkills(root,'codex')).ok,true);
  assert.equal(await installedSkills(root,'codex'),true);
  const archive=join(root,'.upf-tools','retired-skills','framework','codex','implement-work');
  const entries=await readdir(archive);
  assert.equal(entries.length,1);
  assert.equal(await readFile(join(archive,entries[0],'SKILL.md'),'utf8'),'old implementation projection');
  await assert.rejects(readFile(join(old,'SKILL.md')),{code:'ENOENT'});
  assert.equal((await installSkills(root,'codex')).ok,true);
  assert.equal((await readdir(archive)).length,1);
});
