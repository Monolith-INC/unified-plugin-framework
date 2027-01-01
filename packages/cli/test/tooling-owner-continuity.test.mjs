import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp,mkdir,writeFile,readFile,cp,rename } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { continuityContext,continuityOwner,ensureContinuityOwner,continuityOwnerGroup,continuityReceiptRelative } from "../dist/tooling-owner-continuity.js";
import { continuityGroups } from "../dist/tooling-continuity.js";
import { previewContinuityRetirement,continuityMigrationIntents,migrateContinuityOwner } from "../dist/tooling-continuity-migration.js";
import { ownerMigrationIntents,verifyApprovedOwner } from "../dist/tooling-owner-approvals.js";
import { openUpgradeJournal,releaseIdentity } from "../dist/tooling-upgrade-journal.js";
import { nodeToolingIO } from "../dist/tooling-node.js";
import { parseBootstrap,forHost } from "../dist/tooling-input.js";
import { bootstrapHosts } from "../dist/tooling-bootstrap.js";
import { registrationPreview } from "../dist/tooling-registration-preview.js";
const source=process.env.UPF_TEST_CONTINUITY_SOURCE;
const python=process.env.UPF_TEST_CONTINUITY_PYTHON??"python3.12";
const neighbor={matcher:"startup",hooks:[{type:"command",command:"echo neighbor"}]};
const fixture=async(host,format="json")=>{
 const project=await mkdtemp(join(tmpdir(),"upf-continuity-native-"));
 const staged=join(project,".upf-tools/plugins/agent-continuity/source");
 await mkdir(staged,{recursive:true});
 await cp(join(source,"scripts"),join(staged,"scripts"),{recursive:true});
 await cp(join(source,"skills"),join(staged,"skills"),{recursive:true});
 await writeFile(join(project,".unified-plugin-framework.json"),JSON.stringify({continuity:{journalRoot:"tracker/sessions"}}));
 const path=join(project,host==="claude"?".claude/settings.local.json":format==="toml"?".codex/config.toml":".codex/hooks.json");
 await mkdir(join(path,".."),{recursive:true});
 const before=format==="toml"?'# neighbor\n[[hooks.SessionStart]]\nmatcher = "startup"\n[[hooks.SessionStart.hooks]]\ntype = "command"\ncommand = "echo neighbor"\n':JSON.stringify({other:true,hooks:{SessionStart:[neighbor]}});
 await writeFile(path,before);
 const context=await continuityContext(project,host,python);
 assert.equal(context.ok,true,JSON.stringify(context));
 return {context:context.value,path,before};
};
const planFor=(context,retirements=[])=>parseBootstrap({hosts:[context.host],python,workflows:["continuity"],pluginRoots:[],steps:["knowledge-server"],knowledge:{knowledgeRoot:"knowledge",documentMode:"shared",docsRoot:"docs",vaultRoot:"docs"},continuityRetirements:retirements}).value;
for(const [host,format] of [["codex","json"],["codex","toml"],["claude","json"]]){
 test(`exact pinned Continuity lifecycle ${host}/${format}`,{skip:!source},async()=>{
  const {context,path,before}=await fixture(host,format);
  assert.equal((await continuityOwner(context,"inspect",false)).value.state,"absent");
  assert.equal((await continuityOwner(context,"install",false)).ok,false);
  assert.equal(await readFile(path,"utf8"),before);
  const installed=await continuityOwner(context,"install",true);
  assert.equal(installed.ok,true,JSON.stringify(installed));
  const registered=await readFile(path,"utf8");
  assert.equal((await continuityOwner(context,"install",true)).ok,true);
  assert.equal(await readFile(path,"utf8"),registered);
  if(format==="json"){
    const broken=JSON.parse(registered);broken.hooks.Stop=[];
    await writeFile(path,JSON.stringify(broken));
  }else await writeFile(path,registered.replace(/\n# BEGIN Agent Continuity managed Stop\n[\s\S]*?# END Agent Continuity managed Stop\n/u,""));
  assert.equal((await continuityOwner(context,"inspect",false)).value.state,"repairable");
  assert.equal((await continuityOwner(context,"repair",true)).ok,true);
  const removed=await continuityOwner(context,"remove",true);assert.equal(removed.ok,true,JSON.stringify(removed));
  await assert.rejects(readFile(join(context.project,continuityReceiptRelative(host))),{code:"ENOENT"});
  const after=await readFile(path,"utf8");
  if(format==="toml")assert.equal(after,before);
  else assert.deepEqual(JSON.parse(after),JSON.parse(before));
  assert.equal((await continuityOwner(context,"install",true)).ok,true);
 });
}
test("owner inspection dispatches repair for the exact private Git receipt without changing hooks or hiding unrelated work",{skip:!source},async()=>{
  const {context,path}=await fixture("codex");
  assert.equal((await continuityOwner(context,"install",true)).ok,true);
  const marker=join(context.project,continuityReceiptRelative("codex"));
  const [priorReceipt,priorHooks]=await Promise.all([readFile(marker,"utf8"),readFile(path,"utf8")]);
  const git=(...args)=>spawnSync("git",args,{cwd:context.project,encoding:"utf8"});
  assert.equal(git("init","-q").status,0);
  const unrelated=join(context.project,"unrelated.txt");await writeFile(unrelated,"Keep this work visible\n");
  assert.match(git("status","--porcelain","--untracked-files=all").stdout,/project-hooks-codex.json/);
  const observed=await continuityOwner(context,"inspect",false);
  assert.equal(observed.value.state,"repairable",JSON.stringify(observed));
  assert.equal((await ensureContinuityOwner(context,true)).value,true);
  assert.equal((await continuityOwner(context,"inspect",false)).value.state,"verified");
  assert.equal(await readFile(marker,"utf8"),priorReceipt);
  assert.deepEqual(JSON.parse(await readFile(path,"utf8")),JSON.parse(priorHooks));
  const status=git("status","--porcelain","--untracked-files=all").stdout;
  assert.doesNotMatch(status,/project-hooks-codex.json/);
  assert.match(status,/unrelated.txt/);
});
const legacy=async(context,path)=>{
 const groups=continuityGroups(context.project,python,context.host);
 const before=JSON.stringify({other:true,hooks:Object.fromEntries(groups.map(({event,desired})=>[event,event==="SessionStart"?[neighbor,desired]:[desired]]))},null,2)+"\n";
 await writeFile(path,before);return before;
};
for(const host of ["codex","claude"]){
 test(`approved legacy bridge retirement ${host}`,{skip:!source},async()=>{
  const {context,path}=await fixture(host);
  const before=await legacy(context,path);
  assert.equal((await continuityOwner(context,"inspect",false)).value.state,"conflict");
  const approval=await previewContinuityRetirement(context.project,host,python);
  assert.ok(approval);assert.equal(approval.journalRoot,"tracker/sessions");
  const state=await mkdtemp(join(tmpdir(),"upf-continuity-state-"));const release=releaseIdentity("test");
  const plan=planFor(context,[approval]);
  const entries=await ownerMigrationIntents(context.project,state,plan,release);assert.equal(entries.ok,true,JSON.stringify(entries));
  const opened=await openUpgradeJournal(context.project,state,plan,release,true,entries.value);assert.equal(opened.ok,true,JSON.stringify(opened));
  const migrated=await migrateContinuityOwner(context,entries.value[0],opened.value);assert.equal(migrated.ok,true,JSON.stringify(migrated));
  const after=await readFile(path,"utf8");assert.notEqual(after,before);assert.doesNotMatch(after,/codex-continuity\.py/);
  assert.equal((await continuityOwner(context,"verify",false)).ok,true);
  assert.deepEqual((await continuityMigrationIntents(context.project,state,plan,release)),entries);
  assert.equal((await opened.value.complete(undefined,intent=>verifyApprovedOwner(context.project,plan,intent))).ok,true);
 });
}
test("approval must bind journal root; shared registry approvals are refused before mutation",{skip:!source},async()=>{
 const {context,path}=await fixture("codex");const before=await legacy(context,path);
 const approval=await previewContinuityRetirement(context.project,context.host,python);assert.ok(approval);
 const state=await mkdtemp(join(tmpdir(),"upf-continuity-state-"));const release=releaseIdentity("test");
 assert.equal((await ownerMigrationIntents(context.project,state,planFor(context,[]),release)).error.code,"owner-migration-approval-required");
 const dual=parseBootstrap({...planFor(context,[approval]),workflows:["continuity","knowledge"],knowledgeRetirements:[{host:context.host,beforeDigest:approval.beforeDigest,retiredDigest:approval.retiredDigest}]}).value;
 assert.equal((await ownerMigrationIntents(context.project,state,dual,release)).error.code,"owner-migration-shared-registry");
 await writeFile(join(context.project,".unified-plugin-framework.json"),JSON.stringify({continuity:{journalRoot:"elsewhere"}}));
 assert.equal((await continuityMigrationIntents(context.project,state,planFor(context,[approval]),release)).ok,false);
 assert.equal(await readFile(path,"utf8"),before);
});

const sessionCommand=(context,program,args=[])=>spawnSync(python,["-B","-I","-c",program,join(context.source,"skills/session-continue/scripts"),context.project,context.root,...args],{encoding:"utf8"});
const seed=`
import json,sys,time
from pathlib import Path
sys.path.insert(0,sys.argv[1])
from session_model import Request,Event,Progress
from session_store import execute
p=Path(sys.argv[2]); root=p/sys.argv[3]
progress=Progress(("Orientation",),("Confirmed decision",),("Evidence",),("Next",))
result=execute(p,root,Request("checkpoint","contract-chat",str(p),event=Event("manual","task","succeeded","",progress)),int(time.time()*1000))
assert hasattr(result,"session")
print(result.session.id)
`;
const inspectJournal=`
import json,sys,time
from pathlib import Path
sys.path.insert(0,sys.argv[1])
from session_model import Request
from session_store import execute
p=Path(sys.argv[2]);root=p/sys.argv[3]
result=execute(p,root,Request("continue",sys.argv[4],str(p)),int(time.time()*1000))
assert hasattr(result,"session")
print(json.dumps({"id":result.session.id,"events":[e.event.id for e in result.session.events],"decisions":list(result.session.progress.decisions)}))
`;
for(const host of ["codex","claude"]){
 test(`normal bootstrap and exact lifecycle commands restore and checkpoint ${host}`,{skip:!source},async()=>{
  const {context,path}=await fixture(host);
  const seeded=sessionCommand(context,seed);assert.equal(seeded.status,0,seeded.stderr);
  const plan=planFor(context);
  const bootstrap=()=>bootstrapHosts(h=>nodeToolingIO(context.project,forHost(plan,h),{}),true,plan)();
  const result=await bootstrap();assert.equal(result.value.hosts[0].tooling.steps[0].status,"ready",JSON.stringify(result.value.hosts[0].tooling));
  const before=await readFile(path,"utf8");const hooks=JSON.parse(before).hooks;
  const preview=await registrationPreview(context.project,python);
  assert.equal(preview.entries.filter(entry=>entry.host===host&&entry.kind==="hook"&&entry.decision==="owner").length,2);
  assert.equal(await readFile(path,"utf8"),before);
  const callback=(event,extra={})=>{
    const groups=hooks[event].filter(group=>group.hooks.some(hook=>hook.command.includes("/skills/session-continue/scripts/lifecycle.py")));
    assert.equal(groups.length,1);assert.equal(groups[0].hooks.length,1);
    const proc=spawnSync("bash",["-c",groups[0].hooks[0].command],{cwd:context.project,input:JSON.stringify({hook_event_name:event,session_id:"contract-chat",cwd:context.project,...extra}),encoding:"utf8"});
    assert.equal(proc.status,0,proc.stderr);return JSON.parse(proc.stdout);
  };
  assert.match(callback("SessionStart").hookSpecificOutput.additionalContext,/Confirmed decision/);
  assert.match(callback("SessionStart",{source:"resume"}).hookSpecificOutput.additionalContext,/Confirmed decision/);
  assert.deepEqual(callback("Stop"),{});
  const identity=host==="codex"?{turn_id:"turn-1"}:{prompt_id:"prompt-1"};
  assert.deepEqual(callback("Stop",{...identity,last_assistant_message:"PRIVATE TRANSCRIPT",stop_hook_active:true}),{});
  assert.deepEqual(callback("Stop",{...identity,last_assistant_message:"PRIVATE TRANSCRIPT"}),{});
  assert.deepEqual(callback("Stop",{...identity,last_assistant_message:"PRIVATE TRANSCRIPT"}),{});
  const observed=sessionCommand(context,inspectJournal,["contract-chat"]);assert.equal(observed.status,0,observed.stderr);
  const data=JSON.parse(observed.stdout);
  assert.deepEqual(data.events,["manual",host==="codex"?"codex:stop:turn-1":"claude:stop:prompt-1"]);assert.deepEqual(data.decisions,["Confirmed decision"]);
  // A new chat in an existing project inherits historical progress. Use a pristine journal for the no-progress control.
  const fresh=await fixture(host);
  assert.equal((await continuityOwner(fresh.context,"install",true)).ok,true);
  const freshHooks=JSON.parse(await readFile(fresh.path,"utf8")).hooks;
  const freshStop=freshHooks.Stop.find(group=>group.hooks.some(hook=>hook.command.includes("/skills/session-continue/scripts/lifecycle.py")));
  const skipped=spawnSync("bash",["-c",freshStop.hooks[0].command],{cwd:fresh.context.project,input:JSON.stringify({hook_event_name:"Stop",session_id:"empty",cwd:fresh.context.project,...identity,last_assistant_message:"no progress"}),encoding:"utf8"});
  assert.equal(skipped.status,0,skipped.stderr);assert.deepEqual(JSON.parse(skipped.stdout),{});
  const empty=sessionCommand(fresh.context,inspectJournal,["empty"]);assert.equal(empty.status,0,empty.stderr);assert.deepEqual(JSON.parse(empty.stdout).events,[]);
  assert.equal((await bootstrap()).value.hosts[0].tooling.steps[0].status,"ready");
  assert.equal(await readFile(path,"utf8"),before);
  assert.equal((await continuityOwner(context,"remove",true)).ok,true);
  assert.equal((await continuityOwner(context,"install",true)).ok,true);
  const recovered=sessionCommand(context,inspectJournal,["contract-chat"]);assert.equal(recovered.status,0,recovered.stderr);
  assert.deepEqual(JSON.parse(recovered.stdout),data);
 });
}
test("owner upgrade changes only verified prior runtime path, not journal root or neighbors",{skip:!source},async()=>{
 const {context,path}=await fixture("codex");
 const old=join(context.project,".upf-tools/old-continuity-runtime");
 await cp(context.source,old,{recursive:true});
 const oldContext={...context,source:old};
 assert.equal((await continuityOwner(oldContext,"install",true)).ok,true);
 assert.equal((await continuityOwner(context,"inspect",false)).value.state,"upgradeable");
 const upgraded=await continuityOwner(context,"upgrade",true);assert.equal(upgraded.ok,true,JSON.stringify(upgraded));
 const registered=JSON.parse(await readFile(path,"utf8"));
 assert.deepEqual(registered.hooks.SessionStart[0],neighbor);
 assert.deepEqual(registered.hooks.Stop[0],continuityOwnerGroup(context));
});
test("migration resumes native owner success without replay or changing journal root",{skip:!source},async()=>{
 const {context,path}=await fixture("codex");await legacy(context,path);
 const approval=await previewContinuityRetirement(context.project,context.host,python);
 const plan=planFor(context,[approval]);const state=await mkdtemp(join(tmpdir(),"upf-continuity-state-"));const release=releaseIdentity("lost ack");
 const intents=await ownerMigrationIntents(context.project,state,plan,release);
 const opened=await openUpgradeJournal(context.project,state,plan,release,true,intents.value);const journal=opened.value;
 const interrupted={...journal,advanceOwner:(next,prior)=>next.phase==="complete"?Promise.resolve({ok:false,error:{code:"test-interruption",message:"lost",recovery:"resume"}}):journal.advanceOwner(next,prior)};
 assert.equal((await migrateContinuityOwner(context,intents.value[0],interrupted)).ok,false);
 const after=await readFile(path,"utf8");assert.equal((await journal.owner(intents.value[0])).value.phase,"installing");
 const recovered=await ownerMigrationIntents(context.project,state,plan,release);assert.deepEqual(recovered,intents);
 const resumed=await openUpgradeJournal(context.project,state,plan,release,true,recovered.value);
 assert.equal((await migrateContinuityOwner(context,intents.value[0],resumed.value)).ok,true);
 assert.equal(await readFile(path,"utf8"),after);
});

import { chmod } from "node:fs/promises";
test("native receipt write failure restores exact approved legacy bridge without changing journal",{skip:!source},async()=>{
 const {context,path}=await fixture("codex");
 const before=await legacy(context,path);
 const approval=await previewContinuityRetirement(context.project,context.host,python);
 const plan=planFor(context,[approval]);const state=await mkdtemp(join(tmpdir(),"upf-continuity-state-"));const release=releaseIdentity("rollback");
 const seeded=sessionCommand(context,seed);assert.equal(seeded.status,0,seeded.stderr);
 const beforeJournal=JSON.parse(sessionCommand(context,inspectJournal,["contract-chat"]).stdout);
 const directory=join(context.project,".agent-continuity");
 await mkdir(directory);await chmod(directory,0o555);
 try{
  const entries=await ownerMigrationIntents(context.project,state,plan,release);
  const opened=await openUpgradeJournal(context.project,state,plan,release,true,entries.value);
  const result=await migrateContinuityOwner(context,entries.value[0],opened.value);
  assert.equal(result.ok,false,JSON.stringify(result));assert.equal(result.error.code,"owner-migration-restored");
  assert.equal(await readFile(path,"utf8"),before);
  await assert.rejects(readFile(join(context.project,continuityReceiptRelative(context.host))),{code:"ENOENT"});
  assert.deepEqual(JSON.parse(sessionCommand(context,inspectJournal,["contract-chat"]).stdout),beforeJournal);
 }finally{await chmod(directory,0o755);}
});
test("remove last inline Continuity owner preserves original nonhook TOML",{skip:!source},async()=>{
 const {context,path}=await fixture("codex","toml");
 await writeFile(path,'project_doc_max_bytes = 12345\n[hooks]\n');
 assert.equal((await continuityOwner(context,"install",true)).ok,true);
 const raw=await readFile(path,"utf8");await writeFile(path,raw.replace("[hooks]\n",""));
 const removed=await continuityOwner(context,"remove",true);assert.equal(removed.ok,true,JSON.stringify(removed));
 assert.equal((await readFile(path,"utf8")).trim(),"project_doc_max_bytes = 12345");
 assert.equal((await continuityOwner(context,"install",true)).ok,true);
});
test("competing Claude project hooks or disabled hooks leave both registries unchanged",{skip:!source},async()=>{
 const {context,path,before}=await fixture("claude");
 const other=join(context.project,".claude/settings.json");
 for(const text of [JSON.stringify({hooks:{Stop:[continuityOwnerGroup(context)]}}),JSON.stringify({disableAllHooks:true})]){
  await writeFile(other,text);
  assert.equal((await continuityOwner(context,"install",true)).ok,false);
  assert.equal(await readFile(path,"utf8"),before);assert.equal(await readFile(other,"utf8"),text);
 }
});
import { legacyKnowledgeGroups, ensureKnowledgeOwner } from "../dist/tooling-owner-knowledge.js";
import { knowledgeContextFor, previewKnowledgeRetirement, migrateKnowledgeOwner } from "../dist/tooling-knowledge-migration.js";
import { wireMaks } from "../dist/tooling-runtime.js";
const maksSource=process.env.UPF_TEST_MAKS_SOURCE;
test("shared registry: two separately approved scoped migrations preserve each completed owner",{skip:!source||!maksSource},async()=>{
 const {context,path}=await fixture("codex");
 await legacy(context,path);
 const knowledge=knowledgeContextFor(context.project,"codex",python);
 await cp(maksSource,join(context.project,".upf-tools/plugins/monolithic-agent-knowledge-store/source"),{recursive:true});
 assert.equal((await wireMaks(context.project,python)).ok,true);
 const config=JSON.parse(await readFile(path,"utf8"));
 for(const {event,group} of legacyKnowledgeGroups(knowledge.launcher))config.hooks[event]=[...(config.hooks[event]??[]),group];
 await writeFile(path,JSON.stringify(config,null,2)+"\n");
 const firstApproval=await previewKnowledgeRetirement(context.project,"codex",python);
 const secondInitial=await previewContinuityRetirement(context.project,"codex",python);
 assert.ok(firstApproval&&secondInitial);
 const base=planFor(context);
 const first=parseBootstrap({...base,workflows:["knowledge"],continuityRetirements:undefined,knowledgeRetirements:[firstApproval]}).value;
 const state=await mkdtemp(join(tmpdir(),"upf-continuity-state-"));const release=releaseIdentity("shared");
 const run=async(plan,adapter)=>{
  const entries=await ownerMigrationIntents(context.project,state,plan,release);assert.equal(entries.ok,true,JSON.stringify(entries));
  const opened=await openUpgradeJournal(context.project,state,plan,release,true,entries.value);assert.equal(opened.ok,true,JSON.stringify(opened));
  const result=await adapter(entries.value[0],opened.value);assert.equal(result.ok,true,JSON.stringify(result));
  const done=await opened.value.complete(undefined,intent=>verifyApprovedOwner(context.project,plan,intent));assert.equal(done.ok,true,JSON.stringify(done));
 };
 await run(first,(intent,journal)=>migrateKnowledgeOwner(knowledge,intent,journal));
 assert.equal((await ensureKnowledgeOwner(knowledge,false)).value,true);
 const second=await previewContinuityRetirement(context.project,"codex",python);
 assert.notEqual(second.beforeDigest,secondInitial.beforeDigest);
 const secondPlan=planFor(context,[second]);
 await run(secondPlan,(intent,journal)=>migrateContinuityOwner(context,intent,journal));
 assert.equal((await ensureKnowledgeOwner(knowledge,false)).value,true);
 assert.equal((await continuityOwner(context,"verify",false)).ok,true);
 assert.doesNotMatch(await readFile(path,"utf8"),/codex-continuity\.py/);
});
test("external native owner registration is preserved rather than claimed by project-confined UPF",{skip:!source},async()=>{
 const {context,path}=await fixture("codex");
 const actual=spawnSync(python,["-B","-I",join(source,"scripts/project-hooks.py"),"install","--project",context.project,"--host",context.host,"--root",context.root],{encoding:"utf8"});
 assert.equal(actual.status,0,actual.stderr);
 const before=await readFile(path,"utf8");const marker=join(context.project,continuityReceiptRelative(context.host));const receipt=await readFile(marker,"utf8");
 assert.equal((await continuityOwner(context,"upgrade",true)).ok,false);
 assert.equal(await readFile(path,"utf8"),before);assert.equal(await readFile(marker,"utf8"),receipt);
});
