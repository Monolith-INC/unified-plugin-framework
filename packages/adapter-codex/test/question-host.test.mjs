import assert from 'node:assert/strict';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { nextDiscovery } from '@agent-plugins/workflows';
import { serveCodexDiscovery } from '../dist/discovery-host.js';

const project = '/example';
const initial = { session: 'discovery-session', occurrence: 0, node: 'context', phase: 'active' };
const answer = (choice) => ({ action: 'accept', content: { choice } });
const runtime = () => {
  const records = new Map();
  return {
    dispatch(message, capabilities) {
      const session = message.session ?? message.state?.session;
      const saved = records.get(session) ?? message.state;
      if (saved === undefined) return { message: { kind: 'recovery' } };
      if (message.state && message.state.occurrence !== saved.occurrence)
        return { message: { kind: 'recovery', state: saved }, state: saved };
      if (message.response && saved.pending?.instance !== message.response.instance)
        return { message: { kind: 'ignored', state: saved }, state: saved };
      const event = message.fallback ? { kind: 'recover-input', instance: message.fallback, reply: message.reply }
        : message.response ? { kind: 'answer', response: message.response, revision: saved.revision }
          : message.event ? { ...message.event, capabilities } : undefined;
      const result = nextDiscovery(saved, event);
      records.set(session, result.state);
      const pending = ['waiting', 'needs-input', 'needs-custom'].includes(result.kind) ? result.state.pending : undefined;
      return { message: result, state: result.state, ...(pending === undefined ? {} : { decision: pending }) };
    },
  };
};

const connect = async (t, elicit, { compatibility = true, timeoutMs, available = true } = {}) => {
  const client = new Client({ name: 'native-discovery-test', version: '1.0.0' }, {
    capabilities: available ? { elicitation: { form: {} } } : {},
  });
  if (available) client.setRequestHandler(ElicitRequestSchema, ({ params }) => elicit(params));
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = serveCodexDiscovery(runtime(), project, serverTransport, compatibility, undefined, timeoutMs);
  t.after(async () => {
    await client.close();
    await server;
  });
  await client.connect(clientTransport);
  const name = compatibility ? 'upf_discovery_question' : 'upf_discovery_entry';
  return async (args, options) => (await client.callTool({ name, arguments: args }, undefined, options)).structuredContent;
};

test('a recorded native form advances once and concurrent calls do not open a second form', async (t) => {
  const started = Promise.withResolvers();
  const reply = Promise.withResolvers();
  const forms = [];
  const ask = await connect(t, (form) => {
    forms.push(form);
    started.resolve();
    return reply.promise;
  });
  const first = ask({ state: initial });
  await started.promise;
  const duplicate = await ask({ state: { ...initial, phase: 'waiting' } });
  assert.equal(duplicate.kind, 'waiting');
  assert.deepEqual(forms[0].requestedSchema.properties.choice.oneOf[0], { const: 'choice:conversation', title: 'Discuss the request' });
  reply.resolve(answer('choice:conversation'));
  assert.equal((await first).state.node, 'conversation');
  assert.equal((await ask({ state: initial })).kind, 'recovery');
  assert.equal(forms.length, 1);
});

test('invalid, declined, cancelled, and failed form responses keep Discovery pending', async (t) => {
  const replies = [answer('conversation'), { action: 'decline' }, { action: 'cancel' }, new Error('Form failed')];
  const ask = await connect(t, () => {
    const response = replies.shift();
    if (response instanceof Error) throw response;
    return response;
  });
  for (const [index, reason] of ['unavailable', 'dismissed', 'dismissed', 'unavailable'].entries()) {
    const result = await ask({ state: { ...initial, session: 'interrupted-' + index } });
    assert.equal(result.kind, reason === 'dismissed' ? 'dismissed' : 'host-unavailable');
    assert.equal(result.reason, reason);
    assert.equal(result.state.phase, 'waiting');
    assert.equal(result.state.node, 'context');
    assert.equal(result.state.pending.kind, 'text');
  }
});

test('an unavailable client uses shared text recovery without sending a form', async (t) => {
  const ask = await connect(t, () => assert.fail('unexpected form'), { available: false });
  const result = await ask({ state: initial });
  assert.equal(result.kind, 'waiting');
  assert.equal(result.state.pending.kind, 'text');
  assert.equal(result.recoveryUnit, '3-mechanics/question-unavailable');
});

test('a stalled native form times out while an independent session completes', async (t) => {
  const started = Promise.withResolvers();
  const late = Promise.withResolvers();
  const ask = await connect(t, ({ message }) => {
    if (message === 'Independent?') return answer('choice:conversation');
    started.resolve();
    return late.promise;
  }, { timeoutMs: 75 });
  const pending = ask({ state: initial, reply: false });
  await started.promise;
  const independent = await ask({ state: { ...initial, session: 'independent' },
    wording: { explanation: 'Independent?', labels: { conversation: 'Discuss', design: 'Design' } } });
  assert.equal(independent.state.node, 'conversation');
  const recovered = await pending;
  assert.equal(recovered.reason, 'timeout');
  assert.equal(recovered.recoveryUnit, '3-mechanics/question-timeout');
  assert.equal(recovered.state.pending.kind, 'needs-input');
  late.resolve(answer('choice:conversation'));
  const stale = await ask({ state: initial });
  assert.equal(stale.kind, 'invalid-event');
  assert.deepEqual(stale.state, recovered.state);
});

