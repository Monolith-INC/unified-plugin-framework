import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { digest } from "../dist/tooling-handoff-state.js";
import { parseBootstrap, planFile } from '../dist/tooling-input.js';
import { recordHandoffs, manageHandoffs, handoffReady } from '../dist/tooling-handoffs.js';

const fixture = async (parent = tmpdir()) => {
  const temp = await mkdtemp(join(parent, 'upf-handoffs-'));
  const project = join(temp, 'project');
  const state = join(temp, 'state');
  await mkdir(project);
  const plan = parseBootstrap({ host: 'codex', python: 'python3', workflows: ['discovery'],
    pluginRoots: [], knowledge: { knowledgeRoot: 'knowledge', documentMode: 'shared', docsRoot: 'docs', vaultRoot: 'docs' } }).value;
  return { project, state, plan, pending: join(project, '.upf-tools/pending-tasks.json') };
};
const list = { kind: 'list' };
const task = 'knowledge-discovery';
const claim = { kind: 'claim', task };
const ready = async () => true;
const missing = async () => false;

test('a planted task list is ignored even if it contains a known task', async () => {
  const { project, state, pending, plan } = await fixture();
  await mkdir(join(project, '.upf-tools'));
  await writeFile(pending, JSON.stringify({ version: 1, tasks: [task], plan }));
  const check = await manageHandoffs(project, state, claim, () => assert.fail('must not inspect an unverified plan'));
  assert.equal(check.value.status, 'ignored');
  assert.match(check.value.message, /receipt/i);
});

test('a verified task is claimed once, completed only when ready, and then skipped', { skip: process.platform === 'win32' }, async () => {
  const { project, state, plan } = await fixture();
  const issued = await recordHandoffs(project, state, plan, [task]);
  assert.equal(issued.ok, true, JSON.stringify(issued));
  assert.deepEqual((await manageHandoffs(project, state, list, missing)).value.tasks, [task]);
  const [left, right] = await Promise.all([
    manageHandoffs(project, state, claim, missing),
    manageHandoffs(project, state, claim, missing),
  ]);
  const claimed = [left, right].filter(reply => reply.value?.status === 'claimed');
  assert.equal(claimed.length, 1);
  const finish = { kind: 'finish', task, token: claimed[0].value.token };
  assert.equal((await manageHandoffs(project, state, finish, missing)).value.status, 'not-ready');
  assert.equal((await manageHandoffs(project, state, { ...finish, token: 'other' }, ready)).value.status, 'not-claimed');
  assert.equal((await manageHandoffs(project, state, finish, ready)).value.status, 'done');
  assert.deepEqual((await manageHandoffs(project, state, list, missing)).value.tasks, []);
  assert.equal((await manageHandoffs(project, state, claim, () => assert.fail('a finished task must not run again'))).value.status, 'ready');
});

test('content changes or a receipt copied to another project cannot activate tasks', { skip: process.platform === 'win32' }, async () => {
  const { project, state, plan, pending } = await fixture();
  assert.equal((await recordHandoffs(project, state, plan, [task])).ok, true);
  const bytes = await readFile(pending, 'utf8');
  await writeFile(pending, bytes + '\n');
  assert.equal((await manageHandoffs(project, state, list, missing)).value.status, 'ignored');
  const other = await fixture();
  await mkdir(join(other.project, '.upf-tools'));
  await writeFile(other.pending, bytes);
  assert.equal((await manageHandoffs(other.project, state, claim, missing)).value.status, 'ignored');
});

test('claiming an already-ready handoff records completion without a token', { skip: process.platform === 'win32' }, async () => {
  const { project, state, plan } = await fixture();
  assert.equal((await recordHandoffs(project, state, plan, [task, 'review-setup'])).ok, true);
  assert.deepEqual((await manageHandoffs(project, state, list, missing)).value.tasks, [task, 'review-setup']);
  assert.deepEqual((await manageHandoffs(project, state, claim, ready)).value, { status: 'ready' });
  assert.deepEqual((await manageHandoffs(project, state, list, missing)).value.tasks, ['review-setup']);
  assert.equal((await manageHandoffs(project, state, claim, () => assert.fail('a finished task must not run again'))).value.status, 'ready');
});

