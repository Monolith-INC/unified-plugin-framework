import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveDraftTree } from '../dist/index.js';

const epic = { ref: 'draft:epic', kind: 'epic', title: 'Daybook operations', parent: null };
const feature = { ref: 'draft:feature', kind: 'feature', title: 'View task totals', parent: epic.ref };
const story = { ref: 'draft:story', kind: 'story', title: 'See current totals', parent: feature.ref };
const task = { ref: 'draft:task', kind: 'task', title: 'Count visible tasks', parent: story.ref };

test('draft references resolve to typed parents in stable parent-first order', () => {
  const items = Object.freeze([task, feature, epic, story].map(Object.freeze));
  const reasoned = resolveDraftTree(items);
  assert.equal(reasoned.ok, true);
  assert.deepEqual(reasoned.nodes.map(({ref})=>ref), [epic.ref,feature.ref,story.ref,task.ref]);
  assert.deepEqual(reasoned.nodes[2].parent, {ref:feature.ref,kind:feature.kind,title:feature.title});
  assert.deepEqual(resolveDraftTree([{...feature,parent:null}]).nodes[0].parent,null);
});

test('provider IDs, ambiguous parents, wrong types and cycles cannot qualify', () => {
  assert.equal(resolveDraftTree([{...epic,provider_id:'123'}]).reason, 'invalid-draft-tree');
  assert.equal(resolveDraftTree([{...feature,parent:'123'}]).reason, 'invalid-draft-tree');
  assert.equal(resolveDraftTree([epic,epic]).reason, 'duplicate-draft-ref');
  assert.deepEqual(resolveDraftTree([story]), {ok:false,reason:'missing-draft-parent',ref:story.ref});
  assert.equal(resolveDraftTree([epic,{...story,parent:epic.ref}]).reason, 'wrong-draft-parent');
  assert.equal(resolveDraftTree([{...epic,parent:feature.ref},feature]).reason, 'wrong-draft-parent');
});

test('only a Task requires a parent in the draft tree', () => {
  assert.equal(resolveDraftTree([{...story,parent:null}]).ok,true);
  assert.equal(resolveDraftTree([{...feature,parent:null}]).ok,true);
  assert.deepEqual(resolveDraftTree([{...task,parent:null}]), {ok:false,reason:'missing-draft-parent',ref:task.ref});
  assert.equal(resolveDraftTree([task,{...story,parent:null}]).ok,true);
});
