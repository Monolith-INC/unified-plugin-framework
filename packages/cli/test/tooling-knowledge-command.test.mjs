import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { HOSTS } from '../dist/host-table.js';
import { materializeSkill } from '../dist/tooling-host.js';
import { distributionFiles } from '../dist/distribution.js';
import { KNOWLEDGE_COMMAND, projectKnowledgeHint, projectKnowledgeSkill } from '../dist/tooling-knowledge-command.js';

const plugin='monolithic-agent-knowledge-store';
const skill='query-project-knowledge';
const spec={plugin,sourceSkill:skill,targetName:skill,projection:{render:projectKnowledgeSkill}};
const raw='---\nname: query-project-knowledge\ndescription: Query knowledge.\n---\n\nRun `python3.12 <plugin-root>/scripts/query.py find --project <project-root> "<terms>"`.\n';
const fixture=async(t)=>{
  const project=await mkdtemp(join(tmpdir(),'upf-knowledge-cmd-'));
  t.after(()=>rm(project,{recursive:true,force:true}));
  const source=join(project,'.upf-tools/plugins',plugin,'source/skills',skill);
  await mkdir(source,{recursive:true});
  await writeFile(join(source,'SKILL.md'),raw);
  return {project,source};
};

test('both hosts materialize working commands and leave the upstream source untouched', {skip:process.platform==='win32'},async(t)=>{
  const {project,source}=await fixture(t);
  for(const host of ['codex','claude']){
    const selected=await HOSTS[host].skillsFolder(project);
    assert.equal(selected.ok,true);
    const folder=selected.value;
    assert.equal((await materializeSkill(project,folder,spec,'python3.12')).ok,true);
    const active=join(folder,skill,'SKILL.md');
    const first=await readFile(active,'utf8');
    assert.equal(first,raw.replace('python3.12 <plugin-root>/scripts/query.py',KNOWLEDGE_COMMAND));
    assert.equal((await materializeSkill(project,folder,spec,'python3.12')).ok,true);
    assert.equal(await readFile(active,'utf8'),first);
  }
  assert.equal(await readFile(join(source,'SKILL.md'),'utf8'),raw);
});

test('an unchanged previous projection upgrades in place; an edited skill is preserved', {skip:process.platform==='win32'},async(t)=>{
  const {project}=await fixture(t);
  const selected=await HOSTS.codex.skillsFolder(project);
  assert.equal(selected.ok,true);
  const folder=selected.value;
  const target=join(folder,skill);
  await mkdir(target,{recursive:true});
  // A version older than the immediately prior pin requires its retained release evidence.
  const release=join(project,'.upf-tools/distributions/0.14.8');
  const previous=join(release,'dependencies',plugin+'@0.4.1');
  const retired=join(project,'.upf-tools/retired-dependencies',plugin+'@0.4.1');
  for(const tree of [previous,join(retired,'source')]){
    await mkdir(join(tree,'skills',skill),{recursive:true});
    await writeFile(join(tree,'skills',skill,'SKILL.md'),raw);
  }
  await writeFile(join(release,'distribution.json'),JSON.stringify({format:'upf-distribution/1',plugins:[{plugin,version:'0.4.1',files:distributionFiles(previous)}]}));
  await writeFile(join(retired,'upf-source.json'),JSON.stringify({source:previous,version:'0.4.1'}));
  await writeFile(join(target,'.upf-source'),`${plugin}/${skill}@0.4.1`);
  await writeFile(join(target,'SKILL.md'),raw);
  assert.equal((await materializeSkill(project,folder,spec,'python3.12')).ok,true);
  assert.match(await readFile(join(target,'SKILL.md'),'utf8'),/node \.upf-tools\/bin\/maks/);
  const edited=raw+'\nAuthor note.\n';
  await writeFile(join(target,'SKILL.md'),edited);
  assert.equal((await materializeSkill(project,folder,spec,'python3.12')).error.code,'modified-file');
  assert.equal(await readFile(join(target,'SKILL.md'),'utf8'),edited);
});

