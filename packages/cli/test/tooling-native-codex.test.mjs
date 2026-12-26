import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { registerHost, hostRegistered } from '../dist/tooling-host.js';
import { needsNativeCodex } from '../dist/tooling-native-codex.js';
import { NATIVE_CODEX_RELEASE } from '../dist/native-codex-pin.js';

test('native runtime verification includes the owner orchestrator skills', async () => {
  const root = await mkdtemp(join(tmpdir(), 'upf-native-skill-proof-'));
  const archive = join(root, 'release.zip');
  const runtime = join(root, 'runtime');
  const entries = {
    'codex-workflows-plugin.json': '{}',
    'scripts/orchestrator/run_mcp_server.py': '',
    'scripts/integrations/run_gateway.py': '',
    'skills/example/SKILL.md': 'owner skill',
  };
  const create = spawnSync('python3', ['-c', 'import json,sys,zipfile; z=zipfile.ZipFile(sys.argv[1],"w"); [z.writestr(k,v) for k,v in json.loads(sys.argv[2]).items()]; z.extractall(sys.argv[3]); z.close()', archive, JSON.stringify(entries), runtime]);
  assert.equal(create.status, 0, create.stderr.toString());
  const verify = () => spawnSync('python3', ['-I', fileURLToPath(new URL('../scripts/native-codex-bootstrap.py', import.meta.url)), '--verify', archive, runtime]).status;
  assert.equal(verify(), 0);
  assert.equal(verify(), 0);
  await writeFile(join(runtime, 'skills/example/SKILL.md'), 'edited');
  assert.equal(verify(), 1);
  await writeFile(join(runtime, 'skills/example/SKILL.md'), 'owner skill');
  await writeFile(join(runtime, 'skills/example/extra.md'), 'unowned');
  assert.equal(verify(), 1);
});

test('owner lifecycle installs absent registrations once and verifies repeated readiness', async()=>{
  const {ownerRegistrationFlow}=await import('../dist/tooling-native-codex.js');
  const names=['agentic-orchestrator','workflow-integrations'];
  let states=Object.fromEntries(names.map(name=>[name,'absent']));
  const calls=[];
  const effects={state:async()=>({ok:true,value:{states,definitions:{}}}),services:async()=>true,
    invoke:async(operation,selected)=>{calls.push([operation,selected]);if(operation!=='verify')states={...states,...Object.fromEntries(selected.map(name=>[name,operation==='uninstall'?'absent':'verified']))};return {ok:true,value:''}}};
  assert.deepEqual(await ownerRegistrationFlow(effects,false),{ok:true,value:false});
  assert.deepEqual(await ownerRegistrationFlow(effects,true),{ok:true,value:true});
  assert.deepEqual(await ownerRegistrationFlow(effects,true),{ok:true,value:true});
  assert.equal(calls.filter(([operation])=>operation==='install').length,1);
  assert.deepEqual(await ownerRegistrationFlow(effects,true,true),{ok:true,value:true});
});
test('owner lifecycle independently adopts and repairs exact entries, refuses conflict before mutation', async()=>{
  const {ownerRegistrationFlow}=await import('../dist/tooling-native-codex.js');
  let states={'agentic-orchestrator':'adoptable','workflow-integrations':'repairable'};
  const calls=[];
  const effects={state:async()=>({ok:true,value:{states,definitions:{}}}),services:async()=>true,
    invoke:async(operation,selected)=>{calls.push([operation,selected]);states={...states,...Object.fromEntries(selected.map(name=>[name,'verified']))};return {ok:true,value:''}}};
  assert.equal((await ownerRegistrationFlow(effects,true)).value,true);
  assert.deepEqual(calls.slice(0,2),[['adopt',['agentic-orchestrator']],['repair',['workflow-integrations']]]);
  states={'agentic-orchestrator':'absent','workflow-integrations':'conflict'};calls.length=0;
  assert.equal((await ownerRegistrationFlow(effects,true)).ok,false);assert.deepEqual(calls,[]);
});

