import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile, chmod, copyFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { inspectKnowledgeGroups, knowledgeOwner, knowledgeOwnerGroups, legacyKnowledgeGroups } from "../dist/tooling-owner-knowledge.js";

const launcher="/example/.upf-tools/bin/maks";
const exact=Object.fromEntries(knowledgeOwnerGroups(launcher).map(({event,group})=>[event,[group]]));
test("knowledge readback rejects matching launcher with edited matcher, duplicates or mixed handlers",()=>{
  assert.equal(inspectKnowledgeGroups({hooks:exact},launcher).state,"exact");
  assert.equal(inspectKnowledgeGroups({hooks:{SessionStart:exact.SessionStart}},launcher).state,"partial");
  assert.equal(inspectKnowledgeGroups({hooks:{...exact,SessionStart:[...exact.SessionStart,...exact.SessionStart]}},launcher).state,"conflict");
  assert.equal(inspectKnowledgeGroups({hooks:{...exact,PreToolUse:[{...exact.PreToolUse[0],matcher:"Bash"}]}},launcher).state,"conflict");
  assert.equal(inspectKnowledgeGroups({hooks:{SessionStart:[{matcher:"",hooks:[...exact.SessionStart[0].hooks,{type:"command",command:"echo neighbor"}]}]}},launcher).state,"conflict");
  assert.equal(inspectKnowledgeGroups({hooks:{Stop:"malformed"}},launcher).state,"conflict");
});
const installer=process.env.UPF_TEST_MAKS_INSTALLER;
const python=process.env.UPF_TEST_MAKS_PYTHON??"python3.12";
const fixture=async(host,format)=>{
  const project=await mkdtemp(join(tmpdir(),"upf-maks-contract-"));
  const launcher=join(project,".upf-tools/bin/maks");
  await mkdir(join(project,".upf-tools/bin"),{recursive:true});
  await writeFile(launcher,"#!/bin/sh\nexit 0\n"); await chmod(launcher,0o755);
  const path=join(project,host==="claude"?".claude/settings.local.json":format==="toml"?".codex/config.toml":".codex/hooks.json");
  await mkdir(join(path,".."),{recursive:true});
  const neighbor={matcher:"startup",hooks:[{type:"command",command:"echo neighbor"}]};
  const before=format==="toml"?'# neighbor\n[[hooks.SessionStart]]\nmatcher = "startup"\n[[hooks.SessionStart.hooks]]\ntype = "command"\ncommand = "echo neighbor"\n':JSON.stringify({hooks:{SessionStart:[neighbor]},other:true},null,2)+"\n";
  await writeFile(path,before);
  const staged=join(project,".upf-tools/bin/installer.sh");
  await copyFile(installer,staged);
  return {context:{project,host,python,launcher,installer:staged},path,before,neighbor};
};
for(const [host,format] of [["codex","json"],["codex","toml"],["claude","json"]]){
  test(`released MAKS lifecycle: ${host}/${format}`,{skip:!installer},async()=>{
    const {context,path,before,neighbor}=await fixture(host,format);
    const knowledge=join(context.project,"knowledge.txt"); await writeFile(knowledge,"keep");
    assert.equal((await knowledgeOwner(context,"inspect",false)).value.state,"absent");
    assert.equal((await knowledgeOwner(context,"install",false)).ok,false);
    assert.equal(await readFile(path,"utf8"),before);
    const installed=await knowledgeOwner(context,"install",true); assert.equal(installed.ok,true,JSON.stringify(installed));
    const registered=await readFile(path,"utf8");
    assert.equal((await knowledgeOwner(context,"verify",false)).ok,true);
    assert.equal((await knowledgeOwner(context,"install",true)).ok,true);
    assert.equal(await readFile(path,"utf8"),registered);
    if(format==="json"){
      const doc=JSON.parse(registered); doc.hooks.Stop=[];
      await writeFile(path,JSON.stringify(doc));
      assert.equal((await knowledgeOwner(context,"inspect",false)).value.state,"repairable");
      assert.equal((await knowledgeOwner(context,"repair",true)).ok,true);
    }
    const removed=await knowledgeOwner(context,"remove",true); assert.equal(removed.ok,true,JSON.stringify(removed));
    assert.equal(await readFile(knowledge,"utf8"),"keep");
    const after=await readFile(path,"utf8");
    if(format==="toml") assert.equal(after,before);
    else assert.deepEqual(JSON.parse(after),{hooks:{SessionStart:[neighbor]},other:true});
    assert.equal((await knowledgeOwner(context,"install",true)).ok,true);
  });
}
test("unreceipted JSON registration is preserved rather than adopted",{skip:!installer},async()=>{
  const {context,path}=await fixture("codex","json");
  const groups=Object.fromEntries(knowledgeOwnerGroups(context.launcher).map(({event,group})=>[event,[group]]));
  const before=JSON.stringify({hooks:groups});
  await writeFile(path,before);
  assert.equal((await knowledgeOwner(context,"inspect",false)).value.state,"conflict");
  assert.equal((await knowledgeOwner(context,"install",true)).ok,false);
  assert.equal(await readFile(path,"utf8"),before);
});

