import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { cli } from './discovery-test-project.mjs';

const revision=(content)=>'sha256:'+createHash('sha256').update(content).digest('hex');
const fixture=(t)=>{
  const root=mkdtempSync(join(tmpdir(),'upf-ready-'));
  t.after(()=>rmSync(root,{force:true,recursive:true}));
  const artifacts=Object.entries({'requirements':'SCOPE-1: Show totals.\nSCOPE-2: Keep filtering.','implementation-plan':'Run focused tests.','tech-spec':'Use current list data.'})
    .map(([kind,content])=>({kind,content,title:kind,revision:revision(content)}));
  const story={id:'existing-story',kind:'user_story',state:'backlog',parent:'',title:'Show totals',description:'Verified design',url:'',artifacts};
  const task={id:'known-task',kind:'task',state:'backlog',parent:story.id,title:'Cover counts',description:'Test',url:'',artifacts:[]};
  const dir=join(root,'.unified-plugin-framework');
  mkdirSync(dir);
  const store=join(dir,'items.json');
  writeFileSync(store,JSON.stringify([story,task]));
  writeFileSync(join(root,'.unified-plugin-framework.json'),JSON.stringify({schemaVersion:1,language:'en',artifactsPath:'docs',tracker:{adapter:'local',values:{}}}));
  const original={id:story.id,artifacts:Object.fromEntries(artifacts.map(({kind,revision})=>[kind,revision])),
    files:[{path:'lib/counts.ts',action:'create'}],coverage:[{requirement:'SCOPE-1',task:task.id},{requirement:'SCOPE-2',task:task.id}]};
  const run=(raw,approval)=>{
    const file=join(root,'ready.json');
    writeFileSync(file,JSON.stringify(raw));
    const call=spawnSync(process.execPath,[cli,'project','story-readiness','--input',file,
      ...(approval===undefined?[]:['--approve-digest',approval])],{cwd:root,encoding:'utf8'});
    const output=JSON.parse(call.stdout);
    assert.equal(call.status,output.ok?0:1);
    return output;
  };
  return {run,original,store};
};

test('Ready confirms the same approved Story, retains evidence and replays without creating work',(t)=>{
  const {run,original,store}=fixture(t);
  const before=readFileSync(store,'utf8');
  const preview=run(original).value;
  assert.equal(preview.kind,'story-ready-preview');
  assert.equal(preview.state,'backlog');
  assert.equal(run(original,'wrong-digest').ok,false);
  assert.equal(readFileSync(store,'utf8'),before);
  const ready=run(original,preview.approvalDigest);
  assert.equal(ready.value.kind,'story-ready-confirmed');
  assert.equal(ready.value.id,original.id);
  const bytes=readFileSync(store,'utf8');
  const items=JSON.parse(bytes);
  assert.equal(items.length,2);
  assert.equal(items[0].state,'ready');
  assert.equal(items[0].artifacts.at(-1).kind,'upf-ready-checkpoint');
  assert.deepEqual(run(original,preview.approvalDigest),ready);
  assert.equal(readFileSync(store,'utf8'),bytes);
});

test('Readiness blocks missing specs, foreign Tasks, uncovered requirements, and escaping inventory',(t)=>{
  const {run,original,store}=fixture(t);
  const before=readFileSync(store,'utf8');
  assert.equal(run({...original,artifacts:{...original.artifacts,'tech-spec':revision('wrong')}}).ok,false);
  assert.equal(run({...original,coverage:[{requirement:'SCOPE-1',task:'foreign'}]}).ok,false);
  assert.equal(run({...original,coverage:original.coverage.slice(0,1)}).ok,false);
  assert.equal(run({...original,files:[{path:'../foreign',action:'modify'}]}).ok,false);
  assert.equal(readFileSync(store,'utf8'),before);
});
