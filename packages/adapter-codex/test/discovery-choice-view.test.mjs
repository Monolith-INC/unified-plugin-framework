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

const publication = {approvalDigest:'sha256:'+'a'.repeat(64),destination:{project:'/fixture',board:'AI_Codex/Tickets'},items:[
  {ref:'feature',kind:'feature',parent:null,title:'Optional dates'},
  {ref:'story',kind:'user_story',parent:'feature',title:'Manage due dates'},
  {ref:'task',kind:'task',parent:'story',title:'Add picker'},
]};
const publicationHarness=async()=>{
  const h=harness(); h.deliver({id:'1',result:{}}); await h.tick();
  h.deliver({method:'ui/notifications/tool-result',params:{structuredContent:{state:{session:'s'},choice:{instance:'p',title:'Publish 3 work items to local board',
    publication,options:[{key:'apply',label:'Publish 3 work items to local board'},{key:'reject',label:'Keep drafts locally'}]}}}});
  const panel=h.view.children[0];
  const [title,explanation,destination,tree,actions,notice,details]=panel.children;
  return {h,title,explanation,destination,tree,actions,notice,details};
};
test('publication presents hierarchy and destination, then performs one direct decision and displays native read-back',async()=>{
  const {h,title,explanation,destination,tree,actions,notice,details}=await publicationHarness();
  assert.equal(title.textContent,'Publish 3 work items to local board');
  assert.match(explanation.textContent,/does not mark a Story Ready or Start/);
  assert.match(destination.children[2].textContent,/AI_Codex\/Tickets/);
  assert.match(tree.children[0].textContent,/1 Feature · 1 Story · 1 Task/);
  assert.equal(tree.children[1].children[0].children[2].children[0].children[1].textContent,'Manage due dates');
  const tasks=tree.children[1].children[0].children[2].children[0].children[2];
  assert.equal(tasks.children[0].textContent,'1 Task');
  assert.equal(tasks.children[1].children[0].children[1].textContent,'Add picker');
  assert.equal(details.children[1].textContent,publication.approvalDigest);
  assert.deepEqual(actions.children.map(button=>button.textContent),['Publish 3 work items to local board','Keep drafts locally']);
  actions.children[0].handlers.click(); actions.children[0].handlers.click();
  assert.equal(h.messages.filter(m=>m.method==='tools/call').length,1);
  assert.equal(notice.dataset.busy,'true');
  assert.match(notice.textContent,/Waiting for the native tracker read-back/);
  assert.ok(actions.children.every(button=>button.disabled));
  const sent=h.messages.find(m=>m.method==='tools/call');
  assert.equal(JSON.stringify(sent.params.arguments),JSON.stringify({session:'s',instance:'p',keys:['apply']}));
  h.deliver({id:sent.id,result:{structuredContent:{publicationCompleted:{approvalDigest:publication.approvalDigest,items:publication.items}}}});
  await h.tick();
  assert.match(notice.textContent,/Published 3 work items.*Native tracker read-back verified/);
  assert.equal(notice.dataset.busy,'false');
  assert.equal(h.body.dataset.collapsed,undefined);
  assert.match(h.messages.find(m=>m.method==='ui/message').params.content[0].text,/do not repeat approval/);
});
test('publication uncertain response disables repeat and requests same-session verification, never another submit',async()=>{
  const {h,actions,notice}=await publicationHarness();
  actions.children[0].handlers.click();
  const sent=h.messages.find(m=>m.method==='tools/call');
  h.deliver({id:sent.id,error:{message:'lost reply'}});
  await h.tick();
  assert.match(notice.textContent,/outcome could not be confirmed/);
  const notification=h.messages.find(m=>m.method==='ui/message');
  assert.match(notification.params.content[0].text,/do not repeat approval or an uncertain publication/);
  actions.children[0].handlers.click(); actions.children[1].handlers.click();
  assert.equal(h.messages.filter(m=>m.method==='tools/call').length,1);
  assert.ok(actions.children.every(button=>button.disabled));
});
test('decline records one decision and retains drafts without prompting for another approval',async()=>{
  const {h,actions,notice}=await publicationHarness();
  actions.children[1].handlers.click();
  const sent=h.messages.find(m=>m.method==='tools/call');
  h.deliver({id:sent.id,result:{structuredContent:{workflow:{next:'publication-declined'}}}});
  await h.tick();
  assert.match(notice.textContent,/Drafts kept locally/);
  assert.equal(h.messages.filter(m=>m.method==='ui/message').length,0);
  assert.equal(h.messages.filter(m=>m.method==='tools/call').length,1);
});