import { knowledgeApprovalMatchesIntent, knowledgeMigrationIntents, previewKnowledgeRetirement, migrateKnowledgeOwner, knowledgeRetiredText, knowledgeMigrationPort } from "../dist/tooling-knowledge-migration.js";
import { openUpgradeJournal, releaseIdentity } from "../dist/tooling-upgrade-journal.js";
import { parseBootstrap } from "../dist/tooling-input.js";
const legacyWithNeighbor = (context,neighbor) => JSON.stringify({other:true,hooks:{
  ...Object.fromEntries(legacyKnowledgeGroups(context.launcher).map(({event,group})=>[event,[group]])),
  SessionStart:[neighbor,{matcher:"",hooks:[{type:"command",command:JSON.stringify(context.launcher)+" orient"}]}],
}},null,2)+"\n";
const planFor=(context,retirements)=>parseBootstrap({hosts:[context.host],python,workflows:["knowledge"],pluginRoots:[],steps:["knowledge-server"],
  knowledge:{knowledgeRoot:"knowledge",documentMode:"shared",docsRoot:"docs",vaultRoot:"docs"},knowledgeRetirements:retirements}).value;
for(const host of ["codex","claude"]){
  test(`approved exact legacy retirement: ${host}`,{skip:!installer},async()=>{
    const {context,path,neighbor}=await fixture(host,"json");
    const before=legacyWithNeighbor(context,neighbor); await writeFile(path,before);
    const state=await mkdtemp(join(tmpdir(),"upf-maks-migration-state-"));
    const release=releaseIdentity("test release");
    const candidate=await previewKnowledgeRetirement(context.project,host,python);
    assert.ok(candidate);
    assert.equal((await knowledgeMigrationIntents(context.project,state,planFor(context,[]),release)).value.length,0);
    assert.equal((await knowledgeMigrationIntents(context.project,state,planFor(context,[{...candidate,retiredDigest:"0".repeat(64)}]),release)).ok,false);
    const plan=planFor(context,[candidate]);
    const captured=await knowledgeMigrationIntents(context.project,state,plan,release);assert.equal(captured.ok,true,JSON.stringify(captured));
    const intent=captured.value[0];
    assert.equal(intent.bridge,before);
    assert.equal(await knowledgeRetiredText(before,context.launcher,python),intent.retired);
    const journal=await openUpgradeJournal(context.project,state,plan,release,true,captured.value);assert.equal(journal.ok,true,JSON.stringify(journal));
    assert.equal((await knowledgeOwner(context,"inspect",false)).value.state,"conflict");
    const migrated=await migrateKnowledgeOwner(context,intent,journal.value);assert.equal(migrated.ok,true,JSON.stringify(migrated));
    const now=await readFile(path,"utf8"); assert.notEqual(now,before);assert.equal(inspectKnowledgeGroups(JSON.parse(now),context.launcher,context.host).state,"exact");
    assert.deepEqual(JSON.parse(now).hooks.SessionStart[0],neighbor);
    // Recover after the owner completed without reopening from mutable legacy config.
    const recovered=await knowledgeMigrationIntents(context.project,state,plan,release);assert.deepEqual(recovered,captured);
    const resumed=await openUpgradeJournal(context.project,state,plan,release,true,recovered.value);assert.equal(resumed.ok,true,JSON.stringify(resumed));
    assert.equal((await migrateKnowledgeOwner(context,intent,resumed.value)).ok,true);
    assert.equal(await readFile(path,"utf8"),now);
    assert.equal((await resumed.value.complete(undefined,migrated.value)).ok,true);
  });
}
test("exact retirement refuses edited legacy group, or a concurrent edit after approval",{skip:!installer},async()=>{
  const {context,path,neighbor}=await fixture("codex","json");
  const before=legacyWithNeighbor(context,neighbor); await writeFile(path,before);
  const candidate=await previewKnowledgeRetirement(context.project,context.host,python);
  assert.ok(candidate);
  const changed=JSON.parse(before);changed.hooks.PreToolUse[0].matcher="Bash";
  const edited=JSON.stringify(changed);await writeFile(path,edited);
  assert.equal(await previewKnowledgeRetirement(context.project,context.host,python),null);
  const plan=planFor(context,[candidate]);const state=await mkdtemp(join(tmpdir(),"upf-maks-migration-state-"));
  assert.equal((await knowledgeMigrationIntents(context.project,state,plan,releaseIdentity("test"))).ok,false);
  assert.equal(await readFile(path,"utf8"),edited);
});

