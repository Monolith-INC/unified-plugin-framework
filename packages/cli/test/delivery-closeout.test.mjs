import assert from 'node:assert/strict';
import test from 'node:test';
import { deliveryService } from '../dist/delivery-closeout.js';

const root=process.cwd();
const ok=(value)=>({ok:true,value});
const no=()=>({ok:false,error:{code:'delivery_changed',message:'changed',recovery:'Review again.'}});

test('delivery delegates approval and read-first retry to the workflow gateway',async()=>{
  const calls=[];
  const service=deliveryService(async(_root,name,args)=>{
    calls.push({name,args});
    return name==='tracker_preview_delivery' ? ok({kind:'local-delivery-preview',id:'S-1',approvalDigest:'approved',snapshot:{id:'S-1'}})
      : args.approvalDigest==='approved' ? ok({kind:'local-delivery-closed',id:'S-1',approvalDigest:'approved',landedSha:'landed'}) : no();
  });
  const input={id:'S-1'};
  assert.equal((await service.close(root,input)).value.kind,'local-delivery-preview');
  assert.equal((await service.close(root,input,'wrong')).ok,false);
  assert.equal((await service.close(root,input,'approved')).value.kind,'local-delivery-closed');
  assert.equal(calls.at(-1).name,'tracker_commit_delivery_input');
});

test('delivery receipt verification rejects another Story or a nonlocal provider',async()=>{
  const service=deliveryService(async()=>ok({kind:'delivery-verified',id:'S-1',provider:'azure_devops'}));
  assert.equal((await service.verify(root,'other')).ok,false);
  assert.equal((await service.verify(root,'S-1',undefined,true)).ok,false);
  assert.equal((await service.verify(root,'S-1')).ok,true);
});

test('approved local retry commits directly with the unchanged input and digest',async()=>{
  const calls=[];
  const input={id:'S-1',reviewedSha:'reviewed',verification:'digest'};
  const service=deliveryService(async(_root,name,args)=>{
    calls.push({name,args});
    return name==='tracker_commit_local_delivery_input'
      ? ok({kind:'local-delivery-closed',id:'S-1',approvalDigest:'approved'}) : no();
  });
  assert.equal((await service.close(root,input,'approved',true)).ok,true);
  assert.deepEqual(calls,[{name:'tracker_commit_local_delivery_input',args:{input,approvalDigest:'approved'}}]);
});
