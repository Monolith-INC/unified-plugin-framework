import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { cli } from './discovery-test-project.mjs';
import { activationDestination } from '../dist/activation-approval.js';
import { checkpointGrantEnv, checkpointRequestDigest } from '../dist/checkpoint-capability.js';

test('scoped checkpoint capability permits only the approved request and preserves provider guards',async(t)=>{
  const root=mkdtempSync(join(tmpdir(),'upf-checkpoint-'));
  const settings={schemaVersion:1,language:'en',artifactsPath:'docs',tracker:{adapter:'local',values:{}}};
  const content='REQ-1: Verify';
  const revision='sha256:'+createHash('sha256').update(content).digest('hex');
  const artifact={kind:'requirements',title:'Requirements',revision,content};
  const story={id:'S-1',title:'Story',description:'Description',kind:'user_story',state:'backlog',parent:'',url:'',artifacts:[artifact]};
  const task={id:'T-1',title:'Task',description:'',kind:'task',state:'backlog',parent:'S-1',url:'',artifacts:[]};
  mkdirSync(join(root,'.unified-plugin-framework'));
  writeFileSync(join(root,'.unified-plugin-framework','items.json'),JSON.stringify([story,task]));
  writeFileSync(join(root,'.unified-plugin-framework.json'),JSON.stringify(settings));
  const checkpoint={kind:'upf-ready-checkpoint',title:'Ready',revision:'sha256:'+'a'.repeat(64),content:JSON.stringify({id:'S-1',key:'S-1'})};
  const request={operation:'commit_checkpoint',ref:'S-1',from:'backlog',to:'ready',checkpoint,evidence:[artifact],activeKind:'upf-ready-checkpoint',childIds:['T-1'],title:'Story',parent:'',descriptionRevision:'sha256:'+createHash('sha256').update(story.description).digest('hex')};
  const grant={destination:activationDestination(root,settings),requestDigest:checkpointRequestDigest(request)};
  const client=new Client({name:'checkpoint-test',version:'1'});
  t.after(async()=>{await client.close();rmSync(root,{recursive:true,force:true});});
  await client.connect(new StdioClientTransport({command:process.execPath,args:[cli,'project','serve-native-checkpoint','--project',root],env:{...process.env,[checkpointGrantEnv]:JSON.stringify(grant)},stderr:'pipe'}));
  const call=(value)=>client.callTool({name:'commit_checkpoint',arguments:{request:value}});
  assert.equal((await call({...request,ref:'other'})).isError,true);
  assert.equal((await call({...request,checkpoint:{...checkpoint,content:'changed'}})).isError,true);
  const written=await call(request);
  assert.equal(written.isError,false);
  assert.equal(JSON.parse(written.content[0].text).state,'ready');
  assert.equal((await call(request)).isError,true);
});


test('native Python and UPF compact digest agree on a request larger than an environment string',()=>{
  const request={operation:'transition_work_item',ref:'story',state:'in_progress',expectedReady:{marker:{content:'é 🧪 '+ 'x'.repeat(180_000)},taskIds:['a','b'],title:'Weekly repeat'}};
  const native=execFileSync('python3',['-c','import sys,json,hashlib; print("sha256:"+hashlib.sha256(json.dumps(json.loads(sys.stdin.buffer.read()),sort_keys=True,separators=(",",":"),ensure_ascii=False).encode("utf-8")).hexdigest())'],{input:JSON.stringify(request),encoding:'utf8',env:{...process.env,PYTHONIOENCODING:'cp1252'}}).trim();
  assert.ok(Buffer.byteLength(JSON.stringify(request))>131072);
  assert.equal(checkpointRequestDigest(request),native);
  assert.notEqual(checkpointRequestDigest({...request,ref:'another'}),native);
});
