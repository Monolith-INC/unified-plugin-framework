import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { readContentTree, readExactSkillSnapshot } from '../dist/plugin-reader.js';
import * as host from '../dist/tooling-host.js';

const spec = { plugin: 'fixture', sourceSkill: 'skill', targetName: 'skill' };
const owner = 'fixture/skill@0.0.0';
const incoming = '---\nname: skill\ndescription: Fixture.\n---\nIncoming\n';
const previous = incoming.replace('Incoming', 'Previous');
const repoSkill = (path) => ({ name: spec.targetName, path, scope: 'repo' });
const codexPath = (project) => join(project, '.agents', 'skills', spec.targetName, 'SKILL.md');

const writeSkill = async (path, markdown, marker = owner) => {
  await mkdir(dirname(path), { recursive: true });
  await Promise.all([
    writeFile(path, markdown),
    writeFile(join(dirname(path), '.upf-source'), marker),
  ]);
};

const setup = async (t, markdown = incoming, marker = owner) => {
  const root = await mkdtemp(join(tmpdir(), 'upf-skill-ownership-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const project = join(root, 'project');
  const source = join(root, 'incoming');
  const path = codexPath(project);
  await mkdir(source);
  await Promise.all([writeFile(join(source, 'SKILL.md'), incoming), writeSkill(path, markdown, marker)]);
  return { root, project, source, path };
};

const inspect = ({ project, source }, discovered, options = {}) => host.inspectSkillEvidence({
  project, source, discovered, host: 'codex', spec, python: 'python3.12', specs: [spec], ...options,
});

const assertEvidence = (actual, kind, paths) => {
  assert.equal(actual.kind, kind);
  assert.deepEqual([...actual.paths].sort(), [...paths].sort());
};

const assertBlocker = (actual, kind, paths, blocker) => {
  assertEvidence(actual, kind, paths);
  assert.equal(actual.blocker, blocker);
};

test('a previous-version marker alone is insufficient evidence', async (t) => {
  const f = await setup(t, previous, 'fixture/skill@1');
  assertBlocker(await inspect(f, [repoSkill(f.path)]), 'insufficient', [f.path], 'predecessor-evidence');
  assert.equal(await readFile(f.path, 'utf8'), previous);
});

test('a copied project-local upgrade record cannot prove previous generated content', async (t) => {
  const f = await setup(t, previous, 'fixture/skill@1');
  const other = join(f.root, 'other-project');
  const otherPath = codexPath(other);
  await writeSkill(otherPath, previous, 'fixture/skill@1');
  const target = relative(other, dirname(otherPath));
  const recordName = createHash('sha256').update(target).digest('hex') + '.json';
  const record = JSON.stringify({
    phase: 'pending', target, from: '1', to: owner,
    before: readContentTree(dirname(otherPath)).value,
    after: readContentTree(f.source).value,
  });
  const records = [other, f.project].map((project) => join(project, '.upf-tools', 'skill-upgrades', recordName));
  await Promise.all(records.map(async (path) => {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, record);
  }));

  assertEvidence(await inspect(f, [repoSkill(f.path)]), 'insufficient', [f.path]);
  assert.equal(await readFile(f.path, 'utf8'), previous);
  assert.equal(await readFile(records[1], 'utf8'), record);
});

test('matching incoming bytes do not override a conflicting ownership marker', async (t) => {
  const f = await setup(t, incoming, 'different-plugin/skill@0.0.0');
  assertBlocker(await inspect(f, [repoSkill(f.path)]), 'conflict', [f.path], 'ownership-conflict');
});

test('two specs claiming one active installation conflict', async (t) => {
  const f = await setup(t);
  const competing = { ...spec, plugin: 'different-plugin' };
  assertEvidence(await inspect(f, [repoSkill(f.path)], { specs: [spec, competing] }), 'conflict', [f.path]);
});

const duplicateCases = [
  { description: 'identical', copy: incoming },
  { description: 'different', copy: previous },
];

duplicateCases.forEach(({ description, copy }) => {
  test(`two distinct active paths conflict with ${description} bytes`, async (t) => {
    const f = await setup(t);
    const second = join(dirname(dirname(f.path)), 'second', 'SKILL.md');
    await writeSkill(second, copy);

    assertBlocker(await inspect(f, [repoSkill(f.path), repoSkill(second)]), 'conflict', [f.path, second], 'duplicate-copies');
    assert.equal(await readFile(f.path, 'utf8'), incoming);
    assert.equal(await readFile(second, 'utf8'), copy);
  });
});

test('a repo skill takes precedence over a shadowed global copy', async (t) => {
  const f = await setup(t);
  const globalPath = codexPath(join(f.root, 'global'));
  await writeSkill(globalPath, previous, 'different-plugin/skill@1');

  assertEvidence(await inspect(f, [{ ...repoSkill(globalPath), scope: 'user' }, repoSkill(f.path)]), 'incoming', [f.path]);
});

test('the supported Claude alias and canonical path identify one active installation', { skip: process.platform === 'win32' }, async (t) => {
  const f = await setup(t);
  await mkdir(join(f.project, '.claude'));
  await symlink('../.agents/skills', join(f.project, '.claude', 'skills'), 'dir');
  const alias = join(f.project, '.claude', 'skills', spec.targetName, 'SKILL.md');

  assertEvidence(await inspect(f, [repoSkill(alias), repoSkill(f.path)], { host: 'claude' }), 'incoming', [f.path]);
});

test('a path in another project is unsafe even when discovery claims it is repo-scoped', async (t) => {
  const f = await setup(t);
  const foreignPath = codexPath(join(f.root, 'other-project'));
  await writeSkill(foreignPath, incoming);

  assertEvidence(await inspect(f, [repoSkill(foreignPath)]), 'unsafe', [foreignPath]);
});

test('a same-project path outside the expected host folder is unsafe', async (t) => {
  const f = await setup(t);
  const otherHostPath = join(f.project, '.claude', 'skills', spec.targetName, 'SKILL.md');
  await writeSkill(otherHostPath, incoming);

  assertEvidence(await inspect(f, [repoSkill(otherHostPath)]), 'unsafe', [otherHostPath]);
});

test('an undiscovered skill with no installed tree is missing', async (t) => {
  const f = await setup(t);
  const emptyProject = join(f.root, 'empty');
  await mkdir(emptyProject);

  assertEvidence(await inspect({ ...f, project: emptyProject }, []), 'missing', []);
});

test('only a verified exact inventory bound to this installation can replace a missing source', async t => {
  const f = await setup(t, previous, 'fixture/skill@1');
  const target = dirname(f.path);
  const auxiliary = join(target, 'notes.txt');
  await writeFile(auxiliary, 'Previous auxiliary content');
  const snapshot = readExactSkillSnapshot(target);
  assert.equal(snapshot.ok, true);
  const { digest, entries } = snapshot.value;
  const record = { project: f.project, host: 'codex', plugin: 'fixture', skill: 'skill', target, version: '1', digest };
  const check = patch => inspect(f, [repoSkill(f.path)], { readVerifiedInstallation: async () => ({ ...record, entries, ...patch }) });
  assertEvidence(await check({}), 'previous', [f.path]);
  await Promise.all(Object.keys(record).map(async key =>
    assertEvidence(await check({ [key]: 'unrelated' }), 'insufficient', [f.path])));
  await writeFile(f.path, previous + 'local edit');
  assertEvidence(await check({}), 'different', [f.path]);
  await writeFile(auxiliary, 'Local auxiliary edit');
  assertEvidence(await check({}), 'different', [f.path, auxiliary]);
});

test('a digest-only record identifies drift in the tree without identifying a file', async t => {
  const f = await setup(t, previous, 'fixture/skill@1');
  const target = dirname(f.path);
  const snapshot = readExactSkillSnapshot(target);
  assert.equal(snapshot.ok, true);
  const options = { readVerifiedInstallation: async key => ({ ...key, digest: snapshot.value.digest }) };
  assertEvidence(await inspect(f, [repoSkill(f.path)], options), 'previous', [f.path]);
  await writeFile(f.path, previous + 'local edit');
  assertEvidence(await inspect(f, [repoSkill(f.path)], options), 'different', [target]);
});

test('host discovery exposes a second directory claiming the installed skill name', async t => {
  const f = await setup(t);
  const second = join(dirname(dirname(f.path)), 'second', 'SKILL.md');
  await writeSkill(second, incoming);
  const { HOSTS } = await import('../dist/host-table.js');
  const discovery = await HOSTS.codex.discover({ project: f.project });
  assert.equal(discovery.ok, true);
  assertEvidence(await inspect(f, discovery.value), 'conflict', [f.path, second]);
});
