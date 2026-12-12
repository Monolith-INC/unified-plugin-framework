import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { hostDiscoveryReads } from '../dist/discovery-host-read.js';

const python=process.platform==='win32'?'python':'python3.12';
const make = () => {
  const root = mkdtempSync(join(tmpdir(), 'upf-host-read-'));
  writeFileSync(join(root, '.unified-plugin-framework.json'), JSON.stringify({language:'en', artifactsPath:'docs/work-items',
    tracker:{adapter:'azure_devops', values:{organization:'contoso', project:'Research'}}}));
  mkdirSync(join(root,'.codex'));
  writeFileSync(join(root,'.codex','config.toml'),'[mcp_servers.selected]\ncommand="npx"\nargs=["-y","@azure-devops/mcp@2.11.0","contoso"]\n');
  return {root, host:hostDiscoveryReads(root,python)};
};
const caps = {native:null, canvas:null, reply:true};
const envelope = value => ({content:[{type:'text',text:JSON.stringify(value)}]});
const subject = {id:17, rev:1, url:'https://dev.azure.com/contoso/_apis/wit/workItems/17', fields:{'System.TeamProject':'Research','System.WorkItemType':'Idea','System.State':'New','System.Title':'Example'}};
const respond = (host, root, pending, result) => host.resume({project:root, hostRead:{id:pending.request.id,result}}, 'chat', caps);
const initial = ({root,host}) => host.start({project:root,ref:'https://dev.azure.com/contoso/Research/_workitems/edit/17'},'chat',caps);
const marker = content => {
  const artifact = {kind:'approved-design',title:'Design',content,revision:`sha256:${createHash('sha256').update(content).digest('hex')}`};
  return `UPF-APPROVED-DESIGN-1:${Buffer.from(JSON.stringify(artifact)).toString('base64url')}`;
};
test('host reads the scoped item and revision through the injected connector', async () => {
  const fixture=make();
  const first=await initial(fixture);
  assert.equal(first.kind,'host-read');
  assert.equal(first.request.server,'selected');
  assert.deepEqual(first.request.arguments,{project:'Research',action:'get',id:17,expand:'Relations'});
  const second=await respond(fixture.host,fixture.root,first,envelope(subject));
  assert.equal(second.request.arguments.action,'list_revisions');
  const stale=await respond(fixture.host,fixture.root,first,envelope(subject));
  assert.equal(stale.reason,'stale-host-read');
  const result=await respond(fixture.host,fixture.root,second,envelope([{...subject,fields:{...subject.fields,'System.History':marker('# Design')}}]));
  assert.equal(result.kind,'linked-design-review');
  assert.equal(result.handoff,undefined);
  assert.equal(result.design.content,'# Design');
  assert.equal((await respond(fixture.host,fixture.root,second,envelope([]))).reason,'stale-host-read');
});
test('unmapped source types or states still reach the Discovery choice for the same item', async () => {
  for (const [kind,state] of [['Idea','Active'],['Idea','Exploring'],['User Story','Exploring']]) {
    const fixture=make();
    const item={...subject,fields:{...subject.fields,'System.WorkItemType':kind,'System.State':state}};
    const first=await initial(fixture);
    const next=await respond(fixture.host,fixture.root,first,envelope(item));
    assert.equal(next.kind,'host-read');
    const result=await respond(fixture.host,fixture.root,next,envelope([item]));
    assert.equal(result.kind,'entry-choice');
    assert.equal(result.entry.ref,'17');
    assert.equal(result.entry.source.kind,kind);
    assert.equal(result.entry.source.state,state);
  }
});

test('incomplete history is not an empty design result', async () => {
  const fixture=make();
  const first=await initial(fixture);
  const second=await respond(fixture.host,fixture.root,first,envelope(subject));
  const result=await respond(fixture.host,fixture.root,second,envelope([]));
  assert.equal(result.kind,'recovery');
  assert.equal(result.reason,'invalid-reply');
});
test('a malformed design marker cannot be accepted', async () => {
  const fixture=make();
  const first=await initial(fixture);
  const second=await respond(fixture.host,fixture.root,first,envelope(subject));
  const result=await respond(fixture.host,fixture.root,second,envelope([{...subject,fields:{...subject.fields,'System.History':'UPF-APPROVED-DESIGN-1:broken'}}]));
  assert.equal(result.kind,'recovery');
});

