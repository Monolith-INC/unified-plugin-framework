// Release gate: shipped installer + actual native ABT inspector + actual CWP
// gateway. Only the generative worker documents and user choices are synthetic.
// No model credentials, product implementation, remote tracker, or Desktop UI.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdir,mkdtemp,readFile,readdir,writeFile,rm,rename,cp} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';

const output=resolve(process.argv[2]??'release-assets');
const version=process.env.UPF_RELEASE_VERSION??'0.0.0-dev';
const python=process.env.PYTHON??'python3.12';
const project=await mkdtemp(join(tmpdir(),'upf-native-agile-qualified-'));
const testState=await mkdtemp(join(tmpdir(),'upf-native-agile-state-'));
const env={...process.env,XDG_STATE_HOME:testState,PYTHONDONTWRITEBYTECODE:'1'};
const digest=value=>'sha256:'+createHash('sha256').update(value).digest('hex');
const put=async(path,body)=>{const target=join(project,path);await mkdir(dirname(target),{recursive:true});await writeFile(target,body);};
const run=(program,args)=>execFileSync(program,args,{cwd:project,env,encoding:'utf8',maxBuffer:16*1024*1024,timeout:180_000});
const cli=join(project,'.upf-tools/bin/agent-plugin');
const question=(operation,args)=>JSON.parse(run(process.execPath,[cli,'question',operation,JSON.stringify(args)]));
const next=(session,event,story)=>question('route',{operation:'next',session,...(event?{event}:{}),...(story?{story}:{})});
const stage='.upf-tools/staging/agile';
const pathFor=name=>stage+'/Tickets/Ready/'+name+'.md';
const fm=meta=>'---\n'+Object.entries(meta).map(([key,value])=>key+': '+JSON.stringify(value)).join('\n')+'\n---\n\n';
const taskRoles=['delivery','staging','review','breakdown'];
const markdownFiles=async(directory)=>Array.from((await readdir(directory,{recursive:true,withFileTypes:true}).catch(()=>[])).filter(entry=>entry.isFile()&&entry.name.endsWith('.md')).map(entry=>join(entry.parentPath??entry.path,entry.name))).sort();
const board=async()=>{
  const native=JSON.parse(await readFile(join(project,'.codex-workflows/integrations.json'),'utf8'));
  return Object.fromEntries(await Promise.all((await markdownFiles(resolve(project,native.tracker.root))).map(async path=>[path,digest(await readFile(path))])));
};
const boardItems=async()=>Object.keys(await board()).filter(path=>['Backlog','Ready','Active','Done','Canceled'].includes(dirname(path).split(/[\\/]/).at(-1)));
const ticket=(path,kind,metadata,body)=>put(path,fm({type:'ticket',work_item_type:kind,provider:'local',language:'en',refinement_maturity:'refined',...metadata})+body);

