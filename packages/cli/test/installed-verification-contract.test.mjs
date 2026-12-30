// Opt-in live handoff on the real local fixture after native verification.
// Read the existing receipt; record only the verified next storyboard boundary.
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
const run = (command, args) => execFileSync(command, args, { cwd: root, encoding: 'utf8' }).trim();
const stateCommand = operation => JSON.parse(run(process.execPath, [
  '.upf-tools/bin/agent-plugin', 'question', operation, JSON.stringify({ref}),
]));

test('installed verified local commit advances to native Story preflight without a PR', {
  skip: root === undefined ? 'Explicit installed Story qualification only' : false,
}, async () => {
  assert.ok(distribution && ref);
  const initial = stateCommand('fetch-state');
  assert.equal(initial.kind, 'success', JSON.stringify(initial));
  const head = run('git', ['rev-parse', 'HEAD']);
  const story = initial.state.nativeRef;
  const native = await import(pathToFileURL(join(root, '.upf-tools/distributions', distribution,
    'packages/cli/dist/native-workflow-client.js')).href);
  const call = async (name, args) => {
    const response = await native.callNativeWorkflow(root, name, args);
    assert.equal(response.ok, true, JSON.stringify(response));
    return response.value;
  };
  const [progress, children, artifacts] = await Promise.all([
    call('tracker_resume_story', {ref: story, head}),
    call('tracker_list_children', {ref: story}),
    call('tracker_list_artifacts', {ref: story}),
  ]);
  assert.equal(progress.step, 'implementation-verified');
  assert.equal(progress.next, 'review-story-preflight');
  const explicitReview = child => {
    const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(child.description)?.[1] ?? '';
    const roles = header.split(/\r?\n/u).filter(line => /^\s*task_role\s*:/u.test(line));
    return roles.length === 1 && /^\s*task_role\s*:\s*review\s*$/u.test(roles[0]);
  };
  const work = children.filter(child => !explicitReview(child));
  assert.ok(work.length > 0 && work.every(child => ['done','canceled'].includes(child.state)));
  const evidence = artifacts.find(a => a.kind === 'implementation-verification' && a.revision === progress.evidence);
  assert.ok(evidence);
  const content = evidence.provider_data?.provider_data?.content;
  assert.equal('sha256:' + createHash('sha256').update(content).digest('hex'), evidence.revision);
  const verification = JSON.parse(content);
  assert.equal(verification.id, story);
  assert.equal(verification.revision, head);
  assert.equal(verification.result, 'passed');
  const result = initial.nextAvailable ? stateCommand('next-state') : initial;
  assert.equal(result.kind, 'success', JSON.stringify(result));
  assert.equal(result.state.stage, 'verification');
  assert.equal(result.state.owner, 'monolithic-code-review-toolkit');
  assert.equal(result.state.next, progress.next);
  assert.equal(result.entryPoint, '.upf-tools/plugins/monolithic-code-review-toolkit/source/skills/review-story-preflight/SKILL.md');
  assert.match(readFileSync(join(root, result.entryPoint), 'utf8'), /^name: review-story-preflight$/m);
  assert.equal(stateCommand('fetch-state').state.stage, 'verification');
});