test("native failure restores exact approved legacy configuration",{skip:!installer},async()=>{
  const {context,path,neighbor}=await fixture("codex","json");
  const before=legacyWithNeighbor(context,neighbor);await writeFile(path,before);
  const approval=await previewKnowledgeRetirement(context.project,context.host,python);
  const plan=planFor(context,[approval]);const state=await mkdtemp(join(tmpdir(),"upf-maks-migration-state-"));
  const release=releaseIdentity("test");
  const captured=await knowledgeMigrationIntents(context.project,state,plan,release);
  const journal=await openUpgradeJournal(context.project,state,plan,release,true,captured.value);
  await chmod(context.launcher,0o644);
  const result=await migrateKnowledgeOwner(context,captured.value[0],journal.value);
  assert.equal(result.ok,false);assert.equal(result.error.code,"owner-migration-restored");
  assert.equal(await readFile(path,"utf8"),before);
  await assert.rejects(readFile(join(context.project,".upf-tools/knowledge-owner-codex.json")),{code:"ENOENT"});
});
test("lost completion acknowledgement resumes without replay",{skip:!installer},async()=>{
  const {context,path,neighbor}=await fixture("codex","json");
  await writeFile(path,legacyWithNeighbor(context,neighbor));
  const approval=await previewKnowledgeRetirement(context.project,context.host,python);
  const plan=planFor(context,[approval]);const state=await mkdtemp(join(tmpdir(),"upf-maks-migration-state-"));
  const release=releaseIdentity("test");
  const captured=await knowledgeMigrationIntents(context.project,state,plan,release);
  const journal=await openUpgradeJournal(context.project,state,plan,release,true,captured.value);
  const original=journal.value;
  const interrupted={...original,advanceOwner:(next,expected)=>next.phase==="complete" ?
    Promise.resolve({ok:false,error:{code:"test-interruption",message:"lost acknowledgement",recovery:"retry"}}):original.advanceOwner(next,expected)};
  assert.equal((await migrateKnowledgeOwner(context,captured.value[0],interrupted)).ok,false);
  const after=await readFile(path,"utf8");
  assert.equal((await original.owner(captured.value[0])).value.phase,"installing");
  const bound=await knowledgeMigrationIntents(context.project,state,plan,release);
  const resumed=await openUpgradeJournal(context.project,state,plan,release,true,bound.value);
  assert.equal((await migrateKnowledgeOwner(context,bound.value[0],resumed.value)).ok,true);
  assert.equal(await readFile(path,"utf8"),after);
});