async function prepareSource(title,ref,requirements){
  // Exercise the actual shipped host MCP boundary exactly as the Desktop app does.
  // Only the choices and native material are synthetic; no fabricated progress receipts.
  const client=new Client({name:'upf-native-qualification',version:'1.0.0'}, {capabilities:{extensions:{'io.modelcontextprotocol/ui':{mimeTypes:['text/html;profile=mcp-app']}}}});
  await client.connect(new StdioClientTransport({command:process.execPath,args:[cli,'question','serve-entry','--project',project],cwd:project,env,stderr:'pipe'}));
  const call=async(name,args)=>(await client.callTool({name,arguments:args})).structuredContent;
  const entry=args=>call('upf_discovery_entry',{project,...args});
  const submit=(current,keys)=>call('upf_submit_discovery_choice',{project,session:current.state.session,instance:current.choice.instance,keys});
  try {
    const mode=await entry(ref?{ref,operation:'entry'}:{title,operation:'entry'});
    assert.equal(mode.choice.blueprint,'upf.choice');
    const shown=await call(mode.showChoice.tool,{project,session:mode.state.session,instance:mode.showChoice.instance});
    assert.equal(shown.choice.instance,mode.choice.instance);
    const extras=await submit(mode,['discover-quick']);
    const keys=ref?[]:['bmad-product-brief','bmad-prd'];
    const selected=await submit(extras,keys),session=selected.state.session;
    assert.deepEqual(selected.state.work.selected,keys);
    const read=()=>entry({operation:'next',session});
    const event=event=>entry({operation:'next',session,event});
    const resumed=await read();
    const before=resumed.state;
    const rejected=await event({kind:'ask',language:'en',wording:'How would you like to proceed with understanding the due dates request?'});
    assert.equal(rejected.reason,'invalid-direction-wording',JSON.stringify(rejected));
    assert.equal(rejected.retryEvent.kind,'ask');
    assert.equal(rejected.retryEvent.language,'en');
    assert.equal(rejected.retryEvent.wording,undefined);
    assert.deepEqual((await read()).state,before);
    assert.equal(resumed.handoff?.kind,'native-discovery',JSON.stringify(resumed));
    assert.equal(resumed.handoff.skill,'discover-quick');
    assert.deepEqual(resumed.handoff.selected,keys);
    const slug=ref??'inline-counts';
    const designPath='docs/Specs/'+slug+'-design.md',path='docs/Specs/'+slug+'-requirements.md';
    const missing=await entry({operation:'design',session,path:designPath});
    assert.equal(missing.kind,'recovery');
    assert.deepEqual((await read()).state,before);
    await put(designPath,'# '+title+'\n\n'+requirements);
    const {tool,...request}=resumed.handoff.output;
    const present=()=>call(tool,{...request,path:designPath});
    const first=await present();
    if(keys.length>0){
      assert.equal(first.kind,'recovery');
      assert.equal(first.retry.operation,'design');
      for(const key of keys){
        const evidence='docs/Specs/'+slug+'-'+key+'.md';
        await put(evidence,'# '+key+'\n'+requirements);
        const written=await event({kind:'skill-result',step:key,status:'completed',evidence,revision:first.design.revision,material:first.design.material});
        assert.equal(written.kind,'ready');
      }
    }
    const pending=keys.length===0?first:await present();
    assert.equal(pending.state.node,'review');
    assert.equal(pending.choice.blueprint,'upf.choice');
    assert.equal(pending.choice.review.revision,digest('# '+title+'\n\n'+requirements));
    assert.equal(pending.state.work.results.some(row=>row.step==='brainstorming'),false);
    const approved=await submit(pending,['complete']);
    assert.equal(approved.handoff.kind,'prepare-requirements');
    await put(path,requirements);
    const handoff=await event({kind:'requirements-complete',path,revision:digest(requirements)});
    assert.equal(handoff.handoff.kind,'prepare-native-backlog',JSON.stringify(handoff));
    assert.deepEqual(handoff.handoff.tool.arguments,{source:path,source_kind:'path',destination:'local',language:'en'});
    assert.match(handoff.handoff.instruction,/review_required result is interim/);
    assert.match(handoff.handoff.instruction,/completion notice/);
    return {session,path,requirements};
  } finally {await client.close();}
}

async function authorStory(source,slug,title,criteria,parent){
  const story=pathFor('story-'+slug),plan=stage+'/Implementation_Plans/'+slug+'.md';
  const provenance=parent?{parent_id:parent}:{source_ref:source.path,source_digest:digest(source.requirements).slice(7)};
  await ticket(story,'User Story',{story_points:2,...provenance},`# ${title}
  
## 🎯 What

${criteria[0]}

## 💡 Why

Make the list easier to use.

## 📋 Expected Behavior

${criteria.join(' ')}

## ✅ Acceptance Criteria

${criteria.map(value=>'- [ ] '+value).join('\n')}

## 🔧 Technical Notes

Use existing task data.

## 📊 Complexity

**2 points** — Scope=2, Uncertainty=2, Integrations=1, Data=1, QA=2, Rollout=1.

## 📄 Original Description

${title}.
`);
  const tasks=taskRoles.map(role=>pathFor('task-'+slug+'-'+role));
  await put(plan,fm({type:'implementation-plan',story,status:'draft',task_refs:tasks,task_roles:taskRoles})+'# Implementation plan\n\n## Acceptance criteria coverage\n\n'+criteria.map(value=>'- '+value).join('\n')+'\n\n## Delivery steps\n\nVerify the accepted scope.\n');
  await Promise.all(tasks.map((task,index)=>{
    const role=taskRoles[index];
    const titleFor=role==='delivery'?'Deliver '+title:({staging:'Staging',review:'Review',breakdown:'Breakdown'})[role];
    const checks=role==='delivery'?criteria:([role==='staging'?'Verify environment.':role==='review'?'Review acceptance criteria.':'Verify saved plan and selected Task paths.']);
    const check=role==='breakdown'?'x':' ';
    const state=role==='breakdown'?'\n\nState: Done':'';
    return ticket(task,'Task',{parent_id:story,plan_ref:plan,task_role:role,effort_hours:1},`# ${titleFor}

## 🎯 What

${checks[0]}${state}

## 📋 Expected Behavior

${checks.join(' ')}

## ✅ Acceptance Criteria

${checks.map(value=>'- ['+check+'] '+value).join('\n')}

## 🔧 Technical Notes

Use the saved plan.

## 📄 Original Description

${checks[0]}${state}
`);
  }));
  return story;
}

