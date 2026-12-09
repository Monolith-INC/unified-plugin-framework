import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setupCodexServers } from '../dist/host-table.js';
import { needsNativeCodex } from '../dist/tooling-native-codex.js';

test('the native path is selected only for Linux Codex tracking plus implementation',()=>{
  assert.equal(needsNativeCodex({host:'codex',workflows:['project-tracking','implementation']}),process.platform==='linux');
  assert.equal(needsNativeCodex({host:'claude',workflows:['project-tracking','implementation']}),false);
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
