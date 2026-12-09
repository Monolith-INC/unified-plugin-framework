import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { cli } from './discovery-test-project.mjs';

const artifact=(kind,proof)=>{
  const content=JSON.stringify(proof);
  return {kind,title:kind,content,revision:'sha256:'+createHash('sha256').update(content).digest('hex')};
};
const fixture=(t)=>{
  const root=mkdtempSync(join(tmpdir(),'upf-closeout-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const git=(...args)=>execFileSync('git',['-c','user.name=UPF tests','-c','user.email=tests@example.test',...args],{cwd:root,encoding:'utf8'}).trim();
  git('init','-q','-b','develop');
  git('commit','-qm','Fixture base','--allow-empty');
  const base=git('rev-parse','HEAD');
  git('switch','-qc','user-story/0005-closeout');
  git('commit','-qm','Reviewed fixture work','--allow-empty');
  const reviewedSha=git('rev-parse','HEAD');
  const destination='refs/upf-fixture-delivery/0005-closeout';
  const id='existing-story';
  const verify=artifact('implementation-verification',{id,revision:reviewedSha,result:'passed'});
  const review=artifact('requirements-review',{id,revision:reviewedSha,verification:verify.revision,decision:'accepted'});
  const item={id,kind:'user_story',state:'in_progress',parent:'',title:'Verified fixture work',description:'Scope',url:'',artifacts:[verify,review]};
  mkdirSync(join(root,'.unified-plugin-framework'));
  const store=join(root,'.unified-plugin-framework','items.json');
  writeFileSync(store,JSON.stringify([item]));
  writeFileSync(join(root,'.unified-plugin-framework.json'),JSON.stringify({schemaVersion:1,language:'en',artifactsPath:'docs',tracker:{adapter:'local',values:{}}}));
  const input={id,destination,baseSha:base,reviewedSha,landedSha:reviewedSha,review:review.revision,verification:verify.revision};
  const run=(value=input,approval)=>{
    const file=join(root,'closeout.json');
    writeFileSync(file,JSON.stringify(value));
    const call=spawnSync(process.execPath,[cli,'project','closeout-local-delivery','--input',file,
      ...(approval===undefined?[]:['--approve-digest',approval])],{cwd:root,encoding:'utf8'});
    const result=JSON.parse(call.stdout);
    assert.equal(call.status,result.ok?0:1);
    return result;
  };
  return {run,store,item,input,git,base};
};

test('local closeout requires actual landing, exact approval and same Story read-back',(t)=>{
  const {run,store,input,git,base}=fixture(t);
  const original=readFileSync(store,'utf8');
  assert.equal(run({...input,destination:"refs/heads/user-story/0005-closeout"}).ok,false);
  assert.equal(run().ok,false);
  git('update-ref',input.destination,base);
  assert.equal(run().ok,false);
  assert.equal(readFileSync(store,'utf8'),original);
  git('update-ref','--create-reflog',input.destination,input.landedSha,base);
  assert.equal(run().ok,false);
  git('update-ref',input.destination,base,input.landedSha);
  git('update-ref','-m','upf-delivery:'+input.review,input.destination,input.landedSha,base);
  const preview=run().value;
  assert.equal(preview.kind,'local-delivery-preview');
  assert.equal(run(input,'wrong').ok,false);
  assert.equal(readFileSync(store,'utf8'),original);
  const closed=run(input,preview.approvalDigest);
  assert.equal(closed.value.kind,'local-delivery-closed');
  assert.equal(closed.value.id,input.id);
  const bytes=readFileSync(store,'utf8');
  assert.equal(JSON.parse(bytes)[0].state,'done');
  assert.deepEqual(run(input,preview.approvalDigest),closed);
  assert.equal(readFileSync(store,'utf8'),bytes);
});

test('a superseding rejected review blocks closeout even if the old review and ref still exist',(t)=>{
  const {run,store,item,input,git}=fixture(t);
  git('update-ref','--create-reflog',input.destination,input.baseSha);
  git('update-ref','-m','upf-delivery:'+input.review,input.destination,input.landedSha,input.baseSha);
  const preview=run().value;
  const stale=JSON.stringify([{...item,artifacts:[...item.artifacts,artifact('requirements-review',
    {id:input.id,revision:input.reviewedSha,verification:input.verification,decision:'rejected'})]}]);
  writeFileSync(store,stale);
  assert.equal(run(input,preview.approvalDigest).ok,false);
  assert.equal(readFileSync(store,'utf8'),stale);
});
