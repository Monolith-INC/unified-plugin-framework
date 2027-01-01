import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import test from 'node:test';
import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { renderSkill, WORKFLOWS } from '@agent-plugins/workflows';
import { cli, discoveryTestProject, latestDiscoveryRecord, waitForForm } from './discovery-test-project.mjs';
import { entryRequest } from '../dist/discovery-entry.js';
const item = { id: 'DAY-002', title: 'Add due dates', description: 'Clarify before planning.', kind: 'feature', state: 'backlog', parent: '', url: '', artifacts: [] };
const fixture = (t, target = item, language = 'en') => {
  const project = discoveryTestProject(t, 'upf-entry-');
  const { root } = project;
  mkdirSync(join(root, '.unified-plugin-framework'));
  writeFileSync(join(root, '.unified-plugin-framework.json'), JSON.stringify({ language, artifactsPath: 'docs/work-items', tracker: { adapter: 'local', values: {} } }));
  writeFileSync(join(root, '.unified-plugin-framework', 'items.json'), JSON.stringify([target]));
  return project;
};
const question = (root, verb, input) => JSON.parse(execFileSync(process.execPath, [cli, 'question', verb, JSON.stringify(input)], { cwd: root }));
const entry = (root, input) => question(root, 'entry', input);
const textAnswer = (root, result, value) => entry(root, { session: result.state.session, response: {
  channel: 'text', instance: result.entry.decision.instance, value,
} });
const position = (result, row) => String(result.entry.decision.numbered.find(row).number);
const appMime = 'text/html;profile=mcp-app';
const appExtension = { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: [appMime] } } };
test('fresh intake opens an exact unpublished draft and refuses a changed source on resume', (t) => {
  const { root } = fixture(t);
  mkdirSync(join(root, 'backlog'));
  writeFileSync(join(root, 'backlog', 'README.md'), '| ID |\n| --- |\n| DAY-003 |\n');
  const file = join(root, 'backlog', 'DAY-003-due-dates.md');
  writeFileSync(file, '# DAY-003 — Due dates\nOpen decision: choose a reminder.');
  const begun = entry(root, { ref: 'DAY-003' });
  assert.equal(begun.kind, 'entry-choice');
  assert.equal(begun.entry.title, 'Due dates');
  assert.equal(begun.entry.source.draft.status, 'unpublished');
  assert.match(begun.entry.decision.question.explanation, /Open decision/);
  assert.match(begun.entry.decision.question.explanation, /Quick Discovery is recommended/);
  writeFileSync(file, '# DAY-003 — Changed');
  assert.equal(entry(root, { session: begun.state.session }).reason, 'draft-source-changed');
});
test('indexed draft by key or exact path never calls or requires the tracker', async t => {
  const { root } = fixture(t);
  mkdirSync(join(root, 'backlog'));
  writeFileSync(join(root, 'backlog', 'README.md'), '| ID |\n| --- |\n| DAY-001 |\n');
  writeFileSync(join(root, 'backlog', 'DAY-001-task-counts.md'), '# DAY-001: Show both task counts');
  const settings = JSON.parse(readFileSync(join(root, '.unified-plugin-framework.json'), 'utf8'));
  const trackerCalls = [];
  const undesired = (...args) => async () => {
    trackerCalls.push(args);
    throw Error('Fresh draft intake must not touch the tracker');
  };
  const io = { readSettings: async () => ({ ok: true, value: settings }), saveSettings: undesired, local: undesired, remote: undesired, discoverySubject: undesired };
  const byKey = await entryRequest(root, { ref: 'DAY-001' }, undefined, io);
  const byPath = await entryRequest(root, { ref: 'backlog/DAY-001-task-counts.md' }, undefined, io);
  assert.equal(byKey.kind, 'entry-choice');
  assert.equal(byPath.kind, 'entry-choice');
  assert.equal(byPath.entry.ref, 'DAY-001');
  assert.deepEqual(byPath.entry.source.draft, byKey.entry.source.draft);
  assert.equal(byPath.entry.source.requestedRef, 'backlog/DAY-001-task-counts.md');
  assert.equal(entry(root, { session: byPath.state.session }).kind, 'entry-choice');
  const invalidPath = await entryRequest(root, { ref: 'backlog/../DAY-001.md' }, undefined, io);
  assert.equal(invalidPath.reason, 'draft-search-incomplete');
  assert.deepEqual(trackerCalls, []);
});
test('unrelated readable malformed backlog index does not block an existing tracker Story', (t) => {
  const { root } = fixture(t, { ...item, id: 'STORY-0001', kind: 'user_story', state: 'in_progress' });
  mkdirSync(join(root, 'backlog'));
  const index = join(root, 'backlog', 'README.md');
  writeFileSync(index, '# Backlog\n| Other malformed row | DAY-001 |\n');
  writeFileSync(join(root, 'backlog', 'DAY-001.md'), '# DAY-001: Unrelated draft');
  const begun = entry(root, { ref: 'STORY-0001' });
  assert.equal(begun.kind, 'resume-work');
  assert.equal(begun.ref, 'STORY-0001');
  writeFileSync(index, '# Backlog\n| STORY-0001 | malformed, unresolved entry |\n');
  assert.equal(entry(root, { ref: 'STORY-0001' }).reason, 'draft-search-incomplete');
});
test('mode prompt bounds source excerpt while preserving the full source', (t) => {
  const { root } = fixture(t, {...item, description: 'A'.repeat(10000)});
  const begun = entry(root, { ref: item.id });
  assert.equal(begun.entry.source.description.length, 10000);
  assert.ok(begun.entry.decision.question.explanation.length < 800);
  assert.equal(begun.entry.step, 'mode');
});
test('first named entry preserves the setup handoff and suspended reference', (t) => {
  const { root } = discoveryTestProject(t, 'upf-entry-setup-');
  const result = entry(root, { ref: 'DAY-002' });
  assert.equal(result.status, 'setup-needed');
  assert.deepEqual(result.request, { operation: 'get_work_item', ref: 'DAY-002' });
});
test('duplicate draft keys require an explicit returned path', (t) => {
  const { root } = fixture(t);
  mkdirSync(join(root, 'backlog'));
  writeFileSync(join(root, 'backlog', 'README.md'), '| ID |\n| --- |\n| DAY-003 |\n');
  writeFileSync(join(root, 'backlog', 'DAY-003-one.md'), '# DAY-003: One');
  writeFileSync(join(root, 'backlog', 'DAY-003-two.md'), '# DAY-003: Two');
  const ambiguous = entry(root, { ref: 'DAY-003' });
  assert.equal(ambiguous.reason, 'draft-ambiguous');
  const selected = entry(root, { ref: 'DAY-003', draftPath: 'backlog/DAY-003-two.md' });
  assert.equal(selected.entry.title, 'Two');
  assert.equal(entry(root, { session: selected.state.session }).kind, 'entry-choice');
});
const call = async (client, name, args) => (await client.callTool({ name, arguments: args })).structuredContent;
const submit = (client, current, keys) => call(client, 'upf_submit_discovery_choice', { session: current.state.session,
  instance: current.choice.instance, keys });
