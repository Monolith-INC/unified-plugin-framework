import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp,mkdir,writeFile,readFile,chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { ownerNativeCodex,nativeCodexInvocation,readWorkflowOwnerRegistration,workflowRuntime,legacyOwnerConfiguration } from "../dist/tooling-native-codex.js";
import { wireCli } from "../dist/tooling-runtime.js";
import { callNativeWorkflow } from "../dist/native-workflow-client.js";
import { bootstrapHosts } from "../dist/tooling-bootstrap.js";
import { nodeToolingIO } from "../dist/tooling-node.js";
import { forHost } from "../dist/tooling-input.js";
const archive=process.env.UPF_NATIVE_CODEX_ARCHIVE;
const toolkit=process.env.AGILE_BACKLOG_TOOLKIT_EXECUTABLE;
const python=process.platform==="win32"?"python":"python3.12";
const fixture=async(host,legacy=false)=>{
 const project=await mkdtemp(join(tmpdir(),"upf-workflows-native-"));
 assert.equal(spawnSync("git",["init","-b","main"],{cwd:project}).status,0);
 assert.equal(spawnSync("git",["remote","add","origin","https://github.com/example/upf-owner-test"],{cwd:project}).status,0);
 const store=join(project,".unified-plugin-framework");if(legacy)await mkdir(store);
 const settings={schemaVersion:1,language:"en",artifactsPath:"docs",tracker:{adapter:"local",values:{}}};
 await writeFile(join(project,".unified-plugin-framework.json"),JSON.stringify(settings));
 const story={id:"S-1",title:"Story",description:"Description",kind:"user_story",state:"backlog",parent:"",url:"",artifacts:[]};
 const task={id:"T-1",title:"Task",description:"",kind:"task",state:"backlog",parent:"S-1",url:"",artifacts:[]};
 if(legacy)await writeFile(join(store,"items.json"),JSON.stringify([story,task]));
 if(toolkit){const bin=join(project,".upf-tools/plugins/agile-backlog-toolkit/source/bin");await mkdir(bin,{recursive:true});const executable=join(bin,"agile-backlog-toolkit");await writeFile(executable,"#!/bin/sh\nexec "+JSON.stringify(toolkit)+" \"$@\"\n");await chmod(executable,0o755);}
 const wired=await wireCli(project,undefined,python);assert.equal(wired.ok,true,JSON.stringify(wired));await chmod(wired.value,0o755);
 const path=join(project,host==="codex"?".codex/config.toml":".mcp.json");
 await mkdir(join(path,".."),{recursive:true});
 const before=host==="codex"?'# preserve\n[mcp_servers.other]\ncommand = "echo"\n':JSON.stringify({mcpServers:{other:{command:"echo"}},other:true});
 await writeFile(path,before);
 return {project,path,before,story,task};
};
for(const host of ["codex","claude"]){
 test(`native owner bootstrap installs both actual services and reads project-scoped items: ${host}`,{skip:!archive||!toolkit},async()=>{
  const {project,path}=await fixture(host);
  const parsed=parseBootstrap({hosts:[host],python,workflows:["project-tracking","implementation"],pluginRoots:[],steps:["knowledge-server"],knowledge:{knowledgeRoot:"knowledge",documentMode:"shared",docsRoot:"docs",vaultRoot:"docs"}});
  assert.equal(parsed.ok,true);
  const bootstrap=()=>bootstrapHosts(h=>nodeToolingIO(project,forHost(parsed.value,h),{}),true,parsed.value)();
  const ready=await bootstrap();
  assert.equal(ready.value.hosts[0].tooling.steps[0].status,"ready",JSON.stringify(ready));
  const state=await readWorkflowOwnerRegistration(project,python,host);
  assert.deepEqual(state.value.states,{"agentic-orchestrator":"verified","workflow-integrations":"verified"});
  const config=await readFile(path,"utf8");assert.doesNotMatch(config,/upf-gateway\.py/);
  assert.match(config,/other/);
  const configWithApprovals=host==="codex"?config+
    '\n[mcp_servers.workflow-integrations.tools.tracker_get_work_item]\napproval_mode = "approve"\n'+
    '\n[mcp_servers.workflow-integrations.tools.tracker_search_work_items]\napproval_mode = "approve"\n':config;
  if(host==="codex")await writeFile(path,configWithApprovals);
  const receiptPath=join(project,`.codex-workflows/mcp-${host}.json`);
  const receiptBefore=await readFile(receiptPath);
  const ownedWithPolicy=await readWorkflowOwnerRegistration(project,python,host);
  assert.deepEqual(ownedWithPolicy.value.states,{"agentic-orchestrator":"verified","workflow-integrations":"verified"});
  assert.equal((await bootstrap()).value.hosts[0].tooling.steps[0].status,"ready");
  assert.equal(await readFile(path,"utf8"),configWithApprovals);
  assert.deepEqual(await readFile(receiptPath),receiptBefore);
  await assert.rejects(readFile(join(workflowRuntime(project),"upf-gateway.py")),{code:"ENOENT"});
  await assert.rejects(readFile(join(workflowRuntime(project),"upf-integrations.json")),{code:"ENOENT"});
  const invocation=await nativeCodexInvocation(project);assert.equal(invocation.ok,true,JSON.stringify(invocation));assert.match(invocation.value.gateway[0],/scripts\/integrations\/run_gateway\.py$/);assert.equal(invocation.value.env.CODEX_PROJECT_ROOT,project);
  const {nodeProjectIO,readLocalCreates}=await import("@agent-plugins/project");
  const local=nodeProjectIO(project);
  const key="a".repeat(64);
  const created=await local.local({operation:"create_work_item",kind:"user_story",title:"Story",description:"Description",requestKey:key})();
  assert.equal(created.ok,true,JSON.stringify(created)); const storyId=created.value.id;
  assert.match(storyId,/^STORY-/);
  const task=await local.local({operation:"create_work_item",kind:"task",title:"Task",description:"Task work",parent:storyId})();
  assert.equal(task.ok,true,JSON.stringify(task));
  const item=await callNativeWorkflow(project,"tracker_get_work_item",{ref:storyId});assert.equal(item.ok,true,JSON.stringify(item));assert.equal(item.value.id,storyId);
  const children=await callNativeWorkflow(project,"tracker_list_children",{ref:storyId});assert.equal(children.ok,true,JSON.stringify(children));assert.ok(JSON.stringify(children.value).includes(task.value.id));
  const artifact={kind:"draft-spec",title:"Approved spec",revision:"sha256:"+"b".repeat(64),content:"Exact source"};
  assert.equal((await local.local({operation:"publish_artifact",ref:storyId,artifact})()).ok,true);
  const lookup=await readLocalCreates(project,[key]);assert.equal(lookup.ok,true,JSON.stringify(lookup));assert.equal(lookup.value[0].id,storyId);assert.deepEqual(lookup.value[0].artifacts,[artifact]);
  await assert.rejects(readFile(join(project,".unified-plugin-framework/items.json")),{code:"ENOENT"});
  // Native activation uses the exact scoped checkpoint capability, then a fresh gateway
  // reads back the one durable marker rather than replaying the activation.
  const preview=await callNativeWorkflow(project,"tracker_activate_work_item",{ref:storyId});
  assert.equal(preview.ok,true,JSON.stringify(preview));assert.equal(preview.value.status,"preview");
  const applied=await callNativeWorkflow(project,"tracker_activate_work_item",{ref:storyId,expectedPlan:preview.value.planId});
  assert.equal(applied.ok,true,JSON.stringify(applied));assert.equal(applied.value.status,"activated",JSON.stringify(applied));
  const markers=await callNativeWorkflow(project,"tracker_list_artifacts",{ref:storyId});
  assert.equal(markers.ok,true,JSON.stringify(markers));assert.match(JSON.stringify(markers.value),/workflow-activation-checkpoint/);
  const recovered=await callNativeWorkflow(project,"tracker_get_work_item",{ref:storyId});
  assert.equal(recovered.value.state,"in_progress");
  const repeat=await callNativeWorkflow(project,"tracker_activate_work_item",{ref:storyId,expectedPlan:preview.value.planId});
  assert.equal(repeat.ok,false);
  const markersAgain=await callNativeWorkflow(project,"tracker_list_artifacts",{ref:storyId});
  assert.deepEqual(markersAgain.value,markers.value);
  // Synthetic SCM provider checks routing via the configured GitHub adapter in the actual project.
  const bin=join(project,"fake-tools");await mkdir(bin);
  const fake=join(bin,"gh");await writeFile(fake,String.raw`#!/bin/sh
[ "$(git remote get-url origin)" = "https://github.com/example/upf-owner-test" ] || exit 45
[ "$1" = pr ] && [ "$2" = view ] || exit 46
printf '%s\n' '{"number":7,"title":"fixture","url":"https://github.com/example/upf-owner-test/pull/7","headRefName":"feature/test","baseRefName":"main","state":"OPEN"}'
`);
  await chmod(fake,0o755);
  const previous=process.env.PATH;process.env.PATH=bin+":"+previous;
  try {
    const scm=await callNativeWorkflow(project,"scm_get_pull_request",{ref:"7"});
    assert.equal(scm.ok,true,JSON.stringify(scm));assert.match(JSON.stringify(scm.value),/upf-owner-test\/pull\/7/);
  }finally{process.env.PATH=previous;}
  assert.equal(spawnSync("git",["remote","get-url","origin"],{cwd:project,encoding:"utf8"}).stdout.trim(),"https://github.com/example/upf-owner-test");
  if(host==="codex"){
    // Removal remains a separate ownership decision; synthetic policy must not be silently lost.
    const removed=await ownerNativeCodex(project,python,host,true,true);
    assert.equal(removed.ok,false);
    assert.equal(await readFile(path,"utf8"),configWithApprovals);
    assert.deepEqual(await readFile(receiptPath),receiptBefore);
    // Restore the synthetic fixture's original metadata-free configuration for the existing removal test.
    await writeFile(path,config);
  }
  assert.equal((await ownerNativeCodex(project,python,host,true,true)).value,true);
  assert.doesNotMatch(await readFile(path,"utf8"),/agentic-orchestrator|workflow-integrations/);
  assert.match(await readFile(path,"utf8"),/other/);
  assert.equal((await ownerNativeCodex(project,python,host,true)).value,true);
 });
}

