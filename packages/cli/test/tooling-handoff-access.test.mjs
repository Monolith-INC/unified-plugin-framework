import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {chmod, mkdir, mkdtemp, readFile, readdir, realpath, stat, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {parseBootstrap} from '../dist/tooling-input.js';
import {recordHandoffs} from '../dist/tooling-handoffs.js';

const cli = fileURLToPath(new URL('../dist/index.js', import.meta.url));
const projectSettings = {schemaVersion: 1, language: 'en', artifactsPath: 'docs',
  tracker: {adapter: 'local', values: {}}, continuity: {journalRoot: 'sessions'}};
const fixture = async (configured = true) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'upf-handoff-access-')));
  const project = join(root, 'project');
  const home = join(root, 'private state');
  const state = join(home, 'unified-plugin-framework', 'handoffs');
  await mkdir(project);
  const plan = parseBootstrap({host: 'codex', python: 'python3', workflows: ['continuity'], pluginRoots: [],
    knowledge: {knowledgeRoot: 'knowledge', documentMode: 'shared', docsRoot: 'docs', vaultRoot: 'docs'}}).value;
  const task = 'continuity-setup';
  assert.equal((await recordHandoffs(project, state, plan, [task])).ok, true);
  if (configured) await writeFile(join(project, '.unified-plugin-framework.json'), JSON.stringify(projectSettings));
  await mkdir(join(state, '.upf-tools', 'write-locks'), {recursive: true, mode: 0o700});
  const run = (...args) => {
    const result = spawnSync(process.execPath, [cli, 'project', 'handoffs', '--project', '.', ...args], {
      cwd: project, encoding: 'utf8', env: {...process.env, XDG_STATE_HOME: home},
    });
    assert.ok(result.stdout, result.stderr || result.error?.message);
    return {status: result.status, reply: JSON.parse(result.stdout)};
  };
  return {project, state, task, run};
};

test('real handoff CLI reports precise recovery for a denied private claim write, then verifies once on the host',
    {skip: process.platform === 'win32' || process.getuid?.() === 0}, async () => {
  const {project, state, task, run} = await fixture();
  const pending = join(project, '.upf-tools/pending-tasks.json');
  const manifest = await readFile(pending, 'utf8');
  assert.deepEqual(run().reply.value.tasks, [task]);
  // The project stays writable; the private claim destination is readable but not writable.
  await chmod(state, 0o500);
  const blocked = run('--claim', task);
  try {
    assert.equal(blocked.status, 1);
    assert.equal(blocked.reply.error.code, 'write-denied');
    assert.ok(blocked.reply.error.message.includes(state), blocked.reply.error.message);
    assert.match(blocked.reply.error.recovery, /node \.upf-tools\/bin\/agent-plugin project handoffs --project \. --claim continuity-setup/);
    assert.match(blocked.reply.error.recovery, /host|permission/i);
    assert.match(blocked.reply.error.recovery, /do not repeat/i);
    assert.deepEqual(run().reply.value.tasks, [task]);
    assert.equal(await readFile(pending, 'utf8'), manifest);
    assert.equal((await readdir(state)).some(file => file.endsWith('-continuity-setup.json')), false);
  } finally {
    // Simulate authorized execution in a host context that can use the original state.
    await chmod(state, 0o700);
  }
  assert.deepEqual(run('--claim', task), {status: 0, reply: {ok: true, value: {status: 'ready'}}});
  const receipt = join(state, (await readdir(state)).find(file => file.endsWith('-continuity-setup.json')));
  const written = await readFile(receipt, 'utf8');
  const before = await stat(receipt, {bigint: true});
  assert.deepEqual(JSON.parse(written), {status: 'done'});
  assert.deepEqual(run().reply.value, {status: 'pending', tasks: [], requiredSetup: []});
  assert.deepEqual(run('--claim', task).reply.value, {status: 'ready'});
  assert.equal((await stat(receipt, {bigint: true})).mtimeNs, before.mtimeNs);
  assert.equal(await readFile(receipt, 'utf8'), written);
  assert.equal(await readFile(pending, 'utf8'), manifest);
});

test('a denied finish preserves the active claim and recovers only with its original token',
    {skip: process.platform === 'win32' || process.getuid?.() === 0}, async () => {
  const {project, state, task, run} = await fixture(false);
  const claimed = run('--claim', task).reply.value;
  assert.equal(claimed.status, 'claimed');
  const receipt = join(state, (await readdir(state)).find(file => file.endsWith('-continuity-setup.json')));
  const before = await readFile(receipt, 'utf8');
  await writeFile(join(project, '.unified-plugin-framework.json'), JSON.stringify(projectSettings));
  await chmod(state, 0o500);
  try {
    const blocked = run('--task', task, '--finish', claimed.token);
    assert.equal(blocked.status, 1);
    assert.equal(blocked.reply.error.code, 'write-denied');
    assert.ok(blocked.reply.error.message.includes(state));
    assert.match(blocked.reply.error.recovery, /--task continuity-setup --finish <original-claim-token>/);
    assert.match(blocked.reply.error.recovery, /with the original token/);
    assert.equal(await readFile(receipt, 'utf8'), before);
    assert.deepEqual(run().reply.value.tasks, [task]);
  } finally {
    await chmod(state, 0o700);
  }
  assert.deepEqual(run('--task', task, '--finish', 'wrong-token').reply.value, {status: 'not-claimed'});
  assert.deepEqual(run('--task', task, '--finish', claimed.token).reply.value, {status: 'done'});
  assert.deepEqual(run('--claim', task).reply.value, {status: 'ready'});
  assert.deepEqual(run().reply.value.tasks, []);
});
