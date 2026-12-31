import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test as nodeTest } from 'node:test';
import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { run as runCli } from '../dist/index.js';
import { cli, discoveryTestProject, latestDiscoveryRecord, waitForForm } from './discovery-test-project.mjs';

const quickWork = { mode: 'discover-quick', selected: [], results: [{ step: 'brainstorming', status: 'completed', evidence: 'The user selected a date without a time.' }] };
const command = (operation, input, root) => {
  // Recorded Discovery can await native provider I/O. Exercise the actual CLI boundary
  // instead of assuming that its asynchronous dispatch has already emitted a reply.
  if (['route', 'entry', 'next', 'design'].includes(operation)) {
    const result = spawnSync(process.execPath, [cli, 'question', operation, JSON.stringify(input)], {
      cwd: root, encoding: 'utf8',
    });
    assert.equal(result.error, undefined);
    return { code: result.status, output: JSON.parse(result.stdout || result.stderr) };
  }
  const lines = [];
  const io = { out: (line) => lines.push(line), err: (line) => lines.push(line), cwd: () => root, claudeState: () => '' };
  const code = runCli(['question', operation, JSON.stringify(input)], io);
  return { code, output: JSON.parse(lines[0]) };
};
const test = (name, execute) => nodeTest(name, async (t) => {
  const { root, connect } = discoveryTestProject(t, 'upf-question-test-');
  await execute((operation, input) => command(operation, input, root), root, connect);
});
const initialState = (session = 's') => ({ session, occurrence: 0, node: 'context', phase: 'active' });
const textCapabilities = { native: null, canvas: null, reply: true };
const desktop = async (project, connect) => {
  const client = await connect({ elicitation: { form: {} } }, 'serve-codex');
  const call = async (state) => (await client.callTool({ name: 'upf_discovery_question', arguments: { state } })).structuredContent;
  const open = (state) => {
    const visible = Promise.withResolvers();
    const answer = Promise.withResolvers();
    client.setRequestHandler(ElicitRequestSchema, () => {
      visible.resolve(latestDiscoveryRecord(project).state);
      return answer.promise;
    });
    const result = call(state);
    return { visible: waitForForm(visible.promise, result), result, answer: (key) => answer.resolve({ action: 'accept', content: { choice: 'choice:' + key } }) };
  };
  return { call, open };
};
const context = {
  instance: 'session/step/1', answered: false, channel: 'needs-input', displayedKeys: ['yes', 'no'], acceptKey: 'yes',
  question: { kind: 'confirm', explanation: 'Apply?', acceptLabel: 'Apply', declineLabel: 'Decline', safeDefault: 'decline' },
};

test('host uses one decision contract from preparation through an explicit response', (run) => {
  const prepared = run('prepare', { context, capabilities: { native: null, canvas: null, reply: true }, required: true });
  assert.equal(prepared.code, 0);
  assert.equal(prepared.output.kind, 'text');
  const answer = run('answer', { context: prepared.output.continuation, response: { channel: 'text', instance: context.instance, value: '1' } });
  assert.equal(answer.output.kind, 'answer');
  assert.equal(answer.output.consent, 'accepted');
  assert.equal(run('answer', { context: prepared.output.continuation, response: { channel: 'text', instance: 'old', value: '1' } }).output.kind, 'ignored');
});

test('requirements projection reads a confined source without publishing it', (run, root) => {
  const source = 'DISC-B01: Preserve context.\n';
  writeFileSync(join(root, 'requirements.md'), source);
  const result = run('requirements', { path: 'requirements.md', ids: ['DISC-B01'] }).output;
  assert.equal(result.content, 'DISC-B-01: Preserve context.\n');
  assert.match(result.sourceRevision, /^sha256:[a-f0-9]{64}$/);
  assert.equal(result.sourcePath, 'requirements.md');
  assert.equal(run('requirements', { path: '../requirements.md', ids: ['DISC-B01'] }).output.kind, 'recovery');
});