test('project guidance recognizes all known upstream executable spellings',()=>{
  for(const command of ['python3.12 scripts/query.py','python3.12 <plugin-root>/scripts/query.py','python3.12 .monolithic-agent-knowledge-store/scripts/query.py','.monolithic-agent-knowledge-store/bin/maks']){
    assert.equal(projectKnowledgeHint(command+' find --project . "<terms>"'),KNOWLEDGE_COMMAND+' find --project . "<terms>"');
  }
  assert.equal(projectKnowledgeHint('Do not rewrite arbitrary prose.'),'Do not rewrite arbitrary prose.');
});

test('normalizes only structured hook hints and preserves the gate decision and status', {skip:process.platform==='win32'},async(t)=>{
  const {project}=await fixture(t);
  const script=join(project,'query.py');
  await writeFile(script,`import json,sys
hint='python3.12 scripts/query.py find --project .'
print(json.dumps({'decision':'block','suggested_command':hint,'snippets':[{'snippet':hint}]}))
print('Blocked: Query required. '+hint,file=sys.stderr)
sys.exit(2)`);
  const runtime=new URL('../dist/tooling-maks.js',import.meta.url).href;
  const response=spawnSync(process.execPath,['--input-type=module','-e',
    `import {runMaks} from ${JSON.stringify(runtime)}; process.exitCode=runMaks('python3.12',${JSON.stringify(script)},['gate']);`],
    {encoding:'utf8'});
  assert.equal(response.status,2);
  const value=JSON.parse(response.stdout);
  assert.equal(value.decision,'block');
  assert.equal(value.suggested_command,KNOWLEDGE_COMMAND+' find --project .');
  assert.equal(value.snippets[0].snippet,'python3.12 scripts/query.py find --project .');
  assert.equal(response.stderr.trim(),'Blocked: Query required. '+KNOWLEDGE_COMMAND+' find --project .');
});

test('real dependency spec selection applies the knowledge projection only where declared', async () => {
  const {WORKFLOWS}=await import('@agent-plugins/workflows');
  const {dependencyMaterializations}=await import('../dist/tooling-host.js');
  const selected=dependencyMaterializations([{adapter:WORKFLOWS.knowledge},{adapter:WORKFLOWS['code-review']}]);
  const query=selected.find(entry=>entry.plugin===plugin && entry.sourceSkill===skill);
  assert.equal(query?.projection?.render(raw),raw.replace('python3.12 <plugin-root>/scripts/query.py',KNOWLEDGE_COMMAND));
  assert.ok(selected.some(entry=>entry.plugin!==plugin));
  assert.ok(selected.filter(entry=>entry.plugin!==plugin).every(entry=>entry.projection===undefined));
});

test('native absolute interpreter and exact staged query script use the project launcher, not unrelated commands',{skip:process.platform==='win32'},async t=>{
  const {project}=await fixture(t);
  const folder=join(project,'native owner');
  await mkdir(folder,{recursive:true});
  const script=join(folder,'query.py');
  await writeFile(script,`import json,sys,shlex,pathlib
hint=shlex.quote(sys.executable)+' '+shlex.quote(str(pathlib.Path(__file__).resolve()))+' find --project .'
other=shlex.quote(sys.executable)+' /other/query.py find --project .'
print(json.dumps({'decision':'block','suggested_command':hint,'query_command':other,'snippets':[{'snippet':hint}]}))
print('Blocked: Query required. '+hint,file=sys.stderr)
sys.exit(2)`);
  const runtime=new URL('../dist/tooling-maks.js',import.meta.url).href;
  const response=spawnSync(process.execPath,['--input-type=module','-e',
    `import {runMaks} from ${JSON.stringify(runtime)}; process.exitCode=runMaks('python3.12',${JSON.stringify(script)},['gate']);`],{encoding:'utf8'});
  assert.equal(response.status,2);
  const value=JSON.parse(response.stdout);
  assert.equal(value.decision,'block');
  assert.equal(value.suggested_command,KNOWLEDGE_COMMAND+' find --project .');
  assert.match(value.query_command,/\/other\/query\.py find/);
  assert.match(value.snippets[0].snippet,/native owner\/query\.py/);
  assert.equal(response.stderr.trim(),'Blocked: Query required. '+KNOWLEDGE_COMMAND+' find --project .');
});
