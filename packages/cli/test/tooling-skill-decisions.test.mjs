import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readdir, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { bootstrapHosts } from '../dist/tooling-bootstrap.js';
import { previousBacklogDraftSkill, projectBacklogDraftSkill } from '../dist/tooling-backlog-projection.js';
import { materializeSkill, stageDependencies } from '../dist/tooling-host.js';
import { NO_CONSENT, parseBootstrap } from '../dist/tooling-input.js';
import { nodeToolingIO } from '../dist/tooling-node.js';
import { readExactSkillTree } from '../dist/plugin-reader.js';
import { installSkills } from '../dist/tooling-runtime.js';
import { openUpgradeJournal, readSkillUpgradeProof, releaseIdentity } from '../dist/tooling-upgrade-journal.js';

const temporary = async t => {
  const project = await mkdtemp(join(tmpdir(), 'upf-skill-decisions-'));
  t.after(() => rm(project, { recursive: true, force: true }));
  return project;
};
const settings = ['host-discovery'];
// Pass the existing fixture's pinned sources as an array of --plugin-root arguments.
const fixtureRoots = process.env.UPF_SKILL_DECISION_FIXTURE_ROOTS;
const modified = 'bmad-deep-recon';
const upgraded = 'generate-work-item';
const inventory = async root => {
  const paths = ['', ...(await readdir(root, { recursive: true })).sort()];
  return Promise.all(paths.map(async path => {
    const file = join(root, path);
    const stat = await lstat(file);
    return { path, mtimeMs: stat.mtimeMs, bytes: stat.isDirectory() ? null : await readFile(file) };
  }));
};
const contents = async root => (await inventory(root)).map(({ path, bytes }) => ({ path, bytes }));

test('preview, apply and retry preserve edited BMad while refreshing the untouched Agile projection', {
  skip: process.platform === 'win32' || !fixtureRoots,
}, async t => {
  const project = await temporary(t);
  const input = { host: 'codex', python: 'python3.12', workflows: ['discovery', 'project-tracking'],
    pluginRoots: JSON.parse(fixtureRoots), steps: settings, consent: NO_CONSENT };
  const run = async apply => {
    const result = await bootstrapHosts(host => nodeToolingIO(project, { ...input, host }, {}),
      apply, { ...input, hosts: ['codex'] })();
    assert.equal(result.ok, true, JSON.stringify(result));
    return result.value.hosts[0].tooling;
  };
  const assertOK = result => assert.equal(result.ok, true, JSON.stringify(result));
  assertOK(await stageDependencies(project, input));
  assertOK(await installSkills(project, input.host));
  assert.equal((await run(true)).status, 'ready');
  const active = name => join(project, '.agents/skills', name, 'SKILL.md');
  const agileSource = await readFile(join(project, '.upf-tools/plugins/agile-backlog-toolkit/source/skills', upgraded, 'SKILL.md'), 'utf8');
  const prior = previousBacklogDraftSkill(agileSource);
  assert.ok(prior);
  const edited = (await readFile(active(modified), 'utf8')) + '\nLocal research instructions.\n';
  await Promise.all([writeFile(active(modified), edited), writeFile(active(upgraded), prior)]);
  const editedTree = dirname(active(modified));
  const auxiliary = join(editedTree, 'local-research');
  await mkdir(join(auxiliary, 'empty'), { recursive: true });
  await writeFile(join(auxiliary, 'evidence.bin'), Buffer.from([0, 13, 10, 255]));
  const original = await contents(editedTree);
  const backups = join(project, '.upf-tools/modified-skill-backups');

  const preview = await run(false);
  assert.equal(preview.status, 'action-required');
  assert.match(preview.steps[0].failure.recovery, /bmad-deep-recon: modified/);
  assert.match(preview.steps[0].failure.recovery, /generate-work-item: upgradeable/);
  assert.equal(await readFile(active(upgraded), 'utf8'), prior);
  await assert.rejects(lstat(backups), { code: 'ENOENT' });

  const wrapper = join(project, '.upf-tools/plugins/bmad-method');
  await rename(wrapper, wrapper + '.unavailable');
  const blocked = await run(false);
  assert.equal(blocked.status, 'action-required');
  assert.match(blocked.steps[0].failure.recovery, /bmad-deep-recon: modified/);
  assert.match(blocked.steps[0].failure.recovery, /generate-work-item: upgradeable/);
  await assert.rejects(lstat(backups), { code: 'ENOENT' });
  const blockedApply = await run(true);
  assert.equal(blockedApply.status, 'action-required');
  assert.match(blockedApply.steps[0].failure.message, /bmad-deep-recon is modified.*verified backup/);
  assert.equal(await readFile(active(upgraded), 'utf8'), prior);
  const blockedBackups = await inventory(backups);
  const previousAgile = await contents(dirname(active(upgraded)));
  await rename(wrapper + '.unavailable', wrapper);

  const apply = await run(true);
  assert.equal(apply.status, 'action-required');
  assert.match(apply.steps[0].failure.message, /bmad-deep-recon: modified/);
  assert.match(apply.steps[0].failure.message, /generate-work-item: upgraded/);
  assert.equal(await readFile(active(modified), 'utf8'), edited);
  assert.equal(await readFile(active(upgraded), 'utf8'), projectBacklogDraftSkill(agileSource));
  assert.deepEqual(await contents(editedTree), original);
  assert.deepEqual(await inventory(backups), blockedBackups);
  const renderingBackups = join(project, '.upf-tools/retired-skill-renderings');
  const renderingFiles = (await readdir(renderingBackups, { recursive: true })).filter(path => path.endsWith('/.upf-source'));
  assert.equal(renderingFiles.length, 1);
  assert.deepEqual(await contents(dirname(join(renderingBackups, renderingFiles[0]))), previousAgile);
  const savedRendering = await inventory(renderingBackups);
  const files = await readdir(backups, { recursive: true });
  const markers = files.filter(path => path.endsWith('/.upf-source'));
  assert.equal(markers.length, 1, JSON.stringify(files));
  const backup = dirname(join(backups, markers[0]));
  assert.deepEqual(await contents(backup), original);
  assert.deepEqual(await readFile(join(backup, '.upf-source')), await readFile(join(editedTree, '.upf-source')));

  await utimes(active(upgraded), 1, 1);
  await utimes(join(backup, 'SKILL.md'), 2, 2);
  const savedBackups = await inventory(backups);
  const receipt = join(project, '.agent-plugins/host-specs.json');
  await utimes(receipt, 3, 3);
  const retry = await run(true);
  assert.equal(retry.status, 'action-required');
  assert.match(retry.steps[0].failure.message, /bmad-deep-recon: modified/);
  assert.doesNotMatch(retry.steps[0].failure.message, /generate-work-item: upgradeable/);
  assert.equal((await stat(active(upgraded))).mtimeMs, 1000);
  assert.deepEqual(await contents(editedTree), original);
  assert.deepEqual(await inventory(backups), savedBackups);
  assert.deepEqual(await inventory(renderingBackups), savedRendering);
  assert.equal((await stat(receipt)).mtimeMs, 3000);
  t.diagnostic(`F1 verified ${original.length - 1} edited BMAD tree entries including the marker against ${relative(project, backup)}.`);
  t.diagnostic('F3 verified the full backup inventory and mtimes and the current Agile SKILL.md mtime after retry.');
});

