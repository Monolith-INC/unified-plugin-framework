// Opt-in qualification of a real installed, already-started Story. Never
// create work items or fabricate receipts to make this gate pass.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = process.env.UPF_LIVE_EXECUTION_FIXTURE;
const distribution = process.env.UPF_LIVE_EXECUTION_DISTRIBUTION;
const ref = process.env.UPF_LIVE_EXECUTION_REF;
const planPath = process.env.UPF_LIVE_EXECUTION_PLAN;
const digest = content => 'sha256:' + createHash('sha256').update(content).digest('hex');
const contentOf = artifact => artifact.provider_data?.provider_data?.content;
const run = (command, args) => execFileSync(command, args, { cwd: root, encoding: 'utf8' }).trim();

test('installed Start continuation dispatches CWP and consumes its exact accepted plan and Tasks', {
  skip: root === undefined ? 'Explicit installed Story qualification only' : false,
}, async () => {
  assert.ok(distribution && ref && planPath, 'Supply installed distribution, existing ref and original plan path');
  const result = JSON.parse(run(process.execPath, [
    '.upf-tools/bin/agent-plugin', 'question', 'fetch-state', JSON.stringify({ref}),
  ]));
  assert.equal(result.kind, 'success', JSON.stringify(result));
  assert.equal(result.state.owner, 'codex-workflows-plugin');
  assert.equal(result.state.stage, 'implementation');
  assert.equal(result.state.next, 'implement-work');
  assert.match(result.entryPoint, /^\.upf-tools\/native-codex-workflows\/[^/]+\/skills\/codex_workflows\/SKILL\.md$/);
  const skill = readFileSync(join(root, result.entryPoint), 'utf8');
  assert.match(skill, /^name: codex_workflows$/m);
  assert.match(skill, /tracker_resume_story/);
  const native = await import(pathToFileURL(join(root, '.upf-tools/distributions', distribution,
    'packages/cli/dist/native-workflow-client.js')).href);
  const story = result.state.nativeRef;
  const call = async (name, args) => {
    const response = await native.callNativeWorkflow(root, name, args);
    assert.equal(response.ok, true, JSON.stringify(response));
    return response.value;
  };
  const [item, children, artifacts] = await Promise.all([
    call('tracker_get_work_item', {ref: story}),
    call('tracker_list_children', {ref: story}),
    call('tracker_list_artifacts', {ref: story}),
  ]);
  assert.equal(item.state, 'in_progress');
  const starts = artifacts.filter(a => a.kind === 'workflow-start-checkpoint');
  assert.equal(starts.length, 1);
  const started = JSON.parse(contentOf(starts[0]));
  const branch = run('git', ['branch', '--show-current']);
  const recovered = await call('tracker_recover_story_start', {
    ref: story, branch, readyRevision: started.readyRevision,
  });
  assert.equal(recovered.kind, 'story-start-recovered');
  assert.equal(recovered.id, story);
  assert.equal(recovered.branch, branch);
  const accepted = started.plan.proposal.artifacts.find(a => a.kind === 'implementation-plan');
  assert.ok(accepted);
  const plan = artifacts.find(a => a.kind === 'implementation-plan' && a.revision === accepted.revision);
  assert.ok(plan);
  assert.equal(contentOf(plan), accepted.content);
  assert.equal(digest(contentOf(plan)), accepted.revision);
  assert.equal(digest(readFileSync(join(root, planPath))), accepted.revision);
  assert.ok(started.plan.proposal.coverage.length > 0);
  assert.ok(started.plan.proposal.coverage.every(edge => children.some(child =>
    child.id === edge.task && child.parent_id === story)));
  assert.ok(children.some(child => child.state === 'backlog' || child.state === 'in_progress'));
  assert.equal(result.state.nativeRevision, run('git', ['rev-parse', 'HEAD']));
});
