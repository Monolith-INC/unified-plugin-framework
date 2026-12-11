import assert from 'node:assert/strict';
import test from 'node:test';
import { azureHttpsRead, azureProbe, azureReadUrl, azureWorkItem } from '../dist/azure.js';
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

test('switching providers does not inherit the other provider’s scope, field mappings or credential configuration',()=>{
  const legacy={language:'en',artifactsPath:'docs',tracker:{adapter:'linear',
    values:{'kind.user_story':'Linear label',team:'11111111-1111-4111-8111-111111111111'},
    connection:{url:'https://mcp.linear.app/mcp',tokenEnv:'MY_LINEAR_TOKEN'}}};
  const applied=configure(legacy,{tracker:settings});
  assert.deepEqual(applied.value.tracker,settings);
  const switched=configure(applied.value,{tracker:{adapter:'local',values:{}}});
  assert.deepEqual(switched.value.tracker,{adapter:'local',values:{}});
});

test('Azure setup cannot mark an existing item verified if the tracker cannot map it', async () => {
  const port = () => async () => ({ok:true,value:{...raw,fields:{...raw.fields,'System.State':'Custom state'}}});
  assert.equal((await azureProbe(settings,port)()).error.code,'unmapped-state');
  const custom = {...settings,values:{...settings.values,'state.in_progress':'Custom state'}};
  assert.equal((await azureProbe(custom,port)()).ok,true);
});

test('Azure HTTP port applies read-only request policy and safe provider error mapping', async () => {
  const target = azureReadUrl(settings,'17').value;
  const noRequest = async () => assert.fail('unexpected request');
  assert.equal((await azureHttpsRead('',noRequest)(target)()).error.code,'authentication-needed');
  assert.equal((await azureHttpsRead('fixture',noRequest)(new URL('https://example.test'))()).error.code,'invalid-request');
  const response = await azureHttpsRead('fixture', async (url, input) => {
    assert.equal(url,target);
    assert.equal(input.method,'GET');
    assert.equal(input.redirect,'error');
    assert.equal(input.headers.Authorization,`Basic ${Buffer.from(':fixture').toString('base64')}`);
    assert.ok(input.signal instanceof AbortSignal);
    return Response.json(raw);
  })(target)();
  assert.deepEqual(response,{ok:true,value:raw});
  for (const [status,code] of [[401,'authentication-needed'],[403,'authentication-needed'],[404,'not-found'],[500,'tracker-error']]) {
    const read = azureHttpsRead('fixture', async () => new Response('private response contents',{status}));
    const reply = await read(target)();
    assert.equal(reply.error.code,code);
    assert.doesNotMatch(JSON.stringify(reply),/private response contents/);
  }
  assert.equal((await azureHttpsRead('fixture',async () => new Response('not JSON'))(target)()).error.code,'invalid-reply');
  assert.equal((await azureHttpsRead('fixture',async () => {throw new Error('not public');})(target)()).error.code,'connection-unavailable');
});