test('malformed saved decisions and dependencies cannot resume or authorize an action', async () => {
  const { discoveryState } = await import('../dist/question-command.js');
  const state = initialState('guard');
  for (const patch of [
    { decisions: [{}] }, { ideaGroup: { id: 'g', designRevision: 'r', companions: {}, dependencies: { a: 2 } } },
    { selectedIdeaIds: [3] }, { staleGroups: 'g' }, { companions: { spec: 4 } },
    { research: { sources: [], method: 'm', workspace: 'w', decisionRecord: 'd', budget: 1, spent: 0, passes: 'bad' } },
    { evidence: [{ id: 'e', finding: 'f', source: 's', status: 'invented' }] },
    { evidence: [{ id: '', finding: 'f', source: 's', status: 'supported' }] },
    { ideaGroup: { id: 'g', designRevision: 'r', companions: { spec: '' }, dependencies: { a: [] } } },
    { research: { sources: ['s'], method: 'm', workspace: 'w', decisionRecord: 'd', budget: 5, spent: 0, passes: [{ cost: 3, verification: true }] } },
  ]) assert.equal(discoveryState({ ...state, ...patch }), false);
  assert.equal(discoveryState(state), true);
});

test('a malformed persisted decision journal fails closed on resume', (run, root) => {
  const started = run('next', { state: initialState('damaged'), event: { kind: 'ask', capabilities: textCapabilities } }).output;
  const record = latestDiscoveryRecord(root);
  const sessions = join(root, '.upf-tools', 'discovery-sessions');
  const directory = join(sessions, readdirSync(sessions)[0]);
  const head = readdirSync(directory).filter((name) => /^\d{12}\.json$/.test(name)).sort().at(-1);
  writeFileSync(join(directory, head), JSON.stringify({ ...record, state: { ...started.state, decisions: [{}] } }));
  assert.equal(run('next', { session: 'damaged' }).output.kind, 'recovery');
});

test('no reply channel preserves the pending decision and malformed inputs fail safely', (run) => {
  const prepared = run('prepare', { context, capabilities: { native: null, canvas: null, reply: false }, required: true });
  assert.equal(prepared.output.kind, 'needs-input');
  assert.equal(prepared.output.continuation.instance, context.instance);
  assert.notEqual(run('answer', { context: null, response: {} }).code, 0);
});

test('host callbacks retain displayed keys and literal custom answers', (run) => {
  const choice = { instance: 's/2', answered: false, channel: 'needs-input', displayedKeys: ['b', 'a'],
    question: { kind: 'several', explanation: 'Choose', allowOther: true, options: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }] } };
  const prepared = run('prepare', { context: choice, capabilities: { native: null, canvas: null, reply: true }, required: true }).output;
  const other = run('answer', { context: prepared.continuation, response: { channel: 'text', instance: choice.instance, value: '1,3' } }).output;
  assert.deepEqual(other, { kind: 'needs-custom', instance: choice.instance, keys: ['b'] });
  const continuation = { ...prepared.continuation, pendingCustomKeys: other.keys };
  const result = run('answer', { context: continuation, response: { channel: 'text', instance: choice.instance, value: '  Other text  ' } }).output;
  assert.deepEqual(result, { kind: 'answer', instance: choice.instance, keys: ['b'], custom: '  Other text  ', consent: null });
  assert.equal(run('answer', { context: { ...continuation, answered: true }, response: { channel: 'text', instance: choice.instance, value: 'again' } }).output.kind, 'ignored');
});

test('discovery next resumes a closed-input decision through the command boundary', (run) => {
  const state = { session: 'session', occurrence: 0, node: 'context', phase: 'active' };
  const capabilities = { native: null, canvas: null, reply: false };
  const waiting = run('next', { state, event: { kind: 'ask', capabilities } }).output;
  assert.equal(waiting.kind, 'needs-input');
  assert.equal(run('next', { state: waiting.state, reply: false }).output.kind, 'needs-input');
  const connected = run('next', { state: waiting.state, event: { kind: 'connect', capabilities: { ...capabilities, reply: true } } }).output;
  const response = { channel: 'text', instance: connected.state.pending.instance, value: '1' };
  const result = run('next', { state: connected.state, event: { kind: 'answer', response } }).output;
  assert.equal(result.state.node, 'conversation');
  assert.equal(result.guidance.node, 'conversation');
  assert.notEqual(run('next', { state: { phase: 'waiting' } }).code, 0);
});

