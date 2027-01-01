import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import test from 'node:test';
import { draftPublication, verifyNativePublication } from '../dist/draft-publication.js';
import { checkpointDraftDelivery, savePendingPublication } from '../dist/discovery-continuity.js';
import { readSavedDiscovery, saveDiscovery } from '../dist/question-session.js';
import { discoveryState } from '../dist/question-command.js';
import { trackerCapabilities, nodeProjectIO, READY_CHECKPOINT_KIND } from '@agent-plugins/project';
import { callNativeWorkflow } from '../dist/native-workflow-client.js';
import { ownerNativeCodex, legacyOwnerConfiguration, workflowRuntime } from '../dist/tooling-native-codex.js';
import { wireCli } from '../dist/tooling-runtime.js';
import { publishRefinement, readRefinementDrafts, nativeTaskDone, nativeBreakdownReady } from '../dist/refinement-publication.js';
import { cli, discoveryTestProject } from './discovery-test-project.mjs';

const agileVersion=JSON.parse(readFileSync(new URL('../../../io.github.monolith-inc.upf/onboarded.lock.json',import.meta.url),'utf8')).plugins.find(pin=>pin.plugin==='agile-backlog-toolkit').version;

const makeFixture = (t, tracker = {adapter:'local',values:{}}, nativeDiscovery = false) => {
  const {root}=discoveryTestProject(t,'upf-draft-publication-');
  const save=(file,value)=>writeFileSync(join(root,file),JSON.stringify(value));
  save('.unified-plugin-framework.json',{schemaVersion:1,language:'en',artifactsPath:'docs',tracker});
  const question=(op,input)=>JSON.parse(execFileSync(process.execPath,[cli,'question',op,JSON.stringify(input)],{cwd:root,encoding:'utf8'}));
  const opened=question('entry',{title:'Clarify the daily task totals',mode:'discover-quick'});
  const { session }=opened.state;
  const none=opened.entry.decision.numbered.find(row=>row.kind==='none').number;
  question('entry',{session,response:{channel:'text',instance:opened.entry.decision.instance,value:String(none)}});
  const step=(event)=>question('route',{operation:'next',session,event});
  if (!nativeDiscovery) {
    step({kind:'facts',facts:{clear:true,discuss:false}});
    step({kind:'skill-result',step:'brainstorming',status:'completed',evidence:'Synthetic approved fixture scope'});
  }
  mkdirSync(join(root,'docs'));
  writeFileSync(join(root,'docs/design.md'),'# Task totals\n');
  const design=question('design',{path:'docs/design.md'});
  const waiting=nativeDiscovery ? question('route',{operation:'design',session,path:'docs/design.md'})
    : (step({kind:'advance',...design}),step({kind:'ask',capabilities:{native:null,canvas:null,reply:true}}));
  const approved=step({kind:'answer',revision:design.revision,response:{channel:'text',instance:waiting.state.pending.instance,value:'I approve this design'}});
  assert.ok(approved.handoff);
  const resumed = step({kind:'resume'});
  assert.equal(resumed.kind, 'ready');
  assert.equal(resumed.state.occurrence, approved.state.occurrence);
  assert.deepEqual(resumed.handoff, approved.handoff);
  assert.deepEqual(resumed.handoff.nextAction, {plugin:'bmad-method',skill:'bmad-prd'});
  const requirementsPath='docs/requirements.md';
  const requirementsContent='# Requirements\n\nFR-1: Show the active and completed totals.\n';
  writeFileSync(join(root,requirementsPath),requirementsContent);
  const requirementsRevision='sha256:'+createHash('sha256').update(requirementsContent).digest('hex');
  const native=join(root,'.upf-tools/plugins/agile-backlog-toolkit/source/bin');
  mkdirSync(native,{recursive:true});
  mkdirSync(join(root,'.upf-tools/plugins/agile-backlog-toolkit/source/.plugin'),{recursive:true});
  writeFileSync(join(root,'.upf-tools/plugins/agile-backlog-toolkit/upf-source.json'),JSON.stringify({version:agileVersion}));
  writeFileSync(join(root,'.upf-tools/plugins/agile-backlog-toolkit/source/.plugin/plugin.json'),JSON.stringify({name:'agile-backlog-toolkit',version:agileVersion}));
  // Only the command boundary is stubbed here; real toolkit behavior is qualified in the designated fixture.
  writeFileSync(join(native,'agile-backlog-toolkit'),'#!/bin/sh\n[ "$1" = validate ] && [ "$2" = --file ] && test -f "$3" && ! grep -q FAIL_NATIVE "$3"\n',{mode:0o700});
  // Historical publication tests stub the independent read-only native inspector.
  const module=join(native,'../orchestrator_core');
  mkdirSync(module,{recursive:true});
  writeFileSync(join(module,'__init__.py'),'');
  writeFileSync(join(module,'__main__.py'),`import json; print(json.dumps(dict(status="next",skill="generate-work-item")))`);
  const ready=step({kind:'requirements-complete',path:requirementsPath,revision:requirementsRevision});
  assert.equal(ready.kind,'ready');
  assert.equal(ready.handoff.nextAction.skill,'refine-backlog');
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

const featureProposal = ({root,proposal}) => {
  const feature={...proposal.items.find((item)=>item.kind==='feature'),parent:null};
  const body=readFileSync(join(root,'docs/feature.md'));
  return {...proposal,items:[feature],files:{[feature.ref]:proposal.files[feature.ref]},review:{[feature.ref]:{
    rawBody:'# Raw feature',evidence:{validation:{checker:'agile-backlog-toolkit',version:agileVersion,input:'sha256:'+createHash('sha256').update(body).digest('hex'),output:''}}}}};
};
const saveProposal=(fixture,proposal)=>writeFileSync(join(fixture.root,'proposal.json'),JSON.stringify(proposal));
const confirm=(fixture,explanation)=>{
  const choice=fixture.question('route',{operation:'next',session:fixture.proposal.session,event:{kind:'ask-choice',scope:'delegated',capabilities:{native:null,canvas:null,reply:true},
    question:{kind:'confirm',explanation,acceptLabel:'Approve',declineLabel:'Decline',safeDefault:'decline'}}});
  assert.equal(choice.kind,'waiting');
  fixture.question('route',{operation:'next',session:fixture.proposal.session,event:{kind:'answer',revision:fixture.proposal.revision,
    response:{channel:'text',instance:choice.state.pending.instance,value:'1'}}});
  return choice.state.pending.instance;
};
const approve=(fixture,proposal,digest)=>{
  const approved={...proposal,publicationApprovalInstance:confirm(fixture,`Approve publication:\n${digest}`)};
  saveProposal(fixture,approved);
  return approved;
};

test('local publication pins approved inputs, resolves real parents, verifies specs and is replay-safe',{skip:process.platform==='win32'},(t)=>{
  const f=makeFixture(t); const {root,bodies,publish,store}=f;
  const proposal=featureProposal(f); saveProposal(f,proposal);
  const preview=publish().value;
  assert.equal(preview.kind,'publication-preview');
  assert.equal(existsSync(store),false);
  assert.equal(publish('wrong').ok,false);
  approve(f,proposal,preview.approvalDigest);
  const draft=join(root,'docs/feature.md');
  writeFileSync(draft,bodies.feature+'Changed after preview.\n');
  assert.equal(publish(preview.approvalDigest).ok,false);
  assert.equal(existsSync(store),false);
  writeFileSync(draft,bodies.feature);
  const result=publish(preview.approvalDigest);
  assert.equal(result.value.kind,'publication-read-back');
  const [feature]=result.value.items;
  assert.equal(feature.parent,'');
  const first=readFileSync(store,'utf8');
  const items=JSON.parse(first);
  assert.equal(items.length,1);
  assert.ok(items.every((item)=>item.artifacts.length===1&&item.state==='backlog'));
  assert.deepEqual(publish(preview.approvalDigest),result);
  assert.equal(readFileSync(store,'utf8'),first);
});

test('finalized legacy local receipt rebuilds proof only after exact readback', {skip:process.platform==='win32'}, (t) => {
  const f=makeFixture(t); const proposal=featureProposal(f); saveProposal(f,proposal);
  const digest=f.publish().value.approvalDigest;
  approve(f,proposal,digest);
  assert.equal(f.publish(digest).ok,true);
  const opened=readSavedDiscovery(f.root,proposal.session,discoveryState);
  const {proof, ...legacy}=opened.record.publication;
  assert.ok(proof);
  assert.equal(saveDiscovery(opened,{...opened.record,publication:legacy},discoveryState),undefined);
  const next=()=>f.question('next',{session:proposal.session});
  const original=readFileSync(f.store,'utf8');
  writeFileSync(f.store,JSON.stringify(JSON.parse(original).map(item=>({...item,title:'Changed'}))));
  assert.equal(next().kind,'recovery');
  assert.equal(readSavedDiscovery(f.root,proposal.session,discoveryState).record.publication.proof,undefined);
  writeFileSync(f.store,original);
  const draft=join(f.root,'docs/feature.md');
  const body=readFileSync(draft,'utf8');
  writeFileSync(draft,body+'changed');
  assert.equal(next().kind,'recovery');
  assert.equal(readSavedDiscovery(f.root,proposal.session,discoveryState).record.publication.proof,undefined);
  writeFileSync(draft,body);
  assert.equal(next().workflow.next,'decompose-backlog');
  assert.deepEqual(readSavedDiscovery(f.root,proposal.session,discoveryState).record.publication.proof,proof);
  assert.equal(readFileSync(f.store,'utf8'),original);
});

test('native validation cannot be skipped to get an approval preview',{skip:process.platform==='win32'},(t)=>{
  const f=makeFixture(t); const {root,bodies,publish,store}=f;
  writeFileSync(join(root,'docs/feature.md'),bodies.feature+'FAIL_NATIVE\n');
  saveProposal(f,featureProposal(f));
  assert.match(publish().error.message,/Native draft validation/);
  assert.equal(existsSync(store),false);
});

test('approved publication stops if the proposal file changes while validating',
  {skip:process.platform==='win32'},(t)=>{
    const f=makeFixture(t); const {root,publish,store}=f;
    const proposal=featureProposal(f); saveProposal(f,proposal);
    const preview=publish().value;
    assert.equal(preview.kind,'publication-preview');
    approve(f,proposal,preview.approvalDigest);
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
    const f=makeFixture(t); const {root,publish,store}=f;
    const proposal=featureProposal(f); saveProposal(f,proposal);
    const preview=publish().value;
    const approved=approve(f,proposal,preview.approvalDigest);
    let checks=0;
    const pending=(digest,proof,scope)=>savePendingPublication(root,approved,join(root,'proposal.json'),digest,proof,scope);
    const result=await draftPublication(root,approved,preview.approvalDigest,pending,async()=>++checks===1);
    assert.equal(result.ok,false);
    assert.match(result.error.message,/changed before spec attachment/);
    const [item,...unused]=JSON.parse(readFileSync(store,'utf8'));
    assert.equal(unused.length,0);
    assert.equal(item.kind,'feature');
    assert.deepEqual(item.artifacts,[]);
    const resumed=f.question('next',{session:proposal.session});
    assert.equal(resumed.workflow.next,'reconcile-publication');
    assert.equal(resumed.workflow.approvalDigest,preview.approvalDigest);
    const original=readFileSync(store,'utf8');
    writeFileSync(store,JSON.stringify([item,{...item,id:'unrelated',creation:{...item.creation,key:'f'.repeat(64)}}]));
    assert.equal(publish(preview.approvalDigest).ok,false);
    assert.equal(JSON.parse(readFileSync(store,'utf8')).length,2);
    writeFileSync(store,original);
    assert.equal(publish('wrong').ok,false);
    const retried=publish(preview.approvalDigest);
    assert.equal(retried.ok,true,JSON.stringify(retried));
    assert.equal(retried.value.items[0].id,item.id);
    assert.equal(JSON.parse(readFileSync(store,'utf8'))[0].artifacts.length,1);
    const completed=readFileSync(store,'utf8');
    assert.equal(publish(preview.approvalDigest).ok,true);
    assert.equal(readFileSync(store,'utf8'),completed);
  });

test('pending approval can resume when interrupted before creation', {skip:process.platform==='win32'}, async(t)=>{
  const f=makeFixture(t); const proposal=featureProposal(f); saveProposal(f,proposal);
  const preview=f.publish().value; const approved=approve(f,proposal,preview.approvalDigest);
  const pending=(digest,proof,scope)=>savePendingPublication(f.root,approved,join(f.root,'proposal.json'),digest,proof,scope);
  const stopped=await draftPublication(f.root,approved,preview.approvalDigest,pending,async()=>false);
  assert.equal(stopped.ok,false);
  assert.equal(existsSync(f.store),false);
  const retried=f.publish(preview.approvalDigest);
  assert.equal(retried.ok,true,JSON.stringify(retried));
  assert.equal(JSON.parse(readFileSync(f.store,'utf8')).length,1);
});

test('generic Epic and Feature share the governed writer and recover between creates', {skip:process.platform==='win32'}, async(t)=>{
  const f=makeFixture(t);
  const review=Object.fromEntries(['epic','feature'].map((name)=>{
    const body=readFileSync(join(f.root,`docs/${name}.md`));
    return [`draft:${name}`,{rawBody:`# Raw ${name}`,evidence:{validation:{checker:'agile-backlog-toolkit',version:agileVersion,
      input:'sha256:'+createHash('sha256').update(body).digest('hex'),output:''}}}];
  }));
  const proposal={...f.proposal,review}; saveProposal(f,proposal);
  const preview=f.publish(); assert.equal(preview.ok,true,JSON.stringify(preview));
  const approved=approve(f,proposal,preview.value.approvalDigest);
  const pending=(digest,proof,scope)=>savePendingPublication(f.root,approved,join(f.root,'proposal.json'),digest,proof,scope);
  let checks=0;
  const stopped=await draftPublication(f.root,approved,preview.value.approvalDigest,pending,async()=>++checks<=2);
  assert.equal(stopped.ok,false);
  const [epic]=JSON.parse(readFileSync(f.store,'utf8'));
  assert.equal(epic.kind,'epic'); assert.equal(epic.artifacts.length,1);
  const result=f.publish(preview.value.approvalDigest);
  assert.equal(result.ok,true,JSON.stringify(result));
  assert.deepEqual(result.value.items.map((item)=>item.kind),['epic','feature']);
  assert.equal(result.value.items[1].parent,epic.id);
  assert.equal(JSON.parse(readFileSync(f.store,'utf8')).length,2);
  assert.equal(f.publish(preview.value.approvalDigest).ok,true);

  // The actual stopped qualification had a Feature under an Epic. Reuse its verified
  // prefix, direct the agent to the native skill, then attach one approved Story.
  const feature = result.value.items[1];
  const handoff = f.question('next', {session:proposal.session}).workflow;
  assert.equal(handoff.next,'decompose-backlog');
  assert.equal(handoff.agile.skillPath,'.upf-tools/plugins/agile-backlog-toolkit/source/skills/decompose-backlog/SKILL.md');
  assert.equal(handoff.agile.nativeSkills['enrich-work-item'],'.upf-tools/plugins/agile-backlog-toolkit/source/skills/enrich-work-item/SKILL.md');
  assert.match(handoff.agile.publication.transport.preview, /project draft-publication/);
  assert.equal(handoff.agile.items.find(row=>row.id===feature.id).spec.title,'docs/feature-spec.md');
  const story={ref:'draft:story',kind:'story',title:'Show current task totals in the header',parent:'draft:feature'};
  const draft='docs/story.md',spec='docs/story-spec.md';
  const body=`---\nwork_item_type: User Story\n---\n\n# ${story.title}\n`;
  writeFileSync(join(f.root,draft),body);
  writeFileSync(join(f.root,spec),`Spec for ${proposal.revision}`);
  const material=JSON.stringify({featureId:feature.id,stories:[{ref:story.ref,title:story.title}]});
  const split={material,approvalInstance:confirm(f,`Approve Story split:\n${material}`)};
  const batch={...proposal,items:[...proposal.items,story],files:{...proposal.files,[story.ref]:{draft,spec}},
    review:{...review,[story.ref]:{rawBody:'# Raw Story',evidence:{validation:{checker:'agile-backlog-toolkit',version:agileVersion,
      input:'sha256:'+createHash('sha256').update(body).digest('hex'),output:''},sizing:'small',coverage:'feature requirement'}}},split};
  saveProposal(f,batch);
  const childPreview=f.publish();
  assert.equal(childPreview.ok,true,JSON.stringify(childPreview));
  approve(f,batch,childPreview.value.approvalDigest);
  const child=f.publish(childPreview.value.approvalDigest);
  assert.equal(child.ok,true,JSON.stringify(child));
  assert.equal(child.value.items.find(item=>item.kind==='user_story').parent,feature.id);
  assert.equal(JSON.parse(readFileSync(f.store,'utf8')).length,3);
  assert.deepEqual(f.publish(childPreview.value.approvalDigest),child);
  assert.equal(JSON.parse(readFileSync(f.store,'utf8')).length,3);
});

test('a fresh chat recovers the exact approved design, then the validated draft preview without tracker writes',
  {skip:process.platform==='win32'}, (t)=>{
    const f=makeFixture(t); const {root,bodies,publish,store}=f;
    const proposal=featureProposal(f); saveProposal(f,proposal);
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
    assert.equal(drafting.handoff.nextAction.skill,'refine-backlog');
    assert.equal(drafting.continuity.status,'saved');
    assert.equal(next({chat:'fresh'}).handoff.revision,proposal.revision);
    const featurePreview=publish().value;
    approve(f,proposal,featurePreview.approvalDigest);
    const featureResult=publish(featurePreview.approvalDigest);
    assert.equal(featureResult.ok,true,JSON.stringify(featureResult));
    const featureId=featureResult.value.items[0].id;
    const storyTitle='Show current task totals in the header';
    const stories=[{ref:'draft:story',kind:'story',title:storyTitle,parent:'draft:feature'}];
    const proposalFiles={...proposal.files};
    for (const [i,story] of stories.entries()) {
      const draft=`docs/story-${i}.md`,spec=`docs/story-${i}-spec.md`;
      writeFileSync(join(root,draft),`---\nwork_item_type: User Story\n---\n\n# ${story.title}\n`);
      writeFileSync(join(root,spec),`Spec for ${proposal.revision}`);
      proposalFiles[story.ref]={draft,spec};
    }
    const material=JSON.stringify({featureId,stories:stories.map(({ref,title})=>({ref,title}))});
    const split={material,approvalInstance:confirm(f,`Approve Story split:\n${material}`)};
    const storyBody=readFileSync(join(root,'docs/story-0.md'));
    const review={...proposal.review,[stories[0].ref]:{rawBody:'# Raw story',evidence:{validation:{checker:'agile-backlog-toolkit',version:agileVersion,input:'sha256:'+createHash('sha256').update(storyBody).digest('hex'),output:''},sizing:'small',coverage:'feature requirement'}}};
    const batch={...proposal,items:[...proposal.items,...stories],files:proposalFiles,review,split};
    writeFileSync(join(root,'proposal.json'),JSON.stringify({...batch,chat:'fresh'}));
    const preview=publish().value;
    assert.equal(preview.continuity,'not-saved');
    const resumed=next({chat:'third',event:{kind:'resume'}});
    assert.equal(resumed.workflow.next,'decompose-backlog');
    assert.equal(resumed.workflow.id,featureId);
    assert.equal(resumed.handoff,undefined);
    const saved=JSON.parse(readFileSync(join(root,'test-journal.json'),'utf8'));
    assert.ok(saved.events.length>=2);
    assert.equal(saved.progress.orientation[0],'keep');
    writeFileSync(join(root,'docs/feature.md'),bodies.feature+'Changed after preview.');
    assert.equal(publish().ok,false);
    assert.equal(JSON.parse(readFileSync(store,'utf8')).length,1);
    writeFileSync(join(root,'docs/feature.md'),bodies.feature);
    approve(f,{...batch,chat:'fresh'},preview.approvalDigest);
    const publication=publish(preview.approvalDigest).value;
    const ids=publication.items.filter((item)=>item.kind==='user_story').map((item)=>item.id);
    assert.equal(ids.length,1);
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
    assert.equal(choices.workflow.next,'select-published-stories');
    assert.deepEqual(choices.workflow.options.map((item)=>item.id),ids);
    assert.equal(readFileSync(store,'utf8'),trackerBeforeRecovery);
    renameSync(join(root,'moved-proposal.json'),join(root,'proposal.json'));
    assert.equal(next({chat:'fourth',story:'different-id'}).kind,'recovery');
    const sameSelection=next({chat:'fifth'});
    assert.equal(sameSelection.workflow.next,'select-published-stories');
    assert.deepEqual(sameSelection.workflow.options.map((item)=>item.id),ids);
    assert.equal(readFileSync(store,'utf8'),trackerBeforeRecovery);

    writeFileSync(store,'{}');
    const unavailable=next({session:proposal.session});
    assert.equal(unavailable.kind,'recovery');
    assert.match(unavailable.instruction,/Reconcile the same IDs; do not publish again/);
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
    assert.match(identityMismatch.instruction,/no longer matches its items/);
    assert.equal(identityMismatch.workflow,undefined);
    assert.equal(readFileSync(store,'utf8'),wrongKind);

    const advanced=JSON.parse(trackerBeforeRecovery).map((item)=>item.id===ids[0]?{...item,state:'in_progress'}:item);
    writeFileSync(store,JSON.stringify(advanced));
    const withoutOwner=next({chat:'sixth'});
    assert.equal(withoutOwner.kind,'waiting');
    assert.equal(withoutOwner.workflow.next,'select-published-stories');
    assert.equal(withoutOwner.workflow.options[0].state,'in_progress');
    writeFileSync(store,trackerBeforeRecovery);
    const bytes=readFileSync(store,'utf8');
    writeFileSync(join(root,'docs/feature.md'),bodies.feature+'Changed after publication.');
    assert.equal(publish().ok,false);
    assert.equal(readFileSync(store,'utf8'),bytes);
  });

test('Azure publication fails closed while legacy receipts remain read-only verifiable', {skip:process.platform==='win32'}, async(t) => {
  const tracker={adapter:'azure_devops',values:{organization:'example-org',project:'Example'}};
  const {root,bodies,publish,proposal,store,question}=makeFixture(t,tracker);
  const f={root,proposal}; const modern=featureProposal(f); saveProposal(f,modern);
  const unsupported=publish();
  assert.equal(unsupported.ok,false);
  assert.equal(unsupported.error.code,'unsupported-operation');
  assert.equal(existsSync(store),false);
  saveProposal(f,proposal);
  const sha=(value)=>'sha256:'+createHash('sha256').update(value).digest('hex');
  const destination=trackerCapabilities('azure_devops').destination(tracker,root);
  const nodes=[proposal.items.find(x=>x.kind==='epic'),proposal.items.find(x=>x.kind==='feature')];
  const items=nodes.map(node=>{
    const files=proposal.files[node.ref]; const body=readFileSync(join(root,files.draft),'utf8');
    const spec=readFileSync(join(root,files.spec),'utf8');
    return {ref:node.ref,parent:node.parent,kind:node.kind,title:node.title,body,
      artifact:{kind:'draft-spec',title:files.spec,revision:sha(spec),content:spec},files};
  });
  const approval={session:proposal.session,instance:proposal.instance};
  const approvalDigest=sha(JSON.stringify({destination,approval,revision:proposal.revision,items}));
  const opened=readSavedDiscovery(root,proposal.session,discoveryState);
  assert.equal(saveDiscovery(opened,{...opened.record,publication:{session:proposal.session,revision:proposal.revision,
    approval:proposal.instance,proposal:'proposal.json',digest:approvalDigest,pending:true,trackerScope:destination.scope}},discoveryState),undefined);
  const preview={approvalDigest};
  const approved={value:{items:nodes.map(node=>({ref:node.ref,publicationRef:createHash('sha256').update(JSON.stringify([destination,proposal.session,node.ref])).digest('hex')}))}};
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

test('discovery publishes only one separately approved Feature with full review material', {skip:process.platform==='win32'}, (t) => {
  const f=makeFixture(t); const { root, proposal, publish, question, store } = f;
  const feature = { ...proposal.items.find((item) => item.kind === 'feature'), parent: null };
  const review = { [feature.ref]: { rawBody: '# Raw feature\n', evidence: { validation: { checker: 'agile-backlog-toolkit', version: agileVersion, input: 'sha256:' + createHash('sha256').update(readFileSync(join(root, 'docs/feature.md'))).digest('hex'), output: '' } } } };
  const first = { ...proposal, items: [feature], files: { [feature.ref]: proposal.files[feature.ref] }, review };
  writeFileSync(join(root, 'proposal.json'), JSON.stringify(first));
  const preview = publish().value;
  assert.equal(preview.kind, 'publication-preview');
  assert.equal(preview.items[0].rawBody, '# Raw feature\n');
  assert.match(preview.items[0].refinedBody, /Show active and completed task totals/);
  const earlyStory={ref:'draft:early',kind:'story',title:'Early Story',parent:feature.ref};
  writeFileSync(join(root,'docs/early.md'),'---\nwork_item_type: User Story\n---\n\n# Early Story\n');
  writeFileSync(join(root,'docs/early-spec.md'),`Spec ${proposal.revision}`);
  const earlyReview={rawBody:'# Raw early',evidence:{validation:{checker:'agile-backlog-toolkit',version:agileVersion,
    input:'sha256:'+createHash('sha256').update(readFileSync(join(root,'docs/early.md'))).digest('hex'),output:''},sizing:'small',coverage:'feature requirement'}};
  const earlyMaterial=JSON.stringify({featureId:'unpublished',stories:[{ref:earlyStory.ref,title:earlyStory.title}]});
  const earlyApproval=confirm(f,`Approve Story split:\n${earlyMaterial}`);
  writeFileSync(join(root,'proposal.json'),JSON.stringify({...first,items:[feature,earlyStory],files:{...first.files,[earlyStory.ref]:{draft:'docs/early.md',spec:'docs/early-spec.md'}},
    review:{...review,[earlyStory.ref]:earlyReview},split:{material:earlyMaterial,approvalInstance:earlyApproval}}));
  assert.equal(publish().ok,false);
  assert.equal(existsSync(store),false);
  writeFileSync(join(root,'proposal.json'),JSON.stringify(first));
  assert.equal(publish(preview.approvalDigest).ok, false);
  assert.equal(existsSync(store), false);
  const capabilities = { native: null, canvas: null, reply: true };
  const shown = question('route', { operation: 'next', session: proposal.session, event: { kind: 'ask-choice', scope: 'delegated', capabilities,
    question: { kind: 'confirm', explanation: `Approve publication:\n${preview.approvalDigest}`, acceptLabel: 'Publish', declineLabel: 'Cancel', safeDefault: 'decline' } } });
  assert.equal(shown.kind, 'waiting');
  question('route', { operation: 'next', session: proposal.session, event: { kind: 'answer', revision: proposal.revision,
    response: { channel: 'text', instance: shown.state.pending.instance, value: '1' } } });
  writeFileSync(join(root, 'proposal.json'), JSON.stringify({ ...first, publicationApprovalInstance: shown.state.pending.instance }));
  const published = publish(preview.approvalDigest);
  assert.equal(published.ok, true, JSON.stringify(published));
  assert.equal(published.value.items.length, 1);
  assert.equal(published.value.items[0].kind, 'feature');
  assert.equal(JSON.parse(readFileSync(store, 'utf8')).length, 1);
  const featureId = published.value.items[0].id;
  const title = 'Show task totals on the dashboard';
  const splitMaterial = JSON.stringify({ featureId, stories: [{ ref: 'draft:story', title }] });
  const askConfirm = (explanation) => {
    const choice = question('route', { operation: 'next', session: proposal.session, event: { kind: 'ask-choice', scope: 'delegated', capabilities,
      question: { kind: 'confirm', explanation, acceptLabel: 'Approve', declineLabel: 'Decline', safeDefault: 'decline' } } });
    assert.equal(choice.kind, 'waiting');
    question('route', { operation: 'next', session: proposal.session, event: { kind: 'answer', revision: proposal.revision,
      response: { channel: 'text', instance: choice.state.pending.instance, value: '1' } } });
    return choice.state.pending.instance;
  };
  const splitInstance = askConfirm(`Approve Story split:\n${splitMaterial}`);
  const story = { ref: 'draft:story', kind: 'story', title, parent: feature.ref };
  writeFileSync(join(root, 'docs/story.md'), `---\nwork_item_type: User Story\n---\n\n# ${title}\n`);
  writeFileSync(join(root, 'docs/story-spec.md'), `Spec ${proposal.revision}`);
  const storyReview = { rawBody: '# Raw story', evidence: { validation: { checker: 'agile-backlog-toolkit', version: agileVersion, input: 'sha256:' + createHash('sha256').update(readFileSync(join(root, 'docs/story.md'))).digest('hex'), output: '' }, sizing: 'small', coverage: 'feature requirement 1' } };
  const nextProposal = { ...first, items: [feature, story], files: { ...first.files, [story.ref]: { draft: 'docs/story.md', spec: 'docs/story-spec.md' } },
    review: { ...review, [story.ref]: storyReview }, split: { material: splitMaterial, approvalInstance: splitInstance } };
  // An approved sentence containing the values is not a structured split.
  const misleading = `Approve Story split:\nFeature ${featureId}: ${title}`;
  const misleadingInstance = askConfirm(misleading);
  writeFileSync(join(root, 'proposal.json'), JSON.stringify({ ...nextProposal,
    split: { material: `Feature ${featureId}: ${title}`, approvalInstance: misleadingInstance } }));
  assert.equal(publish().ok, false);
  const wrongFeature = JSON.stringify({ featureId: 'other', stories: [{ ref: story.ref, title }] });
  const wrongFeatureInstance = askConfirm(`Approve Story split:\n${wrongFeature}`);
  writeFileSync(join(root, 'proposal.json'), JSON.stringify({ ...nextProposal,
    split: { material: wrongFeature, approvalInstance: wrongFeatureInstance } }));
  assert.equal(publish().ok, false);
  assert.equal(JSON.parse(readFileSync(store, 'utf8')).length, 1);
  writeFileSync(join(root, 'proposal.json'), JSON.stringify(nextProposal));
  const storyPreview = publish();
  assert.equal(storyPreview.ok, true, JSON.stringify(storyPreview));
  assert.equal(publish(storyPreview.value.approvalDigest).ok, false);
  const storyApproval = askConfirm(`Approve publication:\n${storyPreview.value.approvalDigest}`);
  writeFileSync(join(root, 'proposal.json'), JSON.stringify({ ...nextProposal, publicationApprovalInstance: storyApproval }));
  const featureStore=readFileSync(store,'utf8');
  const duplicate={...JSON.parse(featureStore)[0],id:'duplicate-id',title};
  writeFileSync(store,JSON.stringify([...JSON.parse(featureStore),duplicate]));
  assert.equal(publish(storyPreview.value.approvalDigest).ok,false);
  assert.equal(JSON.parse(readFileSync(store,'utf8')).length,2);
  writeFileSync(store,featureStore);
  const storyResult = publish(storyPreview.value.approvalDigest);
  assert.equal(storyResult.ok, true, JSON.stringify(storyResult));
  assert.equal(storyResult.value.items.length, 2);
  assert.equal(storyResult.value.items[1].parent, featureId);
  assert.equal(JSON.parse(readFileSync(store, 'utf8')).length, 2);
  const persisted = readFileSync(store, 'utf8');
  assert.equal(publish(storyPreview.value.approvalDigest).ok, true);
  assert.equal(readFileSync(store, 'utf8'), persisted);
  const second={ref:'draft:second',kind:'story',title:'Explain task totals',parent:feature.ref};
  writeFileSync(join(root,'docs/second.md'),`---\nwork_item_type: User Story\n---\n\n# ${second.title}\n`);
  writeFileSync(join(root,'docs/second-spec.md'),`Spec ${proposal.revision}`);
  const secondReview={rawBody:'# Raw second',evidence:{validation:{checker:'agile-backlog-toolkit',version:agileVersion,
    input:'sha256:'+createHash('sha256').update(readFileSync(join(root,'docs/second.md'))).digest('hex'),output:''},sizing:'small',coverage:'feature requirement 2'}};
  const secondBase={...nextProposal,items:[feature,story,second],files:{...nextProposal.files,[second.ref]:{draft:'docs/second.md',spec:'docs/second-spec.md'}},
    review:{...nextProposal.review,[second.ref]:secondReview}};
  const missingPrior=JSON.stringify({featureId,stories:[{ref:second.ref,title:second.title}]});
  const missingInstance=askConfirm(`Approve Story split:\n${missingPrior}`);
  writeFileSync(join(root,'proposal.json'),JSON.stringify({...secondBase,split:{material:missingPrior,approvalInstance:missingInstance}}));
  assert.equal(publish().ok,false);
  const revised=JSON.stringify({featureId,stories:[{ref:story.ref,title:story.title},{ref:second.ref,title:second.title}]});
  const revisedInstance=askConfirm(`Approve Story split:\n${revised}`);
  const secondProposal={...secondBase,split:{material:revised,approvalInstance:revisedInstance}};
  writeFileSync(join(root,'proposal.json'),JSON.stringify(secondProposal));
  const secondPreview=publish();
  assert.equal(secondPreview.ok,true,JSON.stringify(secondPreview));
  const secondApproval=askConfirm(`Approve publication:\n${secondPreview.value.approvalDigest}`);
  writeFileSync(join(root,'proposal.json'),JSON.stringify({...secondProposal,publicationApprovalInstance:secondApproval}));
  const secondPublished=publish(secondPreview.value.approvalDigest);
  assert.equal(secondPublished.ok,true,JSON.stringify(secondPublished));
  assert.equal(secondPublished.value.items.length,3);
  const afterSecond=readFileSync(store,'utf8');
  writeFileSync(join(root, 'docs/story.md'), readFileSync(join(root, 'docs/story.md'), 'utf8') + 'changed');
  assert.equal(publish(secondPreview.value.approvalDigest).ok, false);
  assert.equal(readFileSync(store, 'utf8'), afterSecond);
});

test('root Epic and root Story publish independently without synthetic ancestors or a Story split',{skip:process.platform==='win32'},(t)=>{
  for (const kind of ['epic','story']) {
    const f=makeFixture(t);
    const title='Standalone '+kind;
    const item={ref:'draft:standalone',kind,title,parent:null};
    const body='---\ntype: ticket\nwork_item_type: '+(kind==='epic'?'Epic':'User Story')+'\n---\n\n# '+title+'\n';
    writeFileSync(join(f.root,'docs/root.md'),body);
    writeFileSync(join(f.root,'docs/root-spec.md'),'# Spec\n\nApproved revision: '+f.proposal.revision+'\n');
    const proposal={...f.proposal,items:[item],files:{[item.ref]:{draft:'docs/root.md',spec:'docs/root-spec.md'}},
      review:{[item.ref]:{rawBody:body,evidence:{validation:{checker:'agile-backlog-toolkit',version:agileVersion,input:'sha256:'+createHash('sha256').update(body).digest('hex'),output:''},sizing:'one work item',coverage:'approved design'}}}};
    saveProposal(f,proposal);
    const preview=f.publish();
    assert.equal(preview.ok,true,JSON.stringify(preview));
    assert.equal(preview.value.kind,'publication-preview');
    assert.equal(existsSync(f.store),false);
    assert.equal(f.publish(preview.value.approvalDigest).ok,false);
    approve(f,proposal,preview.value.approvalDigest);
    const published=f.publish(preview.value.approvalDigest);
    assert.equal(published.ok,true,JSON.stringify(published));
    assert.equal(published.value.items.length,1);
    assert.equal(published.value.items[0].parent,'');
    assert.deepEqual(f.publish(preview.value.approvalDigest),published);
  }
});

test('post-design native hierarchy choice uses the real saved Discovery route',{skip:process.platform==='win32'},(t)=>{
  const f=makeFixture(t);
  const ask=f.question('route',{operation:'next',session:f.proposal.session,event:{kind:'ask-choice',scope:'delegated',
    capabilities:{native:null,canvas:null,reply:true},question:{kind:'single',explanation:'Choose the smallest hierarchy',allowOther:true,
      options:[{key:'feature',label:'Feature only'},{key:'story',label:'Story only'}]}}});
  assert.equal(ask.kind,'waiting');
  const answer=f.question('route',{operation:'next',session:f.proposal.session,event:{kind:'answer',revision:f.proposal.revision,
    response:{channel:'text',instance:ask.state.pending.instance,value:'1'}}});
  assert.equal(answer.kind,'ready');
  assert.deepEqual(answer.state.decisionAnswer.answer.keys,['feature']);
  assert.equal(answer.state.approvedInstance,f.proposal.instance);
  const resumed=f.question('route',{operation:'next',session:f.proposal.session});
  assert.equal(resumed.kind,'ready');
  assert.equal(resumed.handoff.approval.instance,f.proposal.instance);
  assert.deepEqual(resumed.state.decisionAnswer.answer.keys,['feature']);
  assert.equal(existsSync(f.store),false);
});

test('prepare-publication captures exact native stdout, persists compact preview, rejects stale evidence, and resumes one approved create', {skip:process.platform==='win32'}, async(t)=>{
  const f=makeFixture(t);
  const title='See weekly tasks when they are due';
  const ref='draft:standalone';
  const item={ref,kind:'story',title,parent:null};
  const raw='---\ntype: ticket\nwork_item_type: User Story\n---\n\n# See weekly tasks when they are due\n\n## Requirements\n- See weekly tasks when they are due.\n';
  const refined='---\ndate: 2026-12-25\ntype: ticket\nwork_item_type: User Story\nprovider: local\nstory_points: 3\nlanguage: en\n---\n\n# See weekly tasks when they are due\n\n'+
    '[[Specs/standalone-spec]]\n\n## 🎯 What\n\nAs a user, I want to see weekly tasks when due.\n\n## 💡 Why\n\nAvoid missing a recurring task.\n\n## 📋 Expected Behavior\n\n- Show the task once when due.\n\n## ✅ Acceptance Criteria\n\n- [ ] Show exactly one due task.\n- [ ] Hide tasks outside the due window.\n\n## 🔧 Technical Notes\n\nUse the existing task list.\n\n## 📊 Complexity\n\n**3 points** — Largest driver: Scope=3, Uncertainty=1, Integrations=1, Data=1, QA=3, Rollout=1 → 3 points\n\n## Definition of Done\n\n- [ ] Verify the visible tasks.\n\n## 📄 Original Description\n\n'+raw;
  const staging='.upf-tools/staging';
  const rawDraft=staging+'/standalone-raw.md';
  mkdirSync(join(f.root,staging),{recursive:true});
  writeFileSync(join(f.root,rawDraft),raw);
  writeFileSync(join(f.root,'docs/story-standalone.md'),refined);
  writeFileSync(join(f.root,'docs/story-spec.md'),'# Spec\n\nApproved revision: '+f.proposal.revision+'\n');
  const launcher=join(f.root,'.upf-tools/plugins/agile-backlog-toolkit/source/bin/agile-backlog-toolkit');
  const nativeSource=process.env.UPF_NATIVE_AGILE_TEST_SOURCE;
  const stubStdout='Summary: 15 passed · 0 failed · 0 warnings\nOutcome: PASS\n\n';
  if (nativeSource) cpSync(nativeSource,join(f.root,'.upf-tools/plugins/agile-backlog-toolkit/source'),{recursive:true});
  else writeFileSync(launcher,'#!/bin/sh\n[ "$1" = validate ] && [ "$2" = --file ] && test -f "$3" && ! grep -q FAIL_NATIVE "$3" && printf "%s" '+JSON.stringify(stubStdout).replaceAll('\\n','\n')+'\n');
  const stdout=nativeSource ? execFileSync(launcher,['validate','--file','docs/story-standalone.md'],{cwd:f.root,encoding:'utf8',env:{PATH:process.env.PATH,HOME:process.env.HOME,PYTHONDONTWRITEBYTECODE:'1'}}) : stubStdout;
  assert.ok(stdout.endsWith('\n'));
  const request={...f.proposal,items:[item],files:{[ref]:{draft:'docs/story-standalone.md',spec:'docs/story-spec.md'}},
    review:{[ref]:{rawDraft,evidence:{sizing:'standalone',coverage:'approved design'}}}};
  const input=join(f.root,'review-request.json');
  const run=(action,file,accepted)=>JSON.parse(spawnSync(process.execPath,[cli,'project',action,'--input',file,
    ...(accepted===undefined?[]:['--approve-digest',accepted])],{cwd:f.root,encoding:'utf8'}).stdout);
  writeFileSync(input,JSON.stringify(request));
  const checked=run('draft-tree','review-request.json');
  assert.equal(checked.ok,true,JSON.stringify(checked));
  const preview=run('prepare-publication','review-request.json');
  assert.equal(preview.ok,true,JSON.stringify(preview));
  assert.equal(preview.value.kind,'publication-preview');
  assert.equal(preview.value.items[0].refinedBody,undefined);
  assert.equal(preview.value.items[0].rawBody,undefined);
  assert.equal(preview.value.items[0].evidence.validation.status,'verified');
  assert.equal(preview.value.items[0].evidence.validation.output,undefined);
  const file=preview.value.proposal;
  const canonical=JSON.parse(readFileSync(join(f.root,file),'utf8'));
  assert.equal(canonical.review[ref].rawBody,raw);
  assert.deepEqual(canonical.review[ref].evidence.validation,{checker:'agile-backlog-toolkit',version:agileVersion,
    input:'sha256:'+createHash('sha256').update(refined).digest('hex'),output:stdout});
  assert.equal(existsSync(f.store),false);
  const next=f.question('next',{session:f.proposal.session});
  assert.equal(next.workflow.preview.approvalDigest,preview.value.approvalDigest);
  assert.equal(next.workflow.preview.items[0].rawBody,undefined);
  assert.equal(run('draft-publication',file,preview.value.approvalDigest).ok,false);
  const event=preview.value.approvalEvent;
  assert.equal(event.question.explanation,'Approve publication:\n'+preview.value.approvalDigest);
  assert.deepEqual(next.workflow.approvalEvent,event);
  const shown=f.question('route',{operation:'next',session:f.proposal.session,event:{...event,capabilities:{native:null,canvas:null,reply:true}}});
  assert.equal(shown.kind,'waiting');
  const approval=shown.state.pending.instance;
  f.question('route',{operation:'next',session:f.proposal.session,event:{kind:'answer',revision:f.proposal.revision,
    response:{channel:'text',instance:approval,value:'1'}}});
  const after=f.question('next',{session:f.proposal.session});
  assert.equal(after.workflow.next,'apply-publication');
  assert.equal(after.workflow.publicationApprovalInstance,approval);
  assert.deepEqual(after.workflow.transport.args,['--input',file,'--approve-digest',preview.value.approvalDigest]);
  const approved=canonical;
  const tampered={...approved,review:{[ref]:{...approved.review[ref],evidence:{...approved.review[ref].evidence,
    validation:{...approved.review[ref].evidence.validation,output:stdout.trim()}}}}};
  writeFileSync(join(f.root,file),JSON.stringify(tampered));
  assert.match(run('draft-publication',file).error.message,/Native draft validation/);
  assert.equal(run('draft-publication',file,preview.value.approvalDigest).ok,false);
  assert.equal(existsSync(f.store),false);
  writeFileSync(join(f.root,file),JSON.stringify(approved));
  writeFileSync(join(f.root,'docs/story-standalone.md'),refined+'\nchanged\n');
  assert.equal(run('draft-publication',file,preview.value.approvalDigest).ok,false);
  assert.equal(existsSync(f.store),false);
  writeFileSync(join(f.root,'docs/story-standalone.md'),refined);
  let checks=0;
  const pending=(digest,proof,scope)=>savePendingPublication(f.root,approved,file,digest,proof,scope);
  const stopped=await draftPublication(f.root,approved,preview.value.approvalDigest,pending,async()=>++checks===1);
  assert.equal(stopped.ok,false);
  const [created]=JSON.parse(readFileSync(f.store,'utf8'));
  assert.equal(created.artifacts.length,0);
  const resumed=run('draft-publication',file,preview.value.approvalDigest);
  assert.equal(resumed.ok,true,JSON.stringify(resumed));
  assert.equal(resumed.value.items[0].id,created.id);
  assert.equal(resumed.value.items.length,1);
  assert.equal(resumed.value.items[0].parent,'');
  assert.deepEqual(run('draft-publication',file,preview.value.approvalDigest),resumed);
  assert.equal(JSON.parse(readFileSync(f.store,'utf8')).length,1);
  const story=created.id;
  const offered=f.question('next',{session:f.proposal.session});
  assert.equal(offered.workflow.next,'select-published-stories');
  const savedPublication=()=>readSavedDiscovery(f.root,f.proposal.session,discoveryState).record.publication;
  const choose=savedPublication().planning.choice;
  const savedSelection=f.question('route',{session:f.proposal.session,response:{channel:'text',instance:choose.instance,value:'1'}});
  assert.equal(savedSelection.workflow?.next,'plan-selected-stories',JSON.stringify(savedSelection));
  const planPath='docs/implementation-plan.md';
  writeFileSync(join(f.root,planPath),'---\nstory: '+story+'\n---\n# Plan\n');
  const options=['all','domain','adapters','application','list','management','staging','review','breakdown'].map(key=>({key,label:key}));
  const selection={kind:'several',explanation:'Select native Tasks',allowOther:true,options};
  const selectEvent={kind:'refinement-task-selection',story,planPath,question:selection};
  const refinementNext=(extra={})=>f.question('route',{operation:'next',session:f.proposal.session,...extra});
  const before=readFileSync(f.store,'utf8');
  const rejected=refinementNext({event:{kind:'ask-choice',scope:'delegated',question:selection,capabilities:{native:null,canvas:null,reply:true}}});
  assert.equal(rejected.kind,'invalid-event');
  const refinementPending=refinementNext({event:selectEvent});
  assert.equal(refinementPending.workflow?.step,'backlog-refinement',JSON.stringify(refinementPending));
  assert.equal(refinementPending.workflow.next,'select-refinement-tasks');
  assert.equal(refinementPending.state.node,'complete');
  const exactChoice=savedPublication().planning.refinement.choice;
  const recovered=refinementNext();
  assert.deepEqual(recovered.workflow,refinementPending.workflow);
  assert.deepEqual(savedPublication().planning.refinement.choice,exactChoice);
  const instance=exactChoice.instance;
  assert.ok(instance,JSON.stringify(refinementPending));
  const selected=refinementNext({response:{channel:'text',instance,value:'1'}});
  assert.equal(selected.workflow?.next,'persist-refinement-tasks',JSON.stringify(selected));
  assert.deepEqual(selected.workflow.selected,options.slice(1).map(option=>option.key));
  assert.equal(selected.state.approvedInstance,after.state.approvedInstance);
  assert.equal(readFileSync(f.store,'utf8'),before);
  assert.deepEqual(refinementNext().workflow,selected.workflow);
  // Native filesystem artifact output (using the plugin's parent/type/title contract).
  // Exercise the real publication route: never prepopulate final tracker rows.
  const tasks=Object.fromEntries(options.slice(1).map(option=>[option.key,'task-'+option.key]));
  assert.equal(refinementNext({event:{kind:'refinement-complete',story,tasks}}).kind,'recovery');
  const drafts=Object.fromEntries(options.slice(1).map(option=>[option.key,'docs/task-'+option.key+'.md']));
  const content=option=>'---\ntype: ticket\nwork_item_type: Task\nprovider: local\nparent_id: "'+story+'"\nlanguage: en\ntask_role: '+(['staging','review','breakdown'].includes(option.key)?option.key:'delivery')+'\n---\n# '+option.label+'\n\nNative task body and plan: '+planPath+'\n'+(option.key==='breakdown'?'\nState: Done\n':option.key==='review'?'\n```md\nState: Done\n```\n':'');
  options.slice(1).forEach(option=>writeFileSync(join(f.root,drafts[option.key]),content(option)));
  const first=options[1];
  writeFileSync(join(f.root,drafts[first.key]),content(first).replace(story,'wrong-story'));
  assert.equal(refinementNext({event:{kind:'refinement-complete',story,drafts}}).kind,'recovery');
  writeFileSync(join(f.root,drafts[first.key]),content(first));
  const breakdown=options.find(option=>option.key==='breakdown');
  writeFileSync(join(f.root,drafts.breakdown),content(breakdown).replace('State: Done','Record completion. State: Done.'));
  const invalidBreakdown=refinementNext({event:{kind:'refinement-complete',story,drafts}});
  assert.equal(invalidBreakdown.kind,'recovery');
  assert.match(invalidBreakdown.instruction,/standalone State: Done/);
  assert.equal(readFileSync(f.store,'utf8'),before);
  writeFileSync(join(f.root,drafts.breakdown),content(breakdown));
  const draftReceipt=refinementNext({event:{kind:'refinement-complete',story,drafts}});
  assert.equal(draftReceipt.workflow?.step,'publication',JSON.stringify(draftReceipt));
  assert.equal(draftReceipt.workflow.next,'approve-refinement-publication');
  assert.equal(readFileSync(f.store,'utf8'),before);
  assert.deepEqual(refinementNext().workflow,draftReceipt.workflow);
  const digest=draftReceipt.workflow.publicationDigest;
  const publish={kind:'refinement-publish',story,digest};
  assert.equal(refinementNext({event:publish}).kind,'recovery');
  assert.equal(readFileSync(f.store,'utf8'),before);
  const publicationChoice=savedPublication().planning.refinement.publication.choice;
  const approvedBatch=refinementNext({response:{channel:'text',instance:publicationChoice.instance,value:'1'}});
  assert.equal(approvedBatch.workflow?.next,'apply-refinement-publication',JSON.stringify(approvedBatch));
  assert.deepEqual(approvedBatch.workflow.event,publish);
  assert.equal(readFileSync(f.store,'utf8'),before);
  assert.deepEqual(refinementNext().workflow,approvedBatch.workflow);
  writeFileSync(join(f.root,drafts[first.key]),content(first)+'changed');
  assert.equal(refinementNext({event:publish}).kind,'recovery');
  assert.equal(readFileSync(f.store,'utf8'),before);
  writeFileSync(join(f.root,drafts[first.key]),content(first));
  // Lose acknowledgement after a real keyed write, then recover through the public
  // approved event. No expected child row is inserted by the test.
  const marker=savedPublication();
  const refinement=marker.planning.refinement;
  const nativeDrafts=await readRefinementDrafts(f.root,'docs',refinement,drafts);
  const realIO=nodeProjectIO(f.root);
  const lostIO={...realIO,local:request=>async()=>{
    const reply=await realIO.local(request)();
    return request.operation==='create_work_item'
      ?{ok:false,error:{code:'interrupted',message:'Simulated lost acknowledgement',recovery:'Reconcile the same key'}}:reply;
  }};
  assert.equal(await publishRefinement(f.root,lostIO,marker,refinement,nativeDrafts,async()=>true,async()=>{
    const rows=await realIO.local({operation:'list_children',ref:story})();
    return rows.ok?rows.value.items:null;
  }),undefined);
  const partial=JSON.parse(readFileSync(f.store,'utf8'));
  assert.equal(partial.length,2);
  const complete=refinementNext({event:publish});
  assert.equal(complete.workflow?.step,'implementation-planning',JSON.stringify(complete));
  const actual=JSON.parse(readFileSync(f.store,'utf8'));
  assert.equal(actual.length,9);
  assert.equal(actual.find(row=>row.title===partial[1].title).id,partial[1].id);
  assert.deepEqual(actual[0],JSON.parse(before)[0]);
  for(const option of options.slice(1)){
    const task=actual.find(row=>row.id===complete.workflow.tasks[option.key]);
    assert.equal(task.kind,'task');
    assert.equal(task.parent,story);
    assert.equal(task.title,option.label);
    assert.equal(task.description,content(option));
    assert.equal(task.state,option.key==='breakdown'?'done':'backlog');
    assert.match(task.creation.key,/^[a-f0-9]{64}$/);
  }
  assert.deepEqual(refinementNext().workflow,complete.workflow);
  assert.deepEqual(refinementNext({event:publish}).workflow,complete.workflow);
  assert.equal(JSON.parse(readFileSync(f.store,'utf8')).length,9);
  // After Agile publication, UPF only hands control to CWP. Native edits do
  // not cause a replay of Agile publication or a second planning approval.
  const originalPlan=readFileSync(join(f.root,planPath),'utf8');
  const revisedPlan='# Implementation Plan: '+story+'\n\n## Scope\nDeliver the selected Story only.\n\n## Milestones\nImplement the eight exact Tasks in dependency order.\n\n## Tasks\n'+Object.values(complete.workflow.tasks).join('\n')+'\n\n## Validation\nVerify all Story acceptance criteria.\n\n## Rollback\nRevert the changes if validation fails.';
  writeFileSync(join(f.root,planPath),revisedPlan);
  assert.equal(refinementNext().workflow.next,'plan-implementation');
  assert.equal(readFileSync(join(f.root,planPath),'utf8'),revisedPlan);
  assert.equal(savedPublication().planning.refinement.implementationPlan,undefined);
  if (!process.env.UPF_NATIVE_CODEX_ARCHIVE) return;
  const wired=await wireCli(f.root,undefined,'python3.12');
  assert.equal(wired.ok,true,JSON.stringify(wired));
  const legacyBefore=readFileSync(f.store,'utf8');
  const native=await ownerNativeCodex(f.root,'python3.12','codex',true);
  assert.equal(native.ok,false,JSON.stringify(native));
  assert.equal(readFileSync(f.store,'utf8'),legacyBefore);
  assert.equal(savedPublication().planning.refinement.implementationPlan,undefined);

});

test('native Task lifecycle marker is explicit and not inferred from examples or titles',()=>{
  assert.equal(nativeTaskDone('# Task\n\nState: Done\n'),true);
  assert.equal(nativeTaskDone('# Breakdown\n'),false);
  assert.equal(nativeTaskDone('# Task\n\n> State: Done\n'),false);
  assert.equal(nativeTaskDone('# Task\n\nState: Done\nState: Backlog\n'),false);
  assert.equal(nativeTaskDone('---\nState: Done\n---\n# Task\n'),false);
  assert.equal(nativeTaskDone('# Task\n\n```md\nState: Done\n```\n'),false);
});

test('native Breakdown contract requires one explicit role and standalone completion marker',()=>{
  const doc=(role,body)=>({body:'---\ntask_role: '+role+'\n---\n# Task\n\n'+body+'\n'});
  assert.equal(nativeBreakdownReady([doc('delivery','State: Done')]),false);
  assert.equal(nativeBreakdownReady([doc('breakdown','Completed. State: Done.')]),false);
  assert.equal(nativeBreakdownReady([doc('breakdown','State: Done'),doc('breakdown','State: Done')]),false);
  assert.equal(nativeBreakdownReady([doc('breakdown','State: Done'),doc('delivery','Still pending')]),true);
});

test('native CWP publication accepts an Agile title refinement and owns the Task batch', {
  skip:process.platform!=='linux'||!process.env.UPF_NATIVE_CODEX_ARCHIVE||!process.env.UPF_NATIVE_AGILE_TEST_SOURCE||!process.env.UPF_NATIVE_PUBLICATION_FIXTURE
}, async(t)=>{
  const f=makeFixture(t, undefined, true);
  const source=process.env.UPF_NATIVE_PUBLICATION_FIXTURE;
  const native=join(f.root,'.upf-tools/plugins/agile-backlog-toolkit/source');
  cpSync(process.env.UPF_NATIVE_AGILE_TEST_SOURCE,native,{recursive:true});
  const wired=await wireCli(f.root,undefined,'python3.12');
  assert.equal(wired.ok,true,JSON.stringify(wired));
  const installed=await ownerNativeCodex(f.root,'python3.12','codex',true);
  assert.equal(installed.ok,true,JSON.stringify(installed));
  assert.equal(installed.value,true);
  const ref='draft:show-both-task-counts';
  const title='Show active and completed task counts';
  const raw=readFileSync(join(source,'.upf-tools/staging/day-001/story-show-both-task-counts-raw.md'),'utf8');
  const refined=readFileSync(join(source,'AI_Codex/Tickets/Ready/story-show-both-task-counts.md'),'utf8');
  const spec=readFileSync(join(source,'AI_Codex/Specs/show-both-task-counts-spec.md'),'utf8');
  assert.match(raw,/# Show both task counts/);
  assert.match(refined,/# Show active and completed task counts/);
  mkdirSync(join(f.root,'.upf-tools/staging'),{recursive:true});
  const rawPath='.upf-tools/staging/raw.md';
  writeFileSync(join(f.root,rawPath),raw);
  writeFileSync(join(f.root,'docs/refined.md'),refined);
  writeFileSync(join(f.root,'docs/spec.md'),spec);
  const proposal={...f.proposal,items:[{ref,kind:'story',title,parent:null}],files:{[ref]:{draft:'docs/refined.md',spec:'docs/spec.md'}},
    review:{[ref]:{rawDraft:rawPath,evidence:{sizing:'3 points',coverage:'Native Agile validates the final Story'}}}};
  const run=(action,file,approval)=>JSON.parse(spawnSync(process.execPath,[cli,'project',action,'--input',file,
    ...(approval===undefined?[]:['--approve-digest',approval])],{cwd:f.root,encoding:'utf8'}).stdout);
  // A standalone Story must inherit the complete approved BMad source,
  // not an alternate file that silently replaces its product requirements.
  writeFileSync(join(f.root,'docs/substituted-requirements.md'),'# Requirements\n\nFR-1: Changed approved intent.\n');
  const substituted={...proposal,files:{[ref]:{...proposal.files[ref],requirements:'docs/substituted-requirements.md'}}};
  saveProposal(f,substituted);
  assert.equal(run('draft-tree','proposal.json').ok,true);
  const rejected=run('prepare-publication','proposal.json');
  assert.equal(rejected.ok,false,JSON.stringify(rejected));
  assert.match(rejected.error.message,/complete approved BMad requirements/i);
  assert.deepEqual((await callNativeWorkflow(f.root,'tracker_search_work_items',{query:''})).value.items,[]);
  saveProposal(f,proposal);
  assert.equal(run('draft-tree','proposal.json').ok,true);
  const prepared=run('prepare-publication','proposal.json');
  assert.equal(prepared.ok,true,JSON.stringify(prepared));
  const preview=prepared.value;
  assert.equal(preview.kind,'publication-preview');
  assert.equal(existsSync(f.store),false);
  assert.deepEqual((await callNativeWorkflow(f.root,'tracker_search_work_items',{query:''})).value.items,[]);
  assert.equal(run('draft-publication',preview.proposal,preview.approvalDigest).ok,false);
  confirm(f,'Approve publication:\n'+preview.approvalDigest);
  const receipt=run('draft-publication',preview.proposal,preview.approvalDigest);
  assert.equal(receipt.ok,true,JSON.stringify(receipt));
  assert.equal(receipt.value.items.length,1);
  const id=receipt.value.items[0].id;
  assert.equal(readFileSync(join(f.root,rawPath),'utf8'),raw);
  const recovered=run('draft-publication',preview.proposal,preview.approvalDigest);
  assert.equal(recovered.ok,true,JSON.stringify(recovered));
  assert.deepEqual(recovered.value.items,receipt.value.items);
  const item=await callNativeWorkflow(f.root,'tracker_get_work_item',{ref:id});
  assert.equal(item.value.description,refined);
  const registered=await callNativeWorkflow(f.root,'tracker_list_artifacts',{ref:id});
  assert.ok(registered.value.some(row=>row.kind==='requirements'));
  assert.deepEqual((await callNativeWorkflow(f.root,'tracker_assess_story_planning',{ref:id})).value.missing,['implementation-plan','tech-spec']);
  const savedPublication=()=>readSavedDiscovery(f.root,f.proposal.session,discoveryState).record.publication;
  const offered=f.question('next',{session:f.proposal.session});
  assert.equal(offered.workflow.next,'select-published-stories',JSON.stringify(offered));
  const choose=savedPublication().planning.choice;
  assert.equal(f.question('route',{session:f.proposal.session,response:{channel:'text',instance:choose.instance,value:'1'}}).workflow.next,'plan-selected-stories');
  const planPath='docs/implementation-plan.md';
  writeFileSync(join(f.root,planPath),'---\nstory: '+id+'\n---\n# Plan\n');
  const route=(extra={})=>f.question('route',{operation:'next',session:f.proposal.session,...extra});
  const options=[{key:'all',label:'All'},{key:'delivery',label:'Display counts'},{key:'breakdown',label:'Breakdown'}];
  const selecting=route({event:{kind:'refinement-task-selection',story:id,planPath,question:{kind:'several',explanation:'Select native Tasks',options,allowOther:true}}});
  assert.equal(selecting.workflow.next,'select-refinement-tasks',JSON.stringify(selecting));
  const choice=savedPublication().planning.refinement.choice;
  assert.equal(route({response:{channel:'text',instance:choice.instance,value:'1'}}).workflow.next,'persist-refinement-tasks');
  const drafts={delivery:'docs/task-delivery.md',breakdown:'docs/task-breakdown.md'};
  writeFileSync(join(f.root,drafts.delivery),'---\ntype: ticket\nwork_item_type: Task\ntask_role: delivery\n---\n# Display both counts\n\nImplement the Story.\n');
  const body='---\ntype: ticket\nwork_item_type: Task\nprovider: local\ntask_role: breakdown\n---\n\n# Breakdown\n\nState: Done\n\n## Result\n\nStory decomposed.\n\n## Work\n\nApproved Tasks.\n\n## Verification\n\nChecked all requirements.\n\n## Definition of Done\n\n- [x] Confirmed completed decomposition.\n\n## Original Description\n\nRecord the approved breakdown.\n';
  writeFileSync(join(f.root,drafts.breakdown),body);
  const taskPreview=route({event:{kind:'refinement-complete',story:id,drafts}});
  assert.equal(taskPreview.workflow.next,'approve-refinement-publication',JSON.stringify(taskPreview));
  const batch=savedPublication().planning.refinement.publication;
  assert.equal(route({response:{channel:'text',instance:batch.choice.instance,value:'1'}}).workflow.next,'apply-refinement-publication');
  const completed=route({event:{kind:'refinement-publish',story:id,digest:batch.digest}});
  assert.equal(completed.workflow?.step,'implementation-planning',JSON.stringify(completed));
  const tasks=await callNativeWorkflow(f.root,'tracker_list_children',{ref:id});
  assert.equal(tasks.value.length,2);
  assert.equal(tasks.value.find(row=>row.title==='Breakdown').state,'done');
  assert.equal(tasks.value.find(row=>row.title==='Display both counts').state,'backlog');
  const task=tasks.value.find(row=>row.title==='Display both counts');
  const publishSpec=async(kind,content)=>{
    const revision='sha256:'+createHash('sha256').update(content).digest('hex');
    const result=await callNativeWorkflow(f.root,'tracker_publish_artifact',{ref:id,kind,title:kind,content,revision});
    assert.equal(result.ok,true,JSON.stringify(result));
    return revision;
  };
  const plan='# Implementation Plan\n\n## Scope\nShow counts.\n## Milestones\nImplement display.\n## File Inventory\n- modify: lib/task_list.dart\n## Requirement Coverage\n- FR-1: '+task.id+'\n## Validation\nTest display.\n## Rollback\nRevert change.\n';
  await publishSpec('implementation-plan',plan);
  const incomplete=route();
  assert.equal(incomplete.workflow.step,'implementation-planning',JSON.stringify(incomplete));
  assert.deepEqual(incomplete.workflow.planning.missing,['tech-spec']);
  const techRevision=await publishSpec('tech-spec','# Technical specification\n\nShow counts from the existing task list.');
  const reqRevision=registered.value.find(row=>row.kind==='requirements').revision;
  await publishSpec('implementation-plan',plan+'\n## Planning Inputs\n- requirements: '+reqRevision+'\n- tech-spec: '+techRevision+'\n');
  const complete=route();
  assert.equal(complete.workflow.step,'implementation',JSON.stringify(complete));
  assert.equal(complete.workflow.planning.kind,'story-planning-complete');
  assert.equal(complete.workflow.planning.preview.snapshot.state,'backlog');
  assert.deepEqual(route().workflow,complete.workflow);
  assert.equal((await callNativeWorkflow(f.root,'tracker_get_work_item',{ref:id})).value.state,'backlog');
  assert.equal(existsSync(f.store),false);
});
