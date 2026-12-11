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
  writeFileSync(join(root,'proof.txt'),'Exact reviewed fixture content\n');
  git('add','proof.txt');
  git('commit','-qm','Reviewed fixture work');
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
  assert.match(run({...input,pullRequest:{id:'42029',sourceRef:'refs/heads/user-story/0005-closeout'}}).error.message,/Local closeout requires/);
  assert.equal(readFileSync(store,'utf8'),original);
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

const azureFixture=(t,{cleanup=false}={})=>{
  const root=mkdtempSync(join(tmpdir(),'upf-azure-closeout-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const git=(...args)=>execFileSync('git',['-c','user.name=UPF tests','-c','user.email=tests@example.test',...args],
    {cwd:root,encoding:'utf8'}).trim();
  const gitCommand=execFileSync('which',['git'],{encoding:'utf8'}).trim();
  git('init','-q','-b','develop');
  if(cleanup){
    mkdirSync(join(root,'policy'));
    mkdirSync(join(root,'docs','framework-fixture-drafts'),{recursive:true});
    writeFileSync(join(root,'policy','draft-cleanup.txt'),'# Owned by the target branch\ndocs/framework-fixture-drafts/\n');
    writeFileSync(join(root,'docs','framework-fixture-drafts','keep.md'),'Already present in the target.\n');
    git('add','policy/draft-cleanup.txt','docs/framework-fixture-drafts/keep.md');
  }
  git('commit','-qm','Fixture base','--allow-empty');
  const baseSha=git('rev-parse','HEAD');
  git('switch','-qc','user-story/1042-closeout');
  writeFileSync(join(root,'proof.txt'),'Exact reviewed fixture content\n');
  git('add','proof.txt');
  if(cleanup){
    writeFileSync(join(root,'docs','framework-fixture-drafts','draft.md'),'Draft added only by the feature.\n');
    git('add','docs/framework-fixture-drafts/draft.md');
  }
  git('commit','-qm','Reviewed fixture work');
  const reviewedSha=git('rev-parse','HEAD');
  const id='1042';
  const verify=artifact('implementation-verification',{id,revision:reviewedSha,result:'passed'});
  const review=artifact('requirements-review',{id,revision:reviewedSha,verification:verify.revision,decision:'accepted'});
  const destination='refs/upf-fixture-delivery/1042-closeout';
  const input={id,destination,baseSha,reviewedSha,landedSha:reviewedSha,review:review.revision,verification:verify.revision};
  const settings=join(root,'.unified-plugin-framework.json');
  const config={schemaVersion:1,language:'en',artifactsPath:'docs',tracker:{adapter:'azure_devops',
    values:{organization:'fixture-org',project:'Fixture Project','delivery.fixtureRef':destination,...(cleanup?{'delivery.cleanupPolicyPath':'policy/draft-cleanup.txt'}:{})}}};
  writeFileSync(settings,JSON.stringify(config));
  const store=join(root,'azure.json');
  const prefix='https://dev.azure.com/fixture-org/_apis/wit/attachments/';
  const verificationId='e9b83897-6d24-461a-8b2f-6deb9ab50433';
  const reviewId='6452d83a-e092-422b-a013-e7789ad3d538';
  const provider={item:{id:Number(id),rev:8,fields:{
    'System.TeamProject':'Fixture Project','System.WorkItemType':'User Story','System.Title':'Synthetic Story','System.State':'Active',
    'System.Description':'Approved story scope',
  }, relations:[{rel:'AttachedFile',url:prefix+verificationId,attributes:{name:'implementation-verification.json'}},
    {rel:'AttachedFile',url:prefix+reviewId,attributes:{name:'requirements-review.json'}}]},
  history:[{id:Number(id),rev:8,fields:{'System.State':'Active'}}],
  files:{[verificationId]:verify.content,[reviewId]:review.content},writes:[]};
  const put=(value)=>writeFileSync(store,JSON.stringify(value));
  const get=()=>JSON.parse(readFileSync(store,'utf8'));
  put(provider);
  const bin=join(root,'bin'); mkdirSync(bin);
  writeFileSync(join(bin,'npx'),`#!${process.execPath}
const assert=require('node:assert/strict'), fs=require('node:fs'), readline=require('node:readline');
const path=${JSON.stringify(store)};
assert.deepEqual(process.argv.slice(2),['-y','@azure-devops/mcp@2.11.0','fixture-org','--authentication','interactive','--domains','work-items','repositories']);
function json(value){return {content:[{type:'text',text:JSON.stringify(value)}]};}
function tool({name,arguments:a}) {
  const saved=JSON.parse(fs.readFileSync(path,'utf8'));
  assert.equal(a.project,'Fixture Project');
  if (name==='repo_pull_request'){
    assert.deepEqual(a,{action:'get',repositoryId:'FixtureRepo',project:'Fixture Project',pullRequestId:42029,includeWorkItemRefs:true});
    return json(saved.pullRequest);
  }
  if (name==='wit_work_item_attachment') {
    assert.equal(typeof saved.files[a.attachmentId],'string');
    return {content:[{type:'resource',resource:{uri:'fixture://attachment',mimeType:'application/json',blob:Buffer.from(saved.files[a.attachmentId]).toString('base64')}}]};
  }
  if (a.action==='list_revisions') {assert.equal(a.workItemId,saved.item.id);return json(saved.history);}
  assert.equal(a.id,saved.item.id);
  if (a.action==='get') return json(saved.item);
  assert.equal(name,'wit_work_item_write');assert.equal(a.action,'update');
  const [guard,state,history]=a.updates;
  assert.deepEqual(guard,{op:'test',path:'/rev',value:saved.item.rev});
  assert.deepEqual(state,{op:'add',path:'/fields/System.State',value:'Closed'});
  assert.equal(history.path,'/fields/System.History');
  saved.writes.push(a);
  if (saved.rejectPatch) {
    fs.writeFileSync(path,JSON.stringify(saved));
    return {isError:true,content:[{type:'text',text:'412 stale revision'}]};
  }
  saved.item.rev+=1;
  saved.item.fields['System.State']=state.value;
  saved.history.push({id:saved.item.id,rev:saved.item.rev,fields:{'System.State':state.value,'System.History':history.value}});
  fs.writeFileSync(path,JSON.stringify(saved));
  return json(saved.item);
}
readline.createInterface({input:process.stdin}).on('line',line=>{
  const request=JSON.parse(line);if (request.id===undefined) return;
  const result=request.method==='initialize'
    ? {protocolVersion:request.params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'fake',version:'1'}}
    : tool(request.params);
  console.log(JSON.stringify({jsonrpc:'2.0',id:request.id,result}));
});
`,{mode:0o700});
  const lsRemote=join(root,'remote-head');
  writeFileSync(join(bin,'git'),`#!/bin/sh
if [ "$1" = ls-remote ]; then
  test "$2" = --exit-code && test "$3" = 'git@ssh.dev.azure.com:v3/fixture-org/Fixture%20Project/FixtureRepo' || exit 88
  case "$4" in refs/heads/develop|refs/heads/feature/1030-fixture) ;; *) exit 88 ;; esac
  printf '%s\\t%s\\n' "$(cat '${lsRemote}')" "$4"
else
  exec '${gitCommand}' "$@"
fi
`,{mode:0o700});
  const run=(value=input,approval,command='closeout-delivery')=>{
    const file=join(root,'closeout.json');
    writeFileSync(file,JSON.stringify(value));
    const call=spawnSync(process.execPath,[cli,'project',command,'--input',file,
      ...(approval===undefined?[]:['--approve-digest',approval])],{cwd:root,encoding:'utf8',env:{...process.env,PATH:bin+':'+process.env.PATH}});
    assert.ok(call.stdout,call.stderr);
    const result=JSON.parse(call.stdout);
    assert.equal(call.status,result.ok?0:1);
    return result;
  };
  const landFixture=()=>{
    git('update-ref','--create-reflog',destination,baseSha);
    git('update-ref','-m','upf-delivery:'+input.review,destination,reviewedSha,baseSha);
  };
  return {root,run,input,git,put,get,provider,landFixture,reviewId,lsRemote,settings,config};
};

test('Azure closeout needs exact landed evidence and approval, then closes and recovers the same Story', {skip:process.platform==='win32'}, (t)=>{
  const {run,input,get,landFixture}=azureFixture(t);
  assert.match(run().error.message,/approved local delivery ref/);
  assert.equal(run(input,undefined,'closeout-local-delivery').ok,false);
  assert.equal(get().writes.length,0);
  landFixture();
  const preview=run().value;
  assert.equal(preview.kind,'azure-delivery-preview');
  assert.equal(preview.id,input.id);
  assert.equal(run(input,'wrong').ok,false);
  assert.equal(get().writes.length,0);
  const result=run(input,preview.approvalDigest);
  assert.equal(result.value.kind,'azure-delivery-closed');
  assert.equal(result.value.id,input.id);
  assert.equal(get().item.fields['System.State'],'Closed');
  assert.equal(get().writes.length,1);
  assert.deepEqual(run(input,preview.approvalDigest),result);
  assert.equal(get().writes.length,1);
});

test('Azure closeout refuses stale review and cross-project origin; a provider conflict is not replayed', {skip:process.platform==='win32'}, (t)=>{
  const {run,input,get,put,provider,git,reviewId,landFixture}=azureFixture(t);
  landFixture();
  const {approvalDigest}=run().value;
  put({...provider,files:{...provider.files,[reviewId]:provider.files[reviewId]+' '}});
  assert.equal(run(input,approvalDigest).ok,false);
  assert.equal(get().writes.length,0);
  git('remote','add','origin','git@ssh.dev.azure.com:v3/fixture-org/AnotherProject/FixtureRepo');
  put(provider);
  assert.match(run({...input,destination:'refs/heads/develop'}).error.message,/does not match the configured Azure Boards/);
  put({...provider,rejectPatch:true});
  assert.equal(run(input,approvalDigest).error.code,'state-conflict');
  assert.equal(get().item.fields['System.State'],'Active');
  assert.equal(get().writes.length,1);
});

test('Azure origin delivery reads the scoped remote branch and verifies it contains the reviewed commit',
  {skip:process.platform==='win32'},(t)=>{
    const {run,input,get,git,lsRemote}=azureFixture(t);
    git('remote','add','origin','git@ssh.dev.azure.com:v3/fixture-org/Fixture%20Project/FixtureRepo');
    const delivery={...input,destination:'refs/heads/develop'};
    writeFileSync(lsRemote,input.baseSha);
    assert.match(run(delivery).error.message,/does not contain the claimed landed/);
    writeFileSync(lsRemote,input.landedSha);
    const preview=run(delivery).value;
    assert.equal(preview.kind,'azure-delivery-preview');
    assert.equal(preview.destination,'refs/heads/develop');
    assert.deepEqual(JSON.parse(preview.repository),['fixture-org','Fixture Project','FixtureRepo']);
    assert.equal(get().writes.length,0);
  });

test('Azure fixture closeout rejects an undeclared fixture or a landed tree that drops the reviewed change', {skip:process.platform==='win32'}, (t)=>{
  const {run,input,git,get,landFixture,settings,config}=azureFixture(t);
  landFixture();
  const {['delivery.fixtureRef']:_unused,...values}=config.tracker.values;
  writeFileSync(settings,JSON.stringify({...config,tracker:{...config.tracker,values}}));
  assert.match(run().error.message,/configured local delivery ref/);
  writeFileSync(settings,JSON.stringify(config));
  git('revert','--no-edit',input.reviewedSha);
  const landedSha=git('rev-parse','HEAD');
  git('update-ref','--create-reflog','-m','upf-delivery:'+input.review,input.destination,landedSha);
  assert.match(run({...input,landedSha}).error.message,/differs from the reviewed tree/);
  assert.equal(get().writes.length,0);
});

test('Azure squash closeout uses scoped PR proof and preserves one exact Story across preview, write and recovery',
  {skip:process.platform==='win32'},(t)=>{
  const {run,input,get,git,put,provider,lsRemote}=azureFixture(t);
  git('remote','add','origin','git@ssh.dev.azure.com:v3/fixture-org/Fixture%20Project/FixtureRepo');
  const landedSha=git('commit-tree',input.reviewedSha+'^{tree}','-p',input.baseSha,'-m','Azure squash result');
  const request={...input,landedSha,destination:'refs/heads/develop',
    pullRequest:{id:'42029',sourceRef:'refs/heads/user-story/1042-closeout'}};
  writeFileSync(lsRemote,landedSha);
  const pullRequest={pullRequestId:42029,status:3,mergeStatus:3,completionOptions:{mergeStrategy:2},
    repository:{name:'FixtureRepo',id:'12345678-1234-1234-1234-1234567890ab',project:{name:'Fixture Project'}},
    targetRefName:request.destination,sourceRefName:request.pullRequest.sourceRef,
    lastMergeSourceCommit:{commitId:input.reviewedSha},lastMergeTargetCommit:{commitId:input.baseSha},
    lastMergeCommit:{commitId:landedSha},workItemRefs:[{id:input.id}]};
  put({...provider,pullRequest});
  assert.equal(run({...request,pullRequest:undefined}).ok,false);
  assert.match(run({...request,destination:'refs/heads/unapproved'}).error.message,/approved source and destination branches/);
  assert.match(run({...request,pullRequest:{...request.pullRequest,id:'not-a-number'}}).error.message,/exact numeric Azure PR ID/);
  assert.equal(get().writes.length,0);
  const preview=run(request);
  assert.equal(preview.ok,true,JSON.stringify(preview));
  assert.equal(preview.value.squash.landedSha,landedSha);
  assert.equal(preview.value.squash.pullRequestId,'42029');
  for(const changed of [{workItemRefs:[{id:'99'}]},{lastMergeSourceCommit:{commitId:input.baseSha}},
    {lastMergeCommit:{commitId:input.reviewedSha}},{status:1},{completionOptions:{mergeStrategy:1}},
    {targetRefName:'refs/heads/main'}]){
    put({...provider,pullRequest:{...pullRequest,...changed}});
    assert.equal(run(request,preview.value.approvalDigest).ok,false);
    assert.equal(get().writes.length,0);
  }
  put({...provider,pullRequest});
  const closed=run(request,preview.value.approvalDigest);
  assert.equal(closed.value.id,input.id);
  assert.equal(get().writes.length,1);
  assert.deepEqual(run(request,preview.value.approvalDigest),closed);
  assert.equal(get().writes.length,1);
});

test('Story-to-Feature squash allows target-approved branch draft cleanup but not application or target-owned deletions',
  {skip:process.platform==='win32'},(t)=>{
  const {run,input,get,git,put,provider,lsRemote,settings,config}=azureFixture(t,{cleanup:true});
  git('remote','add','origin','git@ssh.dev.azure.com:v3/fixture-org/Fixture%20Project/FixtureRepo');
  const sourceRef='refs/heads/user-story/1042-closeout';
  const destination='refs/heads/feature/1030-fixture';
  const testSource=(sourceSha)=>{
    const landedSha=git('commit-tree',sourceSha+'^{tree}','-p',input.baseSha,'-m','Azure squash result');
    writeFileSync(lsRemote,landedSha);
    put({...provider,pullRequest:{pullRequestId:42029,status:3,mergeStatus:3,completionOptions:{mergeStrategy:2},
      repository:{name:'FixtureRepo',id:'12345678-1234-1234-1234-1234567890ab',project:{name:'Fixture Project'}},
      targetRefName:destination,sourceRefName:sourceRef,workItemRefs:[{id:input.id}],
      lastMergeSourceCommit:{commitId:sourceSha},lastMergeTargetCommit:{commitId:input.baseSha},lastMergeCommit:{commitId:landedSha}}});
    return run({...input,landedSha,destination,pullRequest:{id:'42029',sourceRef}});
  };
  git('rm','docs/framework-fixture-drafts/draft.md');
  git('commit','-qm','Remove only branch-added framework draft');
  const good=git('rev-parse','HEAD');
  const preview=testSource(good);
  assert.equal(preview.ok,true,JSON.stringify(preview));
  assert.equal(preview.value.squash.sourceSha,good);
  assert.equal(preview.value.squash.cleanupPolicy,'policy/draft-cleanup.txt');
  const {['delivery.cleanupPolicyPath']:_omitted,...values}=config.tracker.values;
  writeFileSync(settings,JSON.stringify({...config,tracker:{...config.tracker,values}}));
  assert.match(testSource(good).error.message,/more than approved framework-draft cleanup/);
  writeFileSync(settings,JSON.stringify(config));
  git('rm','proof.txt');
  git('commit','-qm','Remove reviewed application content');
  assert.match(testSource(git('rev-parse','HEAD')).error.message,/more than approved framework-draft cleanup/);
  git('switch','-qc','target-owned-cleanup',good);
  git('rm','docs/framework-fixture-drafts/keep.md');
  git('commit','-qm','Remove a pre-existing target draft');
  assert.match(testSource(git('rev-parse','HEAD')).error.message,/more than approved framework-draft cleanup/);
  assert.equal(get().writes.length,0);
});