test('the public MCP tool carries a host read to the Discovery choice', async () => {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
  const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
  const { serveEntryHost } = await import('../dist/discovery-runtime.js');
  const {root} = make();
  const [clientTransport,serverTransport] = InMemoryTransport.createLinkedPair();
  const running = serveEntryHost(root,false,undefined,serverTransport,python);
  const client = new Client({name:'test',version:'1'});
  await client.connect(clientTransport);
  const call = async args => (await client.callTool({name:'upf_discovery_entry',arguments:args})).structuredContent;
  const first = await call({project:root,chat:'chat',ref:'https://dev.azure.com/contoso/Research/_workitems/edit/17'});
  assert.equal(first.kind,'host-read');
  const second = await call({project:root,chat:'chat',hostRead:{id:first.request.id,result:envelope(subject)}});
  assert.equal(second.kind,'host-read');
  const final = await call({project:root,chat:'chat',hostRead:{id:second.request.id,result:envelope([subject])}});
  assert.equal(final.kind,'entry-choice');
  writeFileSync(join(root,'.unified-plugin-framework.json'),JSON.stringify({language:'en',artifactsPath:'docs/work-items',
    tracker:{adapter:'azure_devops',values:{organization:'other',project:'Research'}}}));
  for (const ref of [undefined,'17','https://dev.azure.com/other/Research/_workitems/edit/17']) {
    const resumed=await call({project:root,chat:'chat',session:final.state.session,...(ref===undefined ? {} : {ref})});
    assert.equal(resumed.reason,'discovery-reference-mismatch');
  }
  await client.close();
  await running;
});

test('host errors preserve the request and never imply sign-in on timeout or missing tool', async () => {
  const {root,host}=make();
  const first=await initial({root,host});
  for (const failure of ['timeout','unavailable']) {
    const result=await host.resume({project:root,hostRead:{id:first.request.id,failure}},'chat',caps);
    assert.equal(result.reason,failure);
    assert.equal(result.request.id,first.request.id);
  }
  for (const [text, reason] of [
    ['401 authentication required', 'authentication-needed'],
    ['403 access denied', 'permission-denied'],
    ['Unexpected connector response', 'azure-mcp-read'],
  ]) {
    const error=await respond(host,root,first,{isError:true,content:[{type:'text',text}]});
    assert.equal(error.reason,reason);
    assert.equal(error.request.id,first.request.id);
  }
  const next=await respond(host,root,first,envelope(subject));
  assert.equal(next.kind,'host-read');
});

test('wrong item, malformed provider output and missing chat fail closed', async () => {
  const {root,host}=make();
  assert.equal((await host.start({project:root,ref:'17'},undefined,caps)).reason,'missing-chat');
  const first=await initial({root,host});
  assert.equal((await respond(host,root,first,{})).reason,'invalid-reply');
  const result=await respond(host,root,first,envelope({...subject,id:18}));
  assert.equal(result.reason,'invalid-reply');
});

test('competing approved revisions are not selected automatically', async () => {
  const {root,host}=make();
  const first=await initial({root,host});
  const second=await respond(host,root,first,envelope({...subject,rev:2}));
  const rows=[{...subject,fields:{...subject.fields,'System.History':marker('# First')}},
    {...subject,rev:2,fields:{...subject.fields,'System.History':marker('# Second')}}];
  const result=await respond(host,root,second,envelope(rows));
  assert.equal(result.kind,'recovery');
  assert.equal(result.designs.length,2);
});

test('concurrent duplicate continuations produce only one next request', async () => {
  const {root,host}=make();
  const first=await initial({root,host});
  const [a,b]=await Promise.all([respond(host,root,first,envelope(subject)),respond(host,root,first,envelope(subject))]);
  assert.deepEqual([a.kind,b.kind].sort(),['host-read','recovery']);
  assert.equal([a,b].find(item=>item.kind==='recovery').reason,'stale-host-read');
});
test('MCP timeout error results remain timeouts', async () => {
  const {root,host}=make();
  const first=await initial({root,host});
  const result=await respond(host,root,first,{isError:true,content:[{type:'text',text:'timed out awaiting tools/call after 300s'}]});
  assert.equal(result.reason,'timeout');
});

test('interrupted recognized attachment stays unresolved', async () => {
  const {root,host}=make();
  const attachment='f0eb7e54-172d-4b03-a261-a424789513cb';
  const item={...subject,relations:[{rel:'AttachedFile',url:`https://dev.azure.com/contoso/_apis/wit/attachments/${attachment}`,attributes:{name:'requirements.md'}}]};
  const first=await initial({root,host});
  const second=await respond(host,root,first,envelope(item));
  const third=await respond(host,root,second,envelope([subject]));
  assert.equal(third.request.name,'wit_work_item_attachment');
  const result=await host.resume({project:root,hostRead:{id:third.request.id,failure:'timeout'}},'chat',caps);
  assert.equal(result.reason,'timeout');
  assert.equal(result.request.id,third.request.id);
});

test('a forged design digest cannot create an approval', async () => {
  const {root,host}=make();
  const first=await initial({root,host});
  const second=await respond(host,root,first,envelope(subject));
  const forged={kind:'approved-design',title:'Forged',content:'changed',revision:`sha256:${'0'.repeat(64)}`};
  const value=`UPF-APPROVED-DESIGN-1:${Buffer.from(JSON.stringify(forged)).toString('base64url')}`;
  const result=await respond(host,root,second,envelope([{...subject,fields:{...subject.fields,'System.History':value}}]));
  assert.equal(result.kind,'recovery');
});

