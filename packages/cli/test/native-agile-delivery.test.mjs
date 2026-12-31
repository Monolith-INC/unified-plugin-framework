import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,writeFileSync,readFileSync,symlinkSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {nativePublicationRows,nativePlanningBrief} from '../dist/native-agile-delivery.js';
import {decodeNativeBacklogPublication} from '../dist/question-session.js';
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
test('the native receipt selects an existing Story without regenerating either Story',()=>{
  const receipt={approvalDigest:digest('approval'),sourceRevision:digest('source'),
    items:[{id:'FEATURE-0001',ref:'f',kind:'feature',parent:''},{id:'STORY-0001',ref:'s1',kind:'user_story',parent:'FEATURE-0001'},
      {id:'STORY-0002',ref:'s2',kind:'user_story',parent:'FEATURE-0001'},{id:'TASK-0001',ref:'t',kind:'task',parent:'STORY-0002'}],plans:{s1:'p1',s2:'p2'}};
  assert.equal(decodeNativeBacklogPublication(receipt),true);
  assert.equal(nativePlanningBrief(receipt).value.next,'select-story');
  const selected=nativePlanningBrief(receipt,'STORY-0002').value;
  assert.equal(selected.id,'STORY-0002');
  assert.deepEqual(selected.taskIds,['TASK-0001']);
  assert.equal(selected.planPath,'p2');
  assert.equal(selected.nextAction.skill,'write-spec');
  assert.equal(nativePlanningBrief(receipt,'OTHER').ok,false);
});