test('replacing failed native input preserves the question and rejects its old answer', (run) => {
  const state = { session: 'recovery', occurrence: 0, node: 'context', phase: 'active' };
  const capabilities = { native: { single: true, several: false, consent: false, custom: true }, canvas: null, reply: true };
  const waiting = run('next', { state, event: { kind: 'ask', capabilities } }).output.state;
  const old = waiting.pending.instance;
  const recovery = run('next', { state: waiting, event: { kind: 'recover-input', instance: old, reply: false } }).output;
  assert.equal(recovery.kind, 'needs-input');
  assert.equal(recovery.state.pending.instance, old);
  assert.deepEqual(recovery.state.pending.question, waiting.pending.question);
  const reconnected = run('next', { state: recovery.state, event: { kind: 'connect', capabilities } }).output;
  const late = run('next', { state: reconnected.state, event: {
    kind: 'answer', response: { channel: 'native', instance: old, keys: ['conversation'] },
  } }).output;
  assert.equal(late.kind, 'invalid-event');
  assert.equal(late.state.node, 'context');
});

test('elicitation selections stay in the discovery continuation', (run) => {
  const next = (state, event) => run('next', { state, event }).output.state;
  const talk = next(initialState(), { kind: 'facts', facts: { clear: false, discuss: true } });
  const waiting = next(talk, { kind: 'ask', capabilities: textCapabilities });
  const state = next(waiting, { kind: 'answer', response: { channel: 'text', instance: waiting.pending.instance, value: '1' } });
  assert.equal(state.node, 'elicitation');
  const action = (saved, action) => run('next', { state: saved, event: { kind: 'elicitation', session: state.session, occurrence: state.occurrence, eventId: action.kind, action } }).output;
  const offered = action(state, { kind: 'offer', methods: ['risk', 'premortem'] });
  const chosen = action(offered.state, { kind: 'choose', methods: ['risk'] });
  assert.equal(chosen.state.elicitation.kind, 'running');
  assert.equal(action(chosen.state, { kind: 'choose', methods: ['risk'] }).kind, 'interaction-failure');
  const paused = run('next', { state: chosen.state, event: { kind: 'pause' } }).output;
  assert.deepEqual(run('next', { session: state.session, event: { kind: 'resume' } }).output.state, chosen.state);
});

test('discovery question uses saved-language wording without changing answer keys', (run) => {
  const state = { session: 's', occurrence: 0, node: 'context', phase: 'active' };
  const capabilities = { native: null, canvas: null, reply: true };
  const event = { kind: 'ask', capabilities, language: 'pt-br' };
  assert.equal(run('next', { state, event }).output.kind, 'recovery');
  const malformed = run('next', { state, event: { ...event, wording: 'Como continuar?' } }).output;
  assert.equal(malformed.kind, 'invalid-input');
  assert.equal(malformed.reason, 'invalid-direction-wording');
  assert.match(malformed.instruction, /localized explanation string and labels/);
  assert.equal(malformed.retryEvent, undefined);
  const wording = { explanation: 'Como continuar?', labels: { conversation: 'Conversar', design: 'Prosseguir' } };
  const result = run('next', { state, event: { ...event, wording } }).output;
  assert.equal(result.state.pending.question.explanation, wording.explanation);
  assert.deepEqual(result.state.pending.displayedKeys, ['conversation', 'design']);
  assert.equal(result.state.pending.question.options[0].label, 'Conversar');
});

