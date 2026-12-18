import assert from 'node:assert/strict';
import test from 'node:test';
import { applyLocal, configure, fail, linearCall, linearReply, ok, operate, parseRequest, parseSettings, setup } from '../dist/index.js';

const settings = {schemaVersion: 1, language: 'pt-BR', artifactsPath: 'docs/work-items', tracker: {adapter: 'local', values: {}}};
const create = {operation: 'create_work_item', kind: 'user_story', title: 'Shared project setup', description: 'Resume the request.'};
const io = (raw, changes = {}) => ({
  readSettings: () => Promise.resolve(ok(raw)),
  saveSettings: () => () => Promise.resolve(ok(null)),
  local: () => () => Promise.resolve(ok({id: 'one'})),
  remote: () => () => Promise.resolve(fail('unexpected', 'Remote should not run.', 'Fix routing.')),
  ...changes,
});

test('missing settings hand the same request to bootstrap without invoking a tracker', async () => {
  const result = await operate(io(null, {local: () => () => assert.fail('setup must happen first')}), create)();
  assert.equal(result.value.status, 'setup-needed');
  assert.equal(result.value.request, create);
  assert.equal(result.value.setup.skill, 'project-bootstrap');
});

test('accepted setup preserves other project choices and resumes through the same operation path', async () => {
  const expected = {...settings, houseRules: ['one source']};
  const result = await setup(io({houseRules: ['one source']}, {
    saveSettings: (saved) => () => {assert.deepEqual(saved, expected); return Promise.resolve(ok(null));},
    local: (request) => () => {assert.equal(request, create); return Promise.resolve(ok({id: 'resumed'}));},
  }), settings, create)();
  assert.deepEqual(result, ok({status: 'completed', language: 'pt-BR', artifactsPath: 'docs/work-items', value: {id: 'resumed'}}));
});

test('existing settings route directly, and missing credentials do not restart bootstrap', async () => {
  const ready = await operate(io(settings), create)();
  assert.equal(ready.value.status, 'completed');
  const remote = {...settings, tracker: {adapter: 'linear', values: {team: '11111111-1111-1111-1111-111111111111', project: '22222222-2222-2222-2222-222222222222'}}};
  const failed = await operate(io(remote, {remote: () => () => Promise.resolve(fail('authentication-needed', 'Sign in.', 'Restore the credential.'))}), create)();
  assert.equal(failed.error.code, 'authentication-needed');
});

test('bootstrap patches preserve nested tracker values and reject unknown versions', () => {
  const initial = {...settings, tracker: {adapter: 'linear', values: {team: '11111111-1111-1111-1111-111111111111', project: '22222222-2222-2222-2222-222222222222', 'state.ready': 'Ready'}}};
  const patched = configure(initial, {language: 'en', tracker: {values: {project: '33333333-3333-3333-3333-333333333333'}}});
  assert.equal(patched.value.tracker.values.team, '11111111-1111-1111-1111-111111111111');
  assert.equal(patched.value.tracker.values['state.ready'], 'Ready');
  assert.equal(patched.value.tracker.values.project, '33333333-3333-3333-3333-333333333333');
  assert.equal(parseSettings({...settings, schemaVersion: 2}).error.code, 'unsupported-settings');
  assert.equal(parseRequest({operation: 'update_work_item', ref: 'one', changes: {state: 'done'}}).ok, false);
});

test('local work items support parented updates, transition, search and idempotent artifact revisions', () => {
  const parent = applyLocal([], {...create, kind: 'feature'}, 'parent').value;
  const child = applyLocal(parent.items, {...create, parent: 'parent'}, 'child').value;
  const updated = applyLocal(child.items, {operation: 'update_work_item', ref: 'child', changes: {title: 'Updated'}}, '').value;
  const done = applyLocal(updated.items, {operation: 'transition_work_item', ref: 'child', state: 'done'}, '').value;
  assert.equal(done.reply.state, 'done');
  assert.equal(applyLocal(done.items, {operation: 'list_children', ref: 'parent'}, '').value.reply.items[0].title, 'Updated');
  assert.equal(applyLocal(done.items, {operation: 'search_work_items', query: 'updated'}, '').value.reply.items.length, 1);
  assert.equal(applyLocal(done.items, {operation: 'update_work_item', ref: 'parent', changes: {parent: 'child'}}, '').error.code, 'invalid-parent');
  const artifact = {kind: 'plan', title: 'Plan', revision: 'r1', content: 'Approved scope'};
  const published = applyLocal(done.items, {operation: 'publish_artifact', ref: 'child', artifact}, '').value;
  assert.equal(applyLocal(published.items, {operation: 'publish_artifact', ref: 'child', artifact}, '').value.changed, false);
  assert.equal(applyLocal(published.items, {operation: 'publish_artifact', ref: 'child', artifact: {...artifact, content: 'Different'}}, '').error.code, 'artifact-conflict');
});

