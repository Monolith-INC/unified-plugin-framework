import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import test from 'node:test';
import {choiceHtml} from '../dist/discovery-choice-view.js';

const harness=()=>{
  const listeners={};
  const messages=[];
  const node=()=>({
    dataset:{},style:{},hidden:false,children:[],handlers:{},
    append(...children){this.children.push(...children);},
    replaceChildren(...children){this.children=children;},
    addEventListener(name,callback){this.handlers[name]=callback;},
    setAttribute(){},
    querySelectorAll(){return [];},
  });
  const view=node(),status=node(),body=node();
  const document={getElementById:id=>id==='view'?view:status,createElement:node,body,documentElement:{scrollHeight:80}};
  const parent={postMessage(message){messages.push(message);}};
  const script=choiceHtml.match(/<script>([\s\S]*)<\/script>/)[1];
  let id=0;
  runInNewContext(script,{document,parent,crypto:{randomUUID:()=>String(++id)},window:{addEventListener:(name,fn)=>listeners[name]=fn}});
  const deliver=data=>listeners.message({source:parent,data:{jsonrpc:'2.0',...data}});
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  return {view,status,body,messages,deliver,tick};
};

test('answered multi-choice collapses the host resource while continuation is pending',async()=>{
  const h=harness();
  h.deliver({id:'1',result:{}});
  await h.tick();
  h.deliver({method:'ui/notifications/tool-result',params:{structuredContent:{state:{session:'s'},choice:{
    instance:'i',title:'Choose extras',multiple:true,options:[],skipLabel:'Continue',continueLabel:'Select',
  }}}});
  const form=h.view.children[1];
  const actions=form.children[2];
  const skip=actions.children.at(-1);
  skip.handlers.click();
  const submit=h.messages.find(m=>m.method==='tools/call');
  assert.ok(submit);
  h.deliver({id:submit.id,result:{structuredContent:{answerRecorded:true}}});
  await h.tick();
  assert.equal(h.body.dataset.collapsed,'true');
  assert.equal(h.status.hidden,true);
  assert.deepEqual(h.view.children,[]);
  assert.equal(h.messages.findLast(m=>m.method==='ui/notifications/size-changed').params.height,1);
  const message=h.messages.find(m=>m.method==='ui/message');
  assert.ok(message);
  h.deliver({id:message.id,error:{message:'host refused'}});
  await h.tick();
  assert.equal(h.body.dataset.collapsed,undefined);
  assert.match(h.status.textContent,/Choice saved/);
  assert.equal(h.status.hidden,false);
});