test('restoring a conversation rejects a manually constructed sizing state', (run) => {
  const start = initialState();
  const talk = run('next', { state: start, event: { kind: 'facts', facts: { clear: false, discuss: true } } }).output.state;
  const pending = run('next', { state: talk, event: { kind: 'ask', capabilities: textCapabilities } }).output.state;
  const builtByCaller = { ...talk, occurrence: talk.occurrence + 1, node: 'sizing' };
  const invalid = run('next', { state: builtByCaller, event: { kind: 'facts', facts: { small: false, design: true } } }).output;
  assert.equal(invalid.kind, 'recovery');
  assert.deepEqual(invalid.state, pending);
  assert.deepEqual(run('next', { session: start.session }).output.state, pending);
  const row = pending.pending.numbered.find((item) => item.key === 'sizing');
  const sized = run('next', { session: start.session, state: pending, event: { kind: 'answer',
    response: { channel: 'text', instance: pending.pending.instance, value: String(row.number) } } }).output.state;
  assert.equal(sized.node, 'sizing');
  assert.equal(run('next', { state: pending }).output.kind, 'recovery');
  assert.deepEqual(run('next', { session: start.session }).output.state, sized);
});

test('a native form is recorded before display and its reply cannot overwrite a replacement decision', async (run, project, connect) => {
  const start = initialState('shared');
  const ready = run('next', { state: start }).output.state;
  const host = await desktop(project, connect);
  const first = host.open(ready);
  const saved = await first.visible;
  assert.equal(saved.phase, 'waiting');
  assert.equal(saved.pending.kind, 'native');
  assert.deepEqual((await host.call(saved)).state, saved);
  const waiting = run('next', { session: start.session }).output.state;
  assert.equal(waiting.pending.kind, 'text');
  assert.equal(waiting.pending.instance, saved.pending.instance);
  assert.deepEqual(run('route', { operation: 'next', session: start.session }).output.state, waiting);
  first.answer('design');
  const replay = await first.result;
  assert.ok(['invalid', 'ignored', 'invalid-event'].includes(replay.kind));
  assert.deepEqual(replay.state, waiting);
});

const approvalFixture = (run, project) => {
  const step = (state, event) => run('next', { state, event }).output.state;
  const file = join(project, 'design.md');
  const original = '# Original';
  writeFileSync(file, original);
  const receipt = run('design', { path: file }).output;
  const state = initialState('recorded-review');
  const selected = step(state, { kind: 'select-skills', mode: 'discover-quick', selected: [] });
  const design = step(selected, { kind: 'facts', facts: { clear: true, discuss: false } });
  const lead = step(design, { kind: 'skill-result', ...quickWork.results[0] });
  const review = step(lead, { kind: 'advance', ...receipt });
  return { step, file, original, receipt, state, review };
};

test('native approval discarded after a file change cannot be replayed when the original bytes return', async (run, project, connect) => {
  const { file, original, state, review } = approvalFixture(run, project);
  const ask = await desktop(project, connect);
  const first = ask.open(review);
  const { pending } = await first.visible;
  writeFileSync(file, '# Changed');
  first.answer('complete');
  const rejected = await first.result;
  assert.equal(rejected.kind, 'recovery');
  assert.equal(rejected.state.phase, 'active');
  assert.ok(rejected.state.occurrence > review.occurrence);
  writeFileSync(file, original);
  const second = ask.open(rejected.state);
  const { pending: freshPending } = await second.visible;
  assert.notEqual(freshPending.instance, pending.instance);
  second.answer('complete');
  assert.equal((await second.result).state.approvedInstance, freshPending.instance);
  assert.equal(run('next', { session: state.session }).output.state.node, 'complete');
});