test('an expired claim requires independent readiness and cannot be replaced', { skip: process.platform === 'win32' }, async () => {
  const { project, state, plan } = await fixture();
  assert.equal((await recordHandoffs(project, state, plan, [task])).ok, true);
  const first = await manageHandoffs(project, state, claim, missing, 0);
  const second = await manageHandoffs(project, state, claim, missing, 24 * 60 * 60 * 1000);
  assert.equal(first.value.status, 'claimed');
  assert.equal(second.error.code, 'handoff-task-uncertain');
  assert.equal((await manageHandoffs(project, state, claim, ready, 24 * 60 * 60 * 1000)).value.status, 'ready');
  assert.deepEqual((await manageHandoffs(project, state, list, missing)).value.tasks, []);
});

test('linked and oversized task files are ignored', { skip: process.platform === 'win32' }, async () => {
  const { project, state, pending } = await fixture();
  const target = join(project, 'outside.json');
  await mkdir(join(project, '.upf-tools'));
  await writeFile(target, '{}');
  await symlink(target, pending);
  assert.equal((await manageHandoffs(project, state, list, missing)).value.status, 'ignored');
  const other = await fixture();
  await mkdir(join(other.project, '.upf-tools'));
  await writeFile(other.pending, Buffer.alloc(300 * 1024));
  assert.equal((await manageHandoffs(other.project, other.state, list, missing)).value.status, 'ignored');
});

test('continuity-setup is a valid handoff task kind that can be recorded and completed', { skip: process.platform === 'win32' }, async () => {
  const { project, state, plan } = await fixture();
  const issued = await recordHandoffs(project, state, plan, ['continuity-setup']);
  assert.equal(issued.ok, true, JSON.stringify(issued));
  assert.deepEqual((await manageHandoffs(project, state, list, missing)).value.tasks, ['continuity-setup']);
  const claimed = await manageHandoffs(project, state, { kind: 'claim', task: 'continuity-setup' }, missing);
  assert.equal(claimed.value.status, 'claimed');
  const finished = await manageHandoffs(project, state, { kind: 'finish', task: 'continuity-setup', token: claimed.value.token }, ready);
  assert.equal(finished.value.status, 'done');
});


test('optional offer waits for knowledge and finishes once without requiring readiness', async () => {
  const { project, state, plan } = await fixture(process.platform === 'win32' ? homedir() : tmpdir());
  const task = 'reconciliation-offer';
  const issued = await recordHandoffs(project, state, plan, [task]);
  assert.equal(issued.ok, true, JSON.stringify(issued));
  const calls = [];
  const probe = async (kind) => { calls.push(kind); return kind === 'knowledge-discovery' ? false : assert.fail('scanned before knowledge'); };
  assert.equal((await manageHandoffs(project, state, { kind: 'claim', task }, probe)).value.status, 'not-ready');
  assert.deepEqual(calls, ['knowledge-discovery']);
  const eligible = async (kind) => kind === 'knowledge-discovery';
  const first = await manageHandoffs(project, state, { kind: 'claim', task }, eligible, 0);
  assert.equal(first.value.status, 'claimed');
  assert.equal((await manageHandoffs(project, state, { kind: 'claim', task }, eligible, 1)).value.status, 'busy');
  const retry = await manageHandoffs(project, state, { kind: 'claim', task }, eligible, 2_000_000);
  assert.equal(retry.error.code, 'handoff-task-uncertain');
  assert.deepEqual((await manageHandoffs(project, state, { kind: 'finish', task, token: first.value.token }, missing, 2_000_001)).value,
    { status: 'done', reason: 'handled' });
  assert.deepEqual((await manageHandoffs(project, state, list, missing)).value.tasks, []);
  await recordHandoffs(project, state, { ...plan, python: 'python3' }, [task]);
  assert.deepEqual((await manageHandoffs(project, state, { kind: 'claim', task }, missing)).value, { status: 'ready', reason: 'handled' });
});