const directionTest = async (t, keys) => {
  const { root, connect } = fixture(t);
  mkdirSync(join(root, 'backlog'));
  writeFileSync(join(root, 'backlog', 'README.md'), '| ID |\n| --- |\n| DAY-001 |\n');
  writeFileSync(join(root, 'backlog', 'DAY-001-task-counts.md'), '# DAY-001 — Task counts');
  const client = await connect(appExtension);
  const mode = await call(client, 'upf_discovery_entry', { project: root, ref: 'DAY-001' });
  const extras = await submit(client, mode, ['discover-quick']);
  const selected = await submit(client, extras, keys);
  assert.equal(selected.kind, 'selected');
  assert.deepEqual(selected.state.work.selected, keys);
  const next = (event) => call(client, 'upf_discovery_entry', {
    project: root, operation: 'next', session: selected.state.session, ...(event === undefined ? {} : { event }),
  });
  return { root, selected, next, client };
};
const quickBranches = [['bmad-product-brief', 'bmad-prd'], []];
test('malformed direction wording returns a retry that preserves both Quick branches', async t => {
  await Promise.all(quickBranches.map(keys => t.test(keys.join(', ') || 'no extras', async sub => {
    const { selected, next, client } = await directionTest(sub, keys);
    const failed = await next({ kind: 'ask', language: 'en', wording: 'How should we proceed?' });
    assert.equal(failed.kind, 'invalid-input');
    assert.equal(failed.reason, 'invalid-direction-wording');
    assert.match(failed.instruction, /same.*session.*retryEvent/i);
    assert.deepEqual((await next()).state, selected.state);
    const recovered = await next(failed.retryEvent);
    assert.equal(recovered.choice.blueprint, 'upf.choice');
    const advanced = await submit(client, recovered, ['conversation']);
    assert.equal(advanced.state.node, 'conversation');
    assert.deepEqual(advanced.state.work.selected, keys);
  })));
});
test('the normal native design handoff opens review and converges on requirements in both Quick branches', async t => {
  const framework = new URL('../../../', import.meta.url);
  const lock = JSON.parse(readFileSync(new URL('io.github.monolith-inc.upf/onboarded.lock.json', framework), 'utf8'));
  for (const mode of ['discover-quick', 'discover-thorough', 'discover-comprehensive', 'discover-research']) {
    const skill = renderSkill(readFileSync(new URL(`skills/${mode}/SKILL.md`, framework), 'utf8'), WORKFLOWS.discovery, mode, lock);
    assert.equal(skill.ok, true);
    assert.match(skill.text, /operation: 'design'.*path.*actual saved project file/);
    assert.doesNotMatch(skill.text, /Before entering a discussion.*advance from context/);
  }
  await Promise.all(quickBranches.map(keys => t.test(keys.join(', ') || 'no extras', async sub => {
    const { root, selected, next, client } = await directionTest(sub, keys);
    const resumed = await next();
    assert.equal(resumed.handoff.kind, 'native-discovery');
    assert.equal(resumed.handoff.skill, 'discover-quick');
    assert.deepEqual(resumed.handoff.selected, keys);
    const { tool, ...request } = resumed.handoff.output;
    const design = '# Task counts\nShow active and completed totals.\n';
    writeFileSync(join(root, 'Design.md'), design);
    const present = () => call(client, tool, { ...request, path: 'Design.md' });
    const absent = await call(client, tool, { ...request, path: 'missing.md' });
    assert.equal(absent.kind, 'recovery');
    assert.deepEqual((await next()).state, selected.state);
    const first = await present();
    if (keys.length > 0) {
      assert.equal(first.kind, 'recovery');
      assert.equal(first.state.node, 'review');
      assert.match(first.instruction, /bmad-product-brief/);
      assert.equal(first.retry.operation, 'design');
      for (const step of keys) {
        writeFileSync(join(root, `${step}.md`), `# ${step}\n${design}`);
        const recorded = await next({ kind: 'skill-result', step, status: 'completed', evidence: `${step}.md`, revision: first.design.revision, material: first.design.material });
        assert.equal(recorded.kind, 'ready');
      }
    }
    const pending = keys.length === 0 ? first : await present();
    assert.equal(pending.state.node, 'review');
    assert.equal(pending.choice.blueprint, 'upf.choice');
    assert.equal(pending.choice.review.revision, 'sha256:' + createHash('sha256').update(design).digest('hex'));
    assert.equal(pending.state.work.results.some(result => result.step === 'brainstorming'), false);
    assert.equal((await present()).choice.instance, pending.choice.instance);
    const accepted = await submit(client, pending, ['complete']);
    assert.equal(accepted.handoff.kind, 'prepare-requirements');
    const requirements = '# Requirements\nFR-1: Show active and completed totals.\n';
    writeFileSync(join(root, 'Requirements.md'), requirements);
    // Shape only: the packaged gate exercises the actual installed native ABT.
    const module = join(root, '.upf-tools/plugins/agile-backlog-toolkit/source/orchestrator_core');
    mkdirSync(module, {recursive:true});
    writeFileSync(join(module, '__init__.py'), '');
    writeFileSync(join(module, '__main__.py'), `import json; print(json.dumps(dict(status="next",skill="generate-work-item")))`);
    const handoff = await next({ kind: 'requirements-complete', path: 'Requirements.md', revision: 'sha256:' + createHash('sha256').update(requirements).digest('hex') });
    assert.equal(handoff.handoff.kind, 'prepare-native-backlog');
    assert.equal(handoff.handoff.tool.server, 'agile-backlog-toolkit-orchestrator');
    assert.equal(handoff.handoff.tool.tool, 'refine-backlog');
    assert.equal(handoff.handoff.requirements.path, 'Requirements.md');
  })));
});
test('the native design review rejects a stale approval and reopens the revised exact file', async t => {
  const { root, selected, client } = await directionTest(t, []);
  const { tool, ...request } = selected.handoff.output;
  const file = join(root, 'Design.md');
  writeFileSync(file, '# First design');
  const first = await call(client, tool, { ...request, path: 'Design.md' });
  writeFileSync(file, '# Revised design');
  const revised = await call(client, tool, { ...request, path: 'Design.md' });
  assert.notEqual(first.choice.review.revision, revised.choice.review.revision);
  assert.notEqual(first.choice.instance, revised.choice.instance);
  assert.equal((await submit(client, first, ['complete'])).kind, 'ignored');
  assert.equal((await submit(client, revised, ['complete'])).handoff.kind, 'prepare-requirements');
});
test('the host entry accepts free-form input without requiring a tracker item', async (t) => {
  const { root, connect } = fixture(t);
  const host = await connect({});
  const tracker = join(root, '.unified-plugin-framework', 'items.json');
  const baseline = readFileSync(tracker);
  for (const title of ['Billing', 'Help me simplify the onboarding flow.', 'docs/discovery-notes.md', '# A rough draft\nA first thought.']) {
    const result = await call(host, 'upf_discovery_entry', { project: root, title });
    assert.equal(result.entry.step, 'mode');
    assert.equal(result.entry.title, title);
    assert.deepEqual(readFileSync(tracker), baseline);
  }
});
test('an entry copied into another project cannot authorize a response', (t) => {
  const {root} = fixture(t);
  const {root:other} = fixture(t);
  const started = entry(root,{ref:item.id});
  const sessions = '.upf-tools/discovery-sessions';
  cpSync(join(root,sessions),join(other,sessions),{recursive:true});
  assert.equal(textAnswer(other,started,'1').kind,'recovery');
  assert.equal(entry(root,{session:started.state.session}).entry.step,'mode');
});
test('the current tracker owns the entry and Quick remains a recommendation until selected', (t) => {
  const content = '# Approved in another checkout';
  const artifact = { kind: 'approved-design', title: 'Design', content, revision: `sha256:${createHash('sha256').update(content).digest('hex')}` };
  const { root: current } = fixture(t);
  const { root: other } = fixture(t, { ...item, artifacts: [artifact] });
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
  assert.deepEqual(accepted.state.decisions.map(({node, project, channel}) => [node, project, channel]),
    [['mode', current, 'text'], ['extras', current, 'text']]);
  assert.deepEqual(accepted.state.decisions[0].question, begun.entry.decision.question);
  assert.equal(accepted.state.decisions[1].response.value, skip);
  assert.deepEqual(accepted.state.work, { mode: 'discover-quick', selected: [], results: [] });
  assert.equal(textAnswer(current, extras, skip).kind, 'ignored');
  assert.deepEqual(question(current, 'next', { session: begun.state.session }).state, accepted.state);
});

