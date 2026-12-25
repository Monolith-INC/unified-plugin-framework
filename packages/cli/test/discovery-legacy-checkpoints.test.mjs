import test from 'node:test';
import assert from 'node:assert/strict';
import { legacyCheckpointGuidance } from '../dist/discovery-runtime.js';
import { resumePublished } from '../dist/discovery-runtime.js';
import { openDiscovery, readSavedDiscovery, saveDiscovery } from '../dist/question-session.js';
import { discoveryState } from '../dist/question-command.js';
import { discoveryTestProject } from './discovery-test-project.mjs';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const artifact = (kind, value, revision = 'sha256:old') => ({ kind, title: 'Evidence', revision, content: JSON.stringify(value) });
const cases = [
  ['ready', 'readiness_changed', artifact('upf-ready-checkpoint', { id: 'S-1', files: [], coverage: [], artifacts: [] })],
  ['in_progress', 'start_unconfirmed', artifact('upf-start-checkpoint', { id: 'S-1', branch: 'story/S-1-work', readyRevision: 'sha256:old' })],
  ['done', 'delivery_unconfirmed', artifact('upf-delivery-checkpoint', { id: 'S-1', review: 'r', verification: 'v', reviewedSha: 'a', landedSha: 'b', destination: 'main', baseSha: 'c' })],
];

test('legacy checkpoint shapes offer reconciliation without accepting evidence', () => {
  for (const [state, code, row] of cases) {
    const guidance = legacyCheckpointGuidance(state, 'S-1', code, [row]);
    assert.match(guidance, /may be a UPF 0\.14\.8/);
    assert.match(guidance, /Preserve the original tracker/);
    assert.match(guidance, /do not recreate approval, repeat Start or infer delivery/);
    assert.equal(legacyCheckpointGuidance(state, 'other', code, [row]), undefined);
    assert.equal(legacyCheckpointGuidance(state, 'S-1', 'authentication-needed', [row]), undefined);
    assert.equal(legacyCheckpointGuidance(state, 'S-1', code, [row, row]), undefined);
  }
});

test('new, malformed and mismatched receipts are not classified as legacy', () => {
  assert.equal(legacyCheckpointGuidance('ready', 'S-1', 'readiness_changed', [artifact('upf-ready-checkpoint', { id: 'S-1', proposal: {}, files: [], coverage: [], artifacts: [] })]), undefined);
  assert.equal(legacyCheckpointGuidance('in_progress', 'S-1', 'start_unconfirmed', [artifact('upf-start-checkpoint', { id: 'S-1', branch: 'story/S-1-work', readyRevision: 'other' })]), undefined);
  assert.equal(legacyCheckpointGuidance('done', 'S-1', 'delivery_unconfirmed', [artifact('upf-delivery-checkpoint', { id: 'S-1', proposal: {} })]), undefined);
  assert.equal(legacyCheckpointGuidance('done', 'S-1', 'delivery_unconfirmed', [{ ...cases[2][2], content: '{' }]), undefined);
});