import { cp } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { previewWorkflowsRetirement,migrateWorkflowsOwner } from "../dist/tooling-workflows-migration.js";
import { ownerMigrationIntents,verifyApprovedOwner } from "../dist/tooling-owner-approvals.js";
import { openUpgradeJournal,releaseIdentity } from "../dist/tooling-upgrade-journal.js";
import { parseBootstrap } from "../dist/tooling-input.js";
const oldArchive=process.env.UPF_TEST_OLD_WORKFLOWS_ARCHIVE;
const legacyFixture=async(host)=>{
 const fixtureResult=await fixture(host,true),{project,path}=fixtureResult;
 const previous=join(project,".upf-tools/native-codex-workflows/0.5.33");
 const archived=join(project,".upf-tools/distributions/0.14.10/native-dependencies/codex-workflows-plugin-0.5.33.zip");
 await mkdir(previous,{recursive:true});await mkdir(join(archived,".."),{recursive:true});await cp(oldArchive,archived);
 const unpack=spawnSync(python,["-c","import zipfile,sys,hashlib; assert hashlib.sha256(open(sys.argv[1],'rb').read()).hexdigest()=='f8491d632337ddcebf97e347c07e900c77d75356c9a76f33c253fa2b963654d2'; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])",archived,previous],{encoding:"utf8"});
 assert.equal(unpack.status,0,unpack.stderr);
 await cp(fileURLToPath(new URL("./fixtures/legacy-registration/native-codex-gateway.py",import.meta.url)),join(previous,"upf-gateway.py"));
 const interpreter=spawnSync(python,["-c","import sys;print(sys.executable)"],{encoding:"utf8"}).stdout.trim();
 await writeFile(join(previous,"upf-python.json"),JSON.stringify({python:interpreter}));
 await writeFile(join(previous,"upf-integrations.json"),JSON.stringify(legacyOwnerConfiguration(project)));
 const definitions={"agentic-orchestrator":{command:interpreter,args:["-I",join(previous,"scripts/orchestrator/run_mcp_server.py")]},
  "workflow-integrations":{command:interpreter,args:["-I",join(previous,"upf-gateway.py"),join(previous,"scripts/integrations/run_gateway.py"),project,join(previous,"upf-integrations.json")]}};
 const before=host==="codex"?fixtureResult.before+"\n"+Object.entries(definitions).map(([name,entry])=>`[mcp_servers.${name}]\ncommand = ${JSON.stringify(entry.command)}\nargs = [${entry.args.map(value=>JSON.stringify(value)).join(", ")}]\n`).join("\n"):
 JSON.stringify({other:true,mcpServers:{other:{command:"echo"},...Object.fromEntries(Object.entries(definitions).map(([name,entry])=>[name,{type:"stdio",...entry}]))}},null,2)+"\n";
 await writeFile(path,before);
 return {...fixtureResult,before,previous};
};
for(const host of ["codex","claude"]){
 test(`legacy Workflows retirement preserves old items until native data migration ${host}`,{skip:!archive||!oldArchive},async()=>{
  const {project,path,before,previous}=await legacyFixture(host);
  const legacy=await previewWorkflowsRetirement(project,host,python);assert.ok(legacy);
  const plan=parseBootstrap({hosts:[host],python,workflows:["project-tracking","implementation"],pluginRoots:[],steps:["knowledge-server"],
    knowledge:{knowledgeRoot:"knowledge",documentMode:"shared",docsRoot:"docs",vaultRoot:"docs"},workflowsRetirements:[{...legacy,ref:"S-1"}]}).value;
  const state=await mkdtemp(join(tmpdir(),"upf-workflows-migration-state-"));const release=releaseIdentity("test");
  const intents=await ownerMigrationIntents(project,state,plan,release);assert.equal(intents.ok,true,JSON.stringify(intents));
  const journal=await openUpgradeJournal(project,state,plan,release,true,intents.value);assert.equal(journal.ok,true,JSON.stringify(journal));
  const migrated=await migrateWorkflowsOwner(project,python,plan.workflowsRetirements[0],intents.value[0],journal.value);
  assert.equal(migrated.ok,false,JSON.stringify(migrated));
  assert.equal(await readFile(path,"utf8"),before);
  assert.ok(await readFile(join(previous,"upf-gateway.py"),"utf8"));
  assert.equal(JSON.parse(await readFile(join(project,".unified-plugin-framework/items.json"),"utf8")).length,2);
  assert.equal((await ownerNativeCodex(project,python,host,true)).ok,false);
  assert.equal(await readFile(path,"utf8"),before);
 });
}
test("native owner adopts exact unreceipted definitions and repairs only missing values",{skip:!archive||!toolkit},async()=>{
 const {project,path}=await fixture("claude");
 assert.equal((await ownerNativeCodex(project,python,"claude",true)).value,true);
 const before=await readFile(path,"utf8");
 assert.equal((await ownerNativeCodex(project,python,"claude",true,true)).value,true);
 await writeFile(path,before);
 const state=await readWorkflowOwnerRegistration(project,python,"claude");
 assert.deepEqual(state.value.states,{"agentic-orchestrator":"adoptable","workflow-integrations":"adoptable"});
 assert.equal((await ownerNativeCodex(project,python,"claude",true)).value,true);
 const broken=JSON.parse(await readFile(path,"utf8"));delete broken.mcpServers["workflow-integrations"];
 await writeFile(path,JSON.stringify(broken));
 assert.equal((await readWorkflowOwnerRegistration(project,python,"claude")).value.states["workflow-integrations"],"repairable");
 assert.equal((await ownerNativeCodex(project,python,"claude",true)).value,true);
 const edited=JSON.parse(await readFile(path,"utf8"));edited.mcpServers["workflow-integrations"].command="edited";
 const text=JSON.stringify(edited);await writeFile(path,text);
 assert.equal((await ownerNativeCodex(project,python,"claude",true)).ok,false);
 assert.equal(await readFile(path,"utf8"),text);
});

