import assert from 'node:assert/strict';
import test from 'node:test';
import { azureWorkItem } from '../dist/azure.js';
import { azureMcpEffects } from '../dist/azure-mcp.js';
import { ok,fail } from '../dist/model.js';
import { azureMarker, azureScopeKey, digestAzureText } from '../dist/azure-evidence.js';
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
const start={operation:'transition_work_item',ref:storyId,state:'in_progress',expectedState:'ready',expectedReady:{
  expectedScope:azureScopeKey(settings),receipt,artifacts:[artifact],taskIds:[taskId],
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
