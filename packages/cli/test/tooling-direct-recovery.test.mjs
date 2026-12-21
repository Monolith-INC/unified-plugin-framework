import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, realpath, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { manageHandoffs } from '../dist/tooling-handoffs.js';

const child = fileURLToPath(new URL('direct-recovery-child.mjs', import.meta.url));
const cli = fileURLToPath(new URL('../dist/index.js', import.meta.url));
const windows = { skip: process.platform === 'win32' };
const choices = { host: 'codex', python: 'python3', workflows: ['knowledge'], pluginRoots: [], steps: ['knowledge-content'],
  knowledge: { knowledgeRoot: 'knowledge', documentMode: 'shared', docsRoot: 'docs', vaultRoot: 'docs' } };

const fixture = async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'upf-direct-recovery-')));
  const project = join(root, 'project');
  const state = join(root, 'state');
  await mkdir(project);
  const input = join(project, 'setup.json');
  await writeFile(input, JSON.stringify(choices));
  const invoke = (...args) => spawnSync(process.execPath, args,
    { encoding: 'utf8', env: { ...process.env, XDG_STATE_HOME: state } });
  const bootstrap = (...args) => invoke(cli, 'project', 'bootstrap', '--project', project, '--input', input, ...args);
  const handoffs = (...args) => JSON.parse(invoke(cli, 'project', 'handoffs', '--project', project, ...args).stdout).value;
  const stateRoot = join(state, 'unified-plugin-framework');
  const journalRoot = join(stateRoot, 'upgrades');
  const journal = async () => join(journalRoot, (await readdir(journalRoot)).find(file => file.endsWith('.json')));
  return { invoke, bootstrap, handoffs, project, state, input, journal,
    handoffState: join(stateRoot, 'handoffs'), manifest: join(project, '.upf-tools', 'pending-tasks.json') };
};

for (const boundary of ['manifest', 'receipt']) {
  test(`ordinary bootstrap recovers a process exit after publishing the ${boundary}`, windows, async () => {
    const f = await fixture();
    assert.equal(f.bootstrap().status, 0);
    await assert.rejects(stat(f.state), { code: 'ENOENT' });
    const stopped = f.invoke(child, f.project, boundary);
    assert.equal(stopped.status, 42, stopped.stderr);
    const journal = await f.journal();
    const staged = JSON.parse(await readFile(journal, 'utf8'));
    assert.equal(staged.phase, 'intent');
    assert.equal(await readFile(f.manifest, 'utf8'), staged.handoff.incoming.manifest);
    if (boundary === 'manifest') assert.equal(f.handoffs('--claim', 'knowledge-discovery').status, 'ignored');

    const manifest = await readFile(f.manifest, 'utf8');
    await writeFile(f.input, JSON.stringify({ ...choices, steps: [] }));
    const stale = f.bootstrap('--apply');
    assert.equal(stale.status, 1, stale.stderr);
    assert.equal(JSON.parse(stale.stdout).error.code, 'upgrade-plan-conflict');
    assert.equal(await readFile(f.manifest, 'utf8'), manifest);
    await writeFile(f.input, JSON.stringify(choices));

    const recovered = f.bootstrap('--apply');
    assert.equal(recovered.status, 2, recovered.stderr + recovered.stdout);
    assert.deepEqual(f.handoffs().tasks, ['knowledge-discovery']);
    const claimed = f.handoffs('--claim', 'knowledge-discovery');
    assert.equal(claimed.status, 'claimed');
    assert.equal(f.handoffs('--claim', 'knowledge-discovery').status, 'busy');
    const catalog = join(f.project, choices.knowledge.knowledgeRoot, 'catalog.tsv');
    await mkdir(dirname(catalog), { recursive: true });
    await Promise.all([writeFile(catalog, 'heading\nentry\n'), writeFile(join(dirname(catalog), 'manifest.md'), 'knowledge\n')]);
    // The runtime and server checks are outside this scoped knowledge-content fixture.
    const complete = await manageHandoffs(f.project, f.handoffState,
      { kind: 'finish', task: 'knowledge-discovery', token: claimed.token }, async (task) =>
        task === 'knowledge-discovery' && await readFile(catalog, 'utf8') === 'heading\nentry\n');
    assert.equal(complete.value.status, 'done');
    const resumed = f.bootstrap('--apply');
    assert.equal(resumed.status, 0, resumed.stderr + resumed.stdout);
    assert.deepEqual(f.handoffs().tasks, []);
    const snapshot = async () => Promise.all([journal, f.manifest].map(async path => [await readFile(path, 'utf8'), (await stat(path, { bigint: true })).mtimeNs]));
    const completed = await snapshot();
    assert.equal(f.bootstrap('--apply').status, 0);
    assert.deepEqual(await snapshot(), completed);
  });
}
