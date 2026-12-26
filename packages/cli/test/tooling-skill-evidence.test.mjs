import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, readlink, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { distributionFiles } from '../dist/distribution.js';
import { retiredEarlierBacklogRendering, retiredLatestBacklogRendering } from '../dist/tooling-retired-backlog-renderings.js';
import * as host from '../dist/tooling-host.js';

const skill = 'generate-work-item';
const plugin = 'agile-backlog-toolkit';
const pin = JSON.parse(await readFile(new URL('../../../io.github.monolith-inc.upf/onboarded.lock.json', import.meta.url), 'utf8')).plugins.find(entry => entry.plugin === plugin).version;
const spec = { plugin, sourceSkill: skill, targetName: skill,
  priorRenderings: [retiredEarlierBacklogRendering, retiredLatestBacklogRendering] };
const raw = `# Generate Work Item
| \`parent\` | when type ≠ epic | Parent id or Azure URL (Epic→Feature, Feature→Story) |
| \`feature\` | Feature | Epic id |
| \`user-story\` | User Story | Feature id |
If \`parent\` is missing when required: STOP and ask once. If parent type mismatches hierarchy: STOP
`;
const supporting = 'references/nested/example.bin';
const binary = Buffer.from([0x00, 0x80, 0xff, 0x0d, 0x0a]);
const posix = { skip: process.platform === 'win32' };

const setup = async (t, version = pin, previousRaw = raw) => {
  const project = await mkdtemp(join(tmpdir(), 'upf-skill-evidence-'));
  t.after(() => rm(project, { recursive: true, force: true }));
  const source = join(project, 'incoming', skill);
  const target = join(project, '.agents/skills', skill);
  const path = join(target, 'SKILL.md');
  const previous = retiredEarlierBacklogRendering(previousRaw);
  assert.notEqual(previous, retiredLatestBacklogRendering(raw));
  await Promise.all([source, target].map(root => mkdir(join(root, 'references/nested'), { recursive: true })));
  await Promise.all([
    writeFile(join(source, 'SKILL.md'), raw),
    writeFile(path, previous),
    writeFile(join(target, '.upf-source'), `${plugin}/${skill}@${version}`),
    ...[source, target].flatMap(root => [
      writeFile(join(root, supporting), binary),
      writeFile(join(root, 'references/notes.txt'), 'first\r\nsecond\r\n'),
    ]),
  ]);
  const inspect = () => host.inspectSkillEvidence({ project, host: 'codex', spec, source,
    discovered: [{ name: skill, path, scope: 'repo' }], python: 'python3.12' });
  return { project, source, target, path, previous, inspect };
};

const installPreviousWrapper = async ({ project, source }, location, version, previousRaw) => {
  const distribution = join(project, '.upf-tools/distributions/0.14.8');
  const dependency = join(distribution, 'dependencies', `${plugin}@${version}`);
  const priorSkill = join(dependency, 'skills', skill);
  const wrapper = join(project, '.upf-tools', location);
  await mkdir(join(dependency, 'skills'), { recursive: true });
  await cp(source, priorSkill, { recursive: true });
  await writeFile(join(priorSkill, 'SKILL.md'), previousRaw);
  await writeFile(join(distribution, 'distribution.json'), JSON.stringify({ format: 'upf-distribution/1',
    plugins: [{ plugin, version, files: distributionFiles(dependency) }] }));
  await mkdir(wrapper, { recursive: true });
  await cp(dependency, join(wrapper, 'source'), { recursive: true });
  await writeFile(join(wrapper, 'upf-source.json'), JSON.stringify({ source: dependency, version }));
  return { priorSkill, stagedSkill: join(wrapper, 'source/skills', skill) };
};

test('same-version Agile rendering is classified as previous without rewriting live files', posix, async t => {
  const f = await setup(t);
  const evidence = await f.inspect();
  assert.equal(evidence.kind, 'previous');
  assert.deepEqual(evidence.paths, [f.path]);
  assert.equal(await readFile(f.path, 'utf8'), f.previous);
  assert.deepEqual(await readFile(join(f.target, supporting)), binary);
});