import { cp } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { wireMaks } from "../dist/tooling-runtime.js";
import { nodeToolingIO } from "../dist/tooling-node.js";
import { forHost } from "../dist/tooling-input.js";
import { bootstrapHosts } from "../dist/tooling-bootstrap.js";
const source=process.env.UPF_TEST_MAKS_SOURCE;
for(const host of ["codex","claude"]){
  test(`normal bootstrap executes exact owner callbacks: ${host}`,{skip:!source},async()=>{
    const project=await mkdtemp(join(tmpdir(),"upf-maks-callback-"));
    const staged=join(project,".upf-tools/plugins/monolithic-agent-knowledge-store/source");
    await cp(source,staged,{recursive:true});
    const launcher=join(project,".upf-tools/bin/maks");
    assert.equal((await wireMaks(project,python)).ok,true);
    const cli=(args,input)=>spawnSync(launcher,args,{cwd:project,input:input===undefined?undefined:JSON.stringify(input),encoding:"utf8"});
    assert.equal(cli(["setup","--project",project]).status,0);
    const curated=cli(["curate","--project",project,"--session","setup-s","--unit","rules/deploy","--fact-id","deploy.target",
      "--title","Deploy rules","--tier","4","--type","rules","--area","ops","--owner","store","--direction","derived","--origin","discovery",
      "--source","README.md","--event","init","--text","Deployments target Cloud Run in us-central1 with zero downtime.","--if-version","new"]);
    assert.equal(curated.status,0,curated.stderr);
    const plan=planFor({host},[]);
    const bootstrap=()=>bootstrapHosts(h=>nodeToolingIO(project,forHost(plan,h),{}),true,plan)();
    const first=await bootstrap();
    assert.equal(first.ok,true,JSON.stringify(first));
    assert.equal(first.value.hosts[0].tooling.steps[0].status,"ready",JSON.stringify(first.value.hosts[0].tooling));
    const path=join(project,host==="codex"?".codex/hooks.json":".claude/settings.local.json");
    const text=await readFile(path,"utf8");
    const hooks=JSON.parse(text).hooks;
    const event=(name,payload)=>{
      const groups=hooks[name].filter(group=>group.hooks.some(hook=>hook.command.includes(launcher)));
      assert.equal(groups.length,1);
      assert.equal(groups[0].hooks.length,1);
      const result=spawnSync("bash",["-c",groups[0].hooks[0].command],{cwd:project,input:JSON.stringify({cwd:project,session_id:"contract-1",...payload}),encoding:"utf8"});
      return {status:result.status,value:JSON.parse(result.stdout),matcher:groups[0].matcher};
    };
    const orientation=event("SessionStart",{});assert.equal(orientation.status,0);assert.equal(orientation.value.curated_unit_count,1);
    const injection=event("UserPromptSubmit",{prompt:"Cloud Run deployment"});assert.equal(injection.status,0);assert.equal(injection.value.snippets.length,1);
    const gate=event("PreToolUse",{tool_name:"Read",tool_input:{file_path:"README.md"}});
    assert.equal(gate.status,2);assert.equal(gate.value.decision,"block");assert.match(gate.matcher,/Read/);assert.doesNotMatch(gate.matcher,/WebSearch/);
    assert.equal(cli(["find","--project",project,"Cloud Run"]).status,0);
    const stop=event("Stop",{});assert.equal(stop.status,0);assert.equal(stop.value.needs_curation_check,true);
    const second=await bootstrap();assert.equal(second.value.hosts[0].tooling.steps[0].status,"ready",JSON.stringify(second.value.hosts[0].tooling));
    assert.equal(await readFile(path,"utf8"),text);
    const locator=JSON.parse(await readFile(join(project,"project-knowledge.json"),"utf8"));
    const catalog=join(project,locator.knowledgeRoot,"catalog.tsv");
    const catalogBefore=await readFile(catalog);
    const context={project,host,python,launcher,installer:join(staged,"scripts/install.sh")};
    assert.equal((await knowledgeOwner(context,"remove",true)).ok,true);
    assert.deepEqual(await readFile(catalog),catalogBefore);
    assert.equal((await knowledgeOwner(context,"install",true)).ok,true);
    assert.deepEqual(await readFile(catalog),catalogBefore);
    const found=cli(["find","--project",project,"Cloud Run"]);
    assert.equal(found.status,0);assert.match(found.stdout,/deploy/);
  });
}