async function publish(source,count){
  const before=await board();
  const nativeConfig=JSON.parse(await readFile(join(project,'.codex-workflows/integrations.json'),'utf8'));
  const boardRoot=resolve(project,nativeConfig.tracker.root);
  assert.ok(boardRoot.startsWith(project+'/'),'Use only this disposable board.');
  const prewrite=await mkdtemp(join(testState,'publication-before-'));
  await cp(boardRoot,join(prewrite,'board'),{recursive:true});
  const native=JSON.parse(run(python,['-B','-I','-c',
    'import json,sys,tomllib,subprocess,os; c=tomllib.load(open(".codex/config.toml","rb"))["mcp_servers"]["agile-backlog-toolkit-orchestrator"]; print(subprocess.check_output([c["command"],"-B","-m","orchestrator_core","inspect-artifact","--source",sys.argv[1],"--source-kind","path","--destination","local"],env={**os.environ,**c["env"]},text=True))',source.path]));
  assert.equal(native.status,'complete',JSON.stringify(native));
  assert.equal(native.validated.length,count);
  // Invoke the installed native MCP tool on the completed artifact. It must
  // return the same tree without starting a generative worker or asking again.
  const app=JSON.parse(run(python,['-B','-I','-c',String.raw`
import json,sys,tomllib,subprocess,os
c=tomllib.load(open(".codex/config.toml","rb"))["mcp_servers"]["agile-backlog-toolkit-orchestrator"]
p=subprocess.Popen([c["command"],*c["args"]],env={**os.environ,**c["env"]},stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
def send(value):
    p.stdin.write(json.dumps({"jsonrpc":"2.0",**value})+"\n");p.stdin.flush()
def rpc(i,method,params):
    send({"id":i,"method":method,"params":params})
    while True:
        raw=p.stdout.readline()
        assert raw,"Native server disconnected"
        msg=json.loads(raw)
        assert msg.get("method")!="elicitation/create","Completed native re-entry requested consent"
        if msg.get("id")==i:
            assert "error" not in msg,msg
            return msg["result"]
try:
    rpc(1,"initialize",{"protocolVersion":"2025-11-25","capabilities":{"extensions":{"io.modelcontextprotocol/ui":{"mimeTypes":["text/html;profile=mcp-app"]}}}})
    send({"method":"notifications/initialized"})
    tools=rpc(2,"tools/list",{})["tools"]
    tool=next(t for t in tools if t["name"]=="refine-backlog")
    resource=rpc(3,"resources/read",{"uri":tool["_meta"]["ui"]["resourceUri"]})["contents"][0]
    assert resource["mimeType"]=="text/html;profile=mcp-app"
    result=rpc(4,"tools/call",{"name":"refine-backlog","arguments":{"source":sys.argv[1],"source_kind":"path","destination":"local","language":"en"}})
    print(json.dumps(result.get("structuredContent") or json.loads(result["content"][0]["text"])))
finally:
    p.terminate();p.wait(timeout=10)
`,source.path]));
  assert.equal(app.status,'complete',JSON.stringify(app));
  assert.deepEqual(app.work_item_tree,native.work_item_tree);
  const client=new Client({name:'upf-publication-qualification',version:'1.0.0'}, {capabilities:{extensions:{'io.modelcontextprotocol/ui':{mimeTypes:['text/html;profile=mcp-app']}}}});
  await client.connect(new StdioClientTransport({command:process.execPath,args:[cli,'question','serve-entry','--project',project],cwd:project,env,stderr:'pipe'}));
  const call=async(name,args)=>(await client.callTool({name,arguments:args})).structuredContent;
  const entry=event=>call('upf_discovery_entry',{project,session:source.session,operation:'next',...(event?{event}:{})});
  const show=decision=>call(decision.showChoice.tool,{project,session:source.session,instance:decision.choice.instance});
  const submit=(decision,key)=>call('upf_submit_discovery_choice',{session:source.session,instance:decision.choice.instance,keys:[key]});
  let receipt;
  try {
    const preview=await entry(count>5?{kind:'ask-choice',scope:'delegated',question:{kind:'confirm',explanation:'Approve publication:\nsha256:'+'0'.repeat(64),acceptLabel:'Publish reviewed work items',declineLabel:'Keep drafts locally',safeDefault:'decline'}}:undefined);
    assert.equal(preview.workflow.next,'native-publication-approval',JSON.stringify(preview));
    assert.equal(preview.kind,'waiting');
    assert.equal(preview.workflow.preview.items.length,count);
    assert.equal(preview.choice.title,`Publish ${count} work items to local board`);
    assert.deepEqual(preview.choice.publication.destination,preview.workflow.preview.destination);
    assert.equal(preview.choice.publication.items.length,count);
    assert.equal(preview.choice.publication.approvalDigest,preview.workflow.preview.approvalDigest);
    assert.deepEqual(await board(),before);
    const shown=await show(preview);
    assert.deepEqual(shown.choice.publication,preview.choice.publication);
    const declined=await submit(shown,'reject');
    assert.equal(declined.workflow.next,'publication-declined',JSON.stringify(declined));
    assert.equal((await entry()).workflow.next,'publication-declined');
    assert.deepEqual(await board(),before);
    // Explicit synthetic retry after the earlier decline; no silent re-request.
    const waiting=await entry(declined.workflow.resumeApprovalEvent);
    assert.equal(waiting.kind,'waiting');
    const applied=await submit(await show(waiting),'apply');
    assert.equal(applied.kind,'ready',JSON.stringify(applied));
    receipt=applied.workflow.publication;
    assert.equal(applied.publicationCompleted.approvalDigest,receipt.approvalDigest);
    assert.deepEqual(applied.publicationCompleted.items,receipt.items);
    assert.equal(applied.publicationCompleted.recovered,false);
  } finally {await client.close();}
  assert.equal(receipt.items.length,count);
  assert.equal(new Set(receipt.items.map(item=>item.id)).size,count);
  let after=await board();
  // Simulate interruption after the actual native commit, before UPF saved its
  // read-back pointer. Preserve the later numbered records outside the active
  // history of this disposable fixture; the real earlier attempt stays intact.
  const sessionDir=join(project,'.upf-tools/discovery-sessions',digest(source.session).slice(7));
  const names=(await readdir(sessionDir)).filter(name=>/^\d{12}\.json$/.test(name)).sort();
  const records=await Promise.all(names.map(async name=>JSON.parse(await readFile(join(sessionDir,name),'utf8'))));
  const attempted=records.findLastIndex(record=>record.nativePublicationAttempt?.digest===receipt.approvalDigest&&!record.nativeBacklog);
  assert.ok(attempted>=0&&attempted<records.length-1,'Expected a real precommit attempt followed by saved native receipt');
  const interrupted=await mkdtemp(join(testState,'interrupted-publication-'));
  await Promise.all(names.slice(attempted+1).map(name=>rename(join(sessionDir,name),join(interrupted,name))));
  const recovered=next(source.session);
  assert.equal(recovered.publicationCompleted.recovered,true,JSON.stringify(recovered));
  assert.equal(recovered.publicationCompleted.reconciled,false);
  assert.deepEqual(recovered.workflow.publication,receipt);
  assert.deepEqual(await board(),after);
  // Also model interruption before the native commit in the feature trial:
  // rewind only this disposable board to the real prewrite bytes and expose
  // the same real attempt record. Native read-back must confirm incompleteness
  // before the same exact approval can reconcile the missing native effects.
  if(count>5){
    const later=(await readdir(sessionDir)).filter(name=>/^\d{12}\.json$/.test(name)&&name>names[attempted]);
    const saved=await mkdtemp(join(testState,'publication-after-'));
    await Promise.all(later.map(name=>rename(join(sessionDir,name),join(saved,name))));
    await rename(boardRoot,join(saved,'board'));
    await cp(join(prewrite,'board'),boardRoot,{recursive:true});
    assert.deepEqual(await board(),before);
    const completed=next(source.session);
    assert.equal(completed.publicationCompleted.recovered,true,JSON.stringify(completed));
    assert.equal(completed.publicationCompleted.reconciled,true);
    assert.deepEqual(completed.workflow.publication,receipt);
    after=await board();
  }
  const replay=next(source.session);
  assert.deepEqual(replay.workflow.publication,receipt);
  assert.deepEqual(await board(),after);
  for(const row of receipt.items.filter(item=>item.kind==='task')){
    const path=(await boardItems()).find(item=>item.includes('task-'+row.id.split('-').at(-1)+'-'));
    assert.ok(path,row.id);
    const doc=await readFile(path,'utf8');
    assert.doesNotMatch(doc,/^@TODO$|^- \[ \] @TODO$/m);
    assert.match(doc,/## 🎯 What/);
  }
  return receipt;
}
try {
  await put('backlog/README.md','| ID |\n| --- |\n| DAY-002 |\n');
  await put('backlog/DAY-002-due-dates.md','# DAY-002: Add due dates\nSupport optional due dates and find overdue tasks.\n');
  await put('lib/tasks.ts','export const fixture = true;\n');
  run('git',['init','-b','main']);run('git',['add','backlog','lib']);
  run('git',['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-m','Synthetic qualification fixture']);
  const plan=join(project,'plan.json');
  await writeFile(plan,JSON.stringify({hosts:['codex'],python,workflows:['discovery','project-tracking','implementation','knowledge'],pluginRoots:[],
    steps:['settings','cli','knowledge-runtime','knowledge-settings','skills','dependencies','knowledge-server','tracker'],
    consent:{codexQuestions:true},knowledge:{knowledgeRoot:'docs/Knowledge',documentMode:'shared',docsRoot:'docs',vaultRoot:'docs'},
    answers:{language:'en',artifactsPath:'docs',tracker:{adapter:'local',values:{}}}}));
  const installed=spawnSync(process.execPath,[join(output,'install.mjs'),'--version',version,'--source',join(output,'unified-plugin-framework-'+version+'.tar.gz'),'--checksums',join(output,'SHA256SUMS'),'--project',project,'--input',plan],{cwd:project,env,encoding:'utf8',maxBuffer:16*1024*1024,timeout:180_000});
  assert.equal(installed.status,0,installed.stdout+'\n'+installed.stderr);
  const bmadOutput=JSON.parse(run(python,[join(project,'_bmad/scripts/resolve_config.py'),'--project-root',project,'--key','core.output_folder']));
  assert.equal(bmadOutput['core.output_folder'],'{project-root}/docs/BMad');
  const config=await readFile(join(project,'.codex/config.toml'),'utf8');
  assert.match(config,/agile-backlog-toolkit-orchestrator/);
  assert.match(config,/AGILE_WORKFLOW_ARTIFACTS_PATH/);
  const source=await prepareSource('Add due dates','DAY-002','# Feature request: Add due dates\n\n- FR-1: Add and clear optional due dates.\n- FR-2: Find incomplete overdue tasks.\n');
  // The installed controller uses a private staging lane even though the
  // project config names its canonical documents folder. Exercise the same
  // native worker proposal/rejection/recovery boundary before seeding results.
  const lane=JSON.parse(run(python,['-c',`
import json,os,sys,tomllib
from pathlib import Path
project=Path.cwd()
config=tomllib.load(open(".codex/config.toml","rb"))["mcp_servers"]["agile-backlog-toolkit-orchestrator"]
os.environ.update(config["env"])
root=Path(config["env"]["PYTHONPATH"])
sys.path[:0]=[str(root),str(root/"test")]
from orchestrator_core.native_refinement import NativeRefinement,snapshot
from orchestrator_core.project_config import load_project_config
from test_native_refinement import ScriptWorker
from test_refinement_driver import Fixture
canonical=json.loads((project/".agile-backlog-toolkit/config.json").read_text())["artifacts_path"]
effective=load_project_config(project).resolve_artifacts_dir(project).relative_to(project).as_posix()
assert canonical != effective and effective==".upf-tools/staging/agile",(canonical,effective)
fixture=Fixture.__new__(Fixture)
fixture.root=project
artifact_snapshot=lambda: (snapshot(project/canonical),snapshot(project/effective))
baseline=artifact_snapshot()
attempts=[]
reviews=[]
class Worker(ScriptWorker):
    def propose(self,skill,inputs,phase,feedback=None):
        assert inputs["artifacts_path"]==effective,inputs
        assert artifact_snapshot()==baseline
        attempts.append(feedback)
        if feedback:
            assert canonical in feedback["repair"] and effective in feedback["repair"],feedback
        proposal=super().propose(skill,inputs,phase,feedback)
        target=effective if feedback else canonical
        return {**proposal,"writes":[{**item,"path":item["path"].replace("AI_Codex/",target+"/"),"content":item["content"].replace("AI_Codex/",target+"/")} for item in proposal["writes"]]}
def ask(message,schema):
    assert artifact_snapshot()==baseline
    reviews.append(message)
    return {"decision":"decline"}
result=NativeRefinement(project,Worker(fixture),ask).run(sys.argv[1],source_kind="path",destination="local",language="en")
assert result["status"]=="cancelled",result
assert len(attempts)==2 and len(reviews)==1,(attempts,reviews)
assert artifact_snapshot()==baseline
print(json.dumps({"configured":canonical,"effective":effective,"proposals":len(attempts),"reviews":len(reviews),"writes":0}))
`,source.path]));
  assert.deepEqual(lane,{configured:'docs',effective:stage,proposals:2,reviews:1,writes:0});
  const feature=pathFor('feature-due-dates');
  const cases=[['due-dates','Manage task due dates',['Add and clear optional due dates.']],['overdue','Find overdue tasks',['Find incomplete overdue tasks.']]];
  const childRefs=await Promise.all(cases.map(([slug,title,criteria])=>authorStory(source,slug,title,criteria,feature)));
  await ticket(feature,'Feature',{child_refs:childRefs,source_ref:source.path,source_digest:digest(source.requirements).slice(7)},`# Add due dates

## 🎯 Objective

Help find tasks that need attention.

## 📦 Scope

### Included

- Optional due dates and overdue tasks.

### Excluded (Out of Scope)

- New accounts.

## ✅ Success Criteria

- [ ] Add and clear optional due dates.
- [ ] Find incomplete overdue tasks.

## 🔧 Areas/Modules Involved

- Task list.

## Definition of Done

- [ ] Verify the Stories.

## 📄 Original Description

Add due dates.
`);
  const first=await publish(source,11);
  assert.equal(first.items.filter(row=>row.kind==='user_story').length,2);
  assert.equal((await boardItems()).filter(path=>path.includes('/Done/')).length,2);
  const runtime=join(project,'.upf-tools/distributions',version,'packages/cli/dist/native-workflow-client.js');
  const {callNativeWorkflow}=await import(pathToFileURL(runtime).href);
  const call=async(name,args)=>{
    const result=await callNativeWorkflow(project,name,args);assert.equal(result.ok,true,JSON.stringify(result));return result.value;
  };
  async function finishPlan(session,selected,requirements){
    const {id,taskIds,planPath}=selected.workflow,original=await readFile(join(project,planPath),'utf8');
    const tech='# Technical specification\n\nUse existing task state.\n';
    await call('tracker_publish_artifact',{ref:id,kind:'tech-spec',title:'Technical specification',content:tech,revision:digest(tech)});
    const requirementIds=Array.from(requirements.matchAll(/^- (FR-\d+):/gm),match=>match[1]);
    const refined=original+'\n## File Inventory\n- modify: lib/tasks.ts\n\n## Requirement Coverage\n'+requirementIds.map(req=>'- '+req+': '+taskIds[0]).join('\n')+'\n\n## Planning Inputs\n- requirements: '+digest(requirements)+'\n- tech-spec: '+digest(tech)+'\n';
    await put(planPath,refined);
    await call('tracker_publish_artifact',{ref:id,kind:'implementation-plan',title:'Implementation plan',content:refined,revision:digest(refined)});
    const readiness=next(session,undefined,id);
    assert.equal(readiness.workflow.next,'story-readiness',JSON.stringify(readiness));
    assert.equal(readiness.workflow.nextAction.skill,'start-ticket');
    assert.equal((await call('tracker_get_work_item',{ref:id})).state,'backlog');
    return readiness;
  }
  const stories=childRefs.map(ref=>first.items.find(row=>row.ref===ref));
  const publishedPaths=await boardItems();
  for(const [index,story] of stories.entries()){
    const selected=next(source.session,undefined,story.id);
    assert.equal(selected.workflow.next,'prepare-scoped-requirements');
    assert.equal(selected.workflow.owner,'bmad-method');
    assert.deepEqual(selected.workflow.nextAction,{plugin:'bmad-method',skill:'bmad-prd'});
    assert.equal(selected.workflow.sourceRequirements.path,source.path);
    assert.equal(selected.workflow.sourceRequirements.revision,digest(source.requirements));
    assert.deepEqual(selected.workflow.planning.missing.toSorted(),['requirements','tech-spec']);
    const fetched=question('route',{operation:'fetch-state',session:source.session});
    assert.equal(fetched.state.owner,'bmad-method');
    assert.equal(fetched.state.next,'prepare-scoped-requirements');
    assert.equal(fetched.state.nativeRef,story.id);
    assert.deepEqual(fetched.resume,{operation:'next',session:source.session});
    assert.deepEqual(next(source.session).workflow.register,selected.workflow.register);
    // Simulate only BMad's generative output, from the exact source line; use the
    // actual returned native publication and verification contracts, not a second tracker.
    const scoped='# Story-scoped requirements\n\n'+source.requirements.split('\n').find(line=>line.startsWith('- FR-'+(index+1)+':'))+'\n';
    const {register}=selected.workflow;
    await call(register.tool,{...register.arguments,content:scoped,revision:digest(scoped)});
    const artifacts=await call(register.verify.tool,register.verify.arguments);
    assert.ok(artifacts.some(item=>item.kind==='requirements'&&item.revision===digest(scoped)));
    const resumed=next(source.session);
    assert.equal(resumed.workflow.next,'plan-implementation');
    assert.equal(resumed.workflow.owner,'codex-workflows-plugin');
    assert.deepEqual(resumed.workflow.planning.missing,['tech-spec']);
    await finishPlan(source.session,resumed,scoped);
    assert.deepEqual(await boardItems(),publishedPaths);
  }
  const single=await prepareSource('Show task counts',null,'# User Story: Show task counts\n\n- FR-1: Show active and completed totals.\n');
  await authorStory(single,'counts','Show task counts',['Show active and completed totals.'],null);
  const second=await publish(single,5);
  assert.equal(second.items.filter(row=>row.kind==='user_story').length,1);
  const selectedSingle=next(single.session);
  assert.equal(selectedSingle.workflow.next,'plan-implementation');
  assert.deepEqual(selectedSingle.workflow.planning.missing,['tech-spec']);
  await finishPlan(single.session,selectedSingle,single.requirements);
  assert.equal(run('git',['diff','--','lib/']),'');
  assert.equal((await boardItems()).length,16);
  console.log('Packaged native ABT → CWP handoff: two entry points, direct publication decisions, 16 items, exact complete read-back and prewrite recovery, native Task layout, quoted roles, BMad prerequisite dispatch and native Ready previews for all three Stories passed.');
} finally {
  // This is a newly created disposable qualification checkout only.
  if(process.env.UPF_KEEP_QUALIFICATION!=='1'){await rm(project,{recursive:true,force:true});await rm(testState,{recursive:true,force:true});}
  else console.log('Qualification fixture retained: '+project);
}