test('an empty reconciliation history is recorded distinctly from a handled offer', async () => {
  const { project, state, plan } = await fixture();
  await recordHandoffs(project, state, plan, ['reconciliation-offer']);
  const probe = async () => true;
  const action = { kind: 'claim', task: 'reconciliation-offer' };
  assert.deepEqual((await manageHandoffs(project, state, action, probe)).value, { status: 'ready', reason: 'no-evidence' });
  assert.deepEqual((await manageHandoffs(project, state, action, probe)).value, { status: 'ready', reason: 'no-evidence' });
});

test('availability reads configured sources without creating a journal', async () => {
  const { project, plan } = await fixture();
  await writeFile(join(project, '.unified-plugin-framework.json'), JSON.stringify({ schemaVersion: 1, language: 'en', artifactsPath: 'docs', tracker: { adapter: 'local', values: {} }, continuity: { journalRoot: 'sessions', sourceRoots: ['notes'] } }));
  await mkdir(join(project, 'notes'));
  const check = handoffReady(project, {});
  assert.equal(await check('reconciliation-offer', plan), true);
  await writeFile(join(project, 'notes', 'old.md'), '# Decisions\n- Keep the earlier choice\n');
  assert.equal(await check('reconciliation-offer', plan), false);
  await assert.rejects(readFile(join(project, 'sessions')));
});

test('unavailable reconciliation sources are not recorded as empty evidence', async () => {
  const { project, plan } = await fixture();
  const check = handoffReady(project, {});
  assert.equal(await check('reconciliation-offer', plan), false);
});

test('startup advertises only verified pending required work and never claims it', {skip:process.platform==='win32'}, async()=>{
  const {spawnSync}=await import('node:child_process');
  const {fileURLToPath}=await import('node:url');
  const {project,state,plan,pending}=await fixture();
  const home=join(state,'xdg');
  const receipts=join(home,'unified-plugin-framework','handoffs');
  assert.equal((await recordHandoffs(project,receipts,plan,[task,'reconciliation-offer'])).ok,true);
  const initial=await readFile(pending,'utf8');
  const hook=fileURLToPath(new URL('../scripts/codex-orientation.py',import.meta.url));
  const launch=(hook_event_name="SessionStart")=>JSON.parse(spawnSync('python3',[hook,project],{encoding:'utf8',
    env:{...process.env,XDG_STATE_HOME:home},
    input:JSON.stringify({cwd:project,source:'startup',hook_event_name})}).stdout)
    .hookSpecificOutput?.additionalContext ?? '';
  assert.match(launch(),/Verified setup still pending: populate the project knowledge store/);
  const firstRequest=launch("UserPromptSubmit");
  assert.match(firstRequest,/Verified setup still pending/);
  assert.match(firstRequest,/invoke the installed project-bootstrap skill before answering/);
  assert.match(firstRequest,/includes read-only questions about the project/);
  assert.match(firstRequest,/only the verified, already-authorized steps/);
  assert.equal(await readFile(pending,'utf8'),initial);
  const claimed=await manageHandoffs(project,receipts,claim,missing);
  assert.equal(claimed.value.status,'claimed');
  assert.equal((await manageHandoffs(project,receipts,{kind:'finish',task,token:claimed.value.token},ready)).value.status,'done');
  assert.doesNotMatch(launch(),/Verified setup still pending/);
  assert.equal(launch("UserPromptSubmit"),"");
  await writeFile(pending,initial+'\n');
  assert.doesNotMatch(launch(),/populate the project knowledge store/);
});

