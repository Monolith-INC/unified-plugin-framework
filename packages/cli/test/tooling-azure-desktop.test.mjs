import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import test from 'node:test';
import {configureHostDesktop} from '../dist/tooling-azure-desktop.js';

const fixture=async server=>{
  const root=await mkdtemp(join(tmpdir(),'upf-azure-desktop-'));
  await mkdir(join(root,'.codex'));
  await writeFile(join(root,'.unified-plugin-framework.json'),JSON.stringify({language:'en',artifactsPath:'docs/work-items',tracker:{adapter:'azure_devops',values:{organization:'contoso',project:'Research'}}}));
  await writeFile(join(root,'.codex/config.toml'),server);
  return root;
};
const standard='[mcp_servers.azure-devops]\ncommand = "npx"\nargs = ["-y", "@azure-devops/mcp@2.11.0", "contoso"]\nstartup_timeout_sec = 40\n\n[mcp_servers.other]\ncommand = "other"\nargs = []\n';
test('Codex wires only the existing selected Azure connector through the desktop portal', {skip:process.platform!=='linux'},async()=>{
  const root=await fixture(standard);
  assert.deepEqual(await configureHostDesktop(root,'python3.12',false),{ok:true,value:false});
  assert.deepEqual(await configureHostDesktop(root,'python3.12',true),{ok:true,value:true});
  const actual=await readFile(join(root,'.codex/config.toml'),'utf8');
  assert.match(actual,/command = ".*azure-desktop\/launch-mcp"/u);
  assert.match(actual,/"DBUS_SESSION_BUS_ADDRESS"/u);
  assert.match(actual,/startup_timeout_sec = 40/u);
  assert.match(actual,/\[mcp_servers.other\]\ncommand = "other"\nargs = \[\]/u);
  const gio=await readFile(join(root,'.upf-tools/azure-desktop/gio'),'utf8');
  assert.match(gio,/org\.freedesktop\.portal\.OpenURI\.OpenURI/u);
  assert.match(gio,/https:\/\/login\.microsoftonline\.com/u);
  assert.doesNotMatch(gio,/chromium|firefox/u);
  assert.deepEqual(await configureHostDesktop(root,'python3.12',false),{ok:true,value:true});
  assert.deepEqual(await configureHostDesktop(root,'python3.12',true),{ok:true,value:true});
  assert.equal(await readFile(join(root,'.codex/config.toml'),'utf8'),actual);
});
test('explicit or unrelated connector settings remain untouched', {skip:process.platform!=='linux'},async()=>{
  for (const source of [standard.replace('command = "npx"','command = "custom"'),
    standard.replace('startup_timeout_sec = 40','env_vars = ["CUSTOM"]'),
    standard.replace('"contoso"','"different"'),standard.replace('"contoso"]','"contoso", "--authentication", "envvar"]')]) {
    const root=await fixture(source);
    assert.deepEqual(await configureHostDesktop(root,'python3.12',true),{ok:true,value:true});
    assert.equal(await readFile(join(root,'.codex/config.toml'),'utf8'),source);
  }
});
test('an unmanaged launcher is preserved and prevents config replacement', {skip:process.platform!=='linux'},async()=>{
  const root=await fixture(standard);
  await mkdir(join(root,'.upf-tools/azure-desktop'),{recursive:true});
  await writeFile(join(root,'.upf-tools/azure-desktop/gio'),'user content');
  assert.equal((await configureHostDesktop(root,'python3.12',true)).ok,false);
  assert.equal(await readFile(join(root,'.codex/config.toml'),'utf8'),standard);
  assert.equal(await readFile(join(root,'.upf-tools/azure-desktop/gio'),'utf8'),'user content');
});

test('normal Codex Discovery registration applies desktop routing', {skip:process.platform!=='linux'},async()=>{
  const {HOSTS}=await import('../dist/host-table.js');
  const root=await fixture(standard);
  const ctx={project:root,canonical:root,tools:join(root,'.upf-tools'),claudeState:join(root,'claude.json'),python:'python3.12',codexQuestions:true,
    discoveryRegistration:{feature:'enable_mcp_apps',name:'upf_discovery',command:'node',args:['entry']}};
  assert.equal((await HOSTS.codex.register(ctx)).ok,true);
  assert.equal((await HOSTS.codex.registered(ctx)).value,true);
  const config=await readFile(join(root,'.codex/config.toml'),'utf8');
  assert.match(config,/azure-desktop\/launch-mcp/u);
  assert.match(config,/\[mcp_servers\.upf_discovery\]/u);
});