test('Discovery preserves localized entry choices across the project CLI and connected host', async (t) => {
  const cases = [
    ['en', 'Quick Discovery', 'Explore the experience', 'Continue without extra steps'],
    ['pt-BR', 'Exploração rápida', 'Explorar a experiência', 'Continuar sem etapas extras'],
  ];
  await Promise.all(cases.map(async ([language, quick, ux, skip]) => {
    const { root, connect } = fixture(t, item, language);
    const client = await connect(appExtension);
    const begun = entry(root, { ref: item.id });
    const app = await call(client, 'upf_discovery_entry', { project: root, ref: item.id });
    assert.equal(app.choice.options[0].label, quick);
    assert.equal(app.choice.options[0].key, 'discover-quick');
    assert.equal(app.choice.options[0].description, begun.entry.decision.question.options[0].description);
    const extras = await submit(client, app, ['discover-quick']);
    const saved = textAnswer(root, begun, '1');
    const option = extras.choice.options.find(({ key }) => key === 'bmad-ux');
    assert.equal(option.label, ux);
    assert.equal(option.description, saved.entry.decision.question.options.find(({ key }) => key === 'bmad-ux').description);
    assert.equal(extras.choice.skipLabel, skip);
    assert.equal(entry(root, { title: 'Idea', mode: 'discover-quick' }).entry.decision.question.continueLabel, skip);
    const fallback = entry(root, { session: app.state.session, fallback: extras.choice.instance });
    assert.equal(fallback.entry.decision.numbered.find(({ kind }) => kind === 'none').label, skip);
    assert.deepEqual(textAnswer(root, fallback, position(fallback, ({ kind }) => kind === 'none')).state.work.selected, []);
  }));
});

