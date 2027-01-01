import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { chmod, mkdtemp, mkdir, readFile, readdir, realpath, stat, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const child = fileURLToPath(new URL('./handoff-recovery-child.mjs', import.meta.url));
const fixture = async () => {
  // Production binds project, receipt and journal to canonical paths. MacOS
  // tmpdir may be spelled /var/... while native writes use /private/var/....
  const root = await realpath(await mkdtemp(join(tmpdir(), 'upf-pair-')));
  const project = join(root, 'project');
  const state = join(root, 'state');
  const upgrades = join(root, 'upgrades');
  await mkdir(project);
  const run = (...args) => spawnSync(process.execPath, [child, project, state, upgrades, ...args], {encoding: 'utf8'});
  const result = (...args) => {
    const observed = run(...args);
    assert.equal(observed.status, 0, observed.stderr || observed.error?.message);
    return JSON.parse(observed.stdout);
  };
  assert.equal(result('baseline').ok, true);
  const pending = join(project, '.upf-tools', 'pending-tasks.json');
  const receipt = join(state, (await readdir(state))[0]);
  const pair = () => Promise.all([readFile(pending, 'utf8'), readFile(receipt, 'utf8')]);
  const journal = async () => join(upgrades, (await readdir(upgrades)).find(path => path.endsWith('.json')));
  return {root, project, state, upgrades, run, result, pending, receipt, pair, journal};
};
const windows = {skip: process.platform === 'win32'};
const snapshot = paths => Promise.all(paths.map(async p => {
  const {ino, mtimeNs} = await stat(p, {bigint: true});
  return [ino, mtimeNs, await readFile(p, 'utf8')];
}));

for (const boundary of ['manifest', 'receipt', 'complete']) {
  for (const side of ['before', 'after']) {
    test(`fresh restart converges after ${side} ${boundary}`, windows, async () => {
      const {run, result, pair, journal, pending, receipt} = await fixture();
      const prior = await pair();
      assert.equal(run('install', boundary, side).status, 42);
      const interrupted = await pair();
      const manifestPublished = boundary !== 'manifest' || side === 'after';
      const receiptPublished = boundary === 'complete' || boundary === 'receipt' && side === 'after';
      assert.equal(interrupted[0] !== prior[0], manifestPublished);
      assert.equal(interrupted[1] !== prior[1], receiptPublished);
      const saved = JSON.parse(await readFile(await journal(), 'utf8'));
      assert.equal(saved.phase, boundary === 'complete' && side === 'after' ? 'complete' : 'intent');
      assert.deepEqual(saved.handoff.previous, {manifest: prior[0], receipt: prior[1]});
      if (!receiptPublished) {
        const claim = result('claim');
        assert.deepEqual(claim.calls, []);
        assert.equal(claim.checked.value.status, manifestPublished ? 'ignored' : 'not-claimed');
      }
      assert.equal(result('install').ok, true);
      assert.deepEqual(JSON.parse((await pair())[0]).tasks, ['review-setup']);
      const latest = await snapshot([pending, receipt, await journal()]);
      assert.equal(result('install').ok, true);
      assert.deepEqual(await snapshot([pending, receipt, await journal()]), latest);
      assert.deepEqual(result('claim').calls, ['review-setup']);
      assert.deepEqual(result('claim').calls, []);
    });
  }
}

test('R2 rejects malformed, absent, copied, wrong-project and inaccessible receipts before readiness', windows, async () => {
  const sample = await fixture();
  assert.equal(sample.result('install').ok, true);
  const valid = await readFile(sample.receipt, 'utf8');
  const other = await fixture();
  assert.equal(other.result('install').ok, true);
  assert.equal(await readFile(sample.pending, 'utf8'), await readFile(other.pending, 'utf8'));
  const copied = await readFile(other.receipt, 'utf8');
  const wrongProject = {...JSON.parse(valid), project: other.project};
  const check = code => {
    const {checked, calls} = sample.result('claim');
    assert.deepEqual(calls, []);
    assert.equal(checked.value.code, code);
    assert.match(checked.value.recovery, /preserve|restore|rerun/i);
  };
  await writeFile(sample.receipt, '{');
  check('handoff-evidence-conflict');
  await writeFile(sample.receipt, JSON.stringify(wrongProject));
  check('handoff-evidence-conflict');
  await writeFile(sample.receipt, copied);
  check('handoff-evidence-conflict');
  await unlink(sample.receipt);
  check('handoff-evidence-missing');
  await writeFile(sample.receipt, valid, {mode: 0o600});
  await chmod(sample.state, 0o755);
  check('handoff-state-access');
  await chmod(sample.state, 0o700);
  assert.deepEqual(sample.result('claim').calls, ['review-setup']);
});

for (const boundary of ['restore-direction', 'manifest', 'receipt']) {
  for (const side of ['before', 'after']) {
    test(`I10 restores verified prior pair after interruption ${side} rollback ${boundary}`, windows, async () => {
      const {run, result, pair, journal, pending, receipt} = await fixture();
      const prior = await pair();
      assert.equal(run('install', 'receipt', 'after').status, 42);
      await unlink(pending);
      assert.equal(run('recover', boundary, side).status, 42);
      const interrupted = JSON.parse(await readFile(await journal(), 'utf8'));
      assert.equal(interrupted.handoff.direction, boundary === 'restore-direction' && side === 'before' ? 'publish' : 'restore');
      assert.deepEqual(interrupted.handoff.previous, { manifest: prior[0], receipt: prior[1] });
      assert.deepEqual(result('claim').calls, []);
      assert.equal(result('recover').ok, true);
      assert.deepEqual(await pair(), prior);
      const restored = await snapshot([pending, receipt, await journal()]);
      assert.equal(result('recover').ok, true);
      assert.deepEqual(await snapshot([pending, receipt, await journal()]), restored);
    });
  }
}

test('I10 preserves a later edit during interrupted restoration', windows, async () => {
  const {run, result, pair, pending} = await fixture();
  assert.equal(run('install', 'receipt', 'after').status, 42);
  await unlink(pending);
  assert.equal(run('recover', 'manifest', 'after').status, 42);
  const edit = '{"user":"edit"}';
  await writeFile(pending, edit);
  const disputed = await pair();
  const blocked = result('recover');
  assert.equal(blocked.error.code, 'handoff-evidence-conflict');
  assert.ok(blocked.error.message.includes(pending));
  assert.match(blocked.error.message, /last verified/);
  assert.match(blocked.error.recovery, /Preserve the manifest, private receipt and upgrade journal/);
  assert.deepEqual(result('recover'), blocked);
  assert.deepEqual(await pair(), disputed);
  assert.deepEqual(result('claim').calls, []);
});

test('R3 reports an edit between manifest observation and the writer during restoration', windows, async () => {
  const {run, result, pair, pending, journal, receipt} = await fixture();
  assert.equal(run('install', 'receipt', 'after').status, 42);
  const [manifest, publishedReceipt] = await pair();
  await unlink(receipt);
  const blocked = result('recover', 'manifest', 'edit');
  assert.equal(blocked.error.code, 'modified-file');
  assert.ok(blocked.error.message.includes(pending));
  assert.match(blocked.error.message, /Last verified state:.*observed manifest/);
  assert.match(blocked.error.recovery, /Preserve the edited manifest.*journal.*rerun the accepted installer/i);
  assert.equal(await readFile(pending, 'utf8'), '{"user":"edit"}');
  await assert.rejects(stat(receipt), {code: 'ENOENT'});
  assert.deepEqual(result('claim').calls, []);
  const recorded = await journal();
  const stable = await snapshot([pending, recorded]);
  assert.equal(result('recover').error.code, 'handoff-evidence-conflict');
  assert.deepEqual(await snapshot([pending, recorded]), stable);
  await writeFile(pending, manifest);
  assert.equal(result('recover').ok, true);
  assert.notEqual((await pair())[1], publishedReceipt);
  const restored = await snapshot([pending, receipt, recorded]);
  assert.equal(result('recover').ok, true);
  assert.deepEqual(await snapshot([pending, receipt, recorded]), restored);
});

test('I9 refuses completion when either published file changes before read-back', windows, async () => {
  for (const member of ['pending', 'receipt']) {
    const sample = await fixture();
    assert.equal(sample.run('install', 'complete', 'before').status, 42);
    const path = sample[member];
    const original = await readFile(path, 'utf8');
    await writeFile(path, '{}');
    assert.equal(sample.result('complete').error.code, 'handoff-evidence-conflict');
    assert.equal(JSON.parse(await readFile(await sample.journal(), 'utf8')).phase, 'intent');
    assert.deepEqual(sample.result('claim').calls, []);
    await writeFile(path, original);
    assert.equal(sample.result('complete').ok, true);
  }
});

test('R4 preserves live records when the staged predecessor is corrupt', windows, async () => {
  const {run, result, pair, journal} = await fixture();
  assert.equal(run('install', 'receipt', 'before').status, 42);
  const path = await journal();
  const data = JSON.parse(await readFile(path, 'utf8'));
  await writeFile(path, JSON.stringify({ ...data, handoff: { ...data.handoff, previous: { ...data.handoff.previous, receipt: '{}' } } }));
  const disputed = await pair();
  assert.equal(result('recover').error.code, 'handoff-evidence-conflict');
  assert.deepEqual(await pair(), disputed);
  assert.deepEqual(result('claim').calls, []);
});

const digest = text => createHash('sha256').update(text).digest('hex');

for (const match of ['matching', 'unmatched']) {
  test(`R1 safely replaces the ${match} raw legacy digest after fresh restart`, windows, async () => {
    const {pending, receipt, state, run, result, pair, journal} = await fixture();
    const [prior] = await pair();
    const old = JSON.stringify({...JSON.parse(prior), tasks: []});
    const raw = digest(match === 'matching' ? old : prior);
    await writeFile(pending, old);
    await writeFile(receipt, raw);
    assert.deepEqual(result('claim').calls, []);
    assert.equal(run('legacy-install', 'receipt', 'before').status, 42);
    const archive = join(state, (await readdir(state)).find(path => path.includes('.legacy-')));
    assert.deepEqual(JSON.parse(await readFile(archive, 'utf8')), {manifest: old, receipt: raw});
    assert.deepEqual(result('claim').calls, []);
    assert.equal(result('legacy-install').ok, true);
    assert.deepEqual(JSON.parse((await pair())[0]).tasks, ['review-setup']);
    const stable = await snapshot([pending, receipt, archive, await journal()]);
    assert.equal(result('legacy-install').ok, true);
    assert.deepEqual(await snapshot([pending, receipt, archive, await journal()]), stable);
  });
}

test('R3 rejects a manifest edit during legacy recovery and retains the pre-edit evidence', windows, async () => {
  const {pending, receipt, state, run, result, pair, journal} = await fixture();
  const [prior] = await pair();
  const old = JSON.stringify({...JSON.parse(prior), tasks: []});
  const raw = digest(prior);
  await writeFile(pending, old);
  await writeFile(receipt, raw);
  assert.equal(run('legacy-install', 'manifest', 'before').status, 42);
  const archive = join(state, (await readdir(state)).find(path => path.includes('.legacy-')));
  await writeFile(pending, '{"user":"edit"}');
  const disputed = await snapshot([pending, receipt, archive, await journal()]);
  assert.deepEqual(JSON.parse(await readFile(archive, 'utf8')), {manifest: old, receipt: raw});
  for (const attempt of [1, 2]) {
    assert.equal(result('legacy-install').error.code, 'handoff-evidence-conflict', `attempt ${attempt}`);
    assert.deepEqual(result('claim').calls, []);
    assert.deepEqual(await snapshot([pending, receipt, archive, await journal()]), disputed);
  }
});

test('R3 rejects a changed plan without replay or rewriting independent work', windows, async () => {
  const sample = await fixture();
  const independentlyCompleted = join(sample.project, 'independent-result');
  await writeFile(independentlyCompleted, 'verified result');
  assert.equal(sample.run('install', 'receipt', 'before').status, 42);
  const paths = [sample.pending, sample.receipt, await sample.journal(), independentlyCompleted];
  const interrupted = await snapshot(paths);
  for (const attempt of [1, 2]) {
    const stale = sample.result('changed-plan');
    assert.equal(stale.error.code, 'upgrade-plan-conflict', `attempt ${attempt}`);
    assert.match(stale.error.message, /different accepted plan/);
    assert.match(stale.error.recovery, /Resume the prior accepted plan and release/);
    assert.deepEqual(await snapshot(paths), interrupted);
    assert.deepEqual(sample.result('claim').calls, []);
  }
  assert.equal(sample.result('install').ok, true);
  assert.deepEqual(await snapshot([independentlyCompleted]), interrupted.slice(-1));
  assert.deepEqual(sample.result('claim').calls, ['review-setup']);
  assert.deepEqual(sample.result('claim').calls, []);
});