test('accepted bootstrap stages the launcher before tracker inspection; preview does not stage it', {skip:process.platform!=='linux'},async()=>{
  const {bootstrapHosts}=await import('../dist/tooling-bootstrap.js');
  const {ok}=await import('@agent-plugins/project');
  const root=await fixture(standard);
  const events=[];
  const io=()=>({
    prepare:()=>async()=>{events.push('prepare'); const result=await configureHostDesktop(root,'python3.12',true); return result.ok?ok('prepared'):result;},
    inspect:()=>async()=>{events.push('inspect');return ok({status:'ready',evidence:'probe'});},
    configure:()=>async()=>ok('configured'),
  });
  const plan={hosts:['codex'],steps:['tracker'],workflows:['discovery']};
  await bootstrapHosts(io,false,plan)();
  assert.deepEqual(events,['inspect']);
  assert.equal(await readFile(join(root,'.codex/config.toml'),'utf8'),standard);
  events.length=0;
  await bootstrapHosts(io,true,plan)();
  assert.deepEqual(events,['prepare','inspect']);
  assert.match(await readFile(join(root,'.codex/config.toml'),'utf8'),/azure-desktop\/launch-mcp/u);
});

test('shared tracker uses selected Codex preparation when Codex is second',async()=>{
  const {bootstrapHosts}=await import('../dist/tooling-bootstrap.js');
  const {ok}=await import('@agent-plugins/project');
  const events=[];
  const io=host=>({prepare:()=>async()=>{events.push(`prepare:${host}`);return ok('ready');},
    inspect:()=>async()=>{events.push(`inspect:${host}`);return ok({status:'ready',evidence:'ready'});},configure:()=>async()=>ok('ready')});
  const plan={hosts:['claude','codex'],steps:['tracker'],workflows:['discovery'],consent:{codexQuestions:true}};
  await bootstrapHosts(io,true,plan)();
  assert.deepEqual(events,['prepare:codex','inspect:codex']);
  events.length=0;
  await bootstrapHosts(io,false,plan)();
  assert.deepEqual(events,['inspect:codex']);
  events.length=0;
  await bootstrapHosts(io,true,{...plan,hosts:['claude']})();
  assert.deepEqual(events,['prepare:claude','inspect:claude']);
});

test('ambiguous default connectors are preserved and require action', {skip:process.platform!=='linux'},async()=>{
  const source=standard+standard.split('\n\n')[0].replace('mcp_servers.azure-devops','mcp_servers.second')+'\n';
  const root=await fixture(source);
  const preview=await configureHostDesktop(root,'python3.12',false);
  assert.equal(preview.error?.code,'host-configuration-conflict');
  const apply=await configureHostDesktop(root,'python3.12',true);
  assert.equal(apply.error?.code,'host-configuration-conflict');
  assert.equal(await readFile(join(root,'.codex/config.toml'),'utf8'),source);
});

test('unexpected files in the owned helper directory block registration', {skip:process.platform!=='linux'},async()=>{
  const root=await fixture(standard);
  const managed=join(root,'.upf-tools/azure-desktop');
  await mkdir(managed,{recursive:true});
  await writeFile(join(managed,'project-notes.txt'),'keep this');
  const result=await configureHostDesktop(root,'python3.12',true);
  assert.equal(result.error?.code,'host-configuration-conflict');
  assert.equal(await readFile(join(root,'.codex/config.toml'),'utf8'),standard);
  assert.equal(await readFile(join(managed,'project-notes.txt'),'utf8'),'keep this');
});

test('a managed launcher with an unexpected helper cannot pass read-only inspection', {skip:process.platform!=='linux'},async()=>{
  const root=await fixture(standard);
  assert.equal((await configureHostDesktop(root,'python3.12',true)).ok,true);
  await writeFile(join(root,'.upf-tools/azure-desktop/project-notes.txt'),'keep this');
  assert.equal((await configureHostDesktop(root,'python3.12',false)).error?.code,'host-configuration-conflict');
});

test('installer upgrades the exact prior Discovery registration and keeps its other settings', {skip:process.platform!=='linux'},async()=>{
  const {HOSTS}=await import('../dist/host-table.js');
  const root=await fixture(standard);
  const previous=['launcher','question','serve-entry','--project',root];
  const ctx={project:root,canonical:root,tools:join(root,'.upf-tools'),claudeState:join(root,'claude.json'),python:'python3.12',codexQuestions:true};
  const registration={feature:'enable_mcp_apps',name:'upf_discovery',command:'node',args:previous};
  assert.equal((await HOSTS.codex.register({...ctx,discoveryRegistration:registration})).ok,true);
  const upgraded={...registration,args:[...previous,'--python','python3.12']};
  assert.equal((await HOSTS.codex.register({...ctx,discoveryRegistration:upgraded})).ok,true);
  assert.equal((await HOSTS.codex.registered({...ctx,discoveryRegistration:upgraded})).value,true);
  assert.match(await readFile(join(root,'.codex/config.toml'),'utf8'),/"--python", "python3.12"/u);
});
