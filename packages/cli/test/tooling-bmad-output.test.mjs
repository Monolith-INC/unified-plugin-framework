import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {copyFile, mkdir, mkdtemp, readFile, realpath, stat, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {bmadResolverReady, configureBmadOutput, inspectBmadOutput} from '../dist/tooling-bmad-output.js';

const python = process.env.UPF_TEST_PYTHON || 'python3';
const nativeScripts = process.env.UPF_TEST_BMAD_SCRIPTS;
const standard = '[core]\nproject_name = "{directory_name}"\noutput_folder = "{project-root}/_bmad-output"\n';
const expected = '{project-root}/AI_Codex/design specs/BMad';
// The source-only fixture verifies the exact owner command boundary. Set the
// pinned native scripts path to exercise the same cases with BMad's real resolver.
const resolver = `
import json,sys,tomllib
from pathlib import Path
assert sys.argv[1]=="--project-root" and sys.argv[3:]==["--key","core.output_folder"]
out={}
for rel in ("_bmad/config.toml","_bmad/custom/config.toml","_bmad/custom/config.user.toml"):
    path=Path(sys.argv[2])/rel
    if path.exists():
        core=tomllib.loads(path.read_text(encoding="utf-8")).get("core",{})
        if "output_folder" in core: out["core.output_folder"]=core["output_folder"]
print(json.dumps(out))
`;
const fixture = async ({base = standard, team = null, user = null, artifactsPath = 'AI_Codex/design specs'} = {}) => {
  const project = await realpath(await mkdtemp(join(tmpdir(), 'upf-bmad-output-')));
  const basePath = join(project, '_bmad/config.toml');
  const teamPath = join(project, '_bmad/custom/config.toml');
  const userPath = join(project, '_bmad/custom/config.user.toml');
  const staged = join(project, '.upf-tools/plugins/bmad-method/source/skills/bmad/scripts');
  const runtime = join(project, '_bmad/scripts');
  await Promise.all([mkdir(join(project,'_bmad/custom'),{recursive:true}), mkdir(staged,{recursive:true}), mkdir(runtime,{recursive:true})]);
  await writeFile(basePath, base);
  if (team !== null) await writeFile(teamPath,team);
  if (user !== null) await writeFile(userPath,user);
  const settings = join(project,'.unified-plugin-framework.json');
  await writeFile(settings,JSON.stringify({schemaVersion:1,language:'en',artifactsPath,tracker:{adapter:'local',values:{}}}));
  for (const [name, content] of [['resolve_config.py',resolver],['config_utils.py','# fixture\n']]) {
    if (nativeScripts) await copyFile(join(nativeScripts,name),join(staged,name));
    else await writeFile(join(staged,name),content);
    await copyFile(join(staged,name),join(runtime,name));
  }
  const observe = () => {
    const result = spawnSync(python,[join(runtime,'resolve_config.py'),'--project-root',project,'--key','core.output_folder'],{encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);
    return JSON.parse(result.stdout)['core.output_folder'];
  };
  return {project, basePath, teamPath, userPath, settings, staged, runtime, observe,
    inspect:()=>inspectBmadOutput(project,python), configure:()=>configureBmadOutput(project,python)};
};

test('default BMad output is configured under the accepted root; previous PRDs and custom user choices stay unchanged',async()=>{
  const user='# user initiative\n[core]\nactive_initiative = "initiative-existing"\n';
  const f=await fixture({user});
  const previous=join(f.project,'_bmad-output/prd-existing/prd-existing.md');
  const receipt=join(f.project,'.upf-tools/existing-receipt.json');
  await mkdir(join(f.project,'_bmad-output/prd-existing'),{recursive:true});
  await writeFile(previous,'approved original PRD\n');
  await writeFile(receipt,'{"revision":"old-path"}');
  assert.equal(f.observe(),'{project-root}/_bmad-output');
  const preview=await f.inspect();
  assert.equal(preview.ok,true,JSON.stringify(preview));
  assert.equal(preview.value.kind,'configure');
  await assert.rejects(readFile(f.teamPath),{code:'ENOENT'});
  assert.deepEqual(await f.configure(),{ok:true,value:expected});
  assert.equal(f.observe(),expected);
  assert.equal(await readFile(f.basePath,'utf8'),standard);
  assert.equal(await readFile(f.userPath,'utf8'),user);
  assert.equal(await readFile(previous,'utf8'),'approved original PRD\n');
  assert.equal(await readFile(receipt,'utf8'),'{"revision":"old-path"}');
  const bytes=await readFile(f.teamPath,'utf8');
  assert.match(bytes,/^\[core\]\noutput_folder = "\{project-root\}\/AI_Codex\/design specs\/BMad"\n$/);
  const time=(await stat(f.teamPath,{bigint:true})).mtimeNs;
  assert.deepEqual(await f.configure(),{ok:true,value:expected});
  assert.equal((await stat(f.teamPath,{bigint:true})).mtimeNs,time);
});

for (const sample of [
  '# retained comment\r\n[core] # team table\r\nproject_name = "example"\r\n[modules.demo]\nkeep = "yes"\r\n',
  'core = { project_name = "keep", date = 2026-12-31 } # inline\n',
  'core.project_name = "keep"\n# keep dotted keys\n',
  '# unrelated table\n[other]\nname = "keep"\n',
  '[core.sub]\nname = "keep"\n',
]) {
  test(`adds only output_folder without rewriting existing TOML: ${JSON.stringify(sample).slice(0,50)}`,async()=>{
    const f=await fixture({team:sample});
    assert.deepEqual(await f.configure(),{ok:true,value:expected});
    assert.equal(f.observe(),expected);
    const content=await readFile(f.teamPath,'utf8');
    // Each existing nonblank line must retain its original bytes, except for
    // the one inline table where the new field is inserted without replacing it.
    if (sample.startsWith('core = {')) {
      assert.ok(content.includes('project_name = "keep", date = 2026-12-31 } # inline'));
    } else {
      sample.split(/\r?\n/).filter(Boolean).forEach(line=>assert.ok(content.includes(line),line));
    }
  });
}

for (const {base,team,user,source,output} of [
  {base:standard.replace('_bmad-output','custom-base'),source:'base',output:'{project-root}/custom-base'},
  {team:standard,source:'team',output:'{project-root}/_bmad-output'},
  {team:standard.replace('_bmad-output','team-choice'),user:standard.replace('_bmad-output','user-choice'),source:'user',output:'{project-root}/user-choice'},
]) {
  test(`preserves explicit ${source} output choice`,async()=>{
    const f=await fixture({base,team,user});
    const binding=await f.inspect();
    assert.deepEqual(binding,{ok:true,value:{kind:'ready',source,output}});
    assert.deepEqual(await f.configure(),{ok:true,value:output});
    assert.equal(f.observe(),output);
    assert.equal(await readFile(f.basePath,'utf8'),base??standard);
    if(team!==undefined) assert.equal(await readFile(f.teamPath,'utf8'),team);
    else await assert.rejects(readFile(f.teamPath),{code:'ENOENT'});
    if(user!==undefined) assert.equal(await readFile(f.userPath,'utf8'),user);
  });
}

test('an unconfigured base defaults to the accepted output path',async()=>{
  const f=await fixture({base:'[core]\nproject_name="test"\n',artifactsPath:'.'});
  assert.deepEqual(await f.configure(),{ok:true,value:'{project-root}/BMad'});
  assert.equal(f.observe(),'{project-root}/BMad');
});

test('fails closed on unreadable/invalid overrides, resolver drift or mismatch, and escaping artifact roots',async()=>{
  for (const user of ['[core\n', '[core]\noutput_folder = 42\n','core = "not a table"\n']) {
    const f=await fixture({user});
    assert.equal((await f.configure()).error?.code,'bmad-output-conflict');
    assert.equal(await readFile(f.userPath,'utf8'),user);
    await assert.rejects(readFile(f.teamPath),{code:'ENOENT'});
  }
  for (const artifactsPath of ['../outside','docs/{project-root}/bad']) {
    const f=await fixture({artifactsPath});
    assert.equal((await f.configure()).error?.code,'bmad-output-conflict');
    await assert.rejects(readFile(f.teamPath),{code:'ENOENT'});
  }
  const occupied=await fixture({artifactsPath:'docs'});
  await mkdir(join(occupied.project,'docs'));
  await writeFile(join(occupied.project,'docs/BMad'),'unrelated file');
  assert.equal((await occupied.configure()).error?.code,'bmad-output-conflict');
  assert.equal(await readFile(join(occupied.project,'docs/BMad'),'utf8'),'unrelated file');
  await assert.rejects(readFile(occupied.teamPath),{code:'ENOENT'});
  const drift=await fixture();
  await writeFile(join(drift.runtime,'resolve_config.py'),'raise RuntimeError("do not run")\n');
  assert.equal(await bmadResolverReady(drift.project,python),false);
  assert.equal((await drift.configure()).error?.code,'bmad-output-conflict');
  await assert.rejects(readFile(drift.teamPath),{code:'ENOENT'});
  const mismatch=await fixture();
  const wrong='print("{\\"core.output_folder\\":\\"wrong\\"}")\n';
  await Promise.all([mismatch.runtime,mismatch.staged].map(dir=>writeFile(join(dir,'resolve_config.py'),wrong)));
  assert.equal((await mismatch.configure()).error?.code,'bmad-output-conflict');
  await assert.rejects(readFile(mismatch.teamPath),{code:'ENOENT'});
});

test('does not traverse linked output or configuration', {skip:process.platform==='win32'}, async()=>{
  const f=await fixture({artifactsPath:'docs'});
  await mkdir(join(f.project,'unrelated'));
  await symlink(join(f.project,'unrelated'),join(f.project,'docs'));
  assert.equal((await f.configure()).error?.code,'bmad-output-conflict');
  await assert.rejects(readFile(f.teamPath),{code:'ENOENT'});
  const linked=await fixture();
  const untouched=join(linked.project,'outside.toml');
  await writeFile(untouched,'# outside the native config\n');
  await symlink(untouched,linked.teamPath);
  assert.equal((await linked.configure()).error?.code,'bmad-output-conflict');
  assert.equal(await readFile(untouched,'utf8'),'# outside the native config\n');
});
