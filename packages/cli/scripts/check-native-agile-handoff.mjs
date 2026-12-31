// Release gate: shipped installer + actual native ABT inspector + actual CWP
// gateway. Only the generative worker documents and user choices are synthetic.
// No model credentials, product implementation, remote tracker, or Desktop UI.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdir,mkdtemp,readFile,readdir,writeFile,rm} from 'node:fs/promises';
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
  const preview=next(source.session);
  assert.equal(preview.workflow.next,'native-publication-approval',JSON.stringify(preview));
  assert.equal(preview.workflow.preview.items.length,count);
  assert.deepEqual(await board(),before);
  const ask=event=>next(source.session,{...event,capabilities:{native:null,canvas:null,reply:true}});
  const initial=ask(preview.workflow.approvalEvent);
  assert.equal(initial.kind,'waiting');
  const declined=next(source.session,{kind:'answer',revision:initial.state.revision,response:{channel:'text',instance:initial.state.pending.instance,value:'2'}});
  assert.equal(declined.workflow.next,'publication-declined',JSON.stringify(declined));
  assert.equal(next(source.session).workflow.next,'publication-declined');
  assert.deepEqual(await board(),before);
  // Explicit synthetic retry after the earlier decline; no silent re-request.
  const waiting=ask(declined.workflow.resumeApprovalEvent);
  assert.equal(waiting.kind,'waiting');
  const applied=next(source.session,{kind:'answer',revision:waiting.state.revision,response:{channel:'text',instance:waiting.state.pending.instance,value:'1'}});
  assert.equal(applied.kind,'ready',JSON.stringify(applied));
  const receipt=applied.workflow.publication;
  assert.equal(receipt.items.length,count);
  assert.equal(new Set(receipt.items.map(item=>item.id)).size,count);
  const after=await board();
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
  await writeFile(plan,JSON.stringify({hosts:['codex'],python,workflows:['discovery','project-tracking','implementation'],pluginRoots:[],
    steps:['settings','cli','skills','dependencies','knowledge-server','tracker'],
    consent:{codexQuestions:true},knowledge:{knowledgeRoot:'docs/Knowledge',documentMode:'shared',docsRoot:'docs',vaultRoot:'docs'},
    answers:{language:'en',artifactsPath:'docs',tracker:{adapter:'local',values:{}}}}));
  const installed=spawnSync(process.execPath,[join(output,'install.mjs'),'--version',version,'--source',join(output,'unified-plugin-framework-'+version+'.tar.gz'),'--checksums',join(output,'SHA256SUMS'),'--project',project,'--input',plan],{cwd:project,env,encoding:'utf8',maxBuffer:16*1024*1024,timeout:180_000});
  assert.equal(installed.status,0,installed.stdout+'\n'+installed.stderr);
  const config=await readFile(join(project,'.codex/config.toml'),'utf8');
  assert.match(config,/agile-backlog-toolkit-orchestrator/);
  assert.match(config,/AGILE_WORKFLOW_ARTIFACTS_PATH/);
  const source=await prepareSource('Add due dates','DAY-002','# Feature request: Add due dates\n\n- FR-1: Add and clear optional due dates.\n- FR-2: Find incomplete overdue tasks.\n');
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
  const story=first.items.find(row=>row.kind==='user_story'),selected=next(source.session,undefined,story.id);
  assert.equal(selected.workflow.next,'plan-implementation');
  assert.deepEqual(selected.workflow.planning.missing.toSorted(),['requirements','tech-spec']);
  const single=await prepareSource('Show task counts',null,'# User Story: Show task counts\n\n- FR-1: Show active and completed totals.\n');
  await authorStory(single,'counts','Show task counts',['Show active and completed totals.'],null);
  const second=await publish(single,5);
  assert.equal(second.items.filter(row=>row.kind==='user_story').length,1);
  const selectedSingle=next(single.session);
  assert.equal(selectedSingle.workflow.next,'plan-implementation');
  assert.deepEqual(selectedSingle.workflow.planning.missing,['tech-spec']);
  // Use the shipped native owner to register exact technical and refined plan inputs.
  const runtime=join(project,'.upf-tools/distributions',version,'packages/cli/dist/native-workflow-client.js');
  const {callNativeWorkflow}=await import(pathToFileURL(runtime).href);
  const call=async(name,args)=>{
    const result=await callNativeWorkflow(project,name,args);assert.equal(result.ok,true,JSON.stringify(result));return result.value;
  };
  const {id,taskIds,planPath}=selectedSingle.workflow,original=await readFile(join(project,planPath),'utf8');
  const tech='# Technical specification\n\nUse existing task state.\n';
  await call('tracker_publish_artifact',{ref:id,kind:'tech-spec',title:'Technical specification',content:tech,revision:digest(tech)});
  const refined=original+'\n## File Inventory\n- modify: lib/tasks.ts\n\n## Requirement Coverage\n- FR-1: '+taskIds[0]+'\n\n## Planning Inputs\n- requirements: '+digest(single.requirements)+'\n- tech-spec: '+digest(tech)+'\n';
  await put(planPath,refined);
  await call('tracker_publish_artifact',{ref:id,kind:'implementation-plan',title:'Implementation plan',content:refined,revision:digest(refined)});
  const readiness=next(single.session);
  assert.equal(readiness.workflow.next,'story-readiness',JSON.stringify(readiness));
  assert.equal(readiness.workflow.nextAction.skill,'start-ticket');
  assert.equal((await call('tracker_get_work_item',{ref:id})).state,'backlog');
  assert.equal(run('git',['diff','--','lib/']),'');
  assert.equal((await boardItems()).length,16);
  console.log('Packaged native ABT → CWP handoff: two entry points, 16 items, exact replay, native Task layout, quoted roles and Ready preview passed.');
} finally {
  // This is a newly created disposable qualification checkout only.
  if(process.env.UPF_KEEP_QUALIFICATION!=='1'){await rm(project,{recursive:true,force:true});await rm(testState,{recursive:true,force:true});}
  else console.log('Qualification fixture retained: '+project);
}
