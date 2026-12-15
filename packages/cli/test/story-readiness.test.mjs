import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import test from 'node:test';
import { cli } from './discovery-test-project.mjs';
import { applyScopedStoryStart, recheckStoryReadyForStart } from '../dist/story-readiness.js';
import { activationDestination, activationRow, activationRowRevision, writeActivationCheckpoint } from '../dist/activation-approval.js';
import { nodeProjectIO, operate } from '@agent-plugins/project';

const revision=(content)=>'sha256:'+createHash('sha256').update(content).digest('hex');
const fixture=(t)=>{
  const root=mkdtempSync(join(tmpdir(),'upf-ready-'));
  t.after(()=>rmSync(root,{force:true,recursive:true}));
  const artifacts=Object.entries({'requirements':'SCOPE-1: Show totals.\nSCOPE-2: Keep filtering.','implementation-plan':'Run focused tests.','tech-spec':'Use current list data.'})
    .map(([kind,content])=>({kind,content,title:kind,revision:revision(content)}));
  const story={id:'existing-story',kind:'user_story',state:'backlog',parent:'',title:'Show totals',description:'Verified design',url:'',artifacts};
  const task={id:'known-task',kind:'task',state:'backlog',parent:story.id,title:'Cover counts',description:'Test',url:'',artifacts:[]};
  const dir=join(root,'.unified-plugin-framework');
  mkdirSync(dir);
  const store=join(dir,'items.json');
  writeFileSync(store,JSON.stringify([story,task]));
  writeFileSync(join(root,'.unified-plugin-framework.json'),JSON.stringify({schemaVersion:1,language:'en',artifactsPath:'docs',tracker:{adapter:'local',values:{}}}));
  const original={id:story.id,key:'0005',artifacts:Object.fromEntries(artifacts.map(({kind,revision})=>[kind,revision])),
    files:[{path:'lib/counts.ts',action:'create'}],coverage:[{requirement:'SCOPE-1',task:task.id},{requirement:'SCOPE-2',task:task.id}]};
  const run=(raw,approval)=>{
    const file=join(root,'ready.json');
    writeFileSync(file,JSON.stringify(raw));
    const call=spawnSync(process.execPath,[cli,'project','story-readiness','--input',file,
      ...(approval===undefined?[]:['--approve-digest',approval])],{cwd:root,encoding:'utf8'});
    const output=JSON.parse(call.stdout);
    assert.equal(call.status,output.ok?0:1);
    return output;
  };
  return {run,original,store};
};

test('Ready confirms the same approved Story, retains evidence and replays without creating work',(t)=>{
  const {run,original,store}=fixture(t);
  const before=readFileSync(store,'utf8');
  const preview=run(original).value;
  assert.equal(preview.kind,'story-ready-preview');
  assert.equal(preview.state,'backlog');
  assert.equal(run(original,'wrong-digest').ok,false);
  assert.equal(readFileSync(store,'utf8'),before);
  const ready=run(original,preview.approvalDigest);
  assert.equal(ready.value.kind,'story-ready-confirmed');
  assert.equal(ready.value.id,original.id);
  const bytes=readFileSync(store,'utf8');
  const items=JSON.parse(bytes);
  assert.equal(items.length,2);
  assert.equal(items[0].state,'ready');
  assert.equal(items[0].artifacts.at(-1).kind,'upf-ready-checkpoint');
  assert.deepEqual(run(original,preview.approvalDigest),ready);
  assert.equal(readFileSync(store,'utf8'),bytes);
});

test('Readiness blocks missing specs, foreign Tasks, uncovered requirements, and escaping inventory',(t)=>{
  const {run,original,store}=fixture(t);
  const before=readFileSync(store,'utf8');
  assert.equal(run({...original,artifacts:{...original.artifacts,'tech-spec':revision('wrong')}}).ok,false);
  assert.equal(run({...original,coverage:[{requirement:'SCOPE-1',task:'foreign'}]}).ok,false);
  assert.equal(run({...original,coverage:original.coverage.slice(0,1)}).ok,false);
  assert.equal(run({...original,files:[{path:'../foreign',action:'modify'}]}).ok,false);
  assert.equal(readFileSync(store,'utf8'),before);
});