import { prepareWorkflowRuntime } from "../dist/tooling-native-codex.js";
import { workflowsMigrationPort } from "../dist/tooling-workflows-migration.js";
import { recoverOwnerMigration } from "../dist/tooling-owner-migration.js";
test("staged Workflows recovery refuses to retire a board without native migration",{skip:!archive||!oldArchive},async()=>{
 const {project,path,before}=await legacyFixture("codex");
 const legacy=await previewWorkflowsRetirement(project,"codex",python);assert.ok(legacy);
 const plan=parseBootstrap({hosts:["codex"],python,workflows:["project-tracking","implementation"],pluginRoots:[],steps:["knowledge-server"],knowledge:{knowledgeRoot:"knowledge",documentMode:"shared",docsRoot:"docs",vaultRoot:"docs"},workflowsRetirements:[{...legacy,ref:"S-1"}]}).value;
 const state=await mkdtemp(join(tmpdir(),"upf-workflows-rollback-"));const release=releaseIdentity("rollback");
 const entries=await ownerMigrationIntents(project,state,plan,release);
 const journal=await openUpgradeJournal(project,state,plan,release,true,entries.value);
 const prepared=await prepareWorkflowRuntime(project,python,true);
 assert.equal(prepared.ok,false,JSON.stringify(prepared));
 assert.equal(await readFile(path,"utf8"),before);

});
test("checkpointed legacy Workflows retirement cannot bypass the native migration requirement",{skip:!archive||!oldArchive},async()=>{
 const {project,path}=await legacyFixture("codex");
 const legacy=await previewWorkflowsRetirement(project,"codex",python);
 const plan=parseBootstrap({hosts:["codex"],python,workflows:["project-tracking","implementation"],pluginRoots:[],steps:["knowledge-server"],knowledge:{knowledgeRoot:"knowledge",documentMode:"shared",docsRoot:"docs",vaultRoot:"docs"},workflowsRetirements:[{...legacy,ref:"S-1"}]}).value;
 const state=await mkdtemp(join(tmpdir(),"upf-workflows-lost-ack-"));const release=releaseIdentity("lost ack");
 const entries=await ownerMigrationIntents(project,state,plan,release);
 const opened=await openUpgradeJournal(project,state,plan,release,true,entries.value);const journal=opened.value;
 const before=await readFile(path,"utf8");
 assert.equal((await migrateWorkflowsOwner(project,python,plan.workflowsRetirements[0],entries.value[0],journal)).ok,false);
 assert.equal(await readFile(path,"utf8"),before);
 const recovered=await ownerMigrationIntents(project,state,plan,release);assert.deepEqual(recovered,entries);
 const resumed=await openUpgradeJournal(project,state,plan,release,true,recovered.value);
 assert.equal((await migrateWorkflowsOwner(project,python,plan.workflowsRetirements[0],recovered.value[0],resumed.value)).ok,false);
 assert.equal(await readFile(path,"utf8"),before);

});

