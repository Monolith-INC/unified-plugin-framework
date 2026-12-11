import assert from 'node:assert/strict';
import test from 'node:test';
import { azureProbe, azureReadUrl, azureWorkItem } from '../dist/azure.js';
import { configure } from '../dist/settings.js';
const settings={adapter:'azure_devops',values:{organization:'contoso',project:'Research Lab',probeId:'17'}};
const raw={id:17,fields:{'System.TeamProject':'Research Lab','System.WorkItemType':'User Story','System.State':'Active','System.Title':'Read me'}};
test('Azure setup and item read use the fixed scoped HTTPS endpoint and exact returned identity',async()=>{
  const observed=[];
  const port=url=>async()=>{observed.push(url);return {ok:true,value:raw};};
  assert.equal(configure(null,{language:'en',artifactsPath:'AI_Codex',tracker:settings}).ok,true);
  assert.equal((await azureProbe(settings,port)()).ok,true);
  const result=await azureWorkItem(settings,{operation:'get_work_item',ref:'17'},port)();
  assert.equal(result.value.id,'17');
  assert.equal(result.value.state,'in_progress');
  assert.equal(result.value.kind,'user_story');
  assert.ok(observed.every(url=>url.origin==='https://dev.azure.com'&&url.pathname.includes('/contoso/Research%20Lab/')));
});
test('Azure rejects other projects and unsupported writes without effects',async()=>{
  const out=await azureProbe(settings,()=>async()=>({ok:true,value:{...raw,fields:{...raw.fields,'System.TeamProject':'Other'}}}))();
  assert.equal(out.error.code,'outside-project');
  const denied=await azureWorkItem(settings,{operation:'transition_work_item',ref:'17',state:'done'},()=>assert.fail('unexpected connector call'))();
  assert.equal(denied.error.code,'unsupported-operation');
  assert.equal(azureReadUrl(settings,'../other').ok,false);
});
