import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import test from 'node:test';
import { draftPublication, verifyNativePublication } from '../dist/draft-publication.js';
import { checkpointDraftDelivery } from '../dist/discovery-continuity.js';
import { cli, discoveryTestProject } from './discovery-test-project.mjs';

const makeFixture = (t, tracker = {adapter:'local',values:{}}) => {
  const {root}=discoveryTestProject(t,'upf-draft-publication-');
  const save=(file,value)=>writeFileSync(join(root,file),JSON.stringify(value));
  save('.unified-plugin-framework.json',{schemaVersion:1,language:'en',artifactsPath:'docs',tracker});
  const question=(op,input)=>JSON.parse(execFileSync(process.execPath,[cli,'question',op,JSON.stringify(input)],{cwd:root,encoding:'utf8'}));
  const opened=question('entry',{title:'Clarify the daily task totals',mode:'discover-quick'});
  const { session }=opened.state;
  const none=opened.entry.decision.numbered.find(row=>row.kind==='none').number;
  question('entry',{session,response:{channel:'text',instance:opened.entry.decision.instance,value:String(none)}});
  const step=(event)=>question('route',{operation:'next',session,event});
  step({kind:'facts',facts:{clear:true,discuss:false}});
  step({kind:'skill-result',step:'brainstorming',status:'completed',evidence:'Synthetic approved fixture scope'});
  mkdirSync(join(root,'docs'));
  writeFileSync(join(root,'docs/design.md'),'# Task totals\n');
  const design=question('design',{path:'docs/design.md'});
  step({kind:'advance',...design});
  const waiting=step({kind:'ask',capabilities:{native:null,canvas:null,reply:true}});
  const approved=step({kind:'answer',revision:design.revision,response:{channel:'text',instance:waiting.state.pending.instance,value:'I approve this design'}});
  assert.ok(approved.handoff);
  const resumed = step({kind:'resume'});
  assert.equal(resumed.kind, 'ready');
  assert.equal(resumed.state.occurrence, approved.state.occurrence);
  assert.deepEqual(resumed.handoff, approved.handoff);
  assert.deepEqual(resumed.handoff.nextAction, {plugin:'agile-backlog-toolkit',skill:'generate-work-item'});
  const native=join(root,'.upf-tools/plugins/agile-backlog-toolkit/source/bin');
  mkdirSync(native,{recursive:true});
  // Only the command boundary is stubbed here; real toolkit behavior is qualified in the designated fixture.
  writeFileSync(join(native,'agile-backlog-toolkit'),'#!/bin/sh\n[ "$1" = validate ] && [ "$2" = --file ] && test -f "$3" && ! grep -q FAIL_NATIVE "$3"\n',{mode:0o700});
  const epic={ref:'draft:epic',kind:'epic',title:'Improve daily task activity visibility',parent:null};
  const feature={ref:'draft:feature',kind:'feature',title:'Show active and completed task totals',parent:epic.ref};
  const draft=(kind,title)=>`---\ntype: ticket\nwork_item_type: ${kind}\n---\n\n# ${title}\n\nApproved fixture scope. 🎯 ação <example> literal &#127919;.\n`;
  const bodies={epic:draft('Epic',epic.title),feature:draft('Feature',feature.title)};
  for (const [name,body] of Object.entries(bodies)){
    writeFileSync(join(root,`docs/${name}.md`),body);
    writeFileSync(join(root,`docs/${name}-spec.md`),`# Spec\n\nApproved revision: ${design.revision}\n`);
  }
  const proposal={...approved.handoff.approval,revision:design.revision,items:[feature,epic],files:{
    [epic.ref]:{draft:'docs/epic.md',spec:'docs/epic-spec.md'},
    [feature.ref]:{draft:'docs/feature.md',spec:'docs/feature-spec.md'},
  }};
  save('proposal.json',proposal);
  const publish=(approvedDigest)=>JSON.parse(spawnSync(process.execPath,[cli,'project','draft-publication','--input','proposal.json',
    ...(approvedDigest===undefined?[]:['--approve-digest',approvedDigest])],{cwd:root,encoding:'utf8'}).stdout);
  return {root,proposal,bodies,publish,question,store:join(root,'.unified-plugin-framework/items.json')};
};