test("retirement refuses duplicate keys and overflow numbers without normalizing unrelated data",{skip:!installer},async()=>{
  const {context,path,neighbor}=await fixture("codex","json");
  const before=legacyWithNeighbor(context,neighbor);
  for(const malformed of [before.replace('"other": true','"other": true,"other": false'),before.replace('"other": true','"other": 1e400'),before.replace('"other": true','"other": 9007199254740993')]){
    await writeFile(path,malformed);
    assert.equal(await previewKnowledgeRetirement(context.project,context.host,python),null);
    assert.equal(await readFile(path,"utf8"),malformed);
  }
});
test("last inline owner removal returns to default registry without false failure",{skip:!installer},async()=>{
  const {context,path}=await fixture("codex","toml");
  const before='project_doc_max_bytes = 12345\n[hooks]\n';
  // Establish the native marked block from a single valid inline registry.
  await writeFile(path,before);
  const installed=await knowledgeOwner(context,"install",true);assert.equal(installed.ok,true,JSON.stringify(installed));
  const raw=await readFile(path,"utf8");
  // Remove the now-unused empty parent table, as another owner might do while leaving the marked block.
  await writeFile(path,raw.replace("[hooks]\n",""));
  const removed=await knowledgeOwner(context,"remove",true);assert.equal(removed.ok,true,JSON.stringify(removed));
  assert.equal((await knowledgeOwner(context,"inspect",false)).value.state,"absent");
  const after=await readFile(path,"utf8");assert.equal(after.trim(),"project_doc_max_bytes = 12345");
  assert.equal((await knowledgeOwner(context,"install",true)).ok,true);
  assert.equal(await readFile(path,"utf8"),after);
  assert.equal(inspectKnowledgeGroups(JSON.parse(await readFile(join(context.project,".codex/hooks.json"),"utf8")),context.launcher).state,"exact");
});
test("dual host identical legacy content resolves approvals by path, not digest",{skip:!installer},async()=>{
  const {context,path,neighbor}=await fixture("codex","json");
  const claude={...context,host:"claude"};
  const claudePath=join(context.project,".claude/settings.local.json");
  await mkdir(join(context.project,".claude"));
  const before=legacyWithNeighbor(context,neighbor);await writeFile(path,before);await writeFile(claudePath,before);
  const approvals=await Promise.all(["codex","claude"].map(host=>previewKnowledgeRetirement(context.project,host,python)));
  assert.equal(approvals[0].beforeDigest,approvals[1].beforeDigest);
  const plan=parseBootstrap({...planFor(context,[]),hosts:["codex","claude"],knowledgeRetirements:approvals}).value;
  const state=await mkdtemp(join(tmpdir(),"upf-maks-migration-state-"));const release=releaseIdentity("dual");
  const captured=await knowledgeMigrationIntents(context.project,state,plan,release);
  const journal=await openUpgradeJournal(context.project,state,plan,release,true,captured.value);
  for(const intent of captured.value){
    const approval=approvals.find(entry=>knowledgeApprovalMatchesIntent(intent,entry));
    assert.ok(approval);const target=approval.host==="codex"?context:claude;
    assert.equal((await migrateKnowledgeOwner(target,intent,journal.value)).ok,true);
  }
  const done=await journal.value.complete(undefined,async intent=>{
    const approval=approvals.find(entry=>knowledgeApprovalMatchesIntent(intent,entry));
    const observed=await knowledgeMigrationPort(approval.host==="codex"?context:claude,intent).verify();
    assert.equal(observed.value,"verified");return observed;
  });
  assert.equal(done.ok,true,JSON.stringify(done));
});
test("interrupted native install before receipt recovers only exact approved output",{skip:!installer},async()=>{
  const {context,path,neighbor}=await fixture("codex","json");
  await writeFile(path,legacyWithNeighbor(context,neighbor));
  const approval=await previewKnowledgeRetirement(context.project,context.host,python);
  const plan=planFor(context,[approval]);const state=await mkdtemp(join(tmpdir(),"upf-maks-migration-state-"));
  const release=releaseIdentity("test");
  const captured=await knowledgeMigrationIntents(context.project,state,plan,release);const intent=captured.value[0];
  const journal=await openUpgradeJournal(context.project,state,plan,release,true,captured.value);
  assert.equal((await journal.value.advanceOwner({intent,phase:"prepared"},null)).ok,true);
  await writeFile(path,intent.retired);
  assert.equal((await journal.value.advanceOwner({intent,phase:"installing"},{intent,phase:"prepared"})).ok,true);
  // Invoke exact owner installer, simulating an interruption before recording the receipt.
  const raw=spawnSync("bash",[context.installer,"--dest",context.project,"--target",context.host,"--hooks-only","--launcher",context.launcher],{encoding:"utf8",env:{...process.env,MAKS_PYTHON:python}});
  assert.equal(raw.status,0,raw.stderr);
  const before=await readFile(path,"utf8");
  await assert.rejects(readFile(join(context.project,".upf-tools/knowledge-owner-codex.json")),{code:"ENOENT"});
  assert.equal((await migrateKnowledgeOwner(context,intent,journal.value)).ok,true);
  assert.equal(await readFile(path,"utf8"),before);
  assert.equal(JSON.parse(await readFile(join(context.project,".upf-tools/knowledge-owner-codex.json"),"utf8")).phase,"verified");
});
test("concurrent receipt edit after accepted retirement blocks migration without modifying either file",{skip:!installer},async()=>{
  const {context,path,neighbor}=await fixture("codex","json");
  const before=legacyWithNeighbor(context,neighbor);await writeFile(path,before);
  const approval=await previewKnowledgeRetirement(context.project,context.host,python);
  const plan=planFor(context,[approval]);const state=await mkdtemp(join(tmpdir(),"upf-maks-migration-state-"));
  const release=releaseIdentity("test");
  const captured=await knowledgeMigrationIntents(context.project,state,plan,release);
  const journal=await openUpgradeJournal(context.project,state,plan,release,true,captured.value);
  const receipt=join(context.project,".upf-tools/knowledge-owner-codex.json");const edited='{"user":"changed"}';
  await writeFile(receipt,edited);
  assert.equal((await migrateKnowledgeOwner(context,captured.value[0],journal.value)).ok,false);
  assert.equal(await readFile(path,"utf8"),before);assert.equal(await readFile(receipt,"utf8"),edited);
});

