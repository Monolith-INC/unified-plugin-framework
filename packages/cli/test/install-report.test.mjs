import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { finishInstall } from '../scripts/install-report.mjs';
import { RECOVERY_CODES, exitCodeOf, recoveryFor } from '../dist/tooling-recovery.js';

const envelope = (steps, extra = {}) => JSON.stringify({ ok: true, value: {
  mode: 'apply', status: 'action-required', hosts: [{ host: 'claude', tooling: { steps } }], ...extra,
} });

test('final report formats host labels, backups, login commands and the exact hand-off', () => {
  const result = finishInstall(envelope([
    { step: 'host-discovery', status: 'action-required', failure: {
      code: 'host-sign-in-needed', class: 'user-action', message: 'Sign in\u001b[31m now\u001b[0m', recovery: 'Sign in to the assistant and retry.',
    } },
  ], { backups: ['/project/.upf-tools/bin/agent-plugin.upf-backup-one'], handoffs: ['knowledge-discovery'], pendingTasks: '/project/.upf-tools/pending-tasks.json' }));
  assert.equal(result.exitCode, 2);
  assert.match(result.message, /Claude Code: host configuration/);
  assert.match(result.message, /Next: Run claude auth login/);
  assert.match(result.message, /Backups saved: \/project\/\.upf-tools\/bin\/agent-plugin\.upf-backup-one/);
  assert.doesNotMatch(result.message, /Use the project-bootstrap skill to finish setup/, "a sign-in blocker is not a saved first-session action");
  assert.doesNotMatch(result.message, /\u001b|\u001b\[31m/);
  const codex = finishInstall(envelope([{ step: 'host-discovery', status: 'action-required', failure: {
    code: 'host-sign-in-needed', class: 'user-action',
  } }], { hosts: [{ host: 'codex', tooling: { steps: [{ step: 'host-discovery', status: 'action-required', failure: {
    code: 'host-sign-in-needed', class: 'user-action',
  } }] } }] }));
  assert.match(codex.message, /Next: Run codex login/);
  assert.equal(finishInstall(envelope([{ step: 'settings', status: 'action-required', failure: { class: 'user-action' } }]), { strict: true }).exitCode, 1);
});

test('every documented recovery code selects its recovery class exit code', () => {
  RECOVERY_CODES.map((code) => {
    const recovery = recoveryFor('skills', code);
    const result = finishInstall(envelope([{ step: 'skills', status: 'action-required', failure: {
      code, class: recovery.onFailure.class, message: `${code} message`, recovery: recovery.onFailure.instruction,
    } }]));
    assert.equal(result.exitCode, exitCodeOf(recovery.onFailure.class), code);
    assert.match(result.message, new RegExp(`${code} message`), code);
  });
  const stepSpecific = recoveryFor('knowledge-server', 'tooling-missing');
  assert.equal(finishInstall(envelope([{ step: 'knowledge-server', status: 'action-required', failure: {
    code: 'tooling-missing', class: stepSpecific.onFailure.class, recovery: stepSpecific.onFailure.instruction,
  } }])).exitCode, exitCodeOf(stepSpecific.onFailure.class));
});

test('Stop and Preserve outrank hand-off, while strict converts pending work to exit one', () => {
  const steps = [
    { step: 'knowledge', status: 'action-required', failure: { class: 'hand-off' } },
    { step: 'settings', status: 'action-required', failure: { class: 'preserve' } },
  ];
  assert.equal(finishInstall(envelope(steps)).exitCode, 1);
  assert.equal(finishInstall(envelope([steps[0]])).exitCode, 2);
  assert.equal(finishInstall(envelope([steps[0]]), { strict: true }).exitCode, 1);
});

test('report-to-process boundary propagates ready, hand-off, stop and strict exit codes', () => {
  const cases = [
    [envelope([] , { status: 'ready', hosts: [] }), false, 0],
    [envelope([{ step: 'host-discovery', status: 'action-required', failure: { class: 'hand-off', message: 'Sign in' } }]), false, 2],
    [envelope([{ step: 'settings', status: 'action-required', failure: { class: 'preserve', message: 'Conflict' } }]), false, 1],
    [envelope([{ step: 'host-discovery', status: 'action-required', failure: { class: 'hand-off', message: 'Sign in' } }]), true, 1],
  ];
  cases.forEach(([input, strict, expected]) => {
    const source = `import {finishInstall} from ${JSON.stringify(new URL('../scripts/install-report.mjs', import.meta.url).href)};\n` +
      `process.exitCode=finishInstall(${JSON.stringify(input)},{strict:${strict}}).exitCode;`;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', source], { encoding: 'utf8' });
    assert.equal(result.status, expected);
  });
});

test('valid failure envelopes retain their recovery message and fail closed without a class', () => {
  const result = finishInstall(JSON.stringify({ ok: false, error: {
    message: 'Configuration could not be read.', recovery: 'Check the file and retry.\u001b',
  } }));
  assert.equal(result.exitCode, 1);
  assert.match(result.message, /Configuration could not be read/);
  assert.doesNotMatch(result.message, /\u001b/);
});

test('final report consumes real runTooling JSON output', async () => {
  const project = await mkdtemp(join(tmpdir(), 'upf-install-report-'));
  const plan = join(project, 'plan.json');
  const backupDirectory = join(project, '.upf-tools', 'bin');
  const backup = join(backupDirectory, 'agent-plugin.upf-backup-fixture');
  await mkdir(backupDirectory, { recursive: true });
  await writeFile(backup, 'prior launcher');
  await writeFile(join(project, '.unified-plugin-framework.json'), JSON.stringify({
    schemaVersion: 1, language: 'en', artifactsPath: 'docs/work-items', tracker: { adapter: 'local', values: {} },
  }));
  await writeFile(plan, JSON.stringify({ host: 'codex', python: 'python3.12', workflows: ['continuity'], pluginRoots: [],
    knowledge: { knowledgeRoot: 'knowledge', documentMode: 'shared', docsRoot: 'docs', vaultRoot: 'docs' }, steps: ['settings'],
    answers: { language: 'en', artifactsPath: 'docs/work-items', tracker: { adapter: 'local', values: {} } } }));
  const cli = fileURLToPath(new URL('../dist/index.js', import.meta.url));
  const stdout = execFileSync(process.execPath, [cli, 'project', 'bootstrap', '--input', plan, '--project', project], { encoding: 'utf8' });
  const result = finishInstall(stdout);
  assert.equal(result.exitCode, 0);
  assert.match(result.message, /Host installation not fully checked: Codex/);
  assert.match(result.message, new RegExp(backup.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});

const reviewPending = { step: 'review', status: 'action-required', failure: {
  code: 'review-setup-needed', class: 'hand-off', message: 'Review provider bindings have not been configured.',
  recovery: 'Review provider bindings and native setup will be completed in your first session: say "Use the project-bootstrap skill to finish setup".',
} };
const trackerReady = { step: 'tracker', status: 'ready' };
const readyHost = (host) => ({ host, status: 'ready', tooling: { steps: [{ step: 'knowledge-server', status: 'ready' }] } });
const receipt = (projectSteps, extra) => finishInstall(envelope([], {
  hosts: [readyHost('codex'), readyHost('claude')], project: { steps: projectSteps }, ...extra,
}), { version: '0.5.0', project: '/tmp/test-project-template', log: '/tmp/setup.jsonl' });

test('receipt names verified checks and prints the first-session instruction just once, last', () => {
  const pending = receipt([trackerReady, { step: 'knowledge-content', status: 'ready' }, reviewPending], {
    handoffs: ['review-setup'], pendingTasks: '/tmp/test-project-template/.upf-tools/pending-tasks.json',
  });
  assert.deepEqual(pending, { exitCode: 2, message: [
    'UPF 0.5.0: setup needs attention',
    'Project: test-project-template',
    'Installation checks passed: Codex, Claude Code',
    'Verified for this project: issue tracker, project knowledge',
    'Live workflows were not tested.',
    'Needs setup in your next session: code review',
    'Troubleshooting log: /tmp/setup.jsonl',
    'Next: Open a new Codex or Claude Code session in this project and say: "Use the project-bootstrap skill to finish setup."',
  ].join('\n') });
  const clean = receipt([trackerReady], { status: 'ready', workflows: ['discovery'] });
  assert.equal(clean.exitCode, 0);
  assert.match(clean.message, /^UPF 0.5.0: setup checks passed/);
  assert.match(clean.message, /Next: Open Codex or Claude Code in this project and ask it to help shape an idea\.$/);
  assert.doesNotMatch(clean.message, /project knowledge/);
});

test('mixed hosts and preserved files do not read as a clean install', () => {
  const conflict = { step: 'host-discovery', status: 'action-required', failure: {
    class: 'preserve', code: 'host-configuration-conflict', message: 'Kept .claude/settings.json unchanged.',
    recovery: 'Reconcile the existing entry, then rerun the installer.',
  } };
  const result = receipt([trackerReady], { hosts: [readyHost('codex'), {
    host: 'claude', status: 'action-required', tooling: { steps: [conflict] },
  }] });
  assert.equal(result.exitCode, 1);
  assert.match(result.message, /^UPF 0.5.0: setup stopped/m);
  assert.match(result.message, /Installation checks passed: Codex\nInstallation checks incomplete: Claude Code/);
  assert.match(result.message, /Kept \.claude\/settings\.json unchanged\./);
  assert.match(result.message, /Next: Reconcile the existing entry, then rerun the installer\.$/);
});

test('a planned but unsaved handoff does not claim that first-session work is queued', () => {
  const output = envelope([], { project: { steps: [reviewPending] }, handoffs: ['review-setup'], pendingTasks: null,
    next: 'Check the private state directory, then rerun the installer.' });
  const result = finishInstall(output, { bootstrapFailed: true });
  assert.match(result.message, /setup stopped/);
  assert.doesNotMatch(result.message, /Needs setup in your next session:/);
  assert.match(result.message, /Next: Check the private state directory, then rerun the installer\.$/);
});

test('a pending Codex journal is reported as continuity and does not hide verified knowledge', () => {
  const continuity = { step: 'knowledge-server', status: 'action-required', failure: {
    code: 'continuity-setup-needed', class: 'hand-off', message: 'The project journal is not ready.',
  } };
  const result = receipt([{ step: 'knowledge-content', status: 'ready' }], {
    hosts: [{ ...readyHost('codex'), status: 'action-required', tooling: { steps: [continuity] } }],
    handoffs: ['continuity-setup'], pendingTasks: '/tmp/test-project-template/.upf-tools/pending-tasks.json',
  });
  assert.equal(result.exitCode, 2);
  assert.match(result.message, /Verified for this project: project knowledge/);
  assert.match(result.message, /Needs setup in your next session: session continuity/);
  assert.doesNotMatch(result.message, /project knowledge server/);
});

test('configured Review and native plugin setup are not presented as live verification', () => {
  const result=finishInstall(JSON.stringify({ok:true,value:{
    status:'ready',project:{steps:[{step:'review',status:'ready'}]},
    pluginChecks:[{host:'codex',plugins:[{plugin:'monolithic-code-review-toolkit',installed:'verified',configured:'verified',live:'not-verified'}]}],
  }}));
  assert.match(result.message,/Live workflows were not tested/);
  assert.doesNotMatch(result.message,/configured verified|live not-verified|monolithic-code-review-toolkit/);
  assert.doesNotMatch(result.message,/Verified for this project: code review/);
});