test('the primary adapter carries localized wording and preserves literal custom responses', async (t) => {
  const requests = [];
  const literal = '  choice:conversation  ';
  const ask = await connect(t, (form) => {
    requests.push(form);
    return form.requestedSchema.properties.choice ? answer('custom') : { action: 'accept', content: { answer: literal } };
  }, { compatibility: false });
  const result = await ask({ project, operation: 'next', state: initial, event: {
    kind: 'ask', language: 'pt-BR',
    wording: { explanation: 'Como quer seguir?', labels: { design: 'Prosseguir', conversation: 'Conversar' } },
  } });
  assert.equal(requests[0].message, 'Como quer seguir?');
  const choice = requests[0].requestedSchema.properties.choice;
  assert.equal(choice.title, 'Resposta');
  assert.deepEqual(choice.oneOf, [
    { const: 'choice:conversation', title: 'Conversar' },
    { const: 'choice:design', title: 'Prosseguir' },
    { const: 'custom', title: 'Outra opção' },
  ]);
  assert.equal(requests[1].message, 'Digite sua resposta.');
  assert.equal(requests[1].requestedSchema.properties.answer.title, 'Sua resposta');
  assert.equal(result.kind, 'needs-clarification');
  assert.equal(result.custom, literal);
});

test('native choices show each option benefit in the default language', async () => {
  const { codexQuestionPort } = await import('../dist/question-host.js');
  const forms = [];
  const pending = { instance: 'decision-1', displayedKeys: ['quick', 'thorough'], question: {
    kind: 'single', explanation: 'How should we proceed?', allowOther: true,
    options: [{ key: 'quick', label: 'Quick', description: 'Produce a short design' },
      { key: 'thorough', label: 'Thorough', description: 'Review edge cases' }],
  } };
  const response = await codexQuestionPort(async (form) => { forms.push(form); return answer('choice:quick'); }).ask(pending, new AbortController().signal)();
  assert.deepEqual(forms[0].requestedSchema.properties.choice.oneOf.slice(0, 2), [
    { const: 'choice:quick', title: 'Quick — Produce a short design' },
    { const: 'choice:thorough', title: 'Thorough — Review edge cases' },
  ]);
  assert.deepEqual(response, { instance: 'decision-1', channel: 'native', keys: ['quick'] });
});

test('canvas submits idea comments with the exact decision and selection', async (t) => {
  const requests = [];
  const question = { kind: 'several', explanation: 'Choose ideas', allowOther: true, allowNone: true,
    options: [{ key: 'idea-a', label: 'Idea A', group: 'Ideas' }, { key: 'idea-b', label: 'Idea B', group: 'Ideas' }] };
  const decision = { kind: 'canvas', instance: 'group-1', question, displayedKeys: ['idea-a', 'idea-b'],
    answerForms: [], continuation: { instance: 'group-1', question, displayedKeys: ['idea-a', 'idea-b'], answered: false, channel: 'canvas', allowNone: true } };
  const state = { ...initial, phase: 'waiting', pending: decision, ideaGroup: { id: 'ideas', designRevision: 'rev', companions: {}, dependencies: {} } };
  const mock = { dispatch(message) { requests.push(message); return message.response
    ? { message: { kind: 'selected' }, state: { ...initial, occurrence: 1 } }
    : { message: { kind: 'waiting', state }, state, decision }; } };
  const client = new Client({ name: 'canvas-test', version: '1' }, { capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } } });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = serveCodexDiscovery(mock, project, serverTransport);
  t.after(async () => { await client.close(); await server; });
  await client.connect(clientTransport);
  const shown = await client.callTool({ name: 'upf_show_discovery_choice', arguments: { project, session: initial.session, instance: 'group-1' } });
  assert.equal(shown.structuredContent.choice.ideaGroup, true);
  assert.equal(shown.structuredContent.choice.options[0].group, 'Ideas');
  const result = await client.callTool({ name: 'upf_submit_discovery_choice', arguments: { session: initial.session, instance: 'group-1', keys: ['idea-a'], comments: { 'idea-b': 'Needs more evidence' } } });
  assert.equal(result.structuredContent.answerRecorded, true);
  assert.deepEqual(requests.at(-1).response, { channel: 'canvas', instance: 'group-1', keys: ['idea-a'] });
  assert.deepEqual(requests.at(-1).comments, { 'idea-b': 'Needs more evidence' });
});