test('local publication pins approved inputs, resolves real parents, verifies specs and is replay-safe',{skip:process.platform==='win32'},(t)=>{
  const {root,bodies,publish,question,proposal,store}=makeFixture(t);
  const preview=publish().value;
  assert.equal(preview.kind,'publication-preview');
  assert.equal(existsSync(store),false);
  assert.equal(publish('wrong').ok,false);
  const draft=join(root,'docs/feature.md');
  writeFileSync(draft,bodies.feature+'Changed after preview.\n');
  assert.equal(publish(preview.approvalDigest).ok,false);
  assert.equal(existsSync(store),false);
  writeFileSync(draft,bodies.feature);
  const result=publish(preview.approvalDigest);
  assert.equal(result.value.kind,'publication-read-back');
  const [epic,feature]=result.value.items;
  assert.equal(feature.parent,epic.id);
  const first=readFileSync(store,'utf8');
  const items=JSON.parse(first);
  assert.equal(items.length,2);
  assert.ok(items.every((item)=>item.artifacts.length===1&&item.state==='backlog'));
  assert.deepEqual(publish(preview.approvalDigest),result);
  assert.equal(readFileSync(store,'utf8'),first);
  const scope=question('next',{session:proposal.session});
  assert.equal(scope.workflow.next,'track-decompose');
  assert.deepEqual(scope.workflow.options,[{id:epic.id,kind:'epic'},{id:feature.id,kind:'feature'}]);
  assert.equal(scope.handoff,undefined);
});

test('native validation cannot be skipped to get an approval preview',{skip:process.platform==='win32'},(t)=>{
  const {root,bodies,publish,store}=makeFixture(t);
  writeFileSync(join(root,'docs/feature.md'),bodies.feature+'FAIL_NATIVE\n');
  assert.match(publish().error.message,/Native draft validation failed/);
  assert.equal(existsSync(store),false);
});

test('approved publication stops if the proposal file changes while validating',
  {skip:process.platform==='win32'},(t)=>{
    const {root,publish,store}=makeFixture(t);
    const preview=publish().value;
    assert.equal(preview.kind,'publication-preview');
    const launcher=join(root,'.upf-tools/plugins/agile-backlog-toolkit/source/bin/agile-backlog-toolkit');
    writeFileSync(launcher,`#!/bin/sh
printf '%s' '{"changed":true}' > proposal.json
exit 0
`);
    const stopped=publish(preview.approvalDigest);
    assert.equal(stopped.ok,false);
    assert.match(stopped.error.message,/recovery reference could not be saved/);
    assert.equal(existsSync(store),false);
  });

test('publication rechecks the approved input before the spec write',
  {skip:process.platform==='win32'},async(t)=>{
    const {root,proposal,publish,store}=makeFixture(t);
    const preview=publish().value;
    let checks=0;
    const result=await draftPublication(root,proposal,preview.approvalDigest,async()=>true,async()=>++checks===1);
    assert.equal(result.ok,false);
    assert.match(result.error.message,/changed before spec attachment/);
    const [item,...unused]=JSON.parse(readFileSync(store,'utf8'));
    assert.equal(unused.length,0);
    assert.equal(item.kind,'epic');
    assert.deepEqual(item.artifacts,[]);
  });