test('the tracker binding is read-only and internal Start verifies the current Ready generation',async(t)=>{
  const {run,original,store}=fixture(t);
  const root=join(store,'../..');
  const branch='user-story/0005-readiness';
  execFileSync('git',['init','-q','-b',branch],{cwd:root});
  const {Client}=await import('@modelcontextprotocol/sdk/client/index.js');
  const {StdioClientTransport}=await import('@modelcontextprotocol/sdk/client/stdio.js');
  const preview=run(original).value;
  assert.equal(run(original,preview.approvalDigest).value.kind,'story-ready-confirmed');
  const ready=readFileSync(store,'utf8');
  const legacy=spawnSync(process.execPath,[cli,'project','serve-local-tracker-reads','--project',root,
    '--approved-start',original.id,'--ready-digest',preview.approvalDigest,'--expected-branch',branch],{encoding:'utf8'});
  assert.equal(legacy.status,1);
  assert.equal(JSON.parse(legacy.stdout).error.code,'usage');
  const correct=new Client({name:'upf-ready-start-test',version:'1.0.0'});
  await correct.connect(new StdioClientTransport({command:process.execPath,args:[cli,'project','serve-local-tracker-reads','--project',root],stderr:'pipe'}));
  t.after(()=>correct.close());
  assert.equal((await correct.listTools()).tools.some(({name})=>name==='transition_work_item'),false);
  const transition=(ref=original.id)=>correct.callTool({name:'transition_work_item',arguments:{ref,state:'in_progress'}});
  const settings={schemaVersion:1,language:'en',artifactsPath:'docs',tracker:{adapter:'local',values:{}}};
  const complete=(digest,expected=branch)=>applyScopedStoryStart(nodeProjectIO(root),settings,root,original.id,digest,expected);
  assert.equal((await transition()).isError,true);
  assert.equal((await complete('sha256:'+'a'.repeat(64))).ok,false);
  const alias=await correct.callTool({name:'get_work_item',arguments:{ref:'0005'}});
  assert.equal(alias.isError,false);
  assert.equal(JSON.parse(alias.content[0].text).id,original.id);
  assert.equal(JSON.parse(alias.content[0].text).key,'0005');
  const child=await correct.callTool({name:'get_work_item',arguments:{ref:'known-task'}});
  const nativeChild=JSON.parse(child.content[0].text);
  assert.equal(nativeChild.parentId,original.id);
  assert.equal(Object.hasOwn(nativeChild,'parent'),false);
  assert.equal((await transition('known-task')).isError,true);
  const changed=JSON.parse(ready);
  changed[0].artifacts.find(({kind})=>kind==='tech-spec').content='Changed after approval.';
  writeFileSync(store,JSON.stringify(changed));
  assert.equal((await complete(preview.approvalDigest)).ok,false);
  assert.equal(readFileSync(store,'utf8'),JSON.stringify(changed));
  writeFileSync(store,ready);
  const newerContent='A revised, separately approved design explanation.';
  const newerSpec={kind:'tech-spec',title:'Revised technical spec',content:newerContent,revision:revision(newerContent)};
  const next=JSON.parse(ready);
  next[0].artifacts.push(newerSpec);
  writeFileSync(store,JSON.stringify(next));
  const nextInputs={...original,artifacts:{...original.artifacts,'tech-spec':newerSpec.revision}};
  const nextPreview=run(nextInputs).value;
  assert.equal(run(nextInputs,nextPreview.approvalDigest).value.kind,'story-ready-confirmed');
  const superseded=readFileSync(store,'utf8');
  assert.equal(JSON.parse(superseded)[0].artifacts.filter((a)=>a.kind==='upf-ready-checkpoint').length,2);
  assert.equal((await complete(preview.approvalDigest)).ok,false);
  assert.equal(readFileSync(store,'utf8'),superseded);
  assert.equal((await complete(nextPreview.approvalDigest,'user-story/9999-other')).ok,false);
  assert.equal(readFileSync(store,'utf8'),superseded);
  const activated=JSON.parse(superseded);
  activated[0].state='in_progress';
  activated[0].artifacts.push(
    {kind:'upf-start-checkpoint',title:'Prior Start',revision:preview.approvalDigest,content:'{}'},
    {kind:'upf-activation-checkpoint',title:'CWP tracker activation',revision:'sha256:'+'a'.repeat(64),
      content:JSON.stringify({id:original.id,originId:original.id})},
  );
  writeFileSync(store,JSON.stringify(activated));
  assert.equal((await recheckStoryReadyForStart(root,original.id,nextPreview.approvalDigest)).ok,true);
  const started=await complete(nextPreview.approvalDigest);
  assert.equal(started.ok,true);
  assert.equal(started.value.id,original.id);
  assert.equal(started.value.state,'in_progress');
  const after=readFileSync(store,'utf8');
  // A fresh CLI receives no start response, only the previously approved identity and branch.
  const recover=(approved=nextPreview.approvalDigest, scopedBranch=branch)=>{
    const input=join(root,'recover-start.json');
    writeFileSync(input,JSON.stringify({id:original.id,readyDigest:approved,branch:scopedBranch}));
    return JSON.parse(spawnSync(process.execPath,[cli,'project','recover-story-start','--input',input],{cwd:root,encoding:'utf8'}).stdout);
  };
  assert.equal(recover().value.kind,'story-start-recovered');
  assert.equal(recover(preview.approvalDigest).ok,false);
  assert.equal(recover(nextPreview.approvalDigest,'user-story/9999-other').ok,false);
  assert.equal((await complete(nextPreview.approvalDigest)).ok,false);
  assert.equal(readFileSync(store,'utf8'),after);
  const withoutProof=JSON.parse(after);
  withoutProof[0].artifacts=withoutProof[0].artifacts.filter((item)=>item.kind!=='upf-start-checkpoint');
  writeFileSync(store,JSON.stringify(withoutProof));
  assert.equal(recover().ok,false);
});