test('a paused approval invalidates its old answer when resume detects a changed design', (run, project) => {
  const { step, file, original, receipt, review } = approvalFixture(run, project);
  const ask = { kind: 'ask', capabilities: textCapabilities };
  const pending = step(review, ask);
  const paused = step(pending, { kind: 'pause' });
  writeFileSync(file, '# Changed while paused');
  const recovered = run('next', { state: paused, event: { kind: 'resume' } }).output;
  assert.equal(recovered.kind, 'recovery');
  assert.equal(recovered.state.phase, 'active');
  assert.ok(recovered.state.occurrence > pending.occurrence);
  writeFileSync(file, original);
  const fresh = step(recovered.state, ask);
  assert.notEqual(fresh.pending.instance, pending.pending.instance);
  const reply = (instance) => ({ kind: 'answer', revision: receipt.revision, response: { channel: 'text', instance, value: '2' } });
  assert.equal(run('next', { state: fresh, event: reply(pending.pending.instance) }).output.kind, 'invalid-event');
  assert.equal(step(fresh, reply(fresh.pending.instance)).node, 'complete');
});

test('custom response can be retried with a fresh decision instance', (run) => {
  const state = { session: 's', occurrence: 0, node: 'context', phase: 'active' };
  const capabilities = { native: null, canvas: null, reply: true };
  const ask = (value) => run('next', { state: value, event: { kind: 'ask', capabilities } }).output.state;
  const pending = ask(state);
  const response = (value, instance = pending.pending.instance) => ({ kind: 'answer', response: { channel: 'text', instance, value } });
  const other = run('next', { state: pending, event: response('3') }).output;
  assert.equal(other.kind, 'needs-custom');
  assert.equal(run('next', { state: other.state, event: response('3') }).output.kind, 'invalid-event');
  const custom = run('next', { state: other.state, event: response('other idea', other.state.pending.instance) }).output;
  assert.equal(custom.kind, 'needs-clarification');
  assert.equal(run('next', { state: custom.state }).output.custom, 'other idea');
  assert.equal(run('next', { state: custom.state, event: response('1') }).output.kind, 'invalid-event');
  const retried = run('next', { state: custom.state, event: { kind: 'retry' } }).output;
  const fresh = ask(retried.state);
  assert.notEqual(fresh.pending.instance, pending.pending.instance);
  assert.equal(run('next', { state: fresh, event: { kind: 'answer', response: { channel: 'text', instance: fresh.pending.instance, value: '1' } } }).output.state.node, 'conversation');
});

test('explicit facts resolve one direction and reject conflicting facts', (run) => {
  const state = { session: 's', occurrence: 0, node: 'context', phase: 'active' };
  const event = { kind: 'facts', facts: { clear: true, discuss: false }, context: 'Fix a typo' };
  const result = run('next', { state, event }).output;
  assert.equal(result.state.node, 'design');
  assert.equal(result.guidance.context, 'Fix a typo');
  assert.equal(run('next', { state: initialState('conflicting'), event: { ...event, facts: { clear: true, discuss: true } } }).output.kind, 'recovery');
});

test('optional multi-selection accepts none from each prepared channel and required choices remain pending', (run) => {
  const question = { kind: 'several', explanation: 'Choose passes', options: [{ key: 'forge', label: 'Forge' }], allowOther: true };
  const context = { instance: 'catalog', question, answered: false, channel: 'needs-input', displayedKeys: ['forge'] };
  const capable = { single: true, several: true, consent: false, custom: true };
  for (const kind of ['text', 'native', 'canvas']) {
    const capabilities = { native: null, canvas: null, reply: true, ...(kind === 'text' ? {} : { [kind]: capable }) };
    const response = { channel: kind, instance: 'catalog', ...(kind === 'text' ? { value: 'none' } : { keys: [] }) };
    for (const required of [false, true]) {
      const prepared = run('prepare', { context, required, capabilities }).output;
      assert.equal(prepared.answerForms.includes('none'), !required);
      assert.equal(run('answer', { context: prepared.continuation, response }).output.kind, required ? 'invalid' : 'answer');
    }
  }
});