for(const format of ['json','toml']) test(`MAKS 0.4.3 verified receipt upgrades through native observer installer: ${format}`,{skip:!installer},async()=>{
  const {context,path,before}=await fixture('codex',format);
  const groups=knowledgeOwnerGroups(context.launcher,'codex','0.4.3');
  const raw=format==='json'?JSON.stringify({...JSON.parse(before),hooks:{...JSON.parse(before).hooks,...Object.fromEntries(groups.map(({event,group})=>[event,[...(JSON.parse(before).hooks[event]??[]),group]]))}},null,2)+'\n'
    :before+'\n# BEGIN MAKS managed hooks\n'+groups.map(({event,group})=>`[[hooks.${event}]]\nmatcher = ${JSON.stringify(group.matcher)}\n[[hooks.${event}.hooks]]\ntype = "command"\ncommand = ${JSON.stringify(group.hooks[0].command)}\n`).join('')+'# END MAKS managed hooks\n';
  await writeFile(path,raw);
  const parsed=format==='json'?JSON.parse(raw):Object.fromEntries([]);
  const receipt=join(context.project,'.upf-tools/knowledge-owner-codex.json');
  // The unrelated digest derives from the native readback. For inline TOML,
  // obtain it from the exact parsed registry instead of guessing serialization.
  const value=format==='json'?parsed:JSON.parse((await import('node:child_process')).execFileSync(context.python,['-c','import json,tomllib,sys;print(json.dumps(tomllib.loads(sys.argv[1])))',raw],{encoding:'utf8'}));
  const exactOld=inspectKnowledgeGroups(value,context.launcher,'codex','0.4.3');
  assert.equal(exactOld.state,'exact');
  await writeFile(receipt,JSON.stringify({schema:1,owner:'MAKS',version:'0.4.3',project:context.project,host:'codex',registry:path,format,launcher:context.launcher,phase:'verified',unrelated:exactOld.unrelated},null,2)+'\n');
  assert.equal((await knowledgeOwner(context,'inspect',false)).value.state,'repairable');
  const repaired=await knowledgeOwner(context,'repair',true);assert.equal(repaired.ok,true,JSON.stringify(repaired));
  const actual=await readFile(path,'utf8');assert.match(actual,/observe-query/);
  assert.equal(JSON.parse(await readFile(receipt,'utf8')).version,'0.4.4');
  assert.equal((await knowledgeOwner(context,'verify',false)).value.state,'verified');
});