test('direct materialization preserves the legacy Codex location and confines writes to supported folders', {
  skip: process.platform === 'win32',
}, async t => {
  const project = await temporary(t);
  const spec = { plugin: 'fixture', sourceSkill: 'skill', targetName: 'skill' };
  const source = join(project, '.upf-tools/plugins/fixture/source/skills/skill');
  await mkdir(source, { recursive: true });
  await writeFile(join(source, 'SKILL.md'), 'Skill content\n');
  const legacy = join(project, '.codex/skills');
  const unsupported = await materializeSkill(project, join(project, 'unrelated'), spec, 'python3.12');
  assert.equal(unsupported.ok, false);
  const installed = await materializeSkill(project, legacy, spec, 'python3.12');
  assert.equal(installed.ok, true, JSON.stringify(installed));
  const markdown = join(legacy, 'skill/SKILL.md');
  await utimes(markdown, 1, 1);
  assert.equal((await materializeSkill(project, legacy, spec, 'python3.12')).ok, true);
  assert.equal((await stat(markdown)).mtimeMs, 1000);
});

test('F2, F5, F6 and R4 use private skill proof consistently in release preview, apply and retry', {
  skip: process.platform === 'win32' || !fixtureRoots,
}, async t => {
  const project = await temporary(t);
  const state = await temporary(t);
  const input = { host: 'codex', python: 'python3.12', workflows: ['discovery', 'project-tracking'],
    pluginRoots: JSON.parse(fixtureRoots), steps: settings, consent: NO_CONSENT,
    knowledge: { knowledgeRoot: 'knowledge', documentMode: 'shared', docsRoot: 'docs', vaultRoot: 'docs' },
  };
  const value = result => {
    assert.equal(result.ok, true, JSON.stringify(result));
    return result.value;
  };
  const plan = value(parseBootstrap(input));
  const run = async (apply, journal, proof, pluginRoots = input.pluginRoots) => value(await bootstrapHosts(host =>
    nodeToolingIO(project, { ...input, host, pluginRoots }, {}, journal, proof), apply, plan)()).hosts[0].tooling;
  value(await stageDependencies(project, input));
  value(await installSkills(project, input.host));
  assert.equal((await run(true)).status, 'ready');

  const target = join(project, '.agents/skills', upgraded);
  const path = relative(project, target);
  const ownerPath = join(target, '.upf-source');
  const newerOwner = await readFile(ownerPath, 'utf8');
  const newerDigest = value(readExactSkillTree(target));
  const previousVersion = '0.0.0-prior';
  const olderOwner = newerOwner.slice(0, newerOwner.lastIndexOf('@') + 1) + previousVersion;
  await writeFile(ownerPath, olderOwner);
  await writeFile(join(target, 'prior.bin'), Buffer.from([0, 13, 10, 255]));
  const olderDigest = value(readExactSkillTree(target));
  const olderBytes = await contents(target);
  const receipt = join(project, '.upf-tools/skill-upgrades', createHash('sha256').update(path).digest('hex') + '.json');
  const pending = { format: 'exact', phase: 'pending', target: path, from: previousVersion,
    before: olderDigest, to: newerOwner, after: newerDigest };
  await mkdir(dirname(receipt), { recursive: true });
  await writeFile(receipt, JSON.stringify(pending));
  const nextRelease = releaseIdentity('new fixture release');
  const view = async () => value(await readSkillUpgradeProof(project, state, plan, nextRelease));
  const invalid = await run(false, undefined, await view());
  assert.match(invalid.steps[0].failure.message, /generate-work-item: uncertain/);
  assert.match(invalid.steps[0].failure.recovery, /no matching private intent/);
  const invalidJournal = value(await openUpgradeJournal(project, state, plan, nextRelease, true));
  assert.deepEqual(await run(true, invalidJournal), invalid);
  assert.deepEqual(await contents(target), olderBytes);
  // Discard the synthetic receipt and use a separate state root for the legitimate predecessor.
  await rename(receipt, receipt + '.untrusted-fixture');
  const trustedState = await temporary(t);
  const baseline = value(await openUpgradeJournal(project, trustedState, plan, releaseIdentity('prior fixture release'), true));
  const predecessor = { target: path, previous: null, incoming: { owner: olderOwner, digest: olderDigest } };
  value(await baseline.record(predecessor, 'resource'));
  value(await baseline.record(predecessor, 'staged'));
  value(await baseline.complete());

  const previewProof = value(await readSkillUpgradeProof(project, trustedState, plan, nextRelease));
  const preview = await run(false, undefined, previewProof);
  assert.equal(preview.status, 'action-required');
  assert.match(preview.steps[0].failure.recovery, /generate-work-item: upgradeable/);
  assert.deepEqual(await contents(target), olderBytes);
  const journal = value(await openUpgradeJournal(project, trustedState, plan, nextRelease, true));
  assert.equal((await run(true, journal)).status, 'ready');
  const retry = value(await openUpgradeJournal(project, trustedState, plan, nextRelease, false));
  const backup = join(project, '.upf-tools/retired-skills', previousVersion, 'codex', upgraded);
  assert.deepEqual(await contents(backup), olderBytes);
  const after = await inventory(target);
  assert.equal((await run(true, retry)).status, 'ready');
  assert.deepEqual(await inventory(target), after);

  await writeFile(receipt, JSON.stringify(pending));
  await rename(backup, backup + '-missing');
  const blocked = await run(false, undefined, retry);
  assert.match(blocked.steps[0].failure.message, /generate-work-item: uncertain/);
  assert.match(blocked.steps[0].failure.recovery, /predecessor backup .* is missing/);
  const privatePreview = await readSkillUpgradeProof(project, trustedState, plan, nextRelease);
  assert.equal(privatePreview.ok, false);
  assert.ok(privatePreview.error.message.includes(backup));
  assert.deepEqual(await openUpgradeJournal(project, trustedState, plan, nextRelease, false), privatePreview);
  assert.deepEqual(await inventory(target), after);

  const recoveryState = await temporary(t);
  const interrupted = value(await openUpgradeJournal(project, recoveryState, plan, nextRelease, true));
  const replacement = { target: path, incoming: { owner: newerOwner, digest: newerDigest },
    previous: { owner: olderOwner, digest: olderDigest, backup: relative(project, backup), format: 'exact' } };
  value(await interrupted.record(replacement, 'resource'));
  value(await interrupted.record(replacement, 'staged'));
  await rename(target, join(project, 'post-promotion-fixture-snapshot'));
  await rename(backup + '-missing', backup);
  await rename(receipt, receipt + '.unavailable');
  const wrapper = join(project, '.upf-tools/plugins/agile-backlog-toolkit');
  await rename(wrapper, wrapper + '-unavailable');
  const repair = await run(false, undefined, value(await readSkillUpgradeProof(project, recoveryState, plan, nextRelease)), []);
  assert.match(repair.steps[0].failure.recovery, /generate-work-item: restorable/);
  await assert.rejects(lstat(target), { code: 'ENOENT' });
  const recovery = value(await openUpgradeJournal(project, recoveryState, plan, nextRelease, false));
  const restored = await run(true, recovery, undefined, []);
  assert.equal(restored.status, 'action-required');
  assert.match(restored.steps[0].failure.message, /The prior skill is active and its backup remains/);
  assert.deepEqual(await contents(target), olderBytes);
  assert.deepEqual(await contents(backup), olderBytes);
});
