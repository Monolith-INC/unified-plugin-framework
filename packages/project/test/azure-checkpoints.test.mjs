import assert from 'node:assert/strict';
import test from 'node:test';
import { azureWorkItem } from '../dist/adapters/azure/azure.js';
import { azureMcpEffects } from '../dist/adapters/azure/azure-mcp.js';
import { ok,fail } from '../dist/model.js';
import { azureMarker, azureScopeKey, digestAzureText } from '../dist/adapters/azure/azure-evidence.js';
import { READY_CHECKPOINT_KIND, START_CHECKPOINT_KIND } from '../dist/model.js';

const settings={adapter:'azure_devops',values:{organization:'fixture-org',project:'Fixture Team',
  'kind.user_story':'Product Backlog Item','state.ready':'Committed','state.in_progress':'Doing'}};
const org='https://dev.azure.com/fixture-org/_apis/wit';
const storyId='10012',taskId='10013';
const relation=(rel,url,attributes={})=>({rel,url,attributes});
const fileId='f0eb7e54-172d-4b03-a261-a424789513cb';
const requirements='AZ-1: Preserve the original Story.';
const fields=(kind,state,title)=>({'System.TeamProject':'Fixture Team','System.WorkItemType':kind,'System.State':state,'System.Title':title});
const story=state=>({id:Number(storyId),rev:6,fields:fields('Product Backlog Item',state,'Original Story'),relations:[
  relation('AttachedFile',org+'/attachments/'+fileId,{name:'requirements.md'}),
  relation('System.LinkTypes.Hierarchy-Forward',org+'/workItems/'+taskId),
]});
const task={id:Number(taskId),rev:2,fields:fields('Task','New','Relevant Task'),
  relations:[relation('System.LinkTypes.Hierarchy-Reverse',org+'/workItems/'+storyId)]};
const receipt={kind:READY_CHECKPOINT_KIND,title:'Ready',revision:digestAzureText('approved-ready'),content:'{}'};
const artifact={kind:'requirements',title:'requirements.md',revision:digestAzureText(requirements),content:requirements};
const startMarker={kind:START_CHECKPOINT_KIND,title:'UPF implementation start evidence',revision:receipt.revision,
  content:JSON.stringify({id:storyId,branch:'user-story/10012-native-start',readyRevision:receipt.revision})};
