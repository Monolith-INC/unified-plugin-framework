import assert from 'node:assert/strict';
import test from 'node:test';
import { azureHttpsRead, azureReadUrl, azureWorkItem } from '../dist/azure.js';
import { configure } from '../dist/settings.js';
const settings={adapter:'azure_devops',values:{organization:'contoso',project:'Research Lab'}};
const raw={id:17,fields:{'System.TeamProject':'Research Lab','System.WorkItemType':'User Story','System.State':'Active','System.Title':'Read me'}};
test('Azure setup and item read use the fixed scoped HTTPS endpoint and exact returned identity',async()=>{
  const observed=[];
  const port=url=>async()=>{observed.push(url);return {ok:true,value:raw};};
  assert.equal(configure(null,{language:'en',artifactsPath:'AI_Codex',tracker:settings}).ok,true);
  const result=await azureWorkItem(settings,{operation:'get_work_item',ref:'17'},port)();
  assert.equal(result.value.id,'17');
  assert.equal(result.value.state,'in_progress');
  assert.equal(result.value.kind,'user_story');
  assert.ok(observed.every(url=>url.origin==='https://dev.azure.com'&&url.pathname.includes('/contoso/Research%20Lab/')));
});
test('Azure rejects other projects and unsupported writes without effects',async()=>{
  const out=await azureWorkItem(settings, {operation:'get_work_item',ref:'17'},()=>async()=>({ok:true,value:{...raw,fields:{...raw.fields,'System.TeamProject':'Other'}}}))();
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
  assert.equal((await azureWorkItem(settings, {operation:'get_work_item',ref:'17'},port)()).error.code,'unmapped-state');
  const custom = {...settings,values:{...settings.values,'state.in_progress':'Custom state'}};
  assert.equal((await azureWorkItem(custom, {operation:'get_work_item',ref:'17'},port)()).ok,true);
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

test('Azure runtime scope does not require or save a setup probe ID', async () => {
  const legacy = { ...settings, values:{...settings.values, probeId:'17', 'state.in_progress':'Active'} };
  const result = configure(null,{language:'en',artifactsPath:'AI_Codex',tracker:legacy});
  assert.equal(result.ok,true);
  assert.deepEqual(result.value.tracker.values,{...settings.values,'state.in_progress':'Active'});
  assert.equal((await azureWorkItem(result.value.tracker,{operation:'get_work_item',ref:'17'},
    ()=>async()=>({ok:true,value:raw}))()).value.id,'17');
});

test('project readiness and runtime use the existing Azure item without any tracker writes', async (t) => {
  const {mkdtemp,writeFile,readdir,rm}=await import('node:fs/promises');
  const {tmpdir}=await import('node:os');
  const {join}=await import('node:path');
  const {nodeProjectIO,probeProjectRead}=await import('../dist/node.js');
  const {operate}=await import('../dist/service.js');
  const project=await mkdtemp(join(tmpdir(),'upf-azure-adapter-'));
  t.after(()=>rm(project,{recursive:true,force:true}));
  const config='.unified-plugin-framework.json';
  await writeFile(join(project,config),JSON.stringify({language:'en',artifactsPath:'AI_Codex',tracker:settings}));
  const previous=process.env.AZURE_DEVOPS_PAT;
  t.after(()=>{if (previous===undefined) delete process.env.AZURE_DEVOPS_PAT; else process.env.AZURE_DEVOPS_PAT=previous;});
  delete process.env.AZURE_DEVOPS_PAT;
  const request={operation:'get_work_item',ref:'17'};
  const fetch=t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url.origin,'https://dev.azure.com');
    assert.equal(options.method,'GET');
    return Response.json(raw);
  });
  assert.equal((await probeProjectRead(project)()).error.code,'azure-item-required');
  assert.equal((await operate(nodeProjectIO(project),request)()).error.code,'authentication-needed');
  assert.equal(fetch.mock.callCount(),0);
  process.env.AZURE_DEVOPS_PAT='synthetic-test-credential';
  assert.equal((await operate(nodeProjectIO(project),request)()).value.status,'completed');
  assert.equal((await operate(nodeProjectIO(project),{operation:'transition_work_item',ref:'17',state:'done'})()).error.code,'unsupported-operation');
  assert.equal(fetch.mock.callCount(),1);
  assert.deepEqual(await readdir(project),[config]);
});