test('ticket entry requires an explicit revision when valid linked approvals disagree', (t) => {
  const artifact = (content) => ({ kind: 'approved-design', title: content, content,
    revision: `sha256:${createHash('sha256').update(content).digest('hex')}` });
  const first = artifact('First approved design');
  const current = artifact('Revised approved design');
  const { root } = fixture(t, { ...item, artifacts: [first, current, first] });
  const conflict = entry(root, { ref: item.id });
  assert.equal(conflict.kind, 'recovery');
  assert.deepEqual(new Set(conflict.designs.map(({ revision }) => revision)), new Set([first.revision, current.revision]));
  const selected = entry(root, { ref: item.id, approvedRevision: current.revision });
  assert.equal(selected.kind, 'linked-design');
  assert.equal(selected.design.revision, current.revision);
  assert.equal(entry(root, { ref: item.id, approvedRevision: 'unverified' }).kind, 'recovery');
  const expired = entry(fixture(t).root, { ref: item.id, approvedRevision: current.revision });
  assert.equal(expired.reason, 'stale-approved-revision');
  assert.match(expired.instruction, /start Discovery again/);
  assert.equal(expired.designs, undefined);
});

test('an explicit approach skips its picker and excludes already required steps', (t) => {
  const { root } = fixture(t, { ...item, artifacts: [{ kind: 'approved-design', title: 'Stale', content: 'changed', revision: 'old' }] });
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
  const { root } = fixture(t);
  const mode = entry(root, { ref: item.id });
  const pending = textAnswer(root, mode, position(mode, ({ kind }) => kind === 'other'));
  const clarified = textAnswer(root, pending, 'Compare this with a simple reminder');
  assert.equal(clarified.entry.clarification, 'Compare this with a simple reminder');
  assert.equal(clarified.entry.decision.continuation.pendingCustomKeys, undefined);
  assert.notEqual(clarified.entry.decision.instance, pending.entry.decision.instance);
  assert.equal(textAnswer(root, clarified, '1').entry.mode, 'discover-quick');
});

