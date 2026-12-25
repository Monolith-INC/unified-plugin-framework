import test from 'node:test';
import assert from 'node:assert/strict';
import { nextDiscovery } from '../dist/discovery-next.js';

const capabilities = { native: null, canvas: null, reply: true };
test('progression retains the exact displayed decision and matching answer once', () => {
  const start = { session: 's', project: '/project', occurrence: 0, node: 'context', phase: 'active' };
  const pending = nextDiscovery(start, { kind: 'ask', capabilities }).state;
  const response = { channel: 'text', instance: pending.pending.instance, value: '1' };
  const done = nextDiscovery(pending, { kind: 'answer', response }).state;
  assert.equal(done.node, 'conversation');
  assert.equal(done.decisions.length, 1);
  assert.deepEqual(done.decisions[0].question, pending.pending.question);
  assert.deepEqual(done.decisions[0].response, response);
  assert.equal(done.decisions[0].project, '/project');
  assert.equal(nextDiscovery(done, { kind: 'answer', response }).state.decisions.length, 1);
  const next = nextDiscovery(done, { kind: 'ask', capabilities }).state;
  assert.deepEqual(next.decisions, done.decisions);
});

test('group decisions retain displayed material, selected and rejected idea IDs', () => {
  const state = { session: 's', occurrence: 0, node: 'conversation', phase: 'active' };
  const ideaGroup = { id: 'layout', designRevision: 'r1', companions: { brief: 'b1' }, dependencies: { header: ['brief'], footer: [] } };
  const question = { kind: 'several', explanation: 'Choose the layout', allowOther: true, allowNone: true, options: [{ key: 'header', label: 'Header' }, { key: 'footer', label: 'Footer' }] };
  const pending = nextDiscovery(state, { kind: 'ask-choice', scope: 'delegated', capabilities, question, ideaGroup }).state;
  const result = nextDiscovery(pending, { kind: 'answer', response: { channel: 'text', instance: pending.pending.instance, value: '1' }, comments: { footer: 'Too busy' } }).state;
  assert.deepEqual(result.decisions[0].comments, { footer: 'Too busy' });
  assert.deepEqual(result.decisions[0].ideaGroup, ideaGroup);
  assert.deepEqual(result.decisions[0].selectedIdeas, ['header']);
  assert.deepEqual(result.decisions[0].rejectedIdeas, ['footer']);
});

test('recorded delegated results remain unchanged when the caller changes its input', () => {
  const state = { session: 's', occurrence: 0, node: 'context', phase: 'active' };
  const selected = nextDiscovery(state, { kind: 'select-skills', mode: 'discover-quick', selected: [] }).state;
  const event = { kind: 'skill-result', step: 'brainstorming', status: 'completed', evidence: 'Evidence as reviewed' };
  const recorded = nextDiscovery(selected, event).state;
  event.evidence = 'Changed after recording';
  assert.equal(recorded.work.results[0].evidence, 'Evidence as reviewed');
  const second = nextDiscovery(recorded, { kind: 'skill-result', step: 'brainstorming', status: 'completed', evidence: 'A later result' }).state;
  assert.deepEqual(second.work.results.map((result) => result.evidence), ['Evidence as reviewed', 'A later result']);
});

