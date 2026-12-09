import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { cli, discoveryTestProject } from './discovery-test-project.mjs';

const makeFixture = (t) => {
  const {root}=discoveryTestProject(t,'upf-draft-publication-');
  const save=(file,value)=>writeFileSync(join(root,file),JSON.stringify(value));
  save('.unified-plugin-framework.json',{schemaVersion:1,language:'en',artifactsPath:'docs',tracker:{adapter:'local',values:{}}});
  const question=(op,input)=>JSON.parse(execFileSync(process.execPath,[cli,'question',op,JSON.stringify(input)],{cwd:root,encoding:'utf8'}));
  const opened=question('entry',{title:'Clarify the daily task totals',mode:'discover-quick'});
  const { session }=opened.state;
  const none=opened.entry.decision.numbered.find(row=>row.kind==='none').number;
  question('entry',{session,response:{channel:'text',instance:opened.entry.decision.instance,value:String(none)}});
  const step=(event)=>question('route',{operation:'next',session,event});
  step({kind:'facts',facts:{clear:true,discuss:false}});
  step({kind:'skill-result',step:'brainstorming',status:'completed',evidence:'Synthetic approved fixture scope'});
  mkdirSync(join(root,'docs'));
  writeFileSync(join(root,'docs/design.md'),'# Task totals\n');
  const design=question('design',{path:'docs/design.md'});
  step({kind:'advance',...design});
  const waiting=step({kind:'ask',capabilities:{native:null,canvas:null,reply:true}});
  const approved=step({kind:'answer',revision:design.revision,response:{channel:'text',instance:waiting.state.pending.instance,value:'I approve this design'}});
  assert.ok(approved.handoff);
  const native=join(root,'.upf-tools/plugins/agile-backlog-toolkit/source/bin');
  mkdirSync(native,{recursive:true});
  // Only the command boundary is stubbed here; real toolkit behavior is qualified in the designated fixture.
  writeFileSync(join(native,'agile-backlog-toolkit'),'#!/bin/sh\n[ "$1" = validate ] && [ "$2" = --file ] && test -f "$3" && ! grep -q FAIL_NATIVE "$3"\n',{mode:0o700});
  const epic={ref:'draft:epic',kind:'epic',title:'Improve daily task activity visibility',parent:null};
  const feature={ref:'draft:feature',kind:'feature',title:'Show active and completed task totals',parent:epic.ref};
  const draft=(kind,title)=>`---\ntype: ticket\nwork_item_type: ${kind}\n---\n\n# ${title}\n\nApproved fixture scope.\n`;
  const bodies={epic:draft('Epic',epic.title),feature:draft('Feature',feature.title)};
  for (const [name,body] of Object.entries(bodies)){
    writeFileSync(join(root,`docs/${name}.md`),body);
    writeFileSync(join(root,`docs/${name}-spec.md`),`# Spec\n\nApproved revision: ${design.revision}\n`);
  }
  const proposal={...approved.handoff.approval,revision:design.revision,items:[feature,epic],files:{
    [epic.ref]:{draft:'docs/epic.md',spec:'docs/epic-spec.md'},
    [feature.ref]:{draft:'docs/feature.md',spec:'docs/feature-spec.md'},
  }};
  save('proposal.json',proposal);
  const publish=(approvedDigest)=>JSON.parse(spawnSync(process.execPath,[cli,'project','draft-publication','--input','proposal.json',
    ...(approvedDigest===undefined?[]:['--approve-digest',approvedDigest])],{cwd:root,encoding:'utf8'}).stdout);
  return {root,proposal,bodies,publish,store:join(root,'.unified-plugin-framework/items.json')};
};

test('local publication pins approved inputs, resolves real parents, verifies specs and is replay-safe',{skip:process.platform==='win32'},(t)=>{
  const {root,bodies,publish,store}=makeFixture(t);
  const preview=publish().value;
  assert.equal(preview.kind,'publication-preview');
  assert.equal(existsSync(store),false);
  assert.equal(publish('wrong').ok,false);
  const draft=join(root,'docs/feature.md');
  writeFileSync(draft,bodies.feature+'Changed after preview.\n');
  assert.equal(publish(preview.approvalDigest).ok,false);
  assert.equal(existsSync(store),false);
  writeFileSync(draft,bodies.feature);
  const result=publish(preview.approvalDigest);
  assert.equal(result.value.kind,'publication-read-back');
  const [epic,feature]=result.value.items;
  assert.equal(feature.parent,epic.id);
  const first=readFileSync(store,'utf8');
  const items=JSON.parse(first);
  assert.equal(items.length,2);
  assert.ok(items.every((item)=>item.artifacts.length===1&&item.state==='backlog'));
  assert.deepEqual(publish(preview.approvalDigest),result);
  assert.equal(readFileSync(store,'utf8'),first);
});

test('native validation cannot be skipped to get an approval preview',{skip:process.platform==='win32'},(t)=>{
  const {root,bodies,publish,store}=makeFixture(t);
  writeFileSync(join(root,'docs/feature.md'),bodies.feature+'FAIL_NATIVE\n');
  assert.match(publish().error.message,/Native draft validation failed/);
  assert.equal(existsSync(store),false);
});