test('the numbered Continue and Other rows normalize exactly as shown', (run) => {
  const question = { kind: 'several', explanation: 'Choose any passes', options: [{ key: 'a', label: 'Forge' }, { key: 'b', label: 'Review' }], allowOther: true };
  const context = { instance: 'catalog', question, answered: false, channel: 'needs-input', displayedKeys: ['b', 'a'] };
  const prepared = run('prepare', { context, required: false, capabilities: textCapabilities }).output;
  assert.deepEqual(prepared.numbered.map(({ number, kind, label }) => [number, kind, label]), [
    [1, 'choice', 'Review'], [2, 'choice', 'Forge'], [3, 'none', 'Continue without extra steps'], [4, 'other', 'Other (type your own answer)'],
  ]);
  const answer = (value) => run('answer', { context: prepared.continuation, response: { channel: 'text', instance: 'catalog', value } }).output;
  assert.deepEqual(answer('1').keys, ['b']);
  assert.deepEqual(answer('3').keys, []);
  assert.deepEqual(answer('none'), answer('3'));
  assert.equal(answer('4').kind, 'needs-custom');
  assert.equal(answer('1,3').kind, 'invalid');
  assert.equal(answer('3,4').kind, 'invalid');
});

test('DAY-002 selected skills and approval survive CLI round trips and same-path design edits', (run, root) => {
  const step = (state, event) => run('next', { state, event }).output;
  const initial = initialState('day-002');
  const file = join(root, 'Due dates.md');
  writeFileSync(file, '# Due dates');
  const first = run('design', { path: file }).output;
  assert.equal(first.designPath, 'Due dates.md');
  assert.match(first.revision, /^sha256:[a-f0-9]{64}$/);
  const select = { kind: 'select-skills', mode: 'discover-quick', selected: ['bmad-forge-idea', 'bmad-review:adversarial+edge-case-hunter'] };
  const selected = step(initial, select).state;
  const design = step(selected, { kind: 'facts', facts: { clear: true, discuss: false } }).state;
  assert.equal(design.node, 'design');
  const show = { kind: 'advance', ...first };
  assert.match(step(design, show).instruction, /brainstorming/);
  const record = (state, result) => step(state, { kind: 'skill-result', ...result }).state;
  const lead = record(design, quickWork.results[0]);
  assert.match(step(lead, show).instruction, /bmad-forge-idea/);
  assert.notEqual(run('next', { state: lead, event: { kind: 'skill-result', step: 'brainstorming', evidence: 'Not run' } }).code, 0);
  const forge = { kind: 'skill-result', step: 'bmad-forge-idea', status: 'completed', sessionRecord: 'forge-dates/.memlog.md', evidence: 'Hardened: the date uses the local calendar.' };
  const missing = step(lead, forge);
  assert.equal(missing.kind, 'recovery');
  assert.equal(missing.state.work.results.find((result) => result.step === forge.step).status, 'failed');
  assert.equal(step(missing.state, show).instruction, missing.instruction);
  const session = join(root, 'forge-dates');
  mkdirSync(session);
  const memlog = join(session, '.memlog.md');
  const report = join(session, 'forge-report.html');
  const writeMemlog = (status) => writeFileSync(memlog, `---
status: ${status}
---

- (decision) use the local calendar
`);
  writeMemlog('in-progress');
  writeFileSync(report, '<!doctype html><html><body>HARDENED</body></html>');
  const incomplete = step(missing.state, forge);
  assert.equal(incomplete.kind, 'recovery');
  writeMemlog('complete');
  symlinkSync(session, join(root, 'alias'), 'dir');
  const aliased = step(incomplete.state, { ...forge, sessionRecord: 'alias/.memlog.md' });
  assert.equal(aliased.kind, 'recovery');
  const forged = step(aliased.state, forge).state;
  assert.equal(step(forged, { kind: 'advance', revision: 'r1' }).kind, 'recovery');
  const review = step(forged, show).state;
  const ask = { kind: 'ask', capabilities: textCapabilities };
  const lensEvidence = (lens, design) => ({ kind: 'skill-result', step: 'bmad-review:' + lens, status: 'completed',
    evidence: 'Returned findings in review.md', revision: design.revision, material: design.material });
  const lens = (state, name, design) => {
    const staged = step(state, { kind: 'stage-review', step: 'bmad-review:' + name, revision: design.revision, material: design.material,
      checkerVersion: 'fixture-1', scope: 'Design', sources: ['design'], claims: [{ claim: 'Reviewed', source: 'design', assessment: 'supported' }],
      companions: {}, evidence: 'Returned findings in review.md' });
    return step(staged.state, lensEvidence(name, design)).state;
  };
  const beforeLenses = step(review, ask);
  assert.equal(beforeLenses.kind, 'recovery', JSON.stringify(beforeLenses));
  assert.match(beforeLenses.instruction, /adversarial/);
  const partial = lens(review, 'edge-case-hunter', first);
  const failedLens = step(partial, { ...lensEvidence('adversarial', first), status: 'failed',
    evidence: 'The reviewer returned no result.', recovery: 'Restore the adversarial lens and rerun it.' });
  assert.equal(failedLens.kind, 'recovery');
  assert.equal(step(failedLens.state, ask).instruction, failedLens.instruction);
  const reviewed = lens(failedLens.state, 'adversarial', first);
  const waiting = step(reviewed, ask).state;
  assert.ok(waiting.pending.question.explanation.startsWith(first.material));
  assert.ok(waiting.pending.question.explanation.includes(first.revision));
  const approve = (state, design) => ({ kind: 'answer', revision: design.revision,
    response: { channel: 'text', instance: state.pending.instance, value: '2' } });
  writeFileSync(file, '# Due dates with retry');
  const second = run('design', { path: file }).output;
  assert.notEqual(second.revision, first.revision);
  assert.equal(second.material, first.material);
  const staleApproval = step(waiting, approve(waiting, first));
  assert.equal(staleApproval.kind, 'recovery');
  assert.equal(staleApproval.state.phase, 'active');
  assert.equal(step(staleApproval.state, { kind: 'review-revision', ...first }).kind, 'recovery');
  const revised = step(staleApproval.state, { kind: 'review-revision', ...second }).state;
  assert.match(step(revised, ask).instruction, /adversarial/);
  assert.equal(step(revised, lensEvidence('adversarial', first)).kind, 'recovery');
  const checked = lens(lens(revised, 'adversarial', second), 'edge-case-hunter', second);
  const fresh = step(checked, ask).state;
  assert.equal(step(fresh, approve(waiting, first)).kind, 'invalid-event');
  const approval = approve(fresh, second);
  const other = fresh.pending.numbered.find((row) => row.kind === 'other').number;
  const ambiguous = step(fresh, { ...approval, response: { ...approval.response, value: `${approval.response.value}, ${other}` } });
  assert.equal(ambiguous.kind, 'invalid-event');
  assert.deepEqual(ambiguous.state, fresh);
  const complete = step(fresh, approval);
  assert.equal(complete.state.node, 'complete');
  assert.equal(complete.state.decisions.at(-1).project, root);
  assert.equal(complete.state.approvedInstance, fresh.pending.instance);
  assert.equal(run('next', { session: initial.session }).output.state.node, 'complete');
  writeMemlog('in-progress');
  assert.equal(step(complete.state).kind, 'recovery');
  assert.equal(step({ ...initialState('forged'), node: 'complete' }).kind, 'recovery');
});

