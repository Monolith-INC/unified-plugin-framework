import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setupCodexServers } from '../dist/host-table.js';
import { needsNativeCodex } from '../dist/tooling-native-codex.js';
import { NATIVE_CODEX_RELEASE } from '../dist/native-codex-pin.js';

test('the native path is selected for Linux Codex and Claude Code tracking plus implementation',()=>{
  assert.equal(needsNativeCodex({host:'codex',workflows:['project-tracking','implementation']}),process.platform==='linux');
  assert.equal(needsNativeCodex({host:'claude',workflows:['project-tracking','implementation']}),process.platform==='linux');
  assert.equal(needsNativeCodex({host:'codex',workflows:['project-tracking']}),false);
});

test('native MCP entries are inspectable and never overwrite an existing binding',{skip:process.platform==='win32'},async(t)=>{
  const root=await mkdtemp(join(tmpdir(),'upf-native-host-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await mkdir(join(root,'.codex'));
  const path=join(root,'.codex','config.toml');
  const stock='# retain the existing server\n[mcp_servers.other]\ncommand = "existing"\n';
  await writeFile(path,stock);
  const plan=[{name:'workflow-integrations',command:'python3',args:['/native/run']}];
  assert.deepEqual(await setupCodexServers(root,'python3.12',plan,false),{ok:true,value:false});
  assert.equal(await readFile(path,'utf8'),stock);
  assert.deepEqual(await setupCodexServers(root,'python3.12',plan,true),{ok:true,value:true});
  const configured=await readFile(path,'utf8');
  assert.match(configured,/^# retain the existing server\n\[mcp_servers.other\]/u);
  assert.match(configured,/\[mcp_servers.workflow-integrations\]/u);
  assert.deepEqual(await setupCodexServers(root,'python3.12',plan,true),{ok:true,value:true});
  assert.equal((await setupCodexServers(root,'python3.12',[{...plan[0],command:'different'}],true)).ok,false);
  assert.equal(await readFile(path,'utf8'),configured);
});

test('Claude project MCP setup adds only requested entries, without auto-approval or overwrite',
  {skip:process.platform==='win32'},async(t)=>{
    const {setupClaudeServers}=await import('../dist/tooling-claude-mcp.js');
    const root=await mkdtemp(join(tmpdir(),'upf-claude-mcp-'));
    t.after(()=>rm(root,{recursive:true,force:true}));
    const path=join(root,'.mcp.json');
    const unrelated={type:'stdio',command:'existing',args:[]};
    const stock={mcpServers:{other:unrelated}};
    await writeFile(path,JSON.stringify(stock));
    const server={name:'workflow-integrations',command:'python3.12',args:['-I','native/run.py']};
    assert.deepEqual(await setupClaudeServers(root,'python3.12',[server],false),{ok:true,value:false});
    assert.deepEqual(JSON.parse(await readFile(path,'utf8')),stock);
    assert.deepEqual(await setupClaudeServers(root,'python3.12',[server],true),{ok:true,value:true});
    const bytes=await readFile(path,'utf8');
    assert.deepEqual(JSON.parse(bytes),{mcpServers:{other:unrelated,
      'workflow-integrations':{type:'stdio',command:server.command,args:server.args}}});
    assert.deepEqual(await setupClaudeServers(root,'python3.12',[server],true),{ok:true,value:true});
    assert.equal((await setupClaudeServers(root,'python3.12',[{...server,command:'different'}],true)).error.code,'host-configuration-conflict');
    assert.equal(await readFile(path,'utf8'),bytes);
    await assert.rejects(readFile(join(root,'.claude','settings.local.json')));
  });

test('Codex upgrade removes only the old installer-owned Azure credential passthrough',
  {skip:process.platform==='win32'},async(t)=>{
    const root=await mkdtemp(join(tmpdir(),'upf-native-auth-migrate-'));
    t.after(()=>rm(root,{recursive:true,force:true}));
    await mkdir(join(root,'.codex'));
    const path=join(root,'.codex','config.toml');
    const stock='[mcp_servers.other]\ncommand = "other"\nenv_vars = ["OTHER"]\n\n[mcp_servers.workflow-integrations]\ncommand = "python3"\nargs = ["gateway.py"]\nenv_vars = ["AZURE_DEVOPS_PAT"]\n';
    await writeFile(path,stock);
    const plan=[{name:'workflow-integrations',command:'python3',args:['gateway.py']}];
    assert.deepEqual(await setupCodexServers(root,'python3.12',plan,true),{ok:true,value:true});
    assert.equal(await readFile(path,'utf8'),stock.replace('env_vars = ["AZURE_DEVOPS_PAT"]\n',''));
    const customized=stock.replace('["AZURE_DEVOPS_PAT"]','["AZURE_DEVOPS_PAT","KEEP"]');
    await writeFile(path,customized);
    assert.deepEqual(await setupCodexServers(root,'python3.12',plan,true),{ok:true,value:true});
    assert.equal(await readFile(path,'utf8'),customized);
  });

test('a pinned native upgrade replaces only the exact previous registration in both hosts',
  {skip:process.platform==='win32'},async(t)=>{
    const {setupClaudeServers}=await import('../dist/tooling-claude-mcp.js');
    const root=await mkdtemp(join(tmpdir(),'upf-native-version-upgrade-'));
    t.after(()=>rm(root,{recursive:true,force:true}));
    const previous=[
      {name:'workflow-integrations',command:'python3',args:['/owned/0.5.30/gateway.py']},
      {name:'agentic-orchestrator',command:'python3',args:['/owned/0.5.30/orchestrator.py']},
    ];
    const target=previous.map(server=>({...server,args:server.args.map(arg=>arg.replace('0.5.30','0.5.31')),previousArgs:server.args}));
    for(const setup of [setupCodexServers,setupClaudeServers]){
      assert.equal((await setup(root,'python3.12',previous,true)).value,true);
      assert.equal((await setup(root,'python3.12',target,false)).value,false);
      assert.equal((await setup(root,'python3.12',target,true)).value,true);
      assert.equal((await setup(root,'python3.12',target,true)).value,true);
      assert.equal((await setup(root,'python3.12',[{...target[0],args:['/unexpected.py'],previousArgs:['/unrelated.py']}],true)).ok,false);
    }
    assert.match(await readFile(join(root,'.codex','config.toml'),'utf8'),/owned\/0\.5\.31\/gateway/);
    const entries=JSON.parse(await readFile(join(root,'.mcp.json'),'utf8')).mcpServers;
    for(const server of target) assert.deepEqual(entries[server.name].args,server.args);
  });

test('real native registration upgrades known previous versions without changing custom settings', {skip:process.platform==='win32'}, async(t)=>{
  const {nativeCodexServers}=await import('../dist/tooling-native-codex.js');
  const {setupClaudeServers}=await import('../dist/tooling-claude-mcp.js');
  for(const version of ['0.5.26','0.5.29','0.5.30','0.5.31','0.5.32']) for(const setup of [setupCodexServers,setupClaudeServers]){
    const root=await mkdtemp(join(tmpdir(),'upf-native-actual-'));
    t.after(()=>rm(root,{recursive:true,force:true}));
    const target=nativeCodexServers(root,'python3');
    const previous=target.map(({previousArgs,...server})=>({...server,args:server.args.map(arg=>arg.replace(`/${NATIVE_CODEX_RELEASE.version}/`,`/${version}/`))}));
    assert.equal((await setup(root,'python3.12',previous,true)).value,true);
    assert.equal((await setup(root,'python3.12',target,true)).value,true);
    assert.equal((await setup(root,'python3.12',target,true)).value,true);
    const registration=await readFile(join(root,setup===setupCodexServers?'.codex/config.toml':'.mcp.json'),'utf8');
    assert.ok(registration.includes(`/${NATIVE_CODEX_RELEASE.version}/`));
    assert.doesNotMatch(registration,new RegExp(`/0\\.5\\.${version.split('.').at(-1)}/`));
    const conflict=target.map((server,index)=>index===0?{...server,args:['/unmanaged/runtime.py']}:server);
    assert.equal((await setup(root,'python3.12',conflict,true)).ok,false);
  }
});

test('Codex removes obsolete credential passthrough while upgrading native paths', {skip:process.platform==='win32'}, async(t)=>{
  const {nativeCodexServers}=await import('../dist/tooling-native-codex.js');
  const root=await mkdtemp(join(tmpdir(),'upf-native-old-env-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const target=nativeCodexServers(root,'python3');
  const prior=target.map(({previousArgs,...server})=>({...server,args:server.args.map(arg=>arg.replace(`/${NATIVE_CODEX_RELEASE.version}/`,'/0.5.26/'))}));
  assert.equal((await setupCodexServers(root,'python3.12',prior,true)).value,true);
  const path=join(root,'.codex','config.toml');const text=await readFile(path,'utf8');
  await writeFile(path,text.replace('[mcp_servers.workflow-integrations]','[mcp_servers.workflow-integrations]\nenv_vars = ["AZURE_DEVOPS_PAT"]'));
  assert.equal((await setupCodexServers(root,'python3.12',target,true)).value,true);
  assert.doesNotMatch(await readFile(path,'utf8'),/AZURE_DEVOPS_PAT/);
});
