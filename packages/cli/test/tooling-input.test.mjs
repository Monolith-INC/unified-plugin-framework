import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {forHost,NO_CONSENT,parseBootstrap,planFile,requireHost} from '../dist/tooling-input.js';

const base={python:'python3.12',workflows:['continuity'],pluginRoots:[],knowledge:{knowledgeRoot:'knowledge',documentMode:'shared',docsRoot:'docs',vaultRoot:'docs'}};
const message=value=>parseBootstrap(value).error.message;

test('a plan lists several hosts and each host gets its own single-host view',()=>{
  const plan=parseBootstrap({...base,hosts:['codex','claude']});
  assert.equal(plan.ok,true);
  assert.deepEqual(plan.value.hosts,['codex','claude']);
  assert.equal('host' in plan.value,false);
  const claude=forHost(plan.value,'claude');
  assert.equal(claude.host,'claude');
  assert.equal('hosts' in claude,false);
  assert.equal(requireHost(claude).ok,true);
  assert.equal(requireHost(plan.value).error.code,'host-required');
});

test('a saved single-host plan reads as one host, and saved plans keep host for older installers',()=>{
  const legacy=parseBootstrap({...base,host:'codex'});
  assert.deepEqual(legacy.value.hosts,['codex']);
  const saved=planFile(parseBootstrap({...base,hosts:['claude','codex']}).value);
  assert.equal(saved.host,'claude');
  assert.deepEqual(saved.hosts,['claude','codex']);
  assert.deepEqual(parseBootstrap(saved).value.hosts,['claude','codex']);
});

test('invalid host lists are rejected with the valid hosts and an example',()=>{
  [{...base,hosts:[]},{...base,hosts:['codex','codex']},{...base,hosts:'codex'},{...base,hosts:['codex','cursor']},{...base,host:'claude',hosts:['codex']},base]
    .map(value=>assert.match(message(value),/codex, claude.*for example "hosts": \["codex", "claude"\]/,JSON.stringify(value)));
  assert.equal(parseBootstrap({...base,hosts:['codex','\u001b[2J']}).error.message.includes('\u001b'),false);
});

test('each other field fails with its own message',()=>{
  assert.match(message({...base,host:'codex',workflows:[]}),/workflows/);
  assert.match(message({...base,host:'codex',workflows:['continuity','continuity']}),/workflows/);
  assert.match(message({...base,host:'codex',python:''}),/Python/);
  assert.match(message({...base,host:'codex',knowledge:{...base.knowledge,knowledgeRoot:'../outside'}}),/knowledge/);
  assert.match(message({...base,host:'codex',steps:['unknown']}),/steps/);
  assert.match(message({...base,host:'codex',consent:{privatePython:'yes'}}),/consent/);
  assert.match(message({...base,host:'codex',consent:{codexQuestions:'yes'}}),/consent/);
  assert.equal(parseBootstrap({}).error.code,'invalid-bootstrap');
  assert.equal(parseBootstrap('plan').ok,false);
});

test('consent is off unless the plan turns it on',()=>{
  assert.deepEqual(parseBootstrap({...base,host:'codex'}).value.consent,NO_CONSENT);
  assert.deepEqual(parseBootstrap({...base,host:'codex',consent:{headlessDiscovery:true}}).value.consent,{...NO_CONSENT,headlessDiscovery:true});
  assert.equal(parseBootstrap({...base,host:'codex',consent:{codexQuestions:true}}).value.consent.codexQuestions,true);
});

test('a new noninteractive Discovery plan cannot report setup ready without Knowledge; historical plan bytes remain readable', async()=>{
  const root=await mkdtemp(join(tmpdir(),'upf-discovery-dependency-'));
  const input=join(root,'input.json');
  const plan={...base,host:'codex',workflows:['discovery'],steps:['settings'],answers:{language:'en',artifactsPath:'docs',tracker:{adapter:'local',values:{}}}};
  assert.deepEqual(parseBootstrap(plan).value.workflows,['discovery'],'historic receipt decoding must preserve accepted scope');
  await writeFile(input,JSON.stringify(plan));
  for(const mode of [[],['--apply']]){
    const called=spawnSync(process.execPath,[resolve(import.meta.dirname,'../dist/index.js'),'project','bootstrap','--input',input,'--project',root,...mode],{
      cwd:root,encoding:'utf8',env:{...process.env,XDG_STATE_HOME:join(root,'state')},
    });
    assert.notEqual(called.status,0,called.stdout+called.stderr);
    const result=JSON.parse(called.stdout);
    assert.equal(result.error?.code,'missing-workflow-dependency');
    assert.match(result.error?.recovery,/add.*knowledge.*accepted setup plan/i);
    assert.deepEqual(await readdir(root),['input.json'],'rejected plan must not change project or private state');
  }
});