test("tampered owner driver is never executed by migration or final owner readback",{skip:!archive||!toolkit},async()=>{
 const {project}=await fixture("codex");
 assert.equal((await ownerNativeCodex(project,python,"codex",true)).value,true);
 const driver=join(workflowRuntime(project),"scripts/installer/mcp.py");
 const marker=join(project,"tampered-driver-executed");
 await writeFile(driver,`from pathlib import Path\nPath(${JSON.stringify(marker)}).write_text("unexpected")\n`);
 const checked=await readWorkflowOwnerRegistration(project,python,"codex");
 assert.equal(checked.ok,false);
 await assert.rejects(readFile(marker),{code:"ENOENT"});
});
for(const adapter of ["azure_devops","linear"]){
 test(`non-local ${adapter} setup preserves the binding without owner writes or false qualification`,async()=>{
  const {project,path,before}=await fixture("codex");
  const settings={schemaVersion:1,language:"en",artifactsPath:"docs",tracker:{adapter,values:adapter==="azure_devops"?{organization:"example",project:"fixture"}:{team:"11111111-1111-4111-8111-111111111111",project:"22222222-2222-4222-8222-222222222222"}}};
  await writeFile(join(project,".unified-plugin-framework.json"),JSON.stringify(settings));
  const parsed=parseBootstrap({hosts:["codex"],python,workflows:["project-tracking","implementation"],pluginRoots:[],steps:["knowledge-server"],knowledge:{knowledgeRoot:"knowledge",documentMode:"shared",docsRoot:"docs",vaultRoot:"docs"}});
  assert.equal(parsed.ok,true);
  const ready=await bootstrapHosts(h=>nodeToolingIO(project,forHost(parsed.value,h),{}),true,parsed.value)();
  assert.equal(ready.value.hosts[0].tooling.steps[0].status,"action-required",JSON.stringify(ready));
  assert.equal(ready.value.hosts[0].tooling.steps[0].failure.code,"workflows-owner-unqualified");
  assert.equal(await readFile(path,"utf8"),before);
  await assert.rejects(readFile(join(project,".codex-workflows/integrations.json")),{code:"ENOENT"});
  await assert.rejects(readFile(join(workflowRuntime(project),"codex-workflows-plugin.json")),{code:"ENOENT"});
  const {pluginEvidence}=await import("../dist/tooling-plugin-evidence.js");
  assert.equal(pluginEvidence("codex-workflows-plugin",ready.value.hosts[0].tooling.steps,false).configured,"not-supported");
  const fake={host:"codex",beforeDigest:"a".repeat(64),retiredDigest:"b".repeat(64),ref:"S-1"};
  const approved=parseBootstrap({...parsed.value,workflowsRetirements:[fake]}).value;
  const state=await mkdtemp(join(tmpdir(),"upf-remote-reject-"));
  assert.equal((await ownerMigrationIntents(project,state,approved,releaseIdentity("remote"))).error.code,"owner-migration-conflict");
 });
}
test("non-local selection retaining an exact former local gateway is not forced into impossible retirement",{skip:!archive||!oldArchive},async()=>{
 const {project,path,before}=await legacyFixture("codex");
 assert.ok(await previewWorkflowsRetirement(project,"codex",python));
 await writeFile(join(project,".unified-plugin-framework.json"),JSON.stringify({schemaVersion:1,language:"en",artifactsPath:"docs",tracker:{adapter:"azure_devops",values:{organization:"example",project:"fixture"}}}));
 const plan=parseBootstrap({hosts:["codex"],python,workflows:["project-tracking","implementation"],pluginRoots:[],steps:["knowledge-server"],knowledge:{knowledgeRoot:"knowledge",documentMode:"shared",docsRoot:"docs",vaultRoot:"docs"}}).value;
 const state=await mkdtemp(join(tmpdir(),"upf-workflows-remote-preflight-"));
 assert.deepEqual(await ownerMigrationIntents(project,state,plan,releaseIdentity("remote")), {ok:true,value:[]});
 const result=await bootstrapHosts(h=>nodeToolingIO(project,forHost(plan,h),{}),true,plan)();
 assert.equal(result.value.hosts[0].tooling.steps[0].status,"action-required");
 assert.equal(result.value.hosts[0].tooling.steps[0].failure.code,"workflows-owner-unqualified");
 assert.equal(await readFile(path,"utf8"),before);
 await assert.rejects(readFile(join(workflowRuntime(project),"codex-workflows-plugin.json")),{code:"ENOENT"});
});
