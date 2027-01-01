import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { collectInstallation, interactiveInstallation } from '../scripts/installer-wizard.mjs';

const savedKnowledge = { documentMode: 'shared', docsRoot: 'docs', vaultRoot: 'docs', knowledgeRoot: 'knowledge' };
const savedSettings = { schemaVersion: 1, language: 'pt-BR', artifactsPath: 'plans', tracker: { adapter: 'local', values: {} }, unrelated: 'keep' };
const setup = async (settings = savedSettings) => {
  const project = await mkdtemp(join(tmpdir(), 'upf-wizard-'));
  await writeFile(join(project, '.unified-plugin-framework.json'), JSON.stringify(settings));
  await writeFile(join(project, '.project-knowledge.json'), JSON.stringify(savedKnowledge));
  return project;
};
const preview = async () => ({
  ok: true,
  value: {
    project: { steps: [{step: 'knowledge-runtime', status: 'action-required'}] },
    hosts: [{host: 'codex', tooling: {steps: [{step: 'skills', status: 'ready'}]}}],
  },
});
const questions = ({ answers = [], choices = {}, options = {} } = {}) => {
  const asked = [];
  const shown = [];
  const output = [];
  const io = {
    ask: async prompt => {
      assert.ok(asked.length < answers.length + 10, 'unexpected repeated text prompt');
      asked.push(prompt);
      return answers[asked.length - 1] ?? '';
    },
    pick: async prompt => {
      shown.push(prompt);
      return Object.hasOwn(choices, prompt.title) && choices[prompt.title] === null
        ? { kind: 'canceled' }
        : { kind: 'picked', values: choices[prompt.title] ?? prompt.initial };
    },
    say: async message => { output.push(message); },
  };
  return { asked, shown, output, run: project => collectInstallation(io, { project, version: '0.2.2', preview, detectedHosts: ['codex'], ...options }) };
};

test('Codex question controls require a separate explicit opt-in', async () => {
  const project = await setup();
  const q = questions({choices: {'Enable Codex question controls?': ['yes'], 'Apply this setup?': ['install']}});
  const result = await q.run(project);
  assert.equal(result.ok, true);
  assert.equal(result.value.plan.consent.codexQuestions, true);
  assert.deepEqual(q.shown.find(prompt => prompt.title === 'Enable Codex question controls?').initial, ['no']);
});

test('unattended interactive setup returns needs-input without reading stdin', {skip: process.platform !== 'linux' || process.stdin.isTTY}, async () => {
  const result = await interactiveInstallation({});
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'needs-input');
});

test('fresh wizard previews one ledger and keeps discovery consent separate', async () => {
  const project = await mkdtemp(join(tmpdir(), 'upf-wizard-fresh-'));
  const planCalls = [];
  const q = questions({
    choices: {
      'Choose hosts': ['codex', 'claude'],
      'Apply this setup?': ['install'],
    },
    options: { preview: async (target, plan) => { planCalls.push({target, plan}); return preview(); } },
  });
  const result = await q.run(project);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(q.shown.find(prompt => prompt.title === 'Run headless knowledge discovery?').initial,['no']);
  assert.ok(!q.shown.some(prompt => prompt.title === 'Document layout'));
  assert.ok(!q.asked.some(prompt => /Planning documents|Developer documents|Agent vault|Project knowledge/.test(prompt)));
  assert.deepEqual(result.value.plan.knowledge,{documentMode:'shared', docsRoot:'AI_Codex',vaultRoot:'AI_Codex',knowledgeRoot:'AI_Codex/Project_Knowledge'});
  assert.equal(result.value.plan.answers.artifactsPath,'AI_Codex');
  assert.equal(result.value.plan.answers.continuity.journalRoot,'AI_Codex/Agent_Sessions');
  assert.ok(!q.shown.some(prompt => prompt.title === 'Install missing host CLIs?'));
  assert.deepEqual(result.value.plan.hosts, ['codex', 'claude']);
  assert.deepEqual(result.value.plan.consent, {privatePython: false, installHostClis: false, headlessDiscovery: false, codexQuestions: false});
  assert.equal(result.value.plan.answers.tracker.adapter, 'local');
  assert.equal(result.value.plan.workflows.length, 6);
  assert.deepEqual(planCalls, [{target: project, plan: result.value.plan}]);
  assert.equal(q.output.filter(line => line.includes('Install UPF')).length, 1);
  assert.match(q.output.join('\n'), /knowledge runtime|knowledge-runtime/i);
  assert.match(q.output.join('\n'), /may back up/i);
  assert.match(q.output.join('\n'), /May update: Claude Code[^\n]*\.claude\/settings.local.json[^\n]*\.mcp.json/);
  assert.match(q.output.join('\n'), /machine-local MCP paths out of shared commits/);
  assert.match(q.output.join('\n'), /Not changing/);
  assert.deepEqual(await readdir(project), []);
});