test('idea decisions persist selected and rejected keys with independent comments', (run) => {
  const initial = initialState('group-roundtrip');
  const first = run('next', { state: initial, event: { kind: 'ask', capabilities: textCapabilities } }).output;
  const conversation = run('next', { state: first.state, event: { kind: 'answer', response: {
    channel: 'text', instance: first.state.pending.instance, value: '1',
  } } }).output;
  assert.equal(conversation.progress.current, 'Discuss the request.');
  const question = { kind: 'several', explanation: 'Choose ideas', allowOther: true, allowNone: true,
    options: [{ key: 'a', label: 'Idea A' }, { key: 'b', label: 'Idea B' }] };
  const malformed = run('next', { state: conversation.state, event: { kind: 'ask-choice', scope: 'delegated', capabilities: textCapabilities, question,
    requiresEvidence: 42 } }).output;
  assert.equal(malformed.kind, 'invalid-input');
  const waiting = run('next', { state: conversation.state, event: { kind: 'ask-choice', scope: 'delegated', capabilities: textCapabilities, question,
    ideaGroup: { id: 'ideas', designRevision: 'revision-1', companions: {}, dependencies: { a: [], b: [] } } } }).output;
  assert.equal(waiting.kind, 'waiting');
  const altered = { ...waiting.state, pending: { ...waiting.state.pending, question: { ...question, explanation: 'Different prompt' } } };
  assert.equal(run('next', { state: altered }).output.kind, 'invalid-input');
  const answer = { channel: 'text', instance: waiting.state.pending.instance, value: '1' };
  const saved = run('next', { state: waiting.state, event: { kind: 'answer', response: answer, comments: { b: '  Needs evidence  ' } } }).output;
  assert.equal(saved.state.phase, 'active');
  const group = saved.state.decisions.at(-1);
  assert.deepEqual(group.selectedIdeas, ['a']);
  assert.deepEqual(group.rejectedIdeas, ['b']);
  assert.deepEqual(group.comments, { b: '  Needs evidence  ' });
  assert.equal(run('next', { state: saved.state, event: { kind: 'answer', response: answer } }).output.kind, 'invalid-event');
});