const start={operation:'transition_work_item',ref:storyId,state:'in_progress',expectedState:'ready',expectedReady:{
  expectedScope:azureScopeKey(settings),receipt,marker:startMarker,artifactSets:[],artifacts:[artifact],taskIds:[taskId],
  title:'Original Story',parent:'',descriptionRevision:digestAzureText(''),branch:'user-story/10012-native-start',
}};
const event=(rev,marker,state)=>({id:Number(storyId),rev,fields:{
  ...(marker===undefined?{}:{'System.History':'<div>'+azureMarker(marker)+'</div>'}),
  ...(state===undefined?{}:{'System.State':state}),
}});
const json=value=>ok({content:[{type:'text',text:JSON.stringify(value)}]});
const fake=(t,{item=story('Committed'),history=[event(6,receipt,'Committed')],child=task,patchStatus=200,attachment=requirements}={})=>{
  const calls=[];
  const effects=azureMcpEffects(settings,(tool,write)=>async()=>{
    const {name,arguments:args}=tool;
    assert.equal(args.project,'Fixture Team');
    calls.push({name,args,write});
    if (write) return patchStatus===200 ? json({...item,rev:7,fields:{...item.fields,'System.State':'Doing'}})
      : fail(patchStatus===403?'authentication-needed':'state-conflict','Denied','Recheck');
    if (args.action==='list_revisions') return json(history);
    if (name==='wit_work_item_attachment') return ok({content:[{type:'resource',resource:{blob:Buffer.from(attachment).toString('base64')}}]});
    if (args.id===Number(storyId)) return json(item);
    assert.equal(args.id,Number(taskId));
    return json(child);
  });
  const invoke=request=>azureWorkItem(settings,request,effects)();
  return {invoke,calls,patches:()=>calls.filter(({write})=>write)};
};
test('the approved Azure Start writes only mapped state and a durable audit marker, guarded by current revision',async(t)=>{
  const {invoke,patches}=fake(t);
  const response=await invoke(start);
  assert.equal(response.ok,true);
  assert.equal(response.value.id,storyId);
  assert.equal(response.value.state,'in_progress');
  assert.equal(patches().length,1);
  const [{name,args}]=patches();
  assert.equal(name,'wit_work_item_write');
  assert.equal(args.action,'update');
  assert.equal(args.id,Number(storyId));
  const changes=args.updates;
  assert.deepEqual(changes.slice(0,2),[
    {op:'test',path:'/rev',value:6},
    {op:'add',path:'/fields/System.State',value:'Doing'},
  ]);
  const marker={kind:START_CHECKPOINT_KIND,title:'UPF implementation start evidence',revision:receipt.revision,
    content:JSON.stringify({id:storyId,branch:start.expectedReady.branch,readyRevision:receipt.revision})};
  assert.deepEqual(changes[2],{op:'add',path:'/fields/System.History',value:azureMarker(marker)});
});
test('unscoped, stale, cross-project and mismatched evidence attempts never issue a PATCH',async(t)=>{
  for(const config of [
    {item:story('Doing')},
    {item:{...story('Committed'),fields:{...story('Committed').fields,'System.TeamProject':'Other'}}},
    {history:[]},
    {attachment:'Changed after approval.'},
    {child:{...task,relations:[]}},
    {item:{...story('Committed'),relations:[
      relation('AttachedFile','https://dev.azure.com/another-org/_apis/wit/attachments/'+fileId,{name:'requirements.md'}),
    ]}},
  ]){
    const {invoke,patches}=fake(t,config);
    assert.equal((await invoke(start)).ok,false);
    assert.equal(patches().length,0);
  }
  const {invoke,calls}=fake(t);
  assert.equal((await invoke({...start,expectedReady:{...start.expectedReady,expectedScope:'wrong-scope'}})).error.code,'unsupported-operation');
  assert.equal((await invoke({...start,expectedReady:undefined})).error.code,'unsupported-operation');
  assert.equal(calls.length,0);
});
test('provider rejects a stale revision or insufficient permission without retrying or exposing response text',async(t)=>{
  for(const [status,code] of [[403,'authentication-needed'],[412,'state-conflict']]){
    const {invoke,patches}=fake(t,{patchStatus:status});
    const result=await invoke(start);
    assert.equal(result.error.code,code);
    assert.doesNotMatch(JSON.stringify(result),/private Azure error|synthetic/);
    assert.equal(patches().length,1);
  }
});
test('recovery reads a current Start marker but drops it after another Azure state transition',async(t)=>{
  const marker={kind:START_CHECKPOINT_KIND,title:'Start',revision:receipt.revision,content:'{}'};
  const query={operation:'list_artifacts',ref:storyId};
  const correct=fake(t,{item:{...story('Doing'),rev:8},history:[event(6,receipt,'Committed'),event(7,marker,'Doing')]});
  assert.ok((await correct.invoke(query)).value.items.some(({kind})=>kind===START_CHECKPOINT_KIND));
  const manual=fake(t,{item:{...story('Doing'),rev:10},history:[event(6,receipt,'Committed'),event(7,marker,'Doing'),event(8,undefined,'Committed'),event(9,undefined,'Doing')]});
  assert.ok(!(await manual.invoke(query)).value.items.some(({kind})=>kind===START_CHECKPOINT_KIND));
  assert.equal(correct.patches().length+manual.patches().length,0);
});


test('reopening a Story cannot replay the same previously used Start approval',async(t)=>{
  const marker={kind:START_CHECKPOINT_KIND,title:'Start',revision:receipt.revision,content:'{}'};
  const {invoke,patches}=fake(t,{item:{...story('Committed'),rev:8},history:[event(6,receipt,'Committed'),event(7,marker,'Doing'),event(8,undefined,'Committed')]});
  assert.equal((await invoke(start)).error.code,'state-conflict');
  assert.equal(patches().length,0);
});

test('the generic project request parser cannot mint or directly commit a delivery receipt', async()=>{
  const {parseRequest,DELIVERY_CHECKPOINT_KIND}=await import('../dist/model.js');
  const delivery={kind:DELIVERY_CHECKPOINT_KIND,title:'Delivery',content:'{}',revision:digestAzureText('unapproved-closeout')};
  assert.equal(parseRequest({operation:'publish_artifact',ref:storyId,artifact:delivery}).ok,false);
  assert.equal(parseRequest({operation:'commit_checkpoint',ref:storyId,from:'in_progress',to:'done',checkpoint:delivery,
    expectedScope:azureScopeKey(settings),evidence:[],activeKind:'requirements-review',activeRevision:delivery.revision}).ok,false);
});