test('verified published Stories require a persisted selection for planning and invalidate on changed sibling', async (t) => {
  const { root } = discoveryTestProject(t, 'upf-planning-selection-');
  mkdirSync(join(root, '.unified-plugin-framework'));
  writeFileSync(join(root, '.unified-plugin-framework.json'), JSON.stringify({language:'en',artifactsPath:'docs',tracker:{adapter:'local',values:{}}}));
  const hash = (s) => `sha256:${createHash('sha256').update(s).digest('hex')}`;
  const rows = [ ['feature','F-1','feature','Feature',''], ['one','S-1','user_story','First','F-1'], ['two','S-2','user_story','Second','F-1'] ];
  const items = rows.map(([ref,id,kind,title,parent]) => ({ id,kind,title,parent,state:'backlog',url:'',description:`Body ${ref}`,
    artifacts:[{kind:'draft-spec',title:`${ref}.md`,content:`Spec ${ref}`,revision:hash(`Spec ${ref}`)}] }));
  const proof = rows.map(([ref,id,kind,title,parent]) => ({ref,key:'a'.repeat(64),kind,title,parent:parent ? 'feature' : null,
    body:hash(`Body ${ref}`),spec:{title:`${ref}.md`,revision:hash(`Spec ${ref}`)}, ...(ref === 'two' ? {dependencies:['one']} : {})}));
  const file = join(root,'.unified-plugin-framework/items.json');
  writeFileSync(file,JSON.stringify(items));
  const state = {session:'planning-test',occurrence:0,phase:'active',node:'context'};
  const opened = openDiscovery(root,discoveryState,state.session,state);
  const marker = {session:state.session,revision:'rev',approval:'approval',proposal:'docs/proposal.json',digest:'digest',proof,
    published:{feature:'F-1',one:'S-1',two:'S-2'},stories:['S-1','S-2'],scope:[{id:'F-1',kind:'feature'}]};
  assert.equal(saveDiscovery(opened,{...opened.record,publication:marker},discoveryState),undefined);
  const capabilities = {native:null,canvas:null,reply:true};
  const canvas = {native:null,canvas:{single:true,several:true,consent:true,custom:true},reply:true};
  const fallbackState = {...state,session:'planning-fallback'};
  const fallbackOpened = openDiscovery(root,discoveryState,fallbackState.session,fallbackState);
  const fallbackMarker = {...marker,session:fallbackState.session};
  assert.equal(saveDiscovery(fallbackOpened,{...fallbackOpened.record,publication:fallbackMarker},discoveryState),undefined);
  const fallbackOriginal = {state:fallbackState,message:{kind:'ready',state:fallbackState}};
  const interactive = await resumePublished(root,fallbackOriginal,fallbackMarker,canvas);
  const fallbackPending = readSavedDiscovery(root,fallbackState.session,discoveryState).record.publication;
  const numbered = await resumePublished(root,fallbackOriginal,fallbackPending,capabilities,undefined,undefined,interactive.decision.instance);
  assert.equal(numbered.decision.instance,interactive.decision.instance);
  assert.equal(numbered.decision.kind,'text');
  const fallbackSaved = readSavedDiscovery(root,fallbackState.session,discoveryState).record.publication;
  const stale = await resumePublished(root,fallbackOriginal,fallbackSaved,capabilities,{channel:'canvas',instance:interactive.decision.instance,keys:['S-1']});
  assert.ok(['invalid','ignored'].includes(stale.message.kind));
  const textSelected = await resumePublished(root,fallbackOriginal,fallbackSaved,capabilities,{channel:'text',instance:interactive.decision.instance,value:'1'});
  assert.deepEqual(textSelected.message.workflow.ids,['S-1']);
  const original = {state,message:{kind:'ready',state}};
  const offered = await resumePublished(root,original,marker,capabilities);
  assert.equal(offered.message.workflow.next,'select-published-stories');
  assert.equal(offered.decision.question.options.length,2);
  assert.match(offered.decision.question.options[1].description,/dependencies: S-1/);
  const pending = readSavedDiscovery(root,state.session,discoveryState).record.publication;
  const chosen = await resumePublished(root,original,pending,capabilities,{channel:'text',instance:offered.decision.instance,value:'1'});
  assert.deepEqual(chosen.message.workflow.ids,['S-1']);
  assert.equal(chosen.message.workflow.authorization,'planning-only');
  const recorded = readSavedDiscovery(root,state.session,discoveryState).record.publication;
  const receipt = readSavedDiscovery(root,state.session,discoveryState).record.state.decisions.at(-1);
  assert.deepEqual([receipt.project,receipt.session,receipt.node,receipt.response.value,receipt.answer.keys],
    [root,state.session,'planning','1',['S-1']]);
  assert.deepEqual(receipt.question,offered.decision.question);
  assert.equal(receipt.revision,recorded.planning.identity);
  const foreign = {...recorded,planning:{...recorded.planning,selected:['S-99']}};
  assert.equal((await resumePublished(root,original,foreign,capabilities)).message.kind,'recovery');
  assert.deepEqual((await resumePublished(root,original,recorded,capabilities)).message.workflow.ids,['S-1']);
  assert.equal((await resumePublished(root,original,recorded,capabilities,{channel:'text',instance:offered.decision.instance,value:'1'})).message.kind,'ignored');
  for (const [session, answer, expected] of [['planning-all','1,2',['S-1','S-2']],['planning-none','none',[]]]) {
    const anotherState = {...state,session};
    const another = openDiscovery(root,discoveryState,session,anotherState);
    const anotherMarker = {...marker,session};
    assert.equal(saveDiscovery(another,{...another.record,publication:anotherMarker},discoveryState),undefined);
    const current = {state:anotherState,message:{kind:'ready',state:anotherState}};
    const choice = await resumePublished(root,current,anotherMarker,capabilities);
    const pendingChoice = readSavedDiscovery(root,session,discoveryState).record.publication;
    const result = await resumePublished(root,current,pendingChoice,capabilities,{channel:'text',instance:choice.decision.instance,value:answer});
    assert.deepEqual(result.message.workflow.ids,expected);
  }
  writeFileSync(file,JSON.stringify(items.map(item => item.id === 'S-1' ? {...item,state:'in_progress'} : item)));
  const reopened = await resumePublished(root,original,recorded,capabilities);
  assert.equal(reopened.message.workflow.next,'select-published-stories');
  assert.notEqual(reopened.decision.instance,offered.decision.instance);
  writeFileSync(file,JSON.stringify([...items,{...items[1],id:'S-3',title:'Unrecorded'}]));
  assert.equal((await resumePublished(root,original,recorded,capabilities)).message.kind,'recovery');
  const changed = items.map((item) => item.id === 'S-2' ? {...item,title:'Changed'} : item);
  writeFileSync(file,JSON.stringify(changed));
  const failed = await resumePublished(root,original,recorded,capabilities);
  assert.equal(failed.message.kind,'recovery');
  assert.equal(readFileSync(file,'utf8'),JSON.stringify(changed));
  writeFileSync(file,JSON.stringify([items[0]]));
  const featureOnly = {...marker,stories:[],proof:[proof[0]],published:{feature:'F-1'}};
  const withoutStories = await resumePublished(root,original,featureOnly,capabilities);
  assert.equal(withoutStories.message.workflow.next,'decompose-backlog');
  assert.equal(withoutStories.message.workflow.id,'F-1');
  writeFileSync(join(root, '.unified-plugin-framework.json'), JSON.stringify({language:'en',artifactsPath:'docs',tracker:{adapter:'azure_devops',values:{organization:'org',project:'project'}}}));
  const unavailable = await resumePublished(root,original,marker,capabilities);
  assert.match(unavailable.message.instruction,/Restore the original publication tracker/);
});