test('public host validates scope and returns a content-bound linked design without writes', async () => {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
  const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
  const { serveEntryHost } = await import('../dist/discovery-runtime.js');
  const {root} = make();
  const [clientTransport,serverTransport] = InMemoryTransport.createLinkedPair();
  const running = serveEntryHost(root,false,undefined,serverTransport,python);
  const client = new Client({name:'test',version:'1'});
  await client.connect(clientTransport);
  const call = async args => (await client.callTool({name:'upf_discovery_entry',arguments:args})).structuredContent;
  const foreign=await call({project:root,chat:'chat',ref:'https://dev.azure.com/other/Research/_workitems/edit/17'});
  assert.equal(foreign.kind,'recovery');
  const first=await call({project:root,chat:'chat',ref:'https://dev.azure.com/contoso/Research/_workitems/edit/17'});
  const second=await call({project:root,chat:'chat',hostRead:{id:first.request.id,result:envelope(subject)}});
  assert.deepEqual([first.request.name,second.request.name],['wit_work_item','wit_work_item']);
  assert.deepEqual([first.request.arguments.action,second.request.arguments.action],['get','list_revisions']);
  const final=await call({project:root,chat:'chat',hostRead:{id:second.request.id,result:envelope([{...subject,fields:{...subject.fields,'System.History':marker('# Approved')}}])}});
  assert.equal(final.kind,'linked-design-review');
  assert.equal(final.handoff,undefined);
  assert.equal(final.design.content,'# Approved');
  assert.equal(final.design.revision,`sha256:${createHash('sha256').update('# Approved').digest('hex')}`);
  await client.close();
  await running;
});

test('selects only the exact scoped project registration',async()=>{
  const {root,host}=make();
  const path=join(root,'.codex','config.toml');
  writeFileSync(path,'[mcp_servers.foreign]\ncommand="npx"\nargs=["-y","@azure-devops/mcp@2.11.0","other"]\n[mcp_servers.selected]\ncommand="npx"\nargs=["-y","@azure-devops/mcp@2.11.0","contoso"]\n');
  const first=await initial({root,host});
  assert.equal(first.request.server,'selected');
  writeFileSync(path,'[mcp_servers.foreign]\ncommand="npx"\nargs=["-y","@azure-devops/mcp@2.11.0","other"]\n');
  const blocked=await host.resume({project:root,hostRead:{id:first.request.id,failure:'timeout'}},'chat',caps);
  assert.equal(blocked.reason,'host-connector-unverified');
  assert.equal(blocked.request,undefined);
});

test('wrong-organization response does not reach history', async()=>{
  const {root,host}=make();
  const first=await initial({root,host});
  const result=await respond(host,root,first,envelope({...subject,url:'https://dev.azure.com/foreign/_apis/wit/workitems/17'}));
  assert.equal(result.reason,'outside-project');
  assert.equal(result.request.arguments.action,'get');
});

test('invalid history is reissued before a valid attachment is requested',async()=>{
  const {root,host}=make();
  const first=await initial({root,host});
  const rel={rel:'AttachedFile',url:'https://dev.azure.com/contoso/_apis/wit/attachments/11111111-1111-1111-1111-111111111111',attributes:{name:'requirements.md'}};
  const history=await respond(host,root,first,envelope({...subject,relations:[rel]}));
  const retry=await respond(host,root,history,envelope([{...subject,rev:0}]));
  assert.equal(retry.reason,'invalid-reply');
  assert.equal(retry.request.arguments.action,'list_revisions');
  const attachment=await respond(host,root,retry,envelope([subject]));
  assert.equal(attachment.request.name,'wit_work_item_attachment');
});

test('a bad marker on a full first history page retries that page',async()=>{
  const {root,host}=make();
  const first=await initial({root,host});
  const history=await respond(host,root,first,envelope({...subject,rev:201}));
  const page=Array.from({length:200},(_,i)=>({...subject,rev:i+1}));
  page[15]={...page[15],fields:{...subject.fields,'System.History':'UPF-APPROVED-DESIGN-1:invalid'}};
  const retry=await respond(host,root,history,envelope(page));
  assert.equal(retry.reason,'invalid-json');
  assert.equal(retry.request.arguments.skip,0);
  const next=await respond(host,root,retry,envelope(Array.from({length:200},(_,i)=>({...subject,rev:i+1}))));
  assert.equal(next.request.arguments.skip,200);
});

test('the hosted item must return organization evidence',async()=>{
  const {root,host}=make();
  const first=await initial({root,host});
  const result=await respond(host,root,first,envelope({...subject,url:undefined}));
  assert.equal(result.reason,'outside-project');
  assert.equal(result.request.arguments.action,'get');
});