test('delivery guards recheck child states and parent-review evidence before the Azure patch',async(t)=>{
  const review={kind:'requirements-review',title:'Review',content:'review',revision:digestAzureText('review')};
  const verified={kind:'implementation-verification',title:'Verification',content:'verified',revision:digestAzureText('verified')};
  const parent={kind:'parent-acceptance-review',title:'Parent',content:'accepted',revision:digestAzureText('accepted')};
  const marker={kind:'upf-delivery-checkpoint',title:'Delivery',content:'receipt',revision:digestAzureText('receipt')};
  const reviewId='00000000-0000-4000-8000-000000000001',verifiedId='00000000-0000-4000-8000-000000000002';
  const item={...story('Doing'),relations:[
    relation('AttachedFile',org+'/attachments/'+reviewId,{name:'requirements-review.json'}),
    relation('AttachedFile',org+'/attachments/'+verifiedId,{name:'implementation-verification.json'}),
    relation('System.LinkTypes.Hierarchy-Forward',org+'/workItems/'+taskId),
  ]};
  const namedReview={...review,title:'requirements-review.json'},namedVerified={...verified,title:'implementation-verification.json'};
  const history=[event(4,parent,'Doing'),event(6,undefined,'Doing')];
  const completed={...task,fields:{...task.fields,'System.State':'Closed'}};
  const request={operation:'commit_checkpoint',ref:storyId,from:'in_progress',to:'done',checkpoint:marker,expectedScope:azureScopeKey(settings),
    activeKind:'requirements-review',activeRevision:review.revision,evidence:[namedReview,namedVerified],title:'Original Story',parent:'',descriptionRevision:digestAzureText(''),
    childIds:[taskId],childStates:[{id:taskId,state:'done'}],artifactSets:[{kind:parent.kind,artifacts:[parent]}]};
  const make=(child,rows,contents={})=>{
    const writes=[];
    const reads={history:0,attachments:[]};
    const effects={read:id=>async()=>ok(id===storyId?item:child),revisions:()=>async()=>{reads.history++;return ok(rows);},
      attachment:id=>async()=>{reads.attachments.push(id);return ok(contents[id]??(id===reviewId?review.content:verified.content));},
      patch:(_id,changes)=>async()=>{writes.push(changes);return ok({...item,rev:7,fields:{...item.fields,'System.State':'Closed'}});}};
    return {invoke:value=>azureWorkItem(settings,value,effects)(),patches:()=>writes,reads};
  };
  const valid=make(completed,history);
  const validResult=await valid.invoke(request);
  assert.equal(valid.patches().length,1,JSON.stringify(validResult));
  assert.equal(valid.reads.history,1);
  assert.deepEqual(valid.reads.attachments.sort(),[reviewId,verifiedId].sort());
  const changedChild=make(task,history);
  assert.equal((await changedChild.invoke(request)).error.code,'state-conflict');
  assert.equal(changedChild.patches().length,0);
  const newer={...parent,content:'new',revision:digestAzureText('new')};
  const changedReview=make(completed,[...history,event(5,newer,'Doing')]);
  assert.equal((await changedReview.invoke(request)).error.code,'state-conflict');
  assert.equal(changedReview.patches().length,0);
  const deliveryGuard={...request,activeKind:marker.kind,activeRevision:undefined,artifactSets:[
    {kind:review.kind,artifacts:[namedReview]}, {kind:verified.kind,artifacts:[namedVerified]},
    {kind:parent.kind,artifacts:[parent]}, {kind:marker.kind,artifacts:[]},
  ]};
  const guarded=make(completed,history);
  assert.equal((await guarded.invoke(deliveryGuard)).ok,true);
  assert.equal(guarded.patches().length,1);
  for (const raced of [
    make(completed,history,{[reviewId]:'new review'}),
    make(completed,history,{[verifiedId]:'new verification'}),
    make(completed,[...history,event(5,{...marker,content:'prior receipt',revision:digestAzureText('prior receipt')},'Doing')]),
  ]) {
    assert.equal((await raced.invoke(deliveryGuard)).error.code,'state-conflict');
    assert.equal(raced.patches().length,0);
  }
});