test('a changed dependency reopens only its group and blocks final approval', () => {
  const state = { session: 's', occurrence: 0, node: 'conversation', phase: 'active' };
  const askGroup = (current, id, dependency) => {
    const ideaGroup = { id, designRevision: current.revision ?? 'r1', companions: {}, dependencies: { [id]: [dependency] } };
    const question = { kind: 'several', explanation: id, allowOther: true, allowNone: true, options: [{ key: id, label: id }] };
    const pending = nextDiscovery(current, { kind: 'ask-choice', scope: 'delegated', capabilities, question, ideaGroup }).state;
    return nextDiscovery(pending, { kind: 'answer', response: { channel: 'text', instance: pending.pending.instance, value: '1' }, revision: current.revision }).state;
  };
  const decisions = askGroup(askGroup(state, 'header', 'theme'), 'footer', 'copy').decisions;
  const review = { ...state, node: 'review', revision: 'r1', material: 'first', companions: { theme: 'before', copy: 'unchanged' }, decisions,
    work: { mode: 'discover-quick', selected: [], results: [{ step: 'brainstorming', status: 'completed', evidence: 'done' }] } };
  const revised = nextDiscovery(review, { kind: 'review-revision', revision: 'r1', material: 'first', companions: { theme: 'after', copy: 'unchanged' }, selectedIdeaIds: ['header', 'footer'], changedDependencies: ['copy'] }).state;
  assert.deepEqual(revised.staleGroups, ['header', 'footer']);
  const changedDesign = nextDiscovery(review, { kind: 'review-revision', revision: 'r2', material: 'second', companions: review.companions, changedDependencies: [] }).state;
  assert.deepEqual(changedDesign.staleGroups, []);
  const selectedChange = nextDiscovery({ ...review, selectedIdeaIds: ['header', 'footer'] }, { kind: 'review-revision', revision: 'r1', material: 'first', companions: review.companions, selectedIdeaIds: ['footer'] }).state;
  assert.deepEqual(selectedChange.staleGroups, ['header']);
  const companionOnly = nextDiscovery(review, { kind: 'review-revision', revision: 'r1', material: 'first', companions: { theme: 'after', copy: 'unchanged' } }).state;
  assert.deepEqual(companionOnly.staleGroups, ['header']);
  assert.equal(nextDiscovery(revised, { kind: 'ask', capabilities }).kind, 'recovery');
  assert.equal(nextDiscovery({ ...revised, staleGroups: [], selectedIdeaIds: ['header'] }, { kind: 'ask', capabilities }).kind, 'recovery');
  const settled = askGroup(companionOnly, 'header', 'theme');
  assert.deepEqual(settled.staleGroups, []);
  assert.equal(settled.decisions.filter((decision) => decision.ideaGroup?.id === 'footer').length, 1);
});

test('a dependent choice waits for supported sourced evidence while unrelated choices remain open', () => {
  const start = { session: 's', occurrence: 0, node: 'conversation', phase: 'active' };
  const question = { kind: 'single', explanation: 'Choose', allowOther: true, options: [{ key: 'yes', label: 'Yes' }] };
  const ask = { kind: 'ask-choice', scope: 'delegated', capabilities, question, requiresEvidence: ['theme'] };
  assert.equal(nextDiscovery(start, ask).kind, 'recovery');
  const provisional = nextDiscovery(start, { kind: 'research-evidence', evidence: { id: 'theme', finding: 'Unknown', source: 'inspection', status: 'provisional' } }).state;
  assert.equal(nextDiscovery(provisional, ask).kind, 'recovery');
  assert.equal(nextDiscovery(provisional, { ...ask, requiresEvidence: [] }).kind, 'waiting');
  const supported = nextDiscovery(provisional, { kind: 'research-evidence', evidence: { id: 'theme', finding: 'Verified theme', source: 'docs/theme.md', status: 'supported' } }).state;
  assert.equal(nextDiscovery(supported, ask).kind, 'waiting');
});

test('research passes stay within their stated budget', () => {
  const state = { session: 's', occurrence: 0, node: 'conversation', phase: 'active' };
  const plan = { sources: ['project docs'], method: 'inspect', workspace: '/project', decisionRecord: 'decisions.md', budget: 2 };
  const question = { kind: 'confirm', explanation: `Approve research plan ${JSON.stringify(plan)}`, acceptLabel: 'Approve', declineLabel: 'Decline' };
  const pending = nextDiscovery(state, { kind: 'ask-choice', scope: 'delegated', capabilities, question }).state;
  const approved = nextDiscovery(pending, { kind: 'answer', response: { channel: 'text', instance: pending.pending.instance, value: '1' } }).state;
  assert.equal(nextDiscovery(approved, { kind: 'research-plan', plan: { ...plan, budget: 3 }, approvalInstance: pending.pending.instance }).kind, 'invalid-event');
  const unrelated = { ...approved, decisions: approved.decisions.map((decision) => ({ ...decision, question: { ...decision.question, explanation: `Decline the following plan: ${JSON.stringify(plan)}` } })) };
  assert.equal(nextDiscovery(unrelated, { kind: 'research-plan', plan, approvalInstance: pending.pending.instance }).kind, 'invalid-event');
  const planned = nextDiscovery(approved, { kind: 'research-plan', plan, approvalInstance: pending.pending.instance }).state;
  const passed = nextDiscovery(planned, { kind: 'research-pass', cost: 2, verification: true }).state;
  assert.equal(passed.research.spent, 2);
  assert.equal(nextDiscovery(passed, { kind: 'research-pass', cost: 1, verification: false }).kind, 'recovery');
});