test('provider translation isolates connector arguments and normalizes replies', () => {
  const tracker = {adapter: 'linear', values: {team: 'AGE', project: 'project', 'kind.user_story': 'User Story'}};
  assert.deepEqual(linearCall(tracker, create).value, {name: 'save_issue', arguments: {team: 'AGE', project: 'project', title: create.title, description: create.description, labels: ['User Story']}});
  assert.deepEqual(linearCall(tracker, {operation: 'transition_work_item', ref: 'AGE-100', state: 'done'}).value, {name: 'save_issue', arguments: {id: 'AGE-100', state: 'Done'}});
  const decoded = linearReply(tracker, {operation: 'get_work_item', ref: 'AGE-100'}, {id: 'uuid', identifier: 'AGE-100', title: 'Setup', description: 'Body', labels: ['User Story'], status: 'Done'});
  assert.equal(decoded.value.kind, 'user_story');
  assert.equal(decoded.value.state, 'done');
  assert.equal(linearReply(tracker, {operation: 'get_work_item', ref: 'AGE-100'}, {id: 'uuid', title: 'Setup', labels: [], status: 'Done'}).error.code, 'unmapped-kind');
});

test('project patch aggregation obeys associativity and both identity laws', async () => {
  const {objectPatches: M} = await import('../dist/index.js');
  const samples = [{}, {language: 'en'}, {language: 'pt-BR', custom: {one: true}}];
  samples.map((a) => {
    assert.deepEqual(M.concat(M.empty, a), a);
    assert.deepEqual(M.concat(a, M.empty), a);
    return samples.map((b) => samples.map((c) => assert.deepEqual(M.concat(M.concat(a,b),c), M.concat(a,M.concat(b,c)))));
  });
});

test('partial connection answers preserve existing choices and malformed URLs are rejected', () => {
  const initial = {...settings, tracker: {adapter: 'linear', values: {team: '11111111-1111-1111-1111-111111111111', project: '22222222-2222-2222-2222-222222222222'}, connection: {url: 'https://mcp.linear.app/mcp', tokenEnv: 'LINEAR_API_KEY'}}};
  const patched = configure(initial, {tracker: {connection: {tokenEnv: 'PROJECT_TOKEN'}}});
  assert.deepEqual(patched.value.tracker.connection, {url: 'https://mcp.linear.app/mcp', tokenEnv: 'PROJECT_TOKEN'});
  assert.equal(configure(initial, {tracker: {connection: {url: 'https://'}}}).error.code, 'setup-needed');
  assert.equal(configure(initial, {tracker: {values: {team: 'AGE'}}}).error.code, 'setup-needed');
});

test('both adapters expose the same listing and publication contract', () => {
  const tracker = {adapter: 'linear', values: {team: 'team-id', project: 'project-id'}};
  const stored = applyLocal([], create, 'AGE-100').value;
  const request = {operation: 'search_work_items', query: ''};
  const local = applyLocal(stored.items, request, '').value.reply;
  const remote = linearReply(tracker, request, {issues: [{id: 'uuid', identifier: 'AGE-100', title: create.title, description: create.description, labels: ['Story'], status: 'Backlog'}], hasNextPage: false});
  assert.deepEqual(local, remote.value);
  const artifact = {kind: 'plan', title: 'Plan', content: 'Scope', revision: 'r1'};
  const publish = {operation: 'publish_artifact', ref: 'AGE-100', artifact};
  assert.deepEqual(applyLocal(stored.items, publish, '').value.reply, linearReply(tracker, publish, {}).value);
});

test('an unavailable local storage directory returns a recovery without throwing or overwriting it', async () => {
  const {mkdtemp, writeFile, readFile} = await import('node:fs/promises');
  const {tmpdir} = await import('node:os');
  const {join} = await import('node:path');
  const {nodeProjectIO} = await import('../dist/index.js');
  const root = await mkdtemp(join(tmpdir(), 'upf-storage-conflict-'));
  const path = join(root, '.unified-plugin-framework');
  await writeFile(path, 'preserve this existing file');
  const result = await nodeProjectIO(root).local(create)();
  assert.equal(result.error.code, 'storage-error');
  assert.equal(await readFile(path, 'utf8'), 'preserve this existing file');
});

