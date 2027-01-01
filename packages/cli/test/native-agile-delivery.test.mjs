import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,writeFileSync,readFileSync,symlinkSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {nativePublicationRows,nativePublicationChoice,nativePlanningBrief,nativePlanningAction} from '../dist/native-agile-delivery.js';
import {decodeNativeBacklogPublication,publicationApprovalEvent,publicationConsent} from '../dist/question-session.js';
import {prepareRenderedQuestion} from '@agent-plugins/workflows';
import {discoveryTestProject} from './discovery-test-project.mjs';

const digest=content=>'sha256:'+createHash('sha256').update(content).digest('hex');
const stage='.upf-tools/staging/agile';
const ticket=(name,title,type,children=[],plans=[])=>({path:stage+'/Tickets/Ready/'+name+'.md',title,type,children,plans});
const fixture=t=>{
  const {root}=discoveryTestProject(t,'native-agile-transport-');
  const requirements='# Named requirements\n- FR-1: Show counts.\n';
  const source={path:'requirements.md',revision:digest(requirements),designRevision:digest('design')};
  writeFileSync(join(root,source.path),requirements);
  const plans=['first','second'].map(name=>stage+'/Implementation_Plans/'+name+'.md');
  const children=plans.map((plan,index)=>ticket('story-'+index,'Story '+index,'User Story',
    [ticket('staging-'+index,'Staging','Task'),ticket('breakdown-'+index,'Breakdown','Task')],[plan]));
  const tree=ticket('feature','Feature','Feature',children);
  const items=[tree,...children.flatMap(story=>[story,...story.children])];
  const put=(path,body)=>{mkdirSync(dirname(join(root,path)),{recursive:true});writeFileSync(join(root,path),body);};
  items.forEach(item=>put(item.path,'# '+item.title+'\n\nNative bytes — preserved.\n'));
  plans.forEach((path,index)=>put(path,'# Native plan '+index+'\n'));
  const inspected={status:'complete',work_item_tree:tree,work_items:items.map(item=>item.path),validated:items.map(item=>item.path),plans};
  return {root,source,inspected,items,plans,tree};
};
test('native complete tree is transported in parent-first order without changing bytes',async t=>{
  const {root,source,inspected,items,plans}=fixture(t);
  const rows=await nativePublicationRows(root,source,inspected);
  assert.equal(rows.ok,true,JSON.stringify(rows));
  assert.equal(rows.value.length,items.length);
  assert.equal(rows.value.filter(row=>row.title==='Staging').length,2);
  for(const row of rows.value){
    assert.equal(row.description,readFileSync(join(root,row.ref),'utf8'));
    if(row.parent) assert.ok(rows.value.findIndex(parent=>parent.ref===row.parent)<rows.value.indexOf(row));
  }
  const stories=rows.value.filter(row=>row.kind==='user_story');
  assert.ok(stories.every(row=>row.additionalArtifacts.some(doc=>doc.kind==='source-requirements')));
  assert.ok(stories.every((row,i)=>row.additionalArtifacts.find(doc=>doc.kind==='implementation-plan').content===readFileSync(join(root,plans[i]),'utf8')));
  assert.deepEqual(await nativePublicationRows(root,source,inspected),rows);
});
test('incomplete, duplicate, changed, and unsafe artifacts do not reach publication',async t=>{
  const {root,source,inspected,tree}=fixture(t);
  assert.equal((await nativePublicationRows(root,source,{...inspected,status:'next'})).ok,false);
  assert.equal((await nativePublicationRows(root,source,{...inspected,validated:inspected.validated.slice(1)})).ok,false);
  assert.equal((await nativePublicationRows(root,source,{...inspected,work_items:[...inspected.work_items,tree.path]})).ok,false);
  writeFileSync(join(root,source.path),'Changed');
  assert.equal((await nativePublicationRows(root,source,inspected)).ok,false);
  const updated={...source,revision:digest('Changed')};
  const alias=stage+'/Tickets/Ready/alias.md';
  symlinkSync(join(root,tree.path),join(root,alias));
  const unsafe={status:'complete',work_item_tree:{...tree,path:alias,children:[]},work_items:[alias],validated:[alias]};
  assert.equal((await nativePublicationRows(root,updated,unsafe)).ok,false);
});
test('publication consent binds the displayed native batch and destination, with a readable numbered fallback',async t=>{
  const {root,source,inspected}=fixture(t);
  const rows=(await nativePublicationRows(root,source,inspected)).value;
  const preview={kind:'publication-preview',approvalDigest:digest('exact-native-preview'),destination:{project:root,board:'Tickets'},
    items:rows.map(row=>({...row,parent:row.parent??null,descriptionRevision:digest(row.description)}))};
  const choice=nativePublicationChoice(preview,rows);
  assert.equal(choice.items.length,rows.length);
  assert.deepEqual(choice.destination,preview.destination);
  const event=publicationApprovalEvent(preview.approvalDigest,choice);
  assert.equal(event.question.acceptLabel,`Publish ${rows.length} work items to local board`);
  assert.match(event.question.explanation,/Destination: .*Tickets/);
  assert.match(event.question.explanation,/parent: Story 0/);
  const numbered=prepareRenderedQuestion({instance:'exact',question:event.question,displayedKeys:['apply','reject'],answered:false,channel:'needs-input',acceptKey:'apply'},{native:null,canvas:null,reply:true});
  assert.equal(numbered.kind,'text');
  assert.deepEqual(numbered.numbered.map(item=>item.label),[event.question.acceptLabel,event.question.declineLabel]);
  assert.equal(numbered.question.publication.approvalDigest,preview.approvalDigest);
  assert.equal(nativePublicationChoice({...preview,destination:undefined},rows),undefined);
  assert.equal(nativePublicationChoice({...preview,items:[{...preview.items[0],title:'Wrong'},...preview.items.slice(1)]},rows),undefined);
  assert.equal(nativePublicationChoice({...preview,items:[{...preview.items[0],descriptionRevision:digest('changed')},...preview.items.slice(1)]},rows),undefined);
  const state={phase:'active',decisions:[{question:event.question,answer:{consent:'accepted'},instance:'exact'}]};
  assert.equal(publicationConsent(state,preview.approvalDigest,event.question),'exact');
  assert.equal(publicationConsent(state,digest('wrong digest'),event.question),undefined);
  const changed=publicationApprovalEvent(digest('new destination'),{...choice,approvalDigest:digest('new destination'),destination:{...choice.destination,board:'Other'}});
  assert.equal(publicationConsent(state,changed.question.publication.approvalDigest,changed.question),undefined);
  const wrongDisplay=publicationApprovalEvent(preview.approvalDigest,{...choice,destination:{...choice.destination,board:'Other'}});
  assert.equal(publicationConsent(state,preview.approvalDigest,wrongDisplay.question),undefined);
});
test('the native receipt selects an existing Story without regenerating either Story',()=>{
  const receipt={approvalDigest:digest('approval'),sourceRevision:digest('source'),
    items:[{id:'FEATURE-0001',ref:'f',kind:'feature',parent:''},{id:'STORY-0001',ref:'s1',kind:'user_story',parent:'FEATURE-0001'},
      {id:'STORY-0002',ref:'s2',kind:'user_story',parent:'FEATURE-0001'},{id:'TASK-0001',ref:'t',kind:'task',parent:'STORY-0002'}],plans:{s1:'p1',s2:'p2'}};
  assert.equal(decodeNativeBacklogPublication(receipt),true);
  const selection=nativePlanningBrief(receipt).value;
  assert.equal(selection.next,'select-story');
  assert.deepEqual(selection.storySelection,[{id:'STORY-0001',request:{operation:'next',story:'STORY-0001'}},{id:'STORY-0002',request:{operation:'next',story:'STORY-0002'}}]);
  assert.match(selection.instruction,/top-level story field/);
  const selected=nativePlanningBrief(receipt,'STORY-0002').value;
  assert.equal(selected.id,'STORY-0002');
  assert.deepEqual(selected.taskIds,['TASK-0001']);
  assert.equal(selected.planPath,'p2');
  assert.equal(selected.nextAction.skill,'write-spec');
  assert.equal(nativePlanningBrief(receipt,'OTHER').ok,false);
  const source={path:'source.md',revision:receipt.sourceRevision,designRevision:digest('design')};
  const assessment={kind:'story-planning-incomplete',id:'STORY-0002',missing:['requirements','tech-spec']};
  const repair=nativePlanningAction(selected,assessment,source);
  assert.equal(repair.next,'prepare-scoped-requirements');
  assert.equal(repair.owner,'bmad-method');
  assert.deepEqual(repair.nextAction,{plugin:'bmad-method',skill:'bmad-prd'});
  assert.deepEqual(repair.sourceRequirements,source);
  assert.deepEqual(repair.register.arguments,{ref:'STORY-0002',kind:'requirements',title:'Named requirements'});
  assert.deepEqual(repair.register.verify.arguments,{ref:'STORY-0002',kind:'requirements'});
  assert.deepEqual(repair.publication,receipt);
  assert.deepEqual(repair.taskIds,selected.taskIds);
  const planning=nativePlanningAction(selected,{...assessment,missing:['tech-spec']},source);
  assert.equal(planning.owner,'codex-workflows-plugin');
  assert.equal(planning.nextAction.skill,'write-spec');
  assert.equal(planning.register,undefined);
});