test('a review result requires an exact staged revision with supported claims', () => {
  const review = { session: 's', occurrence: 0, node: 'review', phase: 'active', revision: 'r1', material: 'design', companions: { brief: 'digest' },
    work: { mode: 'discover-thorough', selected: [], results: [] } };
  const result = { kind: 'skill-result', step: 'bmad-review:adversarial', status: 'completed', revision: 'r1', material: 'design', evidence: 'reviewed' };
  assert.equal(nextDiscovery(review, result).kind, 'recovery');
  const stage = { kind: 'stage-review', step: result.step, revision: 'r1', material: 'design', evidence: 'reviewed', checkerVersion: '1', scope: 'design', sources: ['source'], claims: [{ claim: 'claim', source: 'source', assessment: 'supported' }], companions: { brief: 'digest' } };
  assert.equal(nextDiscovery(review, { ...stage, companions: { brief: 'changed' } }).kind, 'recovery');
  const staged = nextDiscovery(review, stage).state;
  assert.equal(nextDiscovery(staged, result).kind, 'ready');
  assert.equal(nextDiscovery(staged, { ...result, revision: 'r2' }).kind, 'recovery');
});

test('a post-design confirmation retains the original design approval', () => {
  const start = { session: 's', occurrence: 0, node: 'review', phase: 'active', revision: 'r1', material: 'design', work: { mode: 'discover-quick', selected: [], results: [{ step: 'brainstorming', status: 'completed', evidence: 'done' }] } };
  const shown = nextDiscovery(start, { kind: 'ask', capabilities }).state;
  const done = nextDiscovery(shown, { kind: 'answer', revision: 'r1', response: { channel: 'text', instance: shown.pending.instance, value: '2' } }).state;
  const question = { kind: 'confirm', explanation: 'Approve the split', acceptLabel: 'Approve', declineLabel: 'Decline' };
  const pending = nextDiscovery(done, { kind: 'ask-choice', scope: 'delegated', capabilities, question }).state;
  const approved = nextDiscovery(pending, { kind: 'answer', revision: 'r1', response: { channel: 'text', instance: pending.pending.instance, value: '1' } });
  assert.equal(approved.kind, 'ready');
  assert.equal(approved.state.approvedInstance, done.approvedInstance);
  assert.equal(nextDiscovery(approved.state).kind, 'ready');
  assert.equal(approved.state.decisions.at(-1).answer.consent, 'accepted');
});

test('an approved design accepts a delegated single-choice hierarchy without changing the design approval', () => {
  const start = { session: 'trial-3', occurrence: 0, node: 'review', phase: 'active', revision: 'r1', material: 'design', work: { mode: 'discover-quick', selected: [], results: [{ step: 'brainstorming', status: 'completed', evidence: 'done' }] } };
  const shown = nextDiscovery(start, { kind: 'ask', capabilities }).state;
  const done = nextDiscovery(shown, { kind: 'answer', revision: 'r1', response: { channel: 'text', instance: shown.pending.instance, value: '2' } }).state;
  const question = { kind: 'single', explanation: 'Which hierarchy fits the approved design?', allowOther: true, options: [{ key: 'feature', label: 'Feature only' }, { key: 'story', label: 'Story only' }] };
  const event = { kind: 'ask-choice', scope: 'delegated', capabilities, question };
  const pending = nextDiscovery(done, event);
  assert.equal(pending.kind, 'waiting');
  const answered = nextDiscovery(pending.state, { kind: 'answer', revision: 'r1', response: { channel: 'text', instance: pending.state.pending.instance, value: '1' } });
  assert.equal(answered.kind, 'ready');
  assert.equal(answered.state.approvedInstance, done.approvedInstance);
  assert.equal(answered.state.revision, done.revision);
  assert.deepEqual(answered.state.decisionAnswer.answer.keys, ['feature']);
  assert.equal(nextDiscovery(answered.state).kind, 'ready');
  assert.equal(nextDiscovery(answered.state, { ...event, scope: 'elicitation-review' }).kind, 'invalid-event');
  assert.equal(nextDiscovery(answered.state, { kind: 'answer', response: { channel: 'text', instance: pending.state.pending.instance, value: '2' } }).kind, 'invalid-event');
});