test('a fresh chat recovers the exact approved design, then the validated draft preview without tracker writes',
  {skip:process.platform==='win32'}, (t)=>{
    const {root,proposal,bodies,publish,store}=makeFixture(t);
    writeFileSync(join(root,'.unified-plugin-framework.json'),JSON.stringify({
      schemaVersion:1,language:'en',artifactsPath:'docs',tracker:{adapter:'local',values:{}},continuity:{journalRoot:'sessions'},
    }));
    const scripts=join(root,'.upf-tools/plugins/agent-continuity/source/skills/session-continue/scripts');
    mkdirSync(scripts,{recursive:true});
    // Exercise the real CLI contract; the packaged fixture runs the actual pinned journal.
    writeFileSync(join(scripts,'session.py'),`import json,sys
from pathlib import Path
request=json.load(sys.stdin)
receipt=Path('test-journal.json')
session=json.loads(receipt.read_text()) if receipt.exists() else {'progress':{'orientation':['keep'],'decisions':[],'evidence':[],'unfinished':[]},'events':[]}
if request['operation']=='checkpoint':
    assert request['expectedRevision']=='a'*64
    session['progress']=request['event']['progress']
    session['events'].append(request['event'])
    receipt.write_text(json.dumps(session))
print(json.dumps({'ok':True,'revision':'a'*64,'session':session}))
`);
    const next=(input)=>JSON.parse(execFileSync(process.execPath,[cli,'question','next',JSON.stringify(input)],{cwd:root,encoding:'utf8'}));
    const drafting=next({session:proposal.session,chat:'first',event:{kind:'resume'}});
    assert.equal(drafting.handoff.nextAction.skill,'generate-work-item');
    assert.equal(drafting.continuity.status,'saved');
    assert.equal(next({chat:'fresh'}).handoff.revision,proposal.revision);
    const storyTitle='Show current task totals in the header';
    const secondTitle='Explain how task totals update';
    const stories=[{ref:'draft:story',kind:'story',title:storyTitle,parent:null},
      {ref:'draft:second-story',kind:'story',title:secondTitle,parent:null}];
    const proposalFiles={...proposal.files};
    for (const [i,story] of stories.entries()) {
      const draft=`docs/story-${i}.md`,spec=`docs/story-${i}-spec.md`;
      writeFileSync(join(root,draft),`---\nwork_item_type: User Story\n---\n\n# ${story.title}\n`);
      writeFileSync(join(root,spec),`Spec for ${proposal.revision}`);
      proposalFiles[story.ref]={draft,spec};
    }
    const batch={...proposal,items:[...proposal.items,...stories],files:proposalFiles};
    writeFileSync(join(root,'proposal.json'),JSON.stringify({...batch,chat:'fresh'}));
    const preview=publish().value;
    assert.equal(preview.continuity,'saved');
    const resumed=next({chat:'third',event:{kind:'resume'}});
    assert.equal(resumed.workflow.next,'publication-approval');
    assert.equal(resumed.workflow.preview.approvalDigest,preview.approvalDigest);
    assert.equal(resumed.handoff,undefined);
    const saved=JSON.parse(readFileSync(join(root,'test-journal.json'),'utf8'));
    assert.equal(saved.events.length,2);
    assert.equal(saved.progress.orientation[0],'keep');
    writeFileSync(join(root,'docs/feature.md'),bodies.feature+'Changed after preview.');
    const stale=next({chat:'third'});
    assert.equal(stale.kind,'recovery');
    assert.equal(stale.handoff,undefined);
    assert.equal(existsSync(store),false);
    writeFileSync(join(root,'docs/feature.md'),bodies.feature);
    const publication=publish(preview.approvalDigest).value;
    const ids=publication.items.filter((item)=>item.kind==='user_story').map((item)=>item.id);
    assert.equal(ids.length,2);
    // Simulate a process stop after local tracker read-back but before the final Discovery receipt.
    const sessions=join(root,'.upf-tools/discovery-sessions');
    const recordPath=join(sessions,readdirSync(sessions)[0]);
    const versions=readdirSync(recordPath).filter((file)=>/^\d{12}\.json$/.test(file)).sort();
    const latest=versions.at(-1);
    const pending=JSON.parse(readFileSync(join(recordPath,versions.at(-2)),'utf8'));
    assert.equal(pending.publication.pending,true);
    renameSync(join(recordPath,latest),join(root,'published-receipt-before-stop.json'));
    const trackerBeforeRecovery=readFileSync(store,'utf8');
    const inconsistent=JSON.parse(trackerBeforeRecovery);
    inconsistent[0].creation.digest='0'.repeat(64);
    writeFileSync(store,JSON.stringify(inconsistent));
    const beforeMismatch=readFileSync(store,'utf8');
    const failedRecovery=next({session:proposal.session});
    assert.equal(failedRecovery.kind,'recovery');
    assert.equal(readFileSync(store,'utf8'),beforeMismatch);
    writeFileSync(store,trackerBeforeRecovery);
    // Recovery uses the frozen proof even when the editable proposal was moved after the first write.
    renameSync(join(root,'proposal.json'),join(root,'moved-proposal.json'));
    // A new chat can inherit an older native journal snapshot even though the same design has advanced.
    const oldEntry={...saved,progress:{...saved.progress,orientation:['keep', 'UPF Discovery checkpoint: '+JSON.stringify({session:proposal.session,entryStep:'extras'})]}};
    writeFileSync(join(root,'test-journal.json'),JSON.stringify(oldEntry));
    const choices=next({chat:'fourth'});
    assert.equal(choices.workflow.next,'select-published-story');
    assert.deepEqual(choices.workflow.options,ids);
    assert.equal(readFileSync(store,'utf8'),trackerBeforeRecovery);
    renameSync(join(root,'moved-proposal.json'),join(root,'proposal.json'));
    assert.equal(next({chat:'fourth',story:'different-id'}).kind,'recovery');
    const selected=next({chat:'fourth',story:ids[0]});
    // Tracking-only setup can read the existing Backlog Story without a workflow runtime.
    assert.equal(selected.kind,'ready');
    assert.deepEqual(selected.workflow,{step:'published',next:'story-readiness',id:ids[0]});
    const sameSelection=next({chat:'fifth'});
    assert.equal(sameSelection.kind,'ready');
    assert.deepEqual(sameSelection.workflow,selected.workflow);
    assert.equal(readFileSync(store,'utf8'),trackerBeforeRecovery);

    writeFileSync(store,'{}');
    const unavailable=next({session:proposal.session});
    assert.equal(unavailable.kind,'recovery');
    assert.equal(unavailable.reason,'invalid-local-store');
    assert.match(unavailable.instruction,/The local work items could not be read\./);
    assert.match(unavailable.instruction,/Restore the local store from a readable copy/);
    assert.match(unavailable.instruction,/do not publish or start again/);
    assert.equal(unavailable.workflow,undefined);
    assert.equal(readFileSync(store,'utf8'),'{}');
    writeFileSync(store,trackerBeforeRecovery);

    const configPath=join(root,'.unified-plugin-framework.json');
    const configuration=readFileSync(configPath,'utf8');
    writeFileSync(configPath,JSON.stringify({...JSON.parse(configuration),artifactsPath:null}));
    const setup=next({session:proposal.session});
    assert.equal(setup.kind,'recovery');
    assert.equal(setup.reason,'setup-needed');
    assert.match(setup.instruction,/Run project-bootstrap/);
    assert.match(setup.instruction,/Keep the original publication tracker and scope/);
    assert.equal(setup.workflow,undefined);
    assert.equal(readFileSync(store,'utf8'),trackerBeforeRecovery);
    writeFileSync(configPath,configuration);

    const wrongKind=JSON.stringify(JSON.parse(trackerBeforeRecovery).map((item)=>item.id===ids[0]?{...item,kind:'feature'}:item));
    writeFileSync(store,wrongKind);
    const identityMismatch=next({session:proposal.session});
    assert.equal(identityMismatch.kind,'recovery');
    assert.match(identityMismatch.instruction,/could not be verified by its existing ID/);
    assert.equal(identityMismatch.workflow,undefined);
    assert.equal(readFileSync(store,'utf8'),wrongKind);

    const advanced=JSON.parse(trackerBeforeRecovery).map((item)=>item.id===ids[0]?{...item,state:'in_progress'}:item);
    writeFileSync(store,JSON.stringify(advanced));
    const withoutOwner=next({chat:'sixth'});
    assert.equal(withoutOwner.kind,'recovery');
    assert.notEqual(withoutOwner.workflow?.step,'published');
    writeFileSync(store,trackerBeforeRecovery);
    const bytes=readFileSync(store,'utf8');
    writeFileSync(join(root,'docs/feature.md'),bodies.feature+'Changed after publication.');
    assert.equal(publish().ok,false);
    assert.equal(readFileSync(store,'utf8'),bytes);
  });