test('MCP Apps negotiation opens the versioned resource and records a multi-select once', async (t) => {
  const { root, connect } = fixture(t);
  const client = await connect(appExtension);
  const tools = await client.listTools();
  assert.equal(tools.tools.find(({ name }) => name === 'upf_discovery_entry')._meta?.ui, undefined);
  const uri = tools.tools.find(({ name }) => name === 'upf_show_discovery_choice')._meta.ui.resourceUri;
  const resource = (await client.readResource({ uri })).contents[0];
  assert.equal(resource.mimeType, appMime);
  assert.match(resource.text, /upf_submit_discovery_choice/);
  assert.doesNotMatch(resource.text, /recorded UPF session|payload\?\.instruction|presentation\.diagnostic/);
  const mode = await call(client, 'upf_discovery_entry', { project: root, ref: item.id });
  assert.equal(mode.choice.multiple, false);
  assert.equal(mode.choice.options.length, 4);
  assert.equal(mode.showChoice.tool, 'upf_show_discovery_choice');
  const shown = await call(client, mode.showChoice.tool, { project: root, ...mode.showChoice });
  assert.equal(shown.choice.instance, mode.choice.instance);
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

test('a canvas decision gives the agent an executable display action in the tool text, not a text menu', async t => {
  const { root, connect } = fixture(t);
  const client = await connect(appExtension);
  const chat = 'fresh-canvas-routing';
  const response = await client.callTool({ name: 'upf_discovery_entry', arguments: { project: root, ref: item.id, operation: 'entry', chat } });
  const rendered = JSON.parse(response.content[0].text);
  const { showChoice } = rendered;
  assert.equal(rendered.showChoice.tool, 'upf_show_discovery_choice');
  assert.match(rendered.instruction, /display.*before.*reply.*do not.*text/i);
  assert.deepEqual(showChoice, response.structuredContent.showChoice);
  assert.equal(showChoice.project, root);
  assert.equal(showChoice.chat, chat);
  const { tool, ...args } = showChoice;
  const displayed = await client.callTool({ name: tool, arguments: args });
  assert.equal(displayed.structuredContent.choice.instance, showChoice.instance);
  assert.equal(displayed.structuredContent.showChoice, undefined);
  const next = await submit(client, displayed.structuredContent, ['discover-quick']);
  assert.equal(next.choice.multiple, true);
  assert.equal(next.showChoice, undefined);
});

test('unsupported hosts use text and replacing an unavailable view invalidates its callbacks', async (t) => {
  const { root, connect } = fixture(t);
  await t.test('without the extension', async () => {
    const plain = await connect({});
    const tools = await plain.listTools();
    assert.deepEqual(tools.tools.map(({ name }) => name), ['upf_discovery_entry']);
    assert.equal(tools.tools[0]._meta, undefined);
    const result = await call(plain, 'upf_discovery_entry', { project: root, ref: item.id });
    assert.equal(result.entry.decision.kind, 'text');
    assert.equal(result.choice, undefined);
  });
  const client = await connect(appExtension);
  const mode = await call(client, 'upf_discovery_entry', { project: root, ref: item.id });
  const plain = await connect({});
  const replacement = await call(plain, 'upf_discovery_entry', { project: root, session: mode.state.session });
  assert.equal(replacement.entry.decision.kind, 'text');
  assert.equal(replacement.entry.decision.instance, mode.choice.instance);
  assert.ok(['invalid', 'ignored'].includes((await submit(client, mode, ['discover-quick'])).kind));
  assert.equal(textAnswer(root, replacement, '1').entry.step, 'extras');
});


test('resuming extras after a host switch replaces the canvas and the server rejects a foreign project', async (t) => {
  const { root, connect } = fixture(t);
  const { root: other } = fixture(t);
  const client = await connect(appExtension);
  const wrong = await call(client, 'upf_discovery_entry', { project: other, ref: item.id });
  assert.equal(wrong.kind, 'recovery');
  assert.equal(wrong.state, undefined);
  const extras = await call(client, 'upf_discovery_entry', { project: root, ref: item.id, mode: 'discover-quick' });
  const plain = await connect({});
  const replaced = await call(plain, 'upf_discovery_entry', { project: root, session: extras.state.session });
  assert.equal(replaced.entry.decision.kind, 'text');
  assert.equal(replaced.choice, undefined);
  assert.ok(['invalid', 'ignored'].includes((await submit(client, extras, ['bmad-ux'])).kind));
  const selected = textAnswer(root, replaced, position(replaced, ({ kind }) => kind === 'none'));
  assert.equal(selected.kind, 'selected');
  assert.deepEqual(selected.state.work.selected, []);
});

test('the Codex adapter uses one recorded canvas route for entry, directions and delegated choices', async (t) => {
  const { root, connect } = fixture(t);
  const client = await connect(appExtension);
  const ask = (host, session, event) => call(host, 'upf_discovery_entry', { project: root, operation: 'next', session, event });
  const mode = await call(client, 'upf_discovery_entry', { project: root, ref: item.id });
  const extras = await submit(client, mode, ['discover-research']);
  const selected = await submit(client, extras, ['bmad-advanced-elicitation']);
  const { session } = selected.state;
  const context = await ask(client, session, { kind: 'ask' });
  assert.equal(context.choice.blueprint, 'upf.choice');
  assert.equal((await submit(client, context, ['conversation'])).state.node, 'conversation');

  const consent = await ask(client, session, { kind: 'ask-choice', scope: 'delegated', question: {
    kind: 'confirm', explanation: 'Approve the research plan?', acceptLabel: 'Approve', declineLabel: 'Review the plan', safeDefault: 'decline',
  } });
  assert.equal(consent.choice.customLabel, null);
  const approved = await submit(client, consent, ['apply']);
  assert.equal(approved.answerRecorded, true);
  assert.equal(approved.state.decisionAnswer.answer.consent, 'accepted');

  const direction = await ask(client, session, { kind: 'ask' });
  assert.equal((await submit(client, direction, ['elicitation'])).state.node, 'elicitation');
  const methods = await ask(client, session, { kind: 'ask-choice', scope: 'elicitation-methods', question: {
    kind: 'several', explanation: 'Which methods should we use?', allowOther: true, allowNone: true, continueLabel: 'Proceed',
    options: [{ key: 'edge', label: 'Boundary & Edge Case Sweep' }, { key: 'premortem', label: 'Pre-mortem Analysis' },
      { key: '@reshuffle', label: 'Reshuffle' }],
  } });
  assert.equal(methods.choice.multiple, true);
  assert.equal(methods.choice.continueLabel, 'Run selected methods');
  assert.equal(methods.choice.skipLabel, 'Proceed without selecting methods');
  await client.close();

  const restarted = await connect(appExtension);
  const saved = await ask(restarted, session);
  assert.equal(saved.choice.instance, methods.choice.instance);
  const stale = question(root, 'route', { operation: 'next', session, state: selected.state,
    response: { channel: 'text', instance: saved.choice.instance, value: '1' } });
  assert.equal(stale.kind, 'recovery');
  assert.equal((await submit(restarted, saved, ['edge', '@reshuffle'])).kind, 'invalid-event');
  const mixed = await call(restarted, 'upf_submit_discovery_choice', { session, instance: saved.choice.instance,
    keys: ['@reshuffle'], custom: 'My method' });
  assert.equal(mixed.kind, 'invalid-event');
  const accepted = await submit(restarted, saved, ['edge', 'premortem']);
  assert.equal(accepted.answerRecorded, true);
  assert.deepEqual(accepted.state.elicitation.selected, ['edge', 'premortem']);
  assert.equal((await submit(restarted, saved, ['edge'])).kind, 'ignored');
  assert.deepEqual((await ask(restarted, session)).state.decisionAnswer.answer.keys, ['edge', 'premortem']);
});

test('custom canvas directions acknowledge the saved answer and allow the chat to continue', async (t) => {
  const { root, connect } = fixture(t);
  const canvas = await connect(appExtension);
  const extras = await call(canvas, 'upf_discovery_entry', { project: root, ref: item.id, mode: 'discover-quick' });
  const selected = await submit(canvas, extras, []);
  const { session } = selected.state;
  const waiting = await call(canvas, 'upf_discovery_entry', { project: root, operation: 'next', session, event: { kind: 'ask' } });
  const custom = await call(canvas, 'upf_submit_discovery_choice', { session, instance: waiting.choice.instance, keys: [], custom: 'Compare two options first.' });
  assert.equal(custom.kind, 'needs-clarification');
  assert.equal(custom.answerRecorded, true);
  assert.equal(question(root, 'route', { operation: 'next', session }).custom, 'Compare two options first.');
  assert.equal((await submit(canvas, waiting, ['conversation'])).answerRecorded, undefined);
});

test('an unknown draft-tree approval cannot create Discovery or tracker state', (t) => {
  const { root } = discoveryTestProject(t, 'upf-draft-no-write-');
  const input = join(root, 'proposal.json');
  writeFileSync(input, JSON.stringify({session:'unknown',instance:'unknown',revision:'sha256:unknown',
    items:[{ref:'draft:epic',kind:'epic',title:'A synthetic Epic',parent:null}]}));
  const reply = spawnSync(process.execPath, [cli, 'project', 'draft-tree', '--input', input], { cwd: root, encoding:'utf8' });
  assert.equal(reply.status, 1);
  assert.equal(JSON.parse(reply.stdout).error.details.kind, 'recovery');
  assert.equal(existsSync(join(root, '.upf-tools')), false);
  assert.equal(existsSync(join(root, '.unified-plugin-framework')), false);
});

test('canvas approval separates its prompt from its revision-bound material', async (t) => {
  const { root, connect } = fixture(t);
  const canvas = await connect(appExtension);
  const extras = await call(canvas, 'upf_discovery_entry', { project: root, ref: item.id, mode: 'discover-quick' });
  const selected = await submit(canvas, extras, []);
  const { session } = selected.state;
  const step = (event) => call(canvas, 'upf_discovery_entry', { project: root, operation: 'next', session, event });
  await step({ kind: 'facts', facts: { clear: true, discuss: false } });
  await step({ kind: 'skill-result', step: 'brainstorming', status: 'completed', evidence: 'Settled the due date rules.' });
  const path = join(root, 'Due dates.md');
  writeFileSync(path, '# Due dates');
  const receipt = await call(canvas, 'upf_discovery_entry', { project: root, operation: 'design', path });
  await step({ kind: 'advance', ...receipt });
  const approval = await step({ kind: 'ask' });
  assert.equal(approval.choice.title, 'Do you approve this design?');
  assert.deepEqual(approval.choice.review, { material: receipt.material, revision: receipt.revision });
  let approved = await submit(canvas, approval, ['complete']);
  assert.equal(approved.state.approvedInstance, approval.choice.instance);
  assert.equal(approved.handoff.kind, 'prepare-requirements');
  assert.deepEqual(approved.handoff.nextAction,{plugin:'bmad-method',skill:'bmad-prd'});
  const reqPath='Requirements.md';
  const req='# Requirements\nFR-1: Support due dates.\n';
  writeFileSync(join(root,reqPath),req);
  const revision='sha256:'+createHash('sha256').update(req).digest('hex');
  assert.equal((await step({kind:'requirements-complete',path:reqPath,revision:'sha256:wrong'})).kind,'recovery');
  // Stub inspection only. The installed-owner path is exercised separately.
  const module=join(root,'.upf-tools/plugins/agile-backlog-toolkit/source/orchestrator_core');
  mkdirSync(module,{recursive:true});
  writeFileSync(join(module,'__init__.py'),'');
  writeFileSync(join(module,'__main__.py'),`import json; print(json.dumps(dict(status="next",skill="generate-work-item")))`);
  approved=await step({kind:'requirements-complete',path:reqPath,revision});
  assert.equal(approved.handoff.kind, 'prepare-native-backlog');
  assert.equal(approved.handoff.revision, receipt.revision);
  assert.equal(approved.handoff.requirements.path,reqPath);
  // A fresh host can recover the current workflow without a manually copied session.
  const freshStateHost = await connect({});
  const fetched = await call(freshStateHost, 'upf_discovery_entry', { project: root, operation: 'fetch-state' });
  assert.equal(fetched.kind, 'success');
  assert.equal(fetched.state.stage, 'backlog-refinement');
  assert.equal(fetched.state.owner, 'agile-backlog-toolkit');
  assert.equal(fetched.state.sourceRevision, receipt.revision);
  assert.equal(fetched.state.artifactPath, reqPath);
  assert.equal(latestDiscoveryRecord(root).delivery, undefined);
  const advanced = await call(freshStateHost, 'upf_discovery_entry', { project: root, operation: 'next-state' });
  assert.equal(advanced.kind, 'success');
  assert.equal(latestDiscoveryRecord(root).delivery.receipt, advanced.receipt);
  const beforeRepeat = latestDiscoveryRecord(root);
  const repeated = await call(freshStateHost, 'upf_discovery_entry', { project: root, operation: 'next-state' });
  assert.equal(repeated.kind, 'failure');
  assert.equal(repeated.code, 'transition-not-ready');
  assert.deepEqual(latestDiscoveryRecord(root), beforeRepeat);

  assert.match(approved.handoff.instruction, /Invoke the native Agile tool once/);
  assert.deepEqual(approved.handoff.nextAction, { plugin: 'agile-backlog-toolkit', skill: 'refine-backlog' });
  assert.equal(approved.handoff.skillPath, '.upf-tools/plugins/agile-backlog-toolkit/source/skills/refine-backlog/SKILL.md');
  assert.deepEqual(approved.handoff.approval, { session, instance: approval.choice.instance });
  assert.deepEqual(approved.handoff.tool,{server:'agile-backlog-toolkit-orchestrator',tool:'refine-backlog',arguments:{source:reqPath,source_kind:'path',destination:'local',language:'en'}});

  const proposalPath = join(root, 'draft-proposal.json');
  mkdirSync(join(root, 'docs', 'work-items'), { recursive: true });
  const files = {
    'draft:due-dates': { draft: 'docs/work-items/dates.md', spec: 'docs/work-items/dates-spec.md' },
    'draft:planning': { draft: 'docs/work-items/planning.md', spec: 'docs/work-items/planning-spec.md' },
  };
  Object.values(files).flatMap(Object.values).forEach((path) => writeFileSync(join(root, path), '# Native artifact'));
  const proposal = {
    files,
    session, instance: approval.choice.instance, revision: receipt.revision,
    items: [
      { ref: 'draft:due-dates', kind: 'feature', title: 'Add due dates', parent: 'draft:planning' },
      { ref: 'draft:planning', kind: 'epic', title: 'Task planning', parent: null },
    ],
  };
  const checkDrafts = (value) => {
    writeFileSync(proposalPath, JSON.stringify(value));
    const executed = spawnSync(process.execPath, [cli, 'project', 'draft-tree', '--input', proposalPath], { cwd: root, encoding: 'utf8' });
    assert.ifError(executed.error);
    const envelope=JSON.parse(executed.stdout);
    const output=envelope.ok ? envelope.value : envelope.error.details;
    assert.equal(executed.status, envelope.ok ? 0 : 1);
    return output;
  };
  const { files: _files, ...hierarchyOnly } = proposal;
  assert.equal(checkDrafts(hierarchyOnly).kind, 'draft-tree-checked');
  const incomplete = question(root, 'route', { operation: 'next', session });
  assert.equal(incomplete.handoff.nextAction.operation, 'record-draft-artifacts');
  assert.equal(incomplete.handoff.publication, 'not-authorized');
  assert.deepEqual(incomplete.handoff.input.items, proposal.items);
  const draftResult = checkDrafts(proposal);
  assert.equal(draftResult.kind, 'draft-tree-checked');
  assert.deepEqual(draftResult.nodes[1].parent, { ref: 'draft:planning', kind: 'epic', title: 'Task planning' });
  assert.equal(draftResult.nativeValidation, 'not-run');
  assert.equal(draftResult.publication, 'not-authorized');
  const saved = latestDiscoveryRecord(root);
  assert.equal(saved.draftTree.proposal, 'draft-proposal.json');
  assert.equal(checkDrafts(proposal).kind, 'draft-tree-checked');
  assert.deepEqual(latestDiscoveryRecord(root), saved);
  assert.equal(checkDrafts({ ...proposal, instance: 'stale' }).kind, 'recovery');
  assert.equal(checkDrafts({ ...proposal, items: proposal.items.slice(0, 1) }).reason, 'missing-draft-parent');
  assert.equal(checkDrafts({ ...proposal, files: { ...files, 'draft:due-dates': { ...files['draft:due-dates'], draft: '../outside.md' } } }).kind, 'recovery');
  assert.equal(checkDrafts({ ...proposal, files: { ...files, 'draft:due-dates': { ...files['draft:due-dates'], draft: './'+files['draft:due-dates'].draft } } }).kind, 'recovery');
  // A separator alias must never permit one file to be both the draft and spec.
  assert.equal(checkDrafts({ ...proposal, files: { ...files, 'draft:due-dates': { ...files['draft:due-dates'], spec: files['draft:due-dates'].draft.split('/').join(sep) } } }).kind, 'recovery');
  assert.deepEqual(latestDiscoveryRecord(root), saved);
  assert.equal(question(root, 'route', { operation: 'next', session }).kind, 'recovery');
  writeFileSync(proposalPath, JSON.stringify(proposal));

  const tracker = join(root, '.unified-plugin-framework', 'items.json');
  const before = readFileSync(tracker);
  // Each CLI invocation runs in a fresh process and receives no prior state.
  const restored = question(root, 'route', { operation: 'next', session });
  assert.equal(restored.state.node, 'complete');
  assert.equal(restored.handoff.kind, 'resume-work-item-preview');
  assert.equal(restored.handoff.proposal, 'draft-proposal.json');
  assert.equal(restored.handoff.nativeValidation, 'not-run');
  assert.equal(restored.handoff.publication, 'not-authorized');
  assert.equal(restored.handoff.skillPath, '.upf-tools/plugins/agile-backlog-toolkit/source/skills/validate-artifact/SKILL.md');
  assert.deepEqual(restored.handoff.files, files);
  assert.deepEqual(restored.handoff.transport.input.files, files);
  assert.equal(restored.handoff.transport.input.session, session);
  assert.match(restored.handoff.transport.command, /project prepare-publication/);
  assert.deepEqual(Object.keys(restored.handoff.transport.input.review).sort(), Object.keys(files).sort());
  assert.match(restored.handoff.transport.input.review['draft:due-dates'].rawDraft, /snapshot/);
  const freshHost = await connect(appExtension);
  assert.deepEqual((await call(freshHost, 'upf_discovery_entry', {
    project: root, operation: 'next', session,
  })).handoff, restored.handoff);
  const reopened = entry(root, { ref: item.id });
  assert.equal(reopened.kind, 'linked-design');
  assert.equal(reopened.design.revision, receipt.revision);
  assert.deepEqual(reopened.handoff, restored.handoff);
  assert.deepEqual(latestDiscoveryRecord(root), saved);
  assert.deepEqual(readFileSync(tracker), before);

  assert.equal((await step({ kind: 'pause' })).state.phase, 'paused');
  const paused = entry(root, { ref: item.id });
  assert.equal(paused.kind, 'recovery');
  assert.equal(paused.session, session);
  assert.equal(paused.handoff, undefined);
  assert.deepEqual((await step({ kind: 'resume' })).handoff, restored.handoff);

  // A stale linked receipt must not mask a changed local design.
  const oldDesign = { kind: 'approved-design', title: 'Due dates', revision: receipt.revision, content: '# Due dates' };
  writeFileSync(tracker, JSON.stringify([{ ...item, artifacts: [oldDesign] }]));
  const withArtifact = readFileSync(tracker);
  writeFileSync(path, '# Changed due date design');
  for (const input of [{ ref: item.id }, { ref: item.id, approvedRevision: receipt.revision }]) {
    const stale = entry(root, input);
    assert.equal(stale.kind, 'recovery');
    assert.equal(stale.session, session);
    assert.match(stale.instruction, /new revision/);
    assert.equal(stale.handoff, undefined);
  }
  assert.equal(checkDrafts(proposal).kind, 'recovery');
  const direct = question(root, 'route', { operation: 'next', session });
  assert.equal(direct.kind, 'recovery');
  assert.equal(direct.handoff, undefined);
  assert.deepEqual(readFileSync(tracker), withArtifact);
  const revised = await call(canvas, 'upf_discovery_entry', { project: root, operation: 'design', path });
  const pending = await step({ kind: 'review-revision', ...revised });
  assert.equal(pending.state.node, 'review');
  assert.equal(pending.handoff, undefined);
  const revisionDecision = await step({ kind: 'ask' });
  const pendingReopen = await call(canvas, 'upf_discovery_entry', { project: root, ref: item.id });
  assert.equal(pendingReopen.kind, 'recovery');
  assert.equal(pendingReopen.session, session);
  assert.equal(pendingReopen.state.revision, revised.revision);
  assert.equal(pendingReopen.state.phase, 'waiting');
  assert.equal(pendingReopen.handoff, undefined);
  assert.equal(entry(root, { ref: item.id, approvedRevision: receipt.revision }).handoff, undefined);

  const resumed = await step();
  assert.equal(resumed.choice.instance, revisionDecision.choice.instance);
  const reapproved = await submit(canvas, resumed, ['complete']);
  assert.equal(reapproved.handoff.revision, revised.revision);
  assert.equal(reapproved.handoff.content, '# Changed due date design');
  assert.deepEqual(reapproved.handoff.approval, { session, instance: revisionDecision.choice.instance });
  assert.notEqual(reapproved.handoff.approval.instance, approved.handoff.approval.instance);
  assert.deepEqual(entry(root, { ref: item.id }).handoff, reapproved.handoff);
  assert.equal(entry(root, { ref: item.id, approvedRevision: receipt.revision }).reason, 'stale-approved-revision');
  assert.deepEqual(readFileSync(tracker), withArtifact);
});

test('the legacy CLI wrapper preserves native controls and no-reply recovery', async (t) => {
  const { root, connect } = fixture(t);
  const extras = entry(root, { ref: item.id, mode: 'discover-quick' });
  const selected = textAnswer(root, extras, position(extras, ({ kind }) => kind === 'none'));
  const native = await connect({ elicitation: { form: {} } }, 'serve-codex');
  const { tools } = await native.listTools();
  assert.deepEqual(Object.keys(tools[0].inputSchema.properties), ['state', 'reply', 'language', 'wording', 'controls']);
  native.setRequestHandler(ElicitRequestSchema, ({ params }) => {
    assert.equal(params.message, 'Como continuar?');
    assert.equal(params.requestedSchema.properties.choice.title, 'Escolha uma opção');
    return { action: 'decline' };
  });
  const result = await call(native, 'upf_discovery_question', {
    state: selected.state, reply: false, language: 'pt-BR',
    wording: { explanation: 'Como continuar?', labels: { conversation: 'Conversar', design: 'Escrever o plano' } },
    controls: { answer: 'Escolha uma opção', other: 'Outra', customPrompt: 'Explique', customAnswer: 'Sua opção' },
  });
  assert.equal(result.kind, 'dismissed', JSON.stringify(result));
  assert.equal(result.state.pending.kind, 'needs-input');

  const prompted = Promise.withResolvers();
  const answer = Promise.withResolvers();
  native.setRequestHandler(ElicitRequestSchema, () => {
    prompted.resolve();
    return answer.promise;
  });
  const retried = question(root, 'next', { session: result.state.session, event: { kind: 'retry' } });
  assert.notEqual(retried.state.occurrence, result.state.occurrence);
  const reopened = call(native, 'upf_discovery_question', { state: retried.state, reply: false });
  await waitForForm(prompted.promise, reopened);
  try {
    const plain = await connect({}, 'serve-codex');
    const unavailable = await call(plain, 'upf_discovery_question', { state: latestDiscoveryRecord(root).state, reply: false });
    assert.equal(unavailable.kind, 'host-unavailable');
    assert.equal(unavailable.reason, 'unavailable');
    assert.equal(unavailable.state.pending.kind, 'needs-input');
    const text = question(root, 'route', { operation: 'next', session: unavailable.state.session });
    assert.equal(text.kind, 'waiting');
    assert.equal(text.state.pending.kind, 'text');
  } finally {
    answer.resolve({ action: 'accept', content: { choice: 'choice:conversation' } });
    assert.ok(['ignored', 'invalid-event'].includes((await reopened).kind));
  }
});

test('the launcher replaces a pending native entry when that control is unavailable', async (t) => {
  const { root, connect } = fixture(t);
  const native = await connect({ elicitation: { form: {} } });
  const prompted = Promise.withResolvers();
  const answer = Promise.withResolvers();
  native.setRequestHandler(ElicitRequestSchema, () => {
    prompted.resolve();
    return answer.promise;
  });
  const decision = call(native, 'upf_discovery_entry', { project: root, ref: item.id });
  await waitForForm(prompted.promise, decision);
  try {
    const saved = latestDiscoveryRecord(root);
    const replacement = question(root, 'route', { operation: 'entry', session: saved.state.session });
    assert.equal(replacement.entry.decision.kind, 'text');
    assert.equal(replacement.entry.decision.instance, saved.entry.decision.instance);
  } finally {
    answer.resolve({ action: 'accept', content: { choice: 'choice:discover-quick' } });
    assert.ok(['invalid', 'ignored'].includes((await decision).kind));
  }
});

test('the adapter returns an internal explanation when a native host cannot present a multi-select', async (t) => {
  const { root, connect } = fixture(t);
  const canvas = await connect(appExtension);
  const result = await call(canvas, 'upf_discovery_entry', { project: root, ref: item.id, mode: 'discover-quick' });
  const selected = await submit(canvas, result, []);
  const { session } = selected.state;
  await call(canvas, 'upf_discovery_entry', { project: root, operation: 'next', session,
    event: { kind: 'facts', facts: { clear: false, discuss: true } } });
  const native = await connect({ elicitation: { form: {} } });
  const waiting = await call(native, 'upf_discovery_entry', { project: root, operation: 'next', session,
    event: { kind: 'ask-choice', scope: 'delegated', question: { kind: 'several', explanation: 'Choose checks', allowOther: true,
      options: [{ key: 'edge', label: 'Edge cases' }, { key: 'audit', label: 'Assumptions' }] } } });
  assert.equal(waiting.presentation.diagnostic.code, 'native-single-only');
  assert.equal(waiting.choice, undefined);
  assert.deepEqual(waiting.state.pending.numbered.map(({ label }) => label), ['Edge cases', 'Assumptions', 'Other (type your own answer)']);
});

test('a draft title without a delivery type starts fresh and cannot resume another reference', (t) => {
  const { root } = fixture(t);
  const draft = question(root,'route',{ operation:'entry', title:'A rough idea to explore' });
  assert.equal(draft.kind,'entry-choice');
  assert.equal(draft.entry.title,'A rough idea to explore');
  const resumed = question(root,'route',{ operation:'next', session:draft.state.session, ref:'idea' });
  assert.equal(resumed.kind,'entry-choice');
  assert.equal(resumed.entry.decision.instance,draft.entry.decision.instance);
  const mismatch = question(root,'route',{ operation:'next', session:draft.state.session, ref:'different-item' });
  assert.equal(mismatch.kind,'recovery');
  assert.equal(mismatch.reason,'discovery-reference-mismatch');
  const empty = question(root,'route',{ operation:'next', chat:'fresh-unrelated-chat', ref:'different-item' });
  assert.equal(empty.reason,'no-discovery-checkpoint');
  assert.match(empty.instruction,/use entry with the actual ref/);
});