test('companion bytes and paths are verified before review, approval, and resume', (run, root) => {
  const step = (state, event) => run('next', { state, event }).output;
  writeFileSync(join(root, 'design.md'), '# Design');
  writeFileSync(join(root, 'brief.md'), '# Brief');
  const design = run('design', { path: 'design.md' }).output;
  const brief = run('design', { path: 'brief.md' }).output;
  const initial = initialState('companion-check');
  const selected = step(initial, { kind: 'select-skills', mode: 'discover-quick', selected: [] }).state;
  const sized = step(selected, { kind: 'facts', facts: { clear: true, discuss: false } }).state;
  const ready = step(sized, { kind: 'skill-result', ...quickWork.results[0] }).state;
  assert.equal(step(ready, { kind: 'advance', ...design, companions: { '../outside': brief.revision } }).kind, 'recovery');
  assert.equal(step(ready, { kind: 'advance', ...design, companions: { 'brief.md': 'sha256:bad' } }).kind, 'recovery');
  symlinkSync(join(root, 'brief.md'), join(root, 'alias.md'));
  assert.equal(step(ready, { kind: 'advance', ...design, companions: { 'alias.md': brief.revision } }).kind, 'recovery');
  const review = step(ready, { kind: 'advance', ...design, companions: { 'brief.md': brief.revision } }).state;
  const waiting = step(review, { kind: 'ask', capabilities: textCapabilities }).state;
  writeFileSync(join(root, 'brief.md'), '# Changed brief');
  const answer = { kind: 'answer', revision: design.revision, response: { channel: 'text', instance: waiting.pending.instance, value: '2' } };
  const stale = step(waiting, answer);
  assert.equal(stale.kind, 'recovery');
  assert.equal(stale.state.phase, 'active');
  assert.equal(run('next', { session: initial.session }).output.kind, 'recovery');
  const changed = run('design', { path: 'brief.md' }).output;
  const revised = step(stale.state, { kind: 'review-revision', ...design, companions: { 'brief.md': changed.revision } }).state;
  const fresh = step(revised, { kind: 'ask', capabilities: textCapabilities }).state;
  const approved = step(fresh, { ...answer, response: { ...answer.response, instance: fresh.pending.instance } });
  assert.equal(approved.state.node, 'complete');
  unlinkSync(join(root, 'brief.md'));
  assert.equal(run('next', { session: initial.session }).output.kind, 'recovery');
  writeFileSync(join(root, 'brief.md'), '# Changed again');
  assert.equal(run('next', { session: initial.session }).output.kind, 'recovery');
});