test('historical tracker binding identifies only the exact original project configuration', async () => {
  const { verifyLegacyOwnerBinding } = await import('../dist/tooling-native-codex.js');
  const { ACTIVITY_CHECKPOINT_KIND, DELIVERY_CHECKPOINT_KIND, READY_CHECKPOINT_KIND, START_CHECKPOINT_KIND, KINDS, STATES } = await import('@agent-plugins/project');
  const project = join(tmpdir(),'example','project');
  const pairs = values => Object.fromEntries(values.map(value => [value, value]));
  const expected = {
    schemaVersion: 1, branchTemplate: '{category}/{key}-{slug}',
    tracker: { adapter: 'local_tracker', root: '.unified-plugin-framework', storagePolicy: 'ignored',
      connection: { command: join(project,".upf-tools","bin","agent-plugin"), args: ['project', 'serve-local-tracker-reads', '--project', project] },
      checkpointConnection: { command: join(project,".upf-tools","bin","agent-plugin"), args: ['project', 'serve-native-checkpoint', '--project', project], grantEnv: 'UPF_CWP_CHECKPOINT_GRANT', tool: 'commit_checkpoint', grantMode:'requestDigest' },
      checkpointKinds: { activation: ACTIVITY_CHECKPOINT_KIND, ready: READY_CHECKPOINT_KIND, start: START_CHECKPOINT_KIND, delivery: DELIVERY_CHECKPOINT_KIND, readyTitle: 'UPF Story Ready evidence', startTitle: 'UPF implementation start evidence' },
      bindings: pairs(['get_work_item', 'list_children', 'list_artifacts', 'checkpoint_scope', 'verify_delivery', 'publish_artifact']), mappings: { kinds: pairs(KINDS), states: pairs(STATES) } },
    scm: { adapter: 'github', bindings: {} }, tracking: { mode: 'enforced' },
  };
  assert.deepEqual(verifyLegacyOwnerBinding(project, JSON.stringify(expected)), { ok: true, value: true });
  assert.equal(verifyLegacyOwnerBinding(project, null).ok, false);
  assert.equal(verifyLegacyOwnerBinding(project, '{broken').ok, false);
  assert.equal(verifyLegacyOwnerBinding('/different/project', JSON.stringify(expected)).ok, false);
  assert.equal(verifyLegacyOwnerBinding(project, JSON.stringify({ ...expected, tracker: { ...expected.tracker, root: 'elsewhere' } })).ok, false);
});

test('the native path is selected for Linux Codex and Claude Code tracking plus implementation',()=>{
  assert.equal(needsNativeCodex({host:'codex',workflows:['project-tracking','implementation']}),process.platform==='linux');
  assert.equal(needsNativeCodex({host:'claude',workflows:['project-tracking','implementation']}),process.platform==='linux');
  assert.equal(needsNativeCodex({host:'codex',workflows:['project-tracking']}),false);
});

test('UPF discovery registration neither writes nor upgrades owner MCP entries',{skip:process.platform==='win32'},async(t)=>{
  const root=await mkdtemp(join(tmpdir(),'upf-discovery-owner-boundary-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await mkdir(join(root,'.codex'));
  const path=join(root,'.codex/config.toml');
  const stock='# retain native owner and existing credential settings\n[mcp_servers.workflow-integrations]\ncommand = "python3"\nargs = ["legacy-gateway.py"]\nenv_vars = ["AZURE_DEVOPS_PAT"]\n\n[mcp_servers.other]\ncommand = "existing"\n';
  await writeFile(path,stock);
  const input={host:'codex',python:'python3.12',workflows:['discovery'],consent:{codexQuestions:true}};
  assert.equal((await registerHost(root,input,{})).ok,true);
  assert.equal((await hostRegistered(root,input,{})).value,true);
  const configured=await readFile(path,'utf8');
  assert.ok(configured.includes(stock.trim()));
  assert.match(configured,/\[mcp_servers.upf_discovery\]/u);
  assert.equal((await registerHost(root,input,{})).ok,true);
  assert.equal(await readFile(path,'utf8'),configured);
  const unselected={...input,host:'claude',consent:{codexQuestions:false}};
  const claude=join(root,'.mcp.json');
  const initial=JSON.stringify({mcpServers:{'workflow-integrations':{command:'existing',args:['legacy']}}});
  await writeFile(claude,initial);
  assert.equal((await registerHost(root,unselected,{})).ok,true);
  assert.equal(await readFile(claude,'utf8'),initial);
});

// Native owner migration, upgrade and repair are qualified in tooling-owner-workflows.test.mjs.
