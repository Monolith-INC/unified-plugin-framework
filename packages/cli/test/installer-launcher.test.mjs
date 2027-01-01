import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync,spawn,spawnSync} from 'node:child_process';
import {existsSync,mkdtempSync,mkdirSync,readdirSync,writeFileSync,readFileSync,realpathSync} from 'node:fs';
import {chmod, cp, rename, stat, symlink} from 'node:fs/promises';
import {setTimeout as wait} from 'node:timers/promises';
import {dirname,join,relative,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import test from 'node:test';
const launcher=resolve(import.meta.dirname,'../../../scripts/install.sh');
test('shell launcher keeps working directory, forwards args/version and propagates failures',{skip:process.platform==='win32'},()=>{
 const project=mkdtempSync(join(tmpdir(),'upf-launcher-'));const bin=join(project,'bin');mkdirSync(bin);
 const log=join(project,'calls');
 const installer=join(project,'fixture-install.mjs');writeFileSync(installer,'verified installer fixture');
 const digest=createHash('sha256').update(readFileSync(installer)).digest('hex');
 const checksums=join(project,'fixture-SHA256SUMS');writeFileSync(checksums,`${digest}  install.mjs\n`);
 writeFileSync(join(bin,'curl'),'#!/bin/sh\ndest=\nurl=\nwhile [ "$#" -gt 0 ]; do\n case "$1" in -o) dest="$2"; shift 2;; -*) shift;; *) url="$1"; shift;; esac\ndone\nprintf "%s\\n" "$url" >> "$UPF_TEST_LOG.urls"\ncase "$url" in */install.mjs) cp "$UPF_TEST_INSTALLER" "$dest";; */SHA256SUMS) cp "$UPF_TEST_CHECKSUMS" "$dest";; esac\n',{mode:0o755});
 writeFileSync(join(bin,'node'),'#!/bin/sh\nif [ "$1" = "-e" ]; then exec "$UPF_REAL_NODE" "$@"; fi\npwd > "$UPF_TEST_LOG.cwd"\nprintf "%s\\n" "$@" > "$UPF_TEST_LOG.node"\nexit 7\n',{mode:0o755});
 const environment={...process.env,PATH:`${bin}:${process.env.PATH}`,UPF_VERSION:'v0.2.2',UPF_TEST_LOG:log,
  UPF_TEST_INSTALLER:installer,UPF_TEST_CHECKSUMS:checksums,UPF_REAL_NODE:process.execPath};
 const verified=spawnSync('bash',[launcher,'--dest',project,'--input','accepted.json'],{cwd:project,env:environment,encoding:'utf8'});
 assert.equal(verified.status,7);assert.equal(realpathSync(readFileSync(`${log}.cwd`,'utf8').trim()),realpathSync(project),'same folder, whether or not the temp root is a link (macOS /var is /private/var)');
 assert.match(readFileSync(`${log}.urls`,'utf8'),/releases\/download\/v0.2.2\/install.mjs/);
 assert.match(readFileSync(`${log}.urls`,'utf8'),/releases\/download\/v0.2.2\/SHA256SUMS/);
 assert.match(readFileSync(`${log}.node`,'utf8'),/--dest\n.*\n--input\naccepted.json/);
});
test('shell launcher refuses a checksum mismatch without executing the installer',{skip:process.platform==='win32'},()=>{
 const project=mkdtempSync(join(tmpdir(),'upf-launcher-mismatch-'));const bin=join(project,'bin');mkdirSync(bin);
 const log=join(project,'calls');const installer=join(project,'fixture-install.mjs');writeFileSync(installer,'tampered installer');
 const checksums=join(project,'fixture-SHA256SUMS');writeFileSync(checksums,`${'0'.repeat(64)}  install.mjs\n`);
 writeFileSync(join(bin,'curl'),'#!/bin/sh\ndest=\nurl=\nwhile [ "$#" -gt 0 ]; do\n case "$1" in -o) dest="$2"; shift 2;; -*) shift;; *) url="$1"; shift;; esac\ndone\ncase "$url" in */install.mjs) cp "$UPF_TEST_INSTALLER" "$dest";; */SHA256SUMS) cp "$UPF_TEST_CHECKSUMS" "$dest";; esac\n',{mode:0o755});
 writeFileSync(join(bin,'node'),'#!/bin/sh\nif [ "$1" = "-e" ]; then exec "$UPF_REAL_NODE" "$@"; fi\nprintf "%s\\n" "$@" > "$UPF_TEST_LOG.node"\nexit 7\n',{mode:0o755});
 const result=spawnSync('bash',[launcher,'--input','accepted.json'],{cwd:project,env:{...process.env,PATH:`${bin}:${process.env.PATH}`,UPF_VERSION:'v0.2.2',UPF_TEST_LOG:log,
  UPF_TEST_INSTALLER:installer,UPF_TEST_CHECKSUMS:checksums,UPF_REAL_NODE:process.execPath},encoding:'utf8'});
 assert.equal(result.status,1);assert.match(result.stderr,/checksum verification failed/);assert.equal(existsSync(`${log}.node`),false);
});
test('interactive default refuses absent terminal before download',()=>{
 const installer=resolve(import.meta.dirname,'../../../scripts/install-release.mjs');
 const project=mkdtempSync(join(tmpdir(),'upf-launcher-no-terminal-'));
 const run=spawnSync(process.execPath,[installer],{cwd:project,encoding:'utf8',stdio:['pipe','pipe','pipe']});
 assert.equal(run.status,1);assert.match(run.stderr,/needs a terminal/);
});
test('latest resolution requests JSON metadata before binary archive downloads',()=>{
 const project=mkdtempSync(join(tmpdir(),'upf-latest-'));
 const preload=join(project,'requests.mjs');
 writeFileSync(preload,`globalThis.fetch=async(url,options)=>{
  const metadata=url.startsWith('https://api.github.com/');
  console.log(JSON.stringify({url,accept:options.headers.Accept}));
  return metadata && options.headers.Accept!=='application/vnd.github+json' ? {ok:false,status:415}
   : {ok:true,arrayBuffer:async()=>Buffer.from(metadata ? JSON.stringify({tag_name:'v0.2.3'}) : 'invalid test archive')};
 };`);
 const {UPF_VERSION,...environment}=process.env;
 const run=spawnSync(process.execPath,['--import',pathToFileURL(preload).href,resolve(import.meta.dirname,'../../../scripts/install-release.mjs'),'--input','accepted.json','--project',project],{
  encoding:'utf8',env:environment,timeout:10_000});
 assert.equal(run.status,1);assert.match(run.stderr,/checksum mismatch/);
 const requests=run.stdout.trim().split('\n').map(JSON.parse);
 assert.equal(requests.length,5,'metadata, then the archive and checksums downloaded twice after a mismatch');
 assert.match(requests[0].url,/\/releases\/latest$/);
 assert.equal(requests[0].accept,'application/vnd.github+json');
 assert.equal(requests.slice(1).every(request=>request.accept==='application/octet-stream' && request.url.includes('/download/v0.2.3/')),true);
});

test('a pinned 0.15.0 archive uses its legacy lock while modern archives require the journal', {
  skip: process.platform === 'win32', timeout: 20_000,
}, async (context) => {
  const python = ['python3.12', 'python3', 'python3.13', 'python3.14'].find(command =>
    spawnSync(command, ['-c', 'import sys; raise SystemExit(sys.version_info < (3, 12))']).status === 0);
  if (python === undefined) return context.skip('the release launcher requires Python 3.12+');

  const root = realpathSync(mkdtempSync(join(tmpdir(), 'upf-launcher-legacy-')));
  const cli = resolve(import.meta.dirname, '..');
  const input = join(root, 'input.json');
  const plan = { hosts: ['codex'], python, workflows: ['continuity'], steps: ['settings'],
    pluginRoots: [], knowledge: { knowledgeRoot: 'knowledge', documentMode: 'shared', docsRoot: 'docs', vaultRoot: 'docs' },
    answers: { language: 'en', artifactsPath: 'docs/work-items', tracker: { adapter: 'local', values: {} } } };
  writeFileSync(input, JSON.stringify(plan));
  await symlink(join(cli, 'node_modules'), join(root, 'node_modules'));

  const run = async (version, legacyLayout) => {
    const name = `unified-plugin-framework-${version}`;
    const release = join(root, name);
    const releaseCli = join(release, 'packages', 'cli');
    const dist = join(releaseCli, 'dist');
    [join(releaseCli, 'scripts'), join(release, 'scripts')].forEach(path => mkdirSync(path, { recursive: true }));
    await cp(join(cli, 'dist'), dist, { recursive: true, filter: path => !path.includes('tooling-upgrade-journal') });
    await cp(join(cli, 'scripts', 'setup-write.py'), join(releaseCli, 'scripts', 'setup-write.py'));
    writeFileSync(join(release, 'distribution.json'), JSON.stringify({ format: 'upf-distribution/1', version }));
    writeFileSync(join(release, 'package.json'), '{"type":"module"}');
    writeFileSync(join(releaseCli, 'scripts', 'installer-wizard.mjs'), 'export {};');
    writeFileSync(join(releaseCli, 'scripts', 'install-report.mjs'), 'export const finishInstall = () => ({ exitCode: 0 });');
    if (legacyLayout) {
      await rename(join(dist, 'tooling-installation-lock.js'), join(dist, 'legacy-lock.js'));
      writeFileSync(join(release, 'scripts', 'install-release.mjs'), `
        import * as lock from '../packages/cli/dist/legacy-lock.js';
        export const acquireProjectLock = (project, io) => lock.acquireProjectLock(project, io)
          .then(owner => ({ ...owner, ownerPath: owner.path }));
        export const releaseProjectLock = owner => lock.releaseProjectLock(owner);
      `);
    }
    writeFileSync(join(dist, 'installer-bootstrap-child.js'), `
      import assert from 'node:assert/strict';
      import { readFileSync, writeFileSync } from 'node:fs';
      const owner = JSON.parse(readFileSync('.upf-tools/installer.lock', 'utf8'));
      assert.equal(owner.pid, process.ppid);
      const tooling = { status: 'ready', steps: [{ step: 'settings', status: 'ready' }] };
      writeFileSync(process.argv[2], JSON.stringify({ok:true,value:{status:'ready',tooling,project:tooling,
        hosts:[{host:'codex',status:'ready',tooling}],workflows:[],handoffs:[],backups:[],hostCliPaths:[]}}));
    `);
    const archive = join(root, `${name}.tar.gz`);
    execFileSync(python, ['-m', 'tarfile', '-c', archive, name], { cwd: root });
    const checksums = join(root, `${version}-SHA256SUMS`);
    const checksum = createHash('sha256').update(readFileSync(archive)).digest('hex');
    writeFileSync(checksums, `${checksum}  ${name}.tar.gz\n`);
    const installer = resolve(cli, '../../scripts/install-release.mjs');
    return async (scenario = 'no-state') => {
      const project = join(root, `project-${version}-${scenario}`);
      const state = join(root, `state-${version}-${scenario}`);
      const tools = join(project, '.upf-tools');
      mkdirSync(project);
      const journalRoot = join(state, 'unified-plugin-framework', 'upgrades');
      const journalPath = join(journalRoot, createHash('sha256').update(project).digest('hex') + '.json');
      const evidence = scenario === 'no-state' ? null : await establishEvidence(scenario, project, tools, journalRoot, journalPath);
      const result = spawnSync(process.execPath, ['--input-type=module', '--eval', `
        import { execFileSync, spawn, spawnSync } from 'node:child_process';
        const [installer, state, ...args] = process.argv.slice(1);
        const { main } = await import(installer);
        process.exitCode = await main(args, {
          env: { ...process.env, XDG_STATE_HOME: state }, cwd: process.cwd, nodeVersion: process.versions.node,
          platform: process.platform, spawn, spawnSync, execFileSync, now: Date.now,
          sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
          writeStdout: line => process.stdout.write(line), writeStderr: line => process.stderr.write(line),
        });
      `, pathToFileURL(installer).href, state, '--project', project, '--input', input, '--version', version,
      '--source', archive, '--checksums', checksums], {
        cwd: project, env: { ...process.env, TMPDIR: root, XDG_STATE_HOME: join(root, 'ambient-state') },
        encoding: 'utf8', timeout: 8_000,
      });
      assert.equal(result.error, undefined);
      assert.equal(existsSync(join(tools, 'installer.lock')), false);
      if (evidence === null) assert.equal(existsSync(journalRoot), false);
      if (evidence !== null) {
        assert.deepEqual(evidence.paths.map(path => readFileSync(path, 'utf8')), evidence.contents);
        if (result.status === 1) assert.equal((await stat(tools)).mode & 0o777, 0o755);
      }
      return { result, tools, expectedEntries: evidence?.toolsEntries };
    };
  };

  const prepareBackup = async (project, journal) => {
    const { readExactSkillTree } = await import('../dist/plugin-reader.js');
    const makeSkill = (folder, owner, contents) => {
      mkdirSync(folder, { recursive: true });
      const skill = join(folder, 'SKILL.md');
      writeFileSync(join(folder, '.upf-source'), owner);
      writeFileSync(skill, contents);
      const tree = readExactSkillTree(folder);
      assert.equal(tree.ok, true);
      return { skill, owner, digest: tree.value };
    };
    const target = join('.agents', 'skills', 'sample');
    const backup = join('.upf-tools', 'retired-skills', 'sample');
    const incoming = makeSkill(join(project, target), 'sample/sample@2.0.0', 'current skill');
    const previous = makeSkill(join(project, backup), 'sample/sample@1.0.0', 'retained skill');
    const resource = {
      target, incoming: { owner: incoming.owner, digest: incoming.digest },
      previous: { owner: previous.owner, digest: previous.digest, backup, format: 'exact' },
    };
    assert.equal((await journal.record(resource, 'resource')).ok, true);
    assert.equal((await journal.record(resource, 'staged')).ok, true);
    return [previous.skill, incoming.skill];
  };

  const prepareHandoff = async (project, plan, journalRoot, journal) => {
    const { recordHandoffs, verifyPublishedHandoff } = await import('../dist/tooling-handoff-transaction.js');
    const { PENDING, receiptPath } = await import('../dist/tooling-handoff-state.js');
    const receiptRoot = join(dirname(journalRoot), 'handoffs');
    assert.equal((await recordHandoffs(project, receiptRoot, plan, ['knowledge-discovery'], journal)).ok, true);
    assert.equal((await journal.complete(intent => verifyPublishedHandoff(project, receiptRoot, intent))).ok, true);
    const receipt = await receiptPath(project, receiptRoot);
    assert.equal(receipt.ok, true);
    writeFileSync(receipt.value, 'changed private receipt');
    return [receipt.value, join(project, PENDING)];
  };

  const establishEvidence = async (scenario, project, tools, journalRoot, journalPath) => {
    mkdirSync(tools);
    await chmod(tools, 0o755);
    writeFileSync(join(tools, 'setup-plan.json'), 'saved project plan');
    const { openUpgradeJournal } = await import('../dist/tooling-upgrade-journal.js');
    const { parseBootstrap } = await import('../dist/tooling-input.js');
    const parsed = parseBootstrap(plan);
    assert.equal(parsed.ok, true);
    const opened = await openUpgradeJournal(project, journalRoot, parsed.value, 'a'.repeat(64), true);
    assert.equal(opened.ok, true);
    const backupFiles = ['changed-backup', 'changed-prior-backup'].includes(scenario)
      ? await prepareBackup(project, opened.value) : [];
    const handoffFiles = scenario === 'changed-receipt'
      ? await prepareHandoff(project, parsed.value, journalRoot, opened.value) : [];
    if (scenario !== 'unfinished' && handoffFiles.length === 0) assert.equal((await opened.value.complete()).ok, true);
    if (scenario === 'changed-prior-backup') {
      const next = await openUpgradeJournal(project, journalRoot, parsed.value, 'b'.repeat(64), true);
      assert.equal(next.ok, true);
      assert.equal((await next.value.complete()).ok, true);
      const saved = JSON.parse(readFileSync(journalPath, 'utf8'));
      assert.deepEqual(saved.resources, []);
      assert.equal(saved.previous.resources[0].previous.backup, relative(project, dirname(backupFiles[0])));
    }
    if (backupFiles.length > 0) writeFileSync(backupFiles[0], 'changed retained skill');
    if (scenario === 'copied') {
      const record = JSON.parse(readFileSync(journalPath, 'utf8'));
      writeFileSync(journalPath, JSON.stringify({ ...record, identity: '0:0' }));
    }
    if (scenario === 'malformed') writeFileSync(journalPath, '{"phase":"complete"}');
    if (scenario === 'public') await chmod(journalPath, 0o644);
    const paths = [journalPath, ...backupFiles, ...handoffFiles];
    return { paths, contents: paths.map(path => readFileSync(path, 'utf8')), toolsEntries: readdirSync(tools).sort() };
  };

  await Promise.all(['0.15.0', '0.14.10'].map(async version => {
    const install = await run(version, true);
    const legacy = await install();
    assert.equal(legacy.result.status, 0, legacy.result.stderr);
    assert.equal(JSON.parse(legacy.result.stdout).distribution, join(legacy.tools, 'distributions', version));
    assert.equal(existsSync(join(legacy.tools, 'setup-plan.json')), true);
  }));

  await Promise.all([['0.15.1', false], ['0.15.2', true]].map(async ([version, legacyLayout]) => {
    const install = await run(version, legacyLayout);
    const modern = await install();
    assert.equal(modern.result.status, 1, modern.result.stdout);
    assert.match(modern.result.stderr, /tooling-upgrade-journal/);
    assert.equal(existsSync(join(modern.tools, 'distributions')), false);
    assert.equal(existsSync(join(modern.tools, 'setup-plan.json')), false);
  }));

  const installLegacy = await run('0.14.11', true);
  const complete = await installLegacy('complete');
  assert.equal(complete.result.status, 0, complete.result.stderr);
  const refusals = [
    ['unfinished', 'upgrade-plan-conflict'],
    ['copied', 'upgrade-evidence-conflict'],
    ['malformed', 'upgrade-evidence-conflict'],
    ['public', 'upgrade-state-access'],
    ['changed-backup', 'upgrade-evidence-conflict'],
    ['changed-prior-backup', 'upgrade-evidence-conflict'],
    ['changed-receipt', 'upgrade-evidence-conflict'],
  ];
  await Promise.all(refusals.map(([scenario, code]) => context.test(scenario, async () => {
    const { result, tools, expectedEntries } = await installLegacy(scenario);
    assert.equal(result.status, 1, `${scenario}: ${result.stdout}`);
    assert.equal(JSON.parse(result.stdout).error.code, code);
    assert.match(result.stderr, /Preserve/);
    if (scenario.startsWith('changed-')) assert.match(result.stderr, /Resume the accepted release with upgrade recovery/);
    assert.deepEqual(readdirSync(tools).sort(), expectedEntries);
    assert.equal(readFileSync(join(tools, 'setup-plan.json'), 'utf8'), 'saved project plan');
  })));
});

test('R3 release installers and direct apply serialize recovery, and completed runs preserve setup files', {
  skip: process.platform === 'win32', timeout: 45_000,
}, async (context) => {
  const python = ['python3.12', 'python3', 'python3.13', 'python3.14'].find(command =>
    spawnSync(command, ['-c', 'import sys; raise SystemExit(sys.version_info < (3, 12))']).status === 0);
  if (python === undefined) return context.skip('the release launcher requires Python 3.12+');

  const root = realpathSync(mkdtempSync(join(tmpdir(), 'upf-launcher-replay-')));
  const cli = resolve(import.meta.dirname, '..');
  const project = join(root, 'project');
  const scratch = join(root, 'scratch');
  const state = join(root, 'state');
  const version = '0.2.2';
  const name = `unified-plugin-framework-${version}`;
  const release = join(root, name);
  const releaseCli = join(release, 'packages', 'cli');
  const input = join(root, 'accepted.json');
  const manifest = JSON.stringify({ format: 'upf-distribution/1', version });
  const plan = {
    hosts: ['codex'], python, workflows: ['continuity'], steps: ['settings'], pluginRoots: [],
    knowledge: { knowledgeRoot: 'knowledge', documentMode: 'shared', docsRoot: 'docs', vaultRoot: 'docs' },
    answers: { language: 'en', artifactsPath: 'docs/work-items', tracker: { adapter: 'local', values: {} } },
  };
  [project, scratch, join(releaseCli, 'scripts')].forEach(path => mkdirSync(path, { recursive: true }));
  writeFileSync(input, JSON.stringify(plan));
  writeFileSync(join(release, 'distribution.json'), manifest);
  writeFileSync(join(release, 'package.json'), '{"type":"module"}');
  await Promise.all([
    symlink(join(cli, 'node_modules'), join(root, 'node_modules')),
    cp(join(cli, 'dist'), join(releaseCli, 'dist'), { recursive: true }),
    ...['installer-wizard.mjs', 'installer-picker.mjs', 'install-report.mjs', 'setup-write.py'].map(file =>
      cp(join(cli, 'scripts', file), join(releaseCli, 'scripts', file))),
  ]);
  const archive = join(root, `${name}.tar.gz`);
  execFileSync(python, ['-m', 'tarfile', '-c', archive, name], { cwd: root });
  const checksums = join(root, 'SHA256SUMS');
  const checksum = bytes => createHash('sha256').update(bytes).digest('hex');
  writeFileSync(checksums, `${checksum(readFileSync(archive))}  ${name}.tar.gz\n`);

  const installer = resolve(cli, '../../scripts/install-release.mjs');
  const args = [installer, '--project', project, '--input', input, '--version', version,
    '--source', archive, '--checksums', checksums];
  const env = { ...process.env, TMPDIR: scratch, XDG_STATE_HOME: state };
  const missingDependencyProject = join(root, 'missing-dependency');
  const missingDependencyState = join(root, 'missing-dependency-state');
  const missingDependencyInput = join(root, 'missing-dependency.json');
  mkdirSync(missingDependencyProject);
  writeFileSync(missingDependencyInput, JSON.stringify({ ...plan, workflows: ['discovery'] }));
  const missingDependency = spawnSync(process.execPath, [installer, '--project', missingDependencyProject,
    '--input', missingDependencyInput, '--version', version, '--source', archive, '--checksums', checksums], {
    cwd: missingDependencyProject, env: { ...env, XDG_STATE_HOME: missingDependencyState }, encoding: 'utf8', timeout: 10_000,
  });
  assert.equal(missingDependency.status, 1, missingDependency.stdout + missingDependency.stderr);
  assert.equal(JSON.parse(missingDependency.stdout).error.code, 'missing-workflow-dependency');
  assert.match(missingDependency.stderr, /Discovery requires the shared project knowledge store/);
  assert.deepEqual(readdirSync(missingDependencyProject), []);
  assert.equal(existsSync(missingDependencyState), false);
  const interactiveProject = join(root, 'interactive');
  const ambientState = join(root, 'ambient-state');
  mkdirSync(interactiveProject);
  const interactive = spawnSync(process.execPath, ['--input-type=module', '--eval', `
    import { execFileSync, spawn, spawnSync } from 'node:child_process';
    const [installer, project, state, version, archive, checksums, rawPlan] = process.argv.slice(1);
    const { main } = await import(installer);
    process.exitCode = await main(['--project', project, '--version', version, '--source', archive, '--checksums', checksums], {
      cwd: () => project, env: { ...process.env, XDG_STATE_HOME: state }, nodeVersion: process.versions.node,
      platform: process.platform, stdinIsTTY: true, stdoutIsTTY: true, execFileSync, spawn, spawnSync,
      now: Date.now, sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
      writeStdout: line => process.stdout.write(line), writeStderr: line => process.stderr.write(line),
      wizard: async () => ({ ok: true, value: { project, plan: JSON.parse(rawPlan) } }),
    });
  `, pathToFileURL(installer).href, interactiveProject, state, version, archive, checksums,
  JSON.stringify({ ...plan, consent: { headlessDiscovery: false } })], {
    cwd: interactiveProject, env: { ...env, XDG_STATE_HOME: ambientState }, encoding: 'utf8', timeout: 10_000,
  });
  assert.equal(interactive.error, undefined);
  assert.equal(interactive.status, 0, interactive.stderr + interactive.stdout);
  assert.equal(interactive.stdout, '');
  assert.match(interactive.stderr, /selected checks passed/);
  const interactiveJournal = join(state, 'unified-plugin-framework', 'upgrades', checksum(interactiveProject) + '.json');
  const interactiveEvidence = JSON.parse(readFileSync(interactiveJournal, 'utf8'));
  const interactiveSavedPlan = JSON.parse(readFileSync(join(interactiveProject, '.upf-tools', 'setup-plan.json'), 'utf8'));
  assert.equal(interactiveEvidence.phase, 'complete');
  assert.equal(interactiveEvidence.project, interactiveProject);
  assert.deepEqual(JSON.parse(interactiveEvidence.plan), interactiveSavedPlan);
  assert.deepEqual(interactiveSavedPlan.consent, {
    privatePython: false, installHostClis: false, headlessDiscovery: false, codexQuestions: false,
  });
  assert.equal(existsSync(ambientState), false);

  const run = () => {
    const result = spawnSync(process.execPath, args, { cwd: project, env, encoding: 'utf8', timeout: 10_000 });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const report = JSON.parse(result.stdout);
    assert.equal(report.ok, true);
    assert.equal(report.status, 'not-verified', 'the plan only selects the settings step');
    assert.equal(report.result.value.tooling.steps[0].status, 'ready');
    assert.deepEqual(report.result.value.handoffs, []);
    return report.distribution;
  };

  const distribution = run();
  const tools = join(project, '.upf-tools');
  assert.equal(distribution, join(tools, 'distributions', version));
  const journalDir = join(state, 'unified-plugin-framework', 'upgrades');
  const journals = readdirSync(journalDir);
  assert.equal(journals.length, 2);
  const journal = join(journalDir, checksum(project) + '.json');
  const saved = JSON.parse(readFileSync(journal, 'utf8'));
  assert.equal(saved.phase, 'complete');
  assert.equal(saved.project, project);
  assert.equal(saved.release, checksum(manifest));
  const planPath = join(tools, 'setup-plan.json');
  const settingsPath = join(project, '.unified-plugin-framework.json');
  assert.deepEqual(JSON.parse(saved.plan), JSON.parse(readFileSync(planPath, 'utf8')));
  const files = [distribution, join(distribution, 'distribution.json'), planPath, settingsPath, journal];
  const snapshot = paths => Promise.all(paths.map(async path => {
    const info = await stat(path, { bigint: true });
    return [info.ino, info.mtimeNs, info.isFile() ? readFileSync(path, 'utf8') : readdirSync(path).sort()];
  }));
  const completed = await snapshot(files);
  assert.equal(run(), distribution);
  assert.equal(run(), distribution);
  assert.deepEqual(await snapshot(files), completed);
  assert.deepEqual(readdirSync(journalDir), journals);
  assert.deepEqual(readdirSync(join(tools, 'distributions')), [version]);
  assert.equal(existsSync(join(tools, 'installer.lock')), false);

  const recovering = join(root, 'recovering');
  const recoveryTools = join(recovering, '.upf-tools');
  const recoveredDistribution = join(recoveryTools, 'distributions', version);
  const installedCli = join(recoveredDistribution, 'packages', 'cli', 'dist', 'index.js');
  const gate = join(root, 'gate');
  [recovering, gate].forEach(path => mkdirSync(path));
  const {openUpgradeJournal} = await import('../dist/tooling-upgrade-journal.js');
  const {recordHandoffs} = await import('../dist/tooling-handoff-transaction.js');
  const {parseBootstrap} = await import('../dist/tooling-input.js');
  const receiptRoot = join(state, 'unified-plugin-framework', 'handoffs');
  const accepted = parseBootstrap(plan).value;
  const receipt = join(receiptRoot, checksum(recovering));
  const pending = join(recoveryTools, 'pending-tasks.json');
  assert.equal((await recordHandoffs(recovering, receiptRoot, accepted, ['knowledge-discovery'])).ok, true);
  const previousReceipt = readFileSync(receipt, 'utf8');
  const previousManifest = readFileSync(pending, 'utf8');
  const opened = await openUpgradeJournal(recovering, journalDir, accepted, checksum(manifest), true);
  assert.equal(opened.ok, true);
  assert.equal((await recordHandoffs(recovering, receiptRoot, accepted, ['review-setup'], opened.value)).ok, true);
  const recoveryJournal = join(journalDir, checksum(recovering) + '.json');
  const {unlinkSync} = await import('node:fs');
  unlinkSync(receipt);
  const recoveringArgs = args.map(arg => arg === project ? recovering : arg);
  const applyArgs = ['project', 'bootstrap', '--project', recovering, '--input', input, '--apply'];
  const preload = pathToFileURL(join(import.meta.dirname, 'installer-concurrency-child.mjs')).href;
  const launch = (role, command) => {
    const child = spawn(process.execPath, command, {
      cwd: recovering,
      env: {...env, UPF_TEST_ROLE: role, UPF_TEST_GATE: gate, NODE_OPTIONS: `--import=${preload}`},
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const exited = new Promise((resolve, reject) => {
      const out = [];
      const err = [];
      child.stdout.on('data', chunk => out.push(chunk));
      child.stderr.on('data', chunk => err.push(chunk));
      child.on('error', reject);
      child.on('close', code => resolve({code, out: Buffer.concat(out).toString(), err: Buffer.concat(err).toString()}));
    });
    return {child, exited};
  };
  const reached = async (role, child) => {
    const file = join(gate, role);
    const deadline = Date.now() + 8_000;
    while (!existsSync(file) && child.exitCode === null && Date.now() < deadline) await wait(25);
    assert.equal(existsSync(file), true, `${role} did not reach the test barrier`);
  };
  const first = launch('recovering', recoveringArgs);
  try {
    await reached('recovering', first.child);
    const lock = join(recoveryTools, 'installer.lock');
    const owner = readFileSync(lock, 'utf8');
    assert.equal(JSON.parse(owner).pid, first.child.pid);
    assert.equal(JSON.parse(owner).childPid, Number(readFileSync(join(gate, 'recovering'), 'utf8')));
    const oldIntent = readFileSync(recoveryJournal, 'utf8');
    const oldManifest = readFileSync(pending, 'utf8');
    assert.equal(existsSync(installedCli), true);
    const second = launch('contender', recoveringArgs);
    const direct = launch('direct', [installedCli, ...applyArgs]);
    try {
      await Promise.all([reached('contender', second.child), reached('direct', direct.child)]);
      assert.equal(first.child.exitCode, null);
      assert.equal(second.child.exitCode, null);
      assert.equal(direct.child.exitCode, null);
      assert.equal(readFileSync(lock, 'utf8'), owner);
      assert.equal(readFileSync(recoveryJournal, 'utf8'), oldIntent);
      assert.equal(readFileSync(pending, 'utf8'), oldManifest);
      assert.equal(existsSync(receipt), false);
      writeFileSync(join(gate, 'release'), '');
      const outcomes = await Promise.all([first.exited, second.exited, direct.exited]);
      for (const outcome of outcomes) {
        assert.equal(outcome.code, 0, outcome.err + outcome.out);
        assert.equal(JSON.parse(outcome.out).ok, true);
      }
      const recovered = JSON.parse(readFileSync(recoveryJournal, 'utf8'));
      const recoveredPlan = join(recoveryTools, 'setup-plan.json');
      assert.equal(recovered.phase, 'complete');
      assert.equal(recovered.handoff.direction, 'restore');
      assert.equal(recovered.release, checksum(manifest));
      assert.deepEqual(JSON.parse(recovered.plan), JSON.parse(readFileSync(recoveredPlan, 'utf8')));
      assert.equal(readFileSync(receipt, 'utf8'), previousReceipt);
      assert.equal(readFileSync(pending, 'utf8'), previousManifest);
      assert.equal(existsSync(lock), false);

      const recoveredFiles = [recoveredDistribution, join(recoveredDistribution, 'distribution.json'),
        installedCli, recoveredPlan, join(recovering, '.unified-plugin-framework.json'), recoveryJournal, pending, receipt];
      const generation = await snapshot(recoveredFiles);
      const source = spawnSync(process.execPath, [join(cli, 'dist', 'index.js'), ...applyArgs], {
        cwd: recovering, env, encoding: 'utf8', timeout: 10_000,
      });
      assert.equal(source.error, undefined);
      assert.equal(source.status, 1, source.stderr + source.stdout);
      assert.equal(JSON.parse(source.stdout).error.code, 'upgrade-plan-conflict');
      assert.deepEqual(await snapshot(recoveredFiles), generation);
      assert.equal(existsSync(lock), false);
    } finally {
      second.child.kill();
      direct.child.kill();
    }
  } finally {
    writeFileSync(join(gate, 'release'), '');
    first.child.kill();
  }

});
