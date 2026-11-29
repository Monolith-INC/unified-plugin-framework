import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const cli = fileURLToPath(new URL('../dist/index.js', import.meta.url));
const item = { id: 'DAY-002', title: 'Add due dates', description: 'Clarify before planning.', kind: 'feature', state: 'backlog', parent: '', url: '', artifacts: [] };
const fixture = (t, target = item) => {
  const root = mkdtempSync(join(tmpdir(), 'upf-entry-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, '.unified-plugin-framework'));
  writeFileSync(join(root, '.unified-plugin-framework.json'), JSON.stringify({ language: 'en', artifactsPath: 'docs/work-items', tracker: { adapter: 'local', values: {} } }));
  writeFileSync(join(root, '.unified-plugin-framework', 'items.json'), JSON.stringify([target]));
  return root;
};
const question = (root, verb, input) => JSON.parse(execFileSync(process.execPath, [cli, 'question', verb, JSON.stringify(input)], { cwd: root }));
const entry = (root, input) => question(root, 'entry', input);
const textAnswer = (root, result, value) => entry(root, { session: result.state.session, response: {
  channel: 'text', instance: result.entry.decision.instance, value,
} });
const position = (result, row) => String(result.entry.decision.numbered.find(row).number);
const appMime = 'text/html;profile=mcp-app';
const appExtension = { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: [appMime] } } };
const connect = async (t, root, capabilities) => {
  const client = new Client({ name: 'entry-test', version: '1.0.0' }, { capabilities });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [cli, 'question', 'serve-entry', '--project', root], stderr: 'pipe' }));
  t.after(() => client.close());
  return client;
};
const call = async (client, name, args) => (await client.callTool({ name, arguments: args })).structuredContent;
const submit = (client, current, keys) => call(client, 'upf_submit_discovery_choice', { session: current.state.session,
  instance: current.choice.instance, keys });

test('the current tracker owns the entry and Quick remains a recommendation until selected', (t) => {
  const content = '# Approved in another checkout';
  const artifact = { kind: 'approved-design', title: 'Design', content, revision: `sha256:${createHash('sha256').update(content).digest('hex')}` };
  const current = fixture(t);
  const other = fixture(t, { ...item, artifacts: [artifact] });
  assert.equal(entry(other, { ref: item.id }).kind, 'linked-design');
  const begun = entry(current, { ref: item.id });
  assert.equal(begun.entry.ref, item.id);
  assert.equal(begun.entry.step, 'mode');
  assert.equal(begun.state.work, undefined);
  assert.deepEqual(begun.entry.decision.displayedKeys, ['discover-quick', 'discover-thorough', 'discover-comprehensive', 'discover-research']);
  assert.equal(begun.entry.decision.question.options[0].recommended, true);
  const fabricated = question(current, 'next', { state: begun.state, event: { kind: 'select-skills', mode: 'discover-research', selected: [] } });
  assert.equal(fabricated.kind, 'recovery');
  const extras = textAnswer(current, begun, position(begun, ({ key }) => key === 'discover-quick'));
  assert.equal(extras.entry.step, 'extras');
  assert.equal(extras.entry.mode, 'discover-quick');
  const skip = position(extras, ({ kind }) => kind === 'none');
  const accepted = textAnswer(current, extras, skip);
  assert.deepEqual(accepted.state.work, { mode: 'discover-quick', selected: [], results: [] });
  assert.equal(textAnswer(current, extras, skip).kind, 'ignored');
  assert.deepEqual(question(current, 'next', { session: begun.state.session }).state, accepted.state);
});

test('an explicit approach skips its picker and excludes already required steps', (t) => {
  const root = fixture(t, { ...item, artifacts: [{ kind: 'approved-design', title: 'Stale', content: 'changed', revision: 'old' }] });
  const current = entry(root, { ref: item.id, mode: 'discover-thorough' });
  assert.equal(current.entry.step, 'extras');
  assert.equal(current.entry.decision.displayedKeys.includes('bmad-forge-idea'), false);
  const otherRow = position(current, ({ kind }) => kind === 'other');
  const other = textAnswer(root, current, otherRow);
  assert.deepEqual(other.entry.decision.continuation.pendingCustomKeys, []);
  assert.notEqual(other.entry.decision.instance, current.entry.decision.instance);
  assert.equal(textAnswer(root, current, otherRow).kind, 'ignored');
  assert.equal(textAnswer(root, other, '  Compare two layouts  ').entry.custom, '  Compare two layouts  ');
});