test('Discovery selection explicitly includes required Knowledge before separate consent and acceptance', async () => {
  const project = await mkdtemp(join(tmpdir(), 'upf-wizard-discovery-dependency-'));
  const q = questions({ choices: {
    'Choose workflows': ['discovery'],
    'Run headless knowledge discovery?': ['no'],
    'Apply this setup?': ['install'],
  } });
  const result = await q.run(project);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.value.plan.workflows, ['discovery', 'knowledge']);
  assert.equal(result.value.plan.consent.headlessDiscovery, false);
  assert.ok(q.shown.some(prompt => prompt.title === 'Run headless knowledge discovery?'));
  assert.match(q.output.join('\n'), /Discovery requires the shared project knowledge store/i);
  assert.match(q.output.join('\n'), /Workflows: discovery, knowledge/);
  assert.deepEqual(await readdir(project), []);
});

test('only executable hosts found on PATH start checked and saved workflows and Python are reused', { skip: process.platform === 'win32' }, async () => {
  const project = await setup();
  const tools = await mkdtemp(join(tmpdir(), 'upf-wizard-path-'));
  await writeFile(join(tools, 'claude'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  await writeFile(join(tools, 'codex'), 'not executable', { mode: 0o644 });
  await mkdir(join(project, '.upf-tools'));
  await writeFile(join(project, '.upf-tools/setup-plan.json'), JSON.stringify({ host: 'codex', python: 'python3.13', workflows: ['continuity'], pluginRoots: [], knowledge: savedKnowledge }));
  const q = questions({ options: { path: tools, detectedHosts: undefined } });
  const result = await q.run(project);
  assert.equal(result.error.code, 'installation-canceled');
  assert.deepEqual(q.shown.find(prompt => prompt.title === 'Choose hosts').initial, ['claude']);
  assert.deepEqual(q.shown.find(prompt => prompt.title === 'Choose workflows').initial, ['continuity']);
  assert.deepEqual(q.shown.find(prompt => prompt.title === 'Apply this setup?').initial, ['cancel']);
  assert.ok(q.asked.includes('Python 3.12+ executable [python3.13]: '));
  assert.ok(!q.asked.some(prompt => prompt.startsWith('Language')));
  assert.match(q.output.join('\n'), /Not changing[^\n]*Codex/);
});

test('invalid saved folders stop without replacing them, and valid overrides are retained', async () => {
  const invalid = await setup({ ...savedSettings, artifactsPath: '../private-path' });
  const bad = questions({ choices: { 'Apply this setup?': ['install'] } });
  assert.equal((await bad.run(invalid)).error.code, 'invalid-settings');
  assert.ok(!bad.shown.some(prompt => prompt.title === 'Apply this setup?'));
  assert.doesNotMatch(bad.output.join('\n'), /private-path/);
  const existing = await setup({ ...savedSettings, continuity: { journalRoot: 'sessions/current', option: 'preserve' } });
  const q = questions({ choices: { 'Apply this setup?': ['install'] } });
  const result = await q.run(existing);
  assert.equal(result.ok,true);
  assert.equal(result.value.plan.answers.artifactsPath,'plans');
  assert.deepEqual(result.value.plan.answers.continuity,{journalRoot:'sessions/current',option:'preserve'});
  assert.deepEqual(result.value.plan.knowledge,savedKnowledge);
});

test('canceling a picker produces the cancellation message and leaves project files untouched', async () => {
  const project = await setup();
  const settingsPath = join(project, '.unified-plugin-framework.json');
  const original = await readFile(settingsPath);
  const q = questions({ choices: { 'Choose hosts': null } });
  const result = await q.run(project);
  assert.equal(result.error.message, 'Installation canceled; project files were not changed.');
  assert.deepEqual(q.shown.map(prompt => prompt.title), ['Choose hosts']);
  assert.deepEqual(await readFile(settingsPath), original);
  assert.deepEqual((await readdir(project)).sort(), ['.project-knowledge.json', '.unified-plugin-framework.json']);
});

test('Linear lookup failure is surfaced as its own failure before confirmation', async () => {
  const project = await mkdtemp(join(tmpdir(), 'upf-wizard-linear-'));
  const q = questions({ answers: ['', '', '', 'Team', 'Project'], choices: { Tracker: ['linear'] }, options: {lookup: async names => {
    assert.deepEqual(names, {team: 'Team', project: 'Project'});
    return {ok:false, error:{code:'authentication-needed', message:'Set environment', recovery:'retry'}};
  }} });
  assert.equal((await q.run(project)).error.code, 'authentication-needed');
  assert.ok(!q.shown.some(prompt => prompt.title === 'Apply this setup?'));
});

test('partial saved Linear scope preserves connection choices', async () => {
  const team = '11111111-1111-4111-8111-111111111111';
  const projectId = '22222222-2222-4222-8222-222222222222';
  const connection = {url: 'https://mcp.linear.app/mcp', tokenEnv: 'PROJECT_LINEAR_TOKEN'};
  const project = await setup({ ...savedSettings, tracker: { adapter: 'linear', values: {team}, connection } });
  const q = questions({ answers: ['', '', 'Project'], choices: { 'Apply this setup?': ['install'] }, options: {lookup: async (names, current) => {
    assert.deepEqual(names, {team, project: 'Project'});
    assert.deepEqual(current.connection, connection);
    return {ok:true, value:{team, project: projectId}};
  }} });
  const result = await q.run(project);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.value.plan.answers.tracker.connection, connection);
  assert.ok(!q.asked.some(prompt => prompt.startsWith('Linear team')));
});

test('malformed configuration and a failed read-only preview stop before confirmation', async () => {
  const project = await setup();
  const q = questions({ options: {preview: async () => ({ok:false, error:{code:'preview-failed'}})} });
  assert.equal((await q.run(project)).error.code, 'preview-failed');
  assert.ok(!q.shown.some(prompt => prompt.title === 'Apply this setup?'));
  await mkdir(join(project, '.upf-tools'));
  await writeFile(join(project, '.upf-tools/setup-plan.json'), '{}');
  const reasked = questions();
  assert.notEqual((await reasked.run(project)).error?.code, 'invalid-saved-plan');
  assert.ok(reasked.output.some(line => /questions are asked again.*setup-plan\.json\.broken-/.test(line)));
  assert.equal(await readFile(join(project, '.upf-tools/setup-plan.json'), 'utf8'), '{}', 'nothing is set aside before confirmation');
  await writeFile(join(project, '.upf-tools/setup-plan.json'), '{not json');
  assert.notEqual((await questions().run(project)).error?.code, 'invalid-saved-plan');
  await writeFile(join(project, '.unified-plugin-framework.json'), '{invalid');
  assert.equal((await questions().run(project)).error.code, 'unreadable-settings');
});

test('the wizard suggests explicitly declared Azure tooling and sets the project scope without a ticket', async () => {
  const project = await mkdtemp(join(tmpdir(), 'upf-wizard-azure-'));
  await writeFile(join(project,'.mcp.json'),JSON.stringify({mcpServers:{'Azure DevOps':{type:'stdio',command:'unexecuted'}}}));
  const q=questions({answers:['','','','contoso','Research Lab'],choices:{'Apply this setup?':['install']}});
  const result=await q.run(project);
  assert.equal(result.ok,true,JSON.stringify(result));
  assert.deepEqual(q.shown.find(x=>x.title==='Tracker').initial,['azure_devops']);
  assert.deepEqual(result.value.plan.answers.tracker,{adapter:'azure_devops',values:{organization:'contoso',project:'Research Lab'}});
  assert.equal(result.value.plan.trackerRef,undefined);
  assert.equal(q.asked.length,5);
  assert.ok(q.output.some(x=>x.includes('declaration detected')));
  assert.deepEqual(await readdir(project),['.mcp.json']);
});

test('Azure inputs re-prompt without echoing rejected values', async () => {
  const project=await mkdtemp(join(tmpdir(),'upf-wizard-azure-invalid-'));
  const q=questions({answers:['','','','<wrong-org>','contoso','<wrong-project>','Research Lab'],
    choices:{Tracker:['azure_devops'],'Apply this setup?':['install']}});
  const result=await q.run(project);
  assert.equal(result.ok,true,JSON.stringify(result));
  assert.equal(result.value.plan.trackerRef,undefined);
  assert.equal(q.asked.length,7);
  assert.doesNotMatch(q.output.join('\n'),/<wrong-(org|project|id)>/);
});

test('conflicting tracker hints do not displace the explicit Local default', async () => {
  const project=await mkdtemp(join(tmpdir(),'upf-wizard-azure-ambiguous-'));
  await writeFile(join(project,'.mcp.json'),JSON.stringify({mcpServers:{'Azure DevOps':{},Linear:{}}}));
  const q=questions({choices:{'Apply this setup?':['install']}});
  const result=await q.run(project);
  assert.equal(result.ok,true,JSON.stringify(result));
  assert.deepEqual(q.shown.find(x=>x.title==='Tracker').initial,['local']);
  assert.equal(result.value.plan.answers.tracker.adapter,'local');
  assert.doesNotMatch(q.output.join('\n'),/declaration detected/);
});

test('the confirmation preview names an existing hook conflict and its recovery', async () => {
  const project = await mkdtemp(join(tmpdir(), 'upf-wizard-hook-conflict-'));
  const failure = {code:'host-configuration-conflict',message:'Codex project TOML already declares hooks.',
    recovery:'Reconcile .codex/config.toml and .codex/hooks.json.'};
  const q = questions({options:{preview:async()=>({ok:true,value:{project:{steps:[]},
    hosts:[{host:'codex',tooling:{steps:[{step:'knowledge-server',status:'action-required',failure}]}}]}})}});
  assert.equal((await q.run(project)).error.code,'installation-canceled');
  assert.match(q.output.join('\n'), /Codex project TOML already declares hooks/);
  assert.match(q.output.join('\n'), /Reconcile \.codex\/config\.toml and \.codex\/hooks\.json/);
});