test('Azure preview and approved handoff use the configured native connector once, then read back receipts', {skip:process.platform==='win32'}, async(t) => {
  const tracker={adapter:'azure_devops',values:{organization:'example-org',project:'Example'}};
  const {root,bodies,publish,proposal,store,question}=makeFixture(t,tracker);
  const preview=publish().value;
  assert.equal(preview.kind,'publication-preview');
  assert.equal(preview.destination.adapter,'azure_devops');
  assert.equal(preview.destination.project,'Example');
  assert.equal(publish('wrong').ok,false);
  const approved=publish(preview.approvalDigest);
  assert.equal(approved.value.kind,'publication-native-handoff');
  assert.deepEqual(approved.value.items.map(x=>x.ref),['draft:epic','draft:feature']);
  assert.equal(publish(preview.approvalDigest).ok,false,'an approval must not emit a second create handoff');
  assert.equal(question('next',{session:proposal.session}).workflow.next,'publication-receipt');
  assert.equal(existsSync(store),false);
  const catalog={
    '100':{kind:'epic',title:'Improve daily task activity visibility',parent:'',description:bodies.epic.replace('🎯','&#127919;').replace('ç','&#231;').replace('<example>','&lt;example&gt;')},
    '101':{kind:'feature',title:'Show active and completed task totals',parent:'100',description:bodies.feature},
  };
  const settings=JSON.parse(readFileSync(join(root,'.unified-plugin-framework.json'),'utf8'));
  const calls=[];
  let includeProviderProof=true;
  const effect=(scope,request)=>async()=>{
    assert.deepEqual(scope,tracker);
    calls.push(request.operation);
    const {ref}=request;
    if(request.operation==='get_work_item') return {ok:true,value:{...catalog[ref],id:ref,state:'backlog',url:''}};
    assert.equal(request.operation,'list_artifacts');
    const content=readFileSync(join(root,ref==='100'?'docs/epic-spec.md':'docs/feature-spec.md'),'utf8');
    const revision='sha256:'+createHash('sha256').update(content).digest('hex');
    const linked=approved.value.items.find(x=>x.ref===(ref==='100'?'draft:epic':'draft:feature'));
    const correlation=JSON.stringify({publicationRef:linked.publicationRef,id:ref});
    return {ok:true,value:{items:[{kind:'draft-spec',title:'draft-spec.md',content,revision},
      ...(includeProviderProof?[{kind:'upf-publication',title:'upf-publication.json',content:correlation,revision:'sha256:'+createHash('sha256').update(correlation).digest('hex')}]:[])],hasMore:false}};
  };
  const io={readSettings:async()=>({ok:true,value:settings}),remote:effect};
  const receipt={approvalDigest:preview.approvalDigest,items:{'draft:epic':'100','draft:feature':'101'}};
  assert.equal((await verifyNativePublication(root,proposal,{...receipt,items:{'draft:epic':'100','draft:feature':'100'}},io)).ok,false);
  assert.deepEqual(calls,[]);
  const changed={...tracker,values:{...tracker.values,organization:'foreign-org'}};
  const changedScope={...io,readSettings:async()=>({ok:true,value:{...settings,tracker:changed}})};
  assert.equal((await verifyNativePublication(root,proposal,receipt,changedScope)).ok,false);
  assert.deepEqual(calls,[]);
  includeProviderProof=false;
  assert.equal((await verifyNativePublication(root,proposal,receipt,io)).ok,false);
  includeProviderProof=true;
  calls.length=0;
  const checked=await verifyNativePublication(root,proposal,receipt,io);
  assert.equal(checked.ok,true,JSON.stringify(checked));
  assert.equal(checked.value.kind,'publication-read-back');
  assert.deepEqual(checked.value.items.map(x=>[x.id,x.parent]),[['100',''],['101','100']]);
  assert.deepEqual(calls,['get_work_item','list_artifacts','get_work_item','list_artifacts']);
  catalog['100'].description=catalog['100'].description.replace('literal &#127919;','literal 🎯');
  assert.equal((await verifyNativePublication(root,proposal,receipt,io)).ok,false);
  catalog['100'].description=bodies.epic;
  catalog['101'].parent='555';
  assert.equal((await verifyNativePublication(root,proposal,receipt,io)).ok,false);
  catalog['101'].parent='100';
  const file=join(root,'proposal.json');
  assert.equal((await checkpointDraftDelivery(root,undefined,proposal,file,checked.value)).recorded,true);
  const swapped={...checked.value,items:checked.value.items.map(item=>item.id==='101'?{...item,id:'102'}:item)};
  assert.equal((await checkpointDraftDelivery(root,undefined,proposal,file,swapped)).recorded,false);
  assert.equal((await checkpointDraftDelivery(root,undefined,proposal,file,checked.value)).recorded,true);
  calls.length=0;
  assert.equal((await verifyNativePublication(root,proposal,{...receipt,items:{'draft:epic':'100','draft:feature':'102'}},io)).ok,false);
  assert.deepEqual(calls,[]);
  assert.equal((await verifyNativePublication(root,proposal,receipt,io)).ok,true);
});