test('a ready installer run retires previous pending guidance without touching an unverified record', async () => {
  const {project,state,plan,pending}=await fixture(process.platform === 'win32' ? homedir() : tmpdir());
  assert.equal((await recordHandoffs(project,state,plan,[task])).ok,true);
  assert.deepEqual((await manageHandoffs(project,state,list,missing)).value.requiredSetup,
    ['populate the project knowledge store']);
  assert.equal((await recordHandoffs(project,state,plan,[])).ok,true);
  assert.deepEqual((await manageHandoffs(project,state,list,missing)).value.requiredSetup,[]);
  const unverified='{"not":"installer-owned"}';
  await writeFile(pending,unverified);
  assert.equal((await recordHandoffs(project,state,plan,[])).ok,false);
  assert.equal(await readFile(pending,'utf8'),unverified);
});

test('only an applied full ready setup can retire an old handoff without replacing it with new tasks', async () => {
  const {shouldPublishHandoffs}=await import('../dist/tooling-command.js');
  assert.equal(shouldPublishHandoffs(false,true,true,'action-required'),false);
  assert.equal(shouldPublishHandoffs(false,false,true,'ready'),false);
  assert.equal(shouldPublishHandoffs(true,false,false,'ready'),false);
  assert.equal(shouldPublishHandoffs(true,false,true,'action-required'),false);
  assert.equal(shouldPublishHandoffs(true,false,true,'ready'),true);
  assert.equal(shouldPublishHandoffs(true,true,false,'action-required'),true);
});

test('reconciliation cannot be claimed before a pending review handoff is finished', async () => {
  const { project, state, plan } = await fixture();
  await recordHandoffs(project, state, plan, ['review-setup', 'reconciliation-offer']);
  const probe = async (kind) => kind === 'knowledge-discovery';
  const offer = { kind: 'claim', task: 'reconciliation-offer' };
  assert.equal((await manageHandoffs(project, state, offer, probe)).value.status, 'not-ready');
  const review = await manageHandoffs(project, state, { kind: 'claim', task: 'review-setup' }, missing);
  assert.equal(review.value.status, 'claimed');
  assert.equal((await manageHandoffs(project, state, offer, probe)).value.status, 'not-ready');
  assert.equal((await manageHandoffs(project, state, { kind: 'finish', task: 'review-setup', token: review.value.token }, ready)).value.status, 'done');
  assert.equal((await manageHandoffs(project, state, offer, probe)).value.status, 'claimed');
});

test('legacy active and done markers block replay until independent readiness', {skip: process.platform === 'win32'}, async () => {
  const {project, state, plan} = await fixture();
  const claims = join(project, '.upf-tools', 'handoff-claims');
  const path = join(claims, `${digest(JSON.stringify(planFile(plan)))}-${task}.json`);
  assert.equal((await recordHandoffs(project, state, plan, [task])).ok, true);
  await mkdir(claims);
  const active = JSON.stringify({status: 'active', token: 'old-token', expires: 200});
  const done = JSON.stringify({status: 'done'});
  await writeFile(path, active);
  const probes = [];
  const notReady = async kind => { probes.push(kind); return false; };
  assert.equal((await manageHandoffs(project, state, claim, notReady, 100)).value.status, 'busy');
  assert.deepEqual(probes, []);
  assert.equal((await manageHandoffs(project, state, claim, notReady, 201)).error.code, 'handoff-task-uncertain');
  assert.deepEqual(probes, [task]);
  assert.equal(await readFile(path, 'utf8'), active);
  await writeFile(path, done);
  assert.deepEqual((await manageHandoffs(project, state, list, notReady)).value.tasks, [task]);
  assert.equal((await manageHandoffs(project, state, claim, notReady)).error.code, 'handoff-task-uncertain');
  assert.deepEqual(probes, [task, task]);
  assert.equal((await manageHandoffs(project, state, claim, ready)).value.status, 'ready');
  assert.deepEqual((await manageHandoffs(project, state, list, notReady)).value.tasks, []);
  assert.equal(await readFile(path, 'utf8'), done);
});