test('older dependency evidence requires an intact wrapper and its distribution inventory', posix, async t => {
  const version = '0.12.1';
  const previousRaw = `${raw}\nPrior dependency instructions.\n`;
  await Promise.all([`plugins/${plugin}`, `retired-dependencies/${plugin}@${version}`].map(location =>
    t.test(location, async subtest => {
      const f = await setup(subtest, version, previousRaw);
      const { priorSkill, stagedSkill } = await installPreviousWrapper(f, location, version, previousRaw);
      assert.equal((await f.inspect()).kind, 'previous');
      await writeFile(join(stagedSkill, supporting), 'tampered');
      assert.equal((await f.inspect()).kind, 'insufficient');
      await writeFile(join(priorSkill, supporting), 'tampered');
      assert.equal((await f.inspect()).kind, 'insufficient');
      assert.equal(await readFile(f.path, 'utf8'), f.previous);
      assert.deepEqual(await readFile(join(f.target, supporting)), binary);
    }),
  ));
});

test('supporting-file drift is detected with unchanged skill Markdown', posix, async t => {
  const cases = [
    { name: 'addition', file: 'references/extra.txt', content: 'local file', kind: 'different' },
    { name: 'nested binary edit', file: supporting, content: Buffer.from([0, 0x81, 0xff]), kind: 'different' },
    { name: 'line-ending edit', file: 'references/notes.txt', content: 'first\nsecond\n', kind: 'different' },
    { name: 'omission', file: supporting, kind: 'different' },
    { name: 'unsupported link', file: 'references/linked.bin', link: 'nested/example.bin', kind: 'unsafe' },
  ];
  await Promise.all(cases.map(({ name, file, content, link, kind }) => t.test(name, async subtest => {
    const f = await setup(subtest);
    const path = join(f.target, file);
    await (link !== undefined ? symlink(link, path) : content === undefined ? rm(path) : writeFile(path, content));
    assert.equal((await f.inspect()).kind, kind);
    assert.equal(await readFile(f.path, 'utf8'), f.previous);
    await (link !== undefined ? readlink(path).then(value => assert.equal(value, link))
      : content === undefined ? assert.rejects(readFile(path), { code: 'ENOENT' })
      : readFile(path).then(bytes => assert.deepEqual(bytes, Buffer.from(content))));
  })));
});

test('a verified older rendering remains usable when the current renderer rejects its input', posix, async t => {
  const version = '0.12.1';
  const f = await setup(t, version);
  const oldRaw = 'earlier format';
  await installPreviousWrapper(f, 'retired-dependencies/' + plugin + '@' + version, version, oldRaw);
  const historical = text => text === oldRaw ? 'previous generated output' : null;
  await writeFile(f.path, historical(oldRaw));
  const result = await host.inspectSkillEvidence({ project: f.project, host: 'codex', source: f.source,
    spec: { ...spec, projection: { render: text => text === raw ? raw : null }, priorRenderings: [historical] },
    discovered: [{ name: skill, path: f.path, scope: 'repo' }], python: 'python3.12' });
  assert.equal(result.kind, 'previous');
});

test('an extra empty directory is local content too', async t => {
  const f = await setup(t);
  await mkdir(join(f.target, 'empty'));
  assert.equal((await f.inspect()).kind, 'different');
});

test('matching local edits to the active tree and wrapper cannot establish a release baseline', posix, async t => {
  const f = await setup(t);
  const { stagedSkill } = await installPreviousWrapper(f, 'plugins/' + plugin, pin, raw);
  const inspect = () => host.inspectSkillEvidence({ project: f.project, host: 'codex', source: stagedSkill, spec,
    discovered: [{ name: skill, path: f.path, scope: 'repo' }], python: 'python3.12' });
  assert.equal((await inspect()).kind, 'previous');
  await Promise.all([stagedSkill, f.target].map(root => writeFile(join(root, 'references/notes.txt'), 'first\nsecond\n')));
  assert.equal((await inspect()).kind, 'insufficient');
  const result = await host.materializeSkill(f.project, join(f.project, '.agents/skills'), spec, 'python3.12');
  assert.equal(result.ok, false);
  assert.equal(await readFile(f.path, 'utf8'), f.previous);
});

test('a retired wrapper cannot introduce empty directories into a previous projection', posix, async t => {
  const version = '0.12.1';
  const f = await setup(t, version);
  const { stagedSkill } = await installPreviousWrapper(f, 'retired-dependencies/' + plugin + '@' + version, version, raw);
  await Promise.all([stagedSkill, f.target].map(root => mkdir(join(root, 'local'))));
  assert.equal((await f.inspect()).kind, 'insufficient');
});