test('a custom approach can be discussed and followed by a listed approach', (t) => {
  const root = fixture(t);
  const mode = entry(root, { ref: item.id });
  const pending = textAnswer(root, mode, position(mode, ({ kind }) => kind === 'other'));
  const clarified = textAnswer(root, pending, 'Compare this with a simple reminder');
  assert.equal(clarified.entry.clarification, 'Compare this with a simple reminder');
  assert.equal(clarified.entry.decision.continuation.pendingCustomKeys, undefined);
  assert.notEqual(clarified.entry.decision.instance, pending.entry.decision.instance);
  assert.equal(textAnswer(root, clarified, '1').entry.mode, 'discover-quick');
});

test('MCP Apps negotiation opens the versioned resource and records a multi-select once', async (t) => {
  const root = fixture(t);
  const client = await connect(t, root, appExtension);
  const tools = await client.listTools();
  const uri = tools.tools.find(({ name }) => name === 'upf_discovery_entry')._meta.ui.resourceUri;
  const resource = (await client.readResource({ uri })).contents[0];
  assert.equal(resource.mimeType, appMime);
  assert.match(resource.text, /upf_submit_discovery_choice/);
  const mode = await call(client, 'upf_discovery_entry', { project: root, ref: item.id });
  assert.equal(mode.choice.multiple, false);
  assert.equal(mode.choice.options.length, 4);
  const extras = await submit(client, mode, ['discover-quick']);
  assert.equal(extras.choice.version, 1);
  assert.equal(extras.choice.multiple, true);
  assert.equal(extras.choice.skipLabel, 'Continue without extra steps');
  const keys = ['bmad-ux', 'bmad-forge-idea'];
  const replies = await Promise.all([submit(client, extras, keys), submit(client, extras, keys)]);
  assert.equal(replies.filter(({ kind }) => kind === 'selected').length, 1);
  assert.deepEqual(entry(root, { session: mode.state.session }).state.work.selected, keys);
  assert.equal((await submit(client, mode, ['discover-research'])).kind, 'ignored');
});

test('unsupported hosts use text and replacing an unavailable view invalidates its callbacks', async (t) => {
  const root = fixture(t);
  await t.test('without the extension', async (sub) => {
    const plain = await connect(sub, root, {});
    const tools = await plain.listTools();
    assert.deepEqual(tools.tools.map(({ name }) => name), ['upf_discovery_entry']);
    assert.equal(tools.tools[0]._meta, undefined);
    const result = await call(plain, 'upf_discovery_entry', { project: root, ref: item.id });
    assert.equal(result.entry.decision.kind, 'text');
    assert.equal(result.choice, undefined);
  });
  const client = await connect(t, root, appExtension);
  const mode = await call(client, 'upf_discovery_entry', { project: root, ref: item.id });
  const plain = await connect(t, root, {});
  const replacement = await call(plain, 'upf_discovery_entry', { project: root, session: mode.state.session });
  assert.equal(replacement.entry.decision.kind, 'text');
  assert.notEqual(replacement.entry.decision.instance, mode.choice.instance);
  assert.equal((await submit(client, mode, ['discover-quick'])).kind, 'ignored');
  assert.equal(textAnswer(root, replacement, '1').entry.step, 'extras');
});


test('resuming extras after a host switch replaces the canvas and the server rejects a foreign project', async (t) => {
  const root = fixture(t);
  const other = fixture(t);
  const client = await connect(t, root, appExtension);
  const wrong = await call(client, 'upf_discovery_entry', { project: other, ref: item.id });
  assert.equal(wrong.kind, 'recovery');
  assert.equal(wrong.state, undefined);
  const extras = await call(client, 'upf_discovery_entry', { project: root, ref: item.id, mode: 'discover-quick' });
  const plain = await connect(t, root, {});
  const replaced = await call(plain, 'upf_discovery_entry', { project: root, session: extras.state.session });
  assert.equal(replaced.entry.decision.kind, 'text');
  assert.equal(replaced.choice, undefined);
  assert.equal((await submit(client, extras, ['bmad-ux'])).kind, 'ignored');
  const selected = textAnswer(root, replaced, position(replaced, ({ kind }) => kind === 'none'));
  assert.equal(selected.kind, 'selected');
  assert.deepEqual(selected.state.work.selected, []);
});
