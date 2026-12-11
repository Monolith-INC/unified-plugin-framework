import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readlink, rm, symlink } from 'node:fs/promises';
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
