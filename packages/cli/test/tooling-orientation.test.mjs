import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, open, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { installedOrientation, needsOrientation, wireOrientation } from '../dist/tooling-orientation.js';

test('the Codex orientation registration preserves groups and avoids duplication on re-entry', {skip:process.platform==='win32'}, async(t)=>{
  const project=await mkdtemp(join(tmpdir(),'upf-orientation-'));
  t.after(()=>rm(project,{recursive:true,force:true}));
  const codex=join(project,'.codex');
  await mkdir(codex);
  const hooks=join(codex,'hooks.json');
  const existing={hooks:{SessionStart:[{matcher:'startup',hooks:[{type:'command',command:'existing-orient'}]}],
    Stop:[{hooks:[{type:'command',command:'existing-journal'}]}],PreToolUse:[{hooks:[{type:'command',command:'native-enforce'}]}]}};
  await writeFile(hooks,JSON.stringify(existing));
  assert.equal(needsOrientation({host:'claude',workflows:['discovery']}),true);
  assert.equal(needsOrientation({host:'codex',workflows:['discovery']}),true);
  assert.deepEqual(await installedOrientation(project,'python3','codex'),{ok:true,value:false});
  assert.equal((await wireOrientation(project,'python3','codex')).ok,true);
  const bytes=await readFile(hooks,'utf8');
  const parsed=JSON.parse(bytes);
  assert.deepEqual(parsed.hooks.SessionStart[0],existing.hooks.SessionStart[0]);
  assert.deepEqual(parsed.hooks.Stop,existing.hooks.Stop);
  assert.deepEqual(parsed.hooks.PreToolUse,existing.hooks.PreToolUse);
  assert.equal(parsed.hooks.SessionStart[1].matcher,'startup|resume');
  assert.equal((await wireOrientation(project,'python3','codex')).ok,true);
  assert.equal(await readFile(hooks,'utf8'),bytes);
  assert.equal((await wireOrientation(project,'python3.12','codex')).ok,true);
  assert.equal(JSON.parse(await readFile(hooks,'utf8')).hooks.SessionStart.length,2);
});

test('the hook reads canonical guidance on startup and resume, not compaction, fork, or a foreign project', {skip:process.platform==='win32'}, async(t)=>{
  const project=await mkdtemp(join(tmpdir(),'upf-orientation-event-'));
  t.after(()=>rm(project,{recursive:true,force:true}));
  const script=fileURLToPath(new URL('../scripts/codex-orientation.py',import.meta.url));
  const request=join(project,'orientation-request.json');
  const invoke=async(event,source,cwd=project)=>{
    await writeFile(request,JSON.stringify({hook_event_name:event,source,cwd}));
    const input=await open(request,'r');
    try {
      return JSON.parse(execFileSync('python3',['-I',script,project],{
        encoding:'utf8',stdio:[input.fd,'pipe','pipe'],timeout:5000,
      }));
    } finally {
      await input.close();
    }
  };
  const start=(await invoke('SessionStart','startup')).hookSpecificOutput;
  assert.equal(start.hookEventName,'SessionStart');
  for (const skill of ['project-bootstrap','project-operations','start-ticket','implement-work'])
    assert.ok(start.additionalContext.includes(skill),skill);
  assert.match(start.additionalContext,/verified `workflow`, follow its `next` step for the same item/);
  assert.match(start.additionalContext,/contains `showChoice`, immediately invoke its `tool`.*before responding/);
  assert.match(start.additionalContext,/blocked by the project knowledge gate, perform the returned knowledge query and retry the skill read/);
  assert.doesNotMatch(start.additionalContext,/\| If the work is here/);
  assert.match(start.additionalContext,/not the hook/);
  assert.equal(start.additionalContext,(await readFile(new URL('../../../skills/using-upf/SKILL.md',import.meta.url),'utf8')).trim());
  assert.match(start.additionalContext,/Fresh work with a reference/);
  assert.match(start.additionalContext,/before choosing another workflow/);
  assert.deepEqual((await invoke('SessionStart','resume')).hookSpecificOutput,start);
  for (const source of ['compact','fork','clear','unknown']) assert.deepEqual(await invoke('SessionStart',source),{});
  assert.deepEqual(await invoke('PreToolUse','startup'),{});
  assert.deepEqual(await invoke('SessionStart','startup',tmpdir()),{});
});

test('TOML hooks block a competing JSON registry without writing either file', {skip:process.platform==='win32'}, async(t)=>{
  const project=await mkdtemp(join(tmpdir(),'upf-orientation-conflict-'));
  t.after(()=>rm(project,{recursive:true,force:true}));
  const codex=join(project,'.codex');
  await mkdir(codex);
  const hooks=join(codex,'hooks.json');
  const config=join(codex,'config.toml');
  const existing='{"hooks":{"Stop":[]}}\n';
  const toml='[[hooks.SessionStart]]\nmatcher = "startup"\n';
  await writeFile(hooks,existing);
  await writeFile(config,toml);
  assert.equal((await installedOrientation(project,'python3.12','codex')).error.code,'host-configuration-conflict');
  const result=await wireOrientation(project,'python3.12','codex');
  assert.equal(result.ok,false);
  assert.equal(result.error.code,'host-configuration-conflict');
  assert.equal(await readFile(hooks,'utf8'),existing);
  assert.equal(await readFile(config,'utf8'),toml);
});