test('a local create reply lost after commit recovers the same UUID and rejects changed input', async (t) => {
  const {mkdtemp,readFile,rm,writeFile}=await import('node:fs/promises');
  const {tmpdir}=await import('node:os');
  const {join}=await import('node:path');
  const {nodeProjectIO}=await import('../dist/index.js');
  const root=await mkdtemp(join(tmpdir(),'upf-create-recovery-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await writeFile(join(root,'.unified-plugin-framework.json'),JSON.stringify(settings));
  const store=join(root,'.unified-plugin-framework','items.json');
  const request={...create,requestKey:'a'.repeat(64)};
  const run=(input)=>operate(nodeProjectIO(root),input)();
  await run(request); // A client that did not retain the reply can only recover from the saved store.
  const before=await readFile(store,'utf8');
  const saved=JSON.parse(before);
  const replay=await run(request);
  assert.equal(saved.length,1);
  assert.equal(replay.value.value.id,saved[0].id);
  assert.equal(replay.value.value.creation,undefined);
  assert.equal(await readFile(store,'utf8'),before);
  assert.equal((await run({...request,title:'Changed title'})).error.code,'create-request-conflict');
  assert.equal(await readFile(store,'utf8'),before);
  await run({operation:'update_work_item',ref:saved[0].id,changes:{title:'Edited after creation'}});
  const drift=await readFile(store,'utf8');
  assert.equal((await run(request)).error.code,'create-request-conflict');
  assert.equal((await run({...request,title:'Edited after creation'})).error.code,'create-request-conflict');
  assert.equal(await readFile(store,'utf8'),drift);
});

test('local create keys do not silently fall through to a second provider', () => {
  const tracker={adapter:'linear',values:{team:'team-id',project:'project-id'}};
  assert.equal(parseRequest({...create,requestKey:'unsafe'}).ok,false);
  assert.equal(linearCall(tracker,{...create,requestKey:'a'.repeat(64)}).error.code,'unsupported-operation');
});

test('repeated keys in damaged local receipts block instead of choosing one', () => {
  const key='b'.repeat(64), digest='c'.repeat(64);
  const request={...create,requestKey:key};
  const created=applyLocal([],request,'first',digest).value;
  const bad=[created.items[0],{...created.items[0],id:'ambiguous'}];
  assert.equal(applyLocal(bad,request,'third',digest).error.code,'create-request-conflict');
});

test('the local transaction compares the active Ready generation instead of just state',()=>{
  const receipt=(revision)=>({kind:'upf-ready-checkpoint',title:'Ready',content:'proof '+revision,revision});
  const spec={kind:'tech-spec',title:'Native spec',content:'Verified bytes',revision:'spec-rev'};
  const story={id:'story',title:'One approved item',description:'Description',url:'',kind:'user_story',parent:'',state:'ready',artifacts:[spec,receipt('a')]};
  const task={...story,id:'task',kind:'task',parent:'story',artifacts:[]};
  const scope={receipt:receipt('a'),marker:{kind:'start',title:'Start',content:'proof',revision:'a'},artifactSets:[],artifacts:[spec],taskIds:['task'],title:story.title,parent:'',descriptionRevision:'sha256:story'};
  const request={operation:'transition_work_item',ref:'story',state:'in_progress',expectedState:'ready',expectedReady:scope};
  assert.equal(parseRequest({...request,expectedReady:{...scope,branch:'user-story/STORY-work'}}).ok,false);
  assert.equal(applyLocal([story,task],request,'unused',undefined,scope.descriptionRevision).value.reply.state,'in_progress');
  const superseded={...story,artifacts:[...story.artifacts,receipt('b')]};
  assert.equal(applyLocal([superseded,task],request,'unused',undefined,scope.descriptionRevision).error.code,'state-conflict');
  assert.equal(applyLocal([story,{...task,parent:'elsewhere'}],request,'unused',undefined,scope.descriptionRevision).error.code,'state-conflict');
  assert.equal(applyLocal([story,task],request,'unused',undefined,'sha256:changed').error.code,'state-conflict');
  assert.equal(parseRequest({operation:'publish_artifact',ref:'story',artifact:receipt('forged')}).ok,false);
});

test('the local transaction cannot record the same approved Start twice for a Story already Active',()=>{
  const spec={kind:'tech-spec',title:'Native spec',content:'Verified bytes',revision:'spec-rev'};
  const receipt={kind:'upf-ready-checkpoint',title:'Ready',content:'approved proof',revision:'ready-rev'};
  const activity={kind:'upf-activation-checkpoint',title:'Activity',revision:'sha256:'+'a'.repeat(64),
    content:JSON.stringify({id:'story',originId:'task'})};
  const story={id:'story',title:'Story',description:'Description',url:'',kind:'user_story',parent:'',state:'in_progress',artifacts:[spec,receipt,activity]};
  const task={...story,id:'task',kind:'task',parent:'story',artifacts:[]};
  const request={operation:'transition_work_item',ref:'story',state:'in_progress',expectedState:'in_progress',
    expectedReady:{receipt,marker:{kind:'start',title:'Start',content:'proof',revision:receipt.revision},artifactSets:[],artifacts:[spec],taskIds:['task'],title:story.title,parent:'',descriptionRevision:'sha256:story',branch:'user-story/STORY-work'}};
  const started=applyLocal([story,task],request,'unused',undefined,'sha256:story');
  assert.equal(started.ok,true);
  assert.equal(applyLocal(started.value.items,request,'unused',undefined,'sha256:story').error.code,'state-conflict');
});

test('a canonical key is unique in the same tracker and cannot be replaced on the same Story',()=>{
  const item=(id)=>({id,kind:'user_story',state:'backlog',parent:'',title:'Fixture scope',description:'',url:'',artifacts:[]});
  const receipt=(ref,key,revision)=>({operation:'publish_artifact',ref,artifact:{kind:'upf-ready-checkpoint',title:'Ready',revision,content:JSON.stringify({id:ref,key})}});
  const first=applyLocal([item('a'),item('b')],receipt('a','0005','r1'),'').value;
  assert.equal(applyLocal(first.items,receipt('b','0005','r2'),'').error.code,'state-conflict');
  assert.equal(applyLocal(first.items,receipt('a','0006','r2'),'').error.code,'state-conflict');
  assert.equal(applyLocal(first.items,receipt('a','0005','r2'),'').ok,true);
});

test('internal checkpoints reject stale evidence without side effects and commit receipt plus transition together',()=>{
  const artifact=(kind,revision)=>({kind,revision,title:kind,content:revision});
  const current=artifact('requirements-review','review-A');
  const superseding=artifact('requirements-review','review-B');
  const verified=artifact('implementation-verification','v1');
  const receipt=artifact('upf-delivery-checkpoint','closed');
  const story={id:'story',kind:'user_story',state:'in_progress',parent:'',title:'Story',description:'Exact requirements',url:'',artifacts:[verified,current]};
  const input={operation:'commit_checkpoint',ref:'story',from:'in_progress',to:'done',checkpoint:receipt,
    evidence:[current,verified],activeKind:current.kind,activeRevision:current.revision};
  assert.equal(parseRequest(input).ok,false);
  const raced=[{...story,artifacts:[...story.artifacts,superseding]}];
  assert.equal(applyLocal(raced,input,'unused').error.code,'state-conflict');
  assert.deepEqual(raced[0].artifacts,[verified,current,superseding]);
  assert.equal(raced[0].state,'in_progress');
  const accepted=applyLocal([story],input,'unused');
  assert.equal(accepted.ok,true);
  assert.equal(accepted.value.items[0].state,'done');
  assert.deepEqual(accepted.value.items[0].artifacts,[verified,current,receipt]);
  assert.equal(story.state,'in_progress');
  const child={id:'task',kind:'task',state:'done',parent:'story',title:'Task',description:'',url:'',artifacts:[]};
  const guarded={...input,childIds:['task'],childStates:[{id:'task',state:'done'}]};
  assert.equal(applyLocal([story,child],guarded,'unused').ok,true);
  assert.equal(applyLocal([story,{...child,state:'in_progress'}],guarded,'unused').error.code,'state-conflict');
  const parentReview=artifact('parent-acceptance-review','parent-A');
  const parentGuard={...guarded,artifactSets:[{kind:parentReview.kind,artifacts:[parentReview]}]};
  assert.equal(applyLocal([{...story,artifacts:[...story.artifacts,parentReview]},child],parentGuard,'unused').ok,true);
  const changedParent=artifact('parent-acceptance-review','parent-B');
  assert.equal(applyLocal([{...story,artifacts:[...story.artifacts,parentReview,changedParent]},child],parentGuard,'unused').error.code,'state-conflict');
  const deliveryGuard={...guarded,activeKind:receipt.kind,activeRevision:undefined,artifactSets:[
    {kind:current.kind,artifacts:[current]}, {kind:verified.kind,artifacts:[verified]}, {kind:receipt.kind,artifacts:[]},
  ]};
  assert.equal(applyLocal([story,child],deliveryGuard,'unused').ok,true);
  for (const added of [superseding,artifact(verified.kind,'v2'),artifact(receipt.kind,'prior')]) {
    const racedStory={...story,artifacts:[...story.artifacts,added]};
    assert.equal(applyLocal([racedStory,child],deliveryGuard,'unused').error.code,'state-conflict');
    assert.equal(racedStory.state,'in_progress');
  }
});
