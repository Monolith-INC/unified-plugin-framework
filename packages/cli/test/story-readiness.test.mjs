import assert from 'node:assert/strict';
import test from 'node:test';
import { readinessService } from '../dist/story-readiness.js';
import { nativeStartService } from '../dist/native-start.js';

const root=process.cwd();
const ok=(value)=>({ok:true,value});
const no=(code)=>({ok:false,error:{code,message:code,recovery:'Retry with current evidence.'}});

test('Ready approval delegates the exact preview and never treats rejection as success',async()=>{
  const calls=[];
  const snapshot={id:'S-1',state:'backlog',files:[{path:'a',action:'modify'}],coverage:[],artifacts:[]};
  const service=readinessService(async(_root,name,args)=>{
    calls.push({name,args});
    return name==='tracker_preview_story_ready' ? ok({snapshot,approvalDigest:'digest'})
      : args.approvalDigest==='digest' ? ok({kind:'story-ready-confirmed',id:'S-1',approvalDigest:'digest'}) : no('readiness_changed');
  });
  const input={id:'S-1',artifacts:{},files:snapshot.files,coverage:[]};
  assert.equal((await service.verify(root,input)).value.kind,'story-ready-preview');
  assert.deepEqual(calls.map(({name})=>name),['tracker_preview_story_ready']);
  assert.equal((await service.verify(root,input,'wrong')).ok,false);
  assert.equal((await service.verify(root,input,'digest')).value.kind,'story-ready-confirmed');
  assert.equal(calls.at(-1).name,'tracker_commit_ready_input');
  assert.equal(calls.at(-1).args.input.ref,'S-1');
});

test('Start refuses a different Story or branch and requires a confirmed receipt',async()=>{
  const plan={id:'S-1',key:'S-1',branch:'user-story/S-1-work'};
  const calls=[];
  const service=nativeStartService(async(_root,name,args)=>{
    calls.push(name);
    return name==='tracker_preview_story_start' ? ok({plan,approvalDigest:'start-digest'})
      : args.branch===plan.branch ? ok({kind:'story-start-confirmed',id:'S-1',branch:plan.branch,readyRevision:'ready-digest'}) : no('start_changed');
  });
  const input={id:'S-1',key:'S-1',branch:plan.branch,readyDigest:'ready-digest'};
  assert.equal((await service.start(root,{...input,branch:'other'},'start-digest')).ok,false);
  assert.deepEqual(calls,['tracker_commit_start_input']);
  assert.equal((await service.start(root,input)).value.kind,'native-start-preview');
  assert.equal((await service.start(root,input,'start-digest')).value.kind,'native-start-confirmed');
});

test('activation cannot report an incomplete provider plan as successful',async()=>{
  const service=nativeStartService(async(_root,_name,args)=>args.expectedPlan===undefined
    ? ok({status:'preview',planId:'plan',items:[]}) : ok({status:'incomplete',planId:'plan'}));
  assert.equal((await service.activate(root,{ref:'S-1'})).value.approvalDigest,'plan');
  assert.equal((await service.activate(root,{ref:'S-1'},'plan')).ok,false);
});