test('Claude attaches the same playbook renderer without changing unrelated local settings', {skip:process.platform==='win32'},async(t)=>{
  const project=await mkdtemp(join(tmpdir(),'upf-claude-orientation-'));
  t.after(()=>rm(project,{recursive:true,force:true}));
  await mkdir(join(project,'.claude'));
  const settings=join(project,'.claude','settings.local.json');
  const other={permissions:{deny:['Bash(example)']},hooks:{Stop:[{hooks:[{type:'command',command:'other'}]}]}};
  await writeFile(settings,JSON.stringify(other));
  assert.equal((await wireOrientation(project,'python3','claude')).ok,true);
  const bytes=await readFile(settings,'utf8');
  const parsed=JSON.parse(bytes);
  assert.deepEqual(parsed.permissions,other.permissions);
  assert.deepEqual(parsed.hooks.Stop,other.hooks.Stop);
  assert.match(parsed.hooks.SessionStart[0].hooks[0].command,/codex-orientation\.py/);
  assert.deepEqual(await installedOrientation(project,'python3','claude'),{ok:true,value:true});
  assert.equal((await wireOrientation(project,'python3','claude')).ok,true);
  assert.equal(await readFile(settings,'utf8'),bytes);
});

test('the shared registry preserves group order and declines ambiguous or malformed entries', async()=>{
  const { mergeHookGroups }=await import('../dist/tooling-hook-registry.js');
  const own={matcher:'startup',hooks:[{type:'command',command:'owned-old'}]};
  const desired={matcher:'startup',hooks:[{type:'command',command:'owned-current'}]};
  const before={matcher:'startup',hooks:[{type:'command',command:'before'}]};
  const after={matcher:'startup',hooks:[{type:'command',command:'after'}]};
  const spec=[{event:'SessionStart',desired,owns:(entry)=>entry===own}];
  const permissions={deny:['Bash(example)']};
  const input={permissions,hooks:{SessionStart:[before,own,after]}};
  assert.deepEqual(mergeHookGroups(input,spec).value,{permissions,hooks:{SessionStart:[before,desired,after]}});
  assert.equal(mergeHookGroups({hooks:{SessionStart:[own,own]}},spec).ok,false);
  assert.equal(mergeHookGroups({hooks:{SessionStart:null}},spec).ok,false);
  assert.deepEqual(input.hooks.SessionStart,[before,own,after]);
});

test('synthetic owner-first TOML retains owner entries and adds orientation once', {skip:process.platform==='win32'}, async(t)=>{
  const project=await mkdtemp(join(tmpdir(),'upf-orientation-toml-'));
  t.after(()=>rm(project,{recursive:true,force:true}));
  await mkdir(join(project,'.codex'));
  const config=join(project,'.codex','config.toml');
  const original='model = "example"\n\n[[hooks.SessionStart]]\nmatcher = "startup"\n\n[[hooks.SessionStart.hooks]]\ntype = "command"\ncommand = "owner-command"\n';
  await writeFile(config,original);
  assert.equal((await wireOrientation(project,'python3.12','codex')).ok,true);
  const after=await readFile(config,'utf8');
  assert.ok(after.startsWith(original));
  assert.equal((await installedOrientation(project,'python3.12','codex')).value,true);
  assert.equal((await wireOrientation(project,'python3.12','codex')).ok,true);
  assert.equal(await readFile(config,'utf8'),after);
  await assert.rejects(readFile(join(project,'.codex','hooks.json')),{code:'ENOENT'});
  const receiptPath=join(project,'.upf-tools','orientation-receipt-codex.json');
  const receipt=JSON.parse(await readFile(receiptPath,'utf8'));
  assert.equal(receipt.format,'toml');
  assert.equal(receipt.registry,await realpath(config));
  assert.equal(receipt.entries.length,2);
  const { registrationPreview } = await import('../dist/tooling-registration-preview.js');
  const report=await registrationPreview(project,'python3.12');
  assert.deepEqual(report.entries.filter(e=>e.host==='codex'&&e.kind==='hook').map(e=>e.decision),['uncertain','upf','upf']);
  await writeFile(config,after.replace('owner-command','changed-owner-command'));
  const changed=await registrationPreview(project,'python3.12');
  assert.ok(changed.entries.filter(e=>e.host==='codex'&&e.kind==='hook').every(e=>e.decision==='uncertain'));
});

test('orientation preserves unproven legacy definitions without duplicating or recording them', {skip:process.platform==='win32'}, async()=>{
  const root='/tmp/upf-bug0002-review-fix-tests';
  await mkdir(root,{recursive:true});
  const project=await mkdtemp(join(root,'legacy-'));
  await mkdir(join(project,'.codex'));
  const script=join(project,'.upf-tools/distributions/0.14.10/packages/cli/scripts/codex-orientation.py');
  const invocation=["/old/python",'-I',script,project].map(value=>`'${value}'`).join(' ');
  const group=matcher=>({matcher,hooks:[{type:'command',command:invocation,timeout:10}]});
  const original=JSON.stringify({hooks:{SessionStart:[group('startup|resume')],UserPromptSubmit:[group('')]}})+'\n';
  const path=join(project,'.codex/hooks.json');
  await writeFile(path,original);
  assert.equal((await wireOrientation(project,'python3','codex')).ok,true);
  assert.equal(await readFile(path,'utf8'),original);
  assert.deepEqual(await installedOrientation(project,'python3','codex'),{ok:true,value:true});
  await assert.rejects(readFile(join(project,'.upf-tools/orientation-receipt-codex.json')),{code:'ENOENT'});
});