test('a board without Approved records Ready on New and discards it after returning to New',async()=>{
  const {['state.ready']:_unused,...values}=settings.values;
  const scoped={...settings,values};
  const initial=story('New');
  const readyMarker={...receipt,content:JSON.stringify({id:storyId})};
  let raw=initial;
  let history=[event(6,undefined,'New')];
  const writes=[];
  const effects={
    read:id=>async()=>ok(id===storyId?raw:task),
    revisions:()=>async()=>ok(history),
    attachment:()=>async()=>ok(requirements),
    patch:(_id,changes)=>async()=>{
      writes.push(changes);
      raw={...raw,rev:7};
      history=[...history,event(7,readyMarker,'New')];
      return ok(raw);
    },
  };
  const invoke=request=>azureWorkItem(scoped,request,effects)();
  const read={operation:'get_work_item',ref:storyId};
  assert.equal((await invoke(read)).value.state,'backlog');
  assert.equal((await invoke({operation:'commit_checkpoint',ref:storyId,from:'backlog',to:'ready',
    checkpoint:readyMarker,expectedScope:azureScopeKey(scoped),activeKind:READY_CHECKPOINT_KIND,evidence:[artifact],
    childIds:[taskId],title:'Original Story',parent:'',descriptionRevision:digestAzureText('')})).value.state,'ready');
  assert.equal(writes.length,1);
  assert.deepEqual(writes[0],[
    {op:'test',path:'/rev',value:6},
    {op:'add',path:'/fields/System.History',value:azureMarker(readyMarker)},
  ]);
  assert.equal((await invoke(read)).value.state,'ready');
  raw={...raw,rev:9};
  history=[...history,event(8,undefined,'Doing'),event(9,undefined,'New')];
  const reopened=await invoke(read);
  assert.equal(reopened.value.state,'backlog');
  assert.equal(reopened.value.readyCycle,9);
});

test('approved Azure activation writes only mapped state and separate activity evidence',async(t)=>{
  const checkpoint={kind:'upf-activation-checkpoint',title:'CWP tracker activation',
    revision:'sha256:'+'b'.repeat(64),content:JSON.stringify({id:storyId,originId:taskId})};
  const {invoke,patches}=fake(t,{history:[]});
  const request={operation:'commit_checkpoint',ref:storyId,from:'ready',to:'in_progress',
    expectedScope:azureScopeKey(settings),expectedKind:'user_story',expectedProviderRevision:6,checkpoint,evidence:[],
    activeKind:checkpoint.kind,title:'Original Story',parent:'',descriptionRevision:digestAzureText('')};
  const denied=await invoke({...request,expectedScope:'different'});
  assert.equal(denied.ok,false);
  assert.equal((await invoke({...request,expectedProviderRevision:5})).error.code,'state-conflict');
  assert.deepEqual(patches(),[]);
  assert.equal((await invoke(request)).ok,true);
  assert.deepEqual(patches()[0].args.updates,[
    {op:'test',path:'/rev',value:6},
    {op:'add',path:'/fields/System.State',value:'Doing'},
    {op:'add',path:'/fields/System.History',value:azureMarker(checkpoint)},
  ]);
});

test('Azure exposes Start and activity receipts written within the current Active cycle',async()=>{
  const activity={kind:'upf-activation-checkpoint',title:'CWP tracker activation',
    revision:digestAzureText('activation'),content:JSON.stringify({id:storyId,originId:taskId})};
  const oldStart={kind:START_CHECKPOINT_KIND,title:'Old Start',revision:digestAzureText('old'),content:'{}'};
  const initial={...story('Doing'),rev:9};
  const history=[event(4,oldStart,'Doing'),event(5,undefined,'New'),event(6,receipt,'Committed'),
    event(7,undefined,'Doing'),event(8,activity,'Doing'),event(9,undefined,'Doing')];
  const readyToStart={...start,expectedState:'in_progress'};
  const patches=[];
  const invoke=(item,audit,request)=>azureWorkItem(settings,request,{
    read:ref=>async()=>ok(ref===storyId?item:task),
    revisions:()=>async()=>ok(audit),
    attachment:()=>async()=>ok(requirements),
    patch:(_ref,updates)=>async()=>{
      patches.push(updates);
      return ok({...item,rev:item.rev+1});
    },
  })();
  assert.equal((await invoke(initial,history,readyToStart)).ok,true);
  const serialized=patches[0].at(-1).value;
  const marker=JSON.parse(Buffer.from(serialized.split(':')[1],'base64url'));
  const read={operation:'list_artifacts',ref:storyId};
  const current=await invoke({...initial,rev:10},[...history,event(10,marker,'Doing')],read);
  assert.deepEqual(current.value.items.filter(({kind})=>kind===START_CHECKPOINT_KIND),[marker]);
  assert.equal(current.value.items.some(({revision})=>revision===activity.revision),true);
});