test('an Active Story with activity evidence still needs its own approval and stays Active while preparing it',(t)=>{
  const {run,original,store}=fixture(t);
  const items=JSON.parse(readFileSync(store,'utf8'));
  items[0].state='in_progress';
  writeFileSync(store,JSON.stringify(items));
  assert.equal(run(original).ok,false);
  items[0].artifacts.push({
    kind:'upf-activation-checkpoint',title:'CWP tracker activation',revision:'sha256:'+'a'.repeat(64),
    content:JSON.stringify({id:original.id,originId:'known-task'}),
  });
  writeFileSync(store,JSON.stringify(items));
  const preview=run(original).value;
  assert.equal(preview.kind,'story-ready-preview');
  assert.equal(preview.state,'in_progress');
  assert.equal(run(original,preview.approvalDigest).value.kind,'story-ready-confirmed');
  const [story]=JSON.parse(readFileSync(store,'utf8'));
  assert.equal(story.state,'in_progress');
  assert.equal(story.artifacts.some(({kind})=>kind==='upf-start-checkpoint'),false);
});

test('activation rejects changes between CWP revalidation and the bridge write',async()=>{
  const project='/fixture';
  const settings={tracker:{adapter:'azure_devops',values:{organization:'example',project:'Example'}}};
  const item={id:'12',kind:'task',state:'backlog',parent:'',title:'Revisão 🧪',description:'Task',url:'',providerRevision:3};
  const row=activationRow(item);
  const expected=execFileSync('python3',['-c',
    'import json, hashlib, sys; print(hashlib.sha256(json.dumps(json.load(sys.stdin.buffer), sort_keys=True, separators=(",", ":")).encode()).hexdigest())'],
    {input:JSON.stringify(row),encoding:'utf8',env:{...process.env,PYTHONIOENCODING:'ascii'}}).trim();
  assert.equal(activationRowRevision(row),expected);
  const grant={destination:activationDestination(project,settings),intent:{kind:'status',ref:item.id,reconcile:false},
    plan:{planId:'a'.repeat(64),originId:item.id,items:[{...row,parentId:null,revision:expected}]}};
  const edited={...item,providerRevision:4};
  const denied=await writeActivationCheckpoint({},settings,project,grant,edited,activationRow(edited));
  assert.equal(denied.error.code,'activation-conflict');
});

test('generic requests and bootstrap resume require the CWP activation entry point after installation',async(t)=>{
  const {store,original}=fixture(t);
  const root=join(store,'../..');
  const input=join(root,'transition.json');
  const activation={operation:'transition_work_item',ref:original.id,state:'in_progress'};
  writeFileSync(input,JSON.stringify(activation));
  const request=()=>JSON.parse(spawnSync(process.execPath,[cli,'project','request','--input',input],{cwd:root,encoding:'utf8'}).stdout);
  const before=readFileSync(store,'utf8');
  assert.equal(request().value.value.state,'in_progress');
  writeFileSync(store,before);
  const resume=operate(nodeProjectIO(root),activation);
  mkdirSync(join(root,'.upf-tools','native-codex-workflows'),{recursive:true});
  assert.equal(request().error.code,'unsupported-operation');
  assert.equal((await resume()).error.code,'unsupported-operation');
  assert.equal(readFileSync(store,'utf8'),before);
});
