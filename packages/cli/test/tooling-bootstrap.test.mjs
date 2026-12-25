import assert from "node:assert/strict";
import test from "node:test";
import { allReady, bootstrapHosts, HOST_STEPS, recoveryEvents } from "../dist/tooling-bootstrap.js";

const pass = (value) => ({ ok: true, value });
const fail = (code) => ({ ok: false, error: { code, message: "fixture failure", recovery: "fixture recovery" } });
const ready = pass({ status: "ready", evidence: "fixture" });
const missing = pass({ status: "missing", recovery: "fixture" });
const plan = (steps) => ({ hosts: ["codex", "claude"], steps });
const record = (seen, inspect, configure) => (host) => ({
  inspect: (step) => async () => {
    seen.push([host, "inspect", step]);
    return inspect?.(host, step) ?? ready;
  },
  configure: (step) => async () => {
    seen.push([host, "configure", step]);
    return configure?.(host, step) ?? pass("configured");
  },
});

test("shared steps run once, selected host steps run per host, and setup is deferred", async () => {
  const seen = [];
  const progress = [];
  const task = bootstrapHosts(record(seen), true, plan(["settings", "cli", "tracker", ...HOST_STEPS]),
    { run: (host, step, stepTask) => { progress.push([host, step]); return stepTask(); }, retry: () => undefined });
  assert.deepEqual(seen, []);
  const { value } = await task();
  assert.deepEqual(value.project.steps.map(({ step }) => step), ["settings", "cli", "tracker"]);
  assert.deepEqual(value.hosts.map(({ host, tooling }) => [host, tooling.steps.map(({ step }) => step)]),
    [["codex", HOST_STEPS], ["claude", HOST_STEPS]]);
  assert.equal(seen.filter(([, , step]) => step === "settings").length, 1);
  assert.deepEqual(progress, [[undefined, "settings"], [undefined, "cli"], [undefined, "tracker"],
    ...HOST_STEPS.map((step) => ["codex", step]), ...HOST_STEPS.map((step) => ["claude", step])]);
  assert.equal(seen.some(([, effect]) => effect === "configure"), false);
});

test("retry uses the table cap and a failed host leaves the second host running", async () => {
  const seen = [];
  const io = record(seen, (host) => host === "codex" ? missing : ready, () => fail("write-busy"));
  const { value } = await bootstrapHosts(io, true, plan(["skills"]))();
  assert.equal(seen.filter(([host, call]) => host === "codex" && call === "configure").length, 3);
  assert.deepEqual(value.events.map(({ action }) => action), ["retry", "retry", "none"]);
  assert.deepEqual(value.hosts.map(({ tooling }) => tooling.status), ["action-required", "ready"]);
});

test("a Preserve failure is never retried and later dependencies trigger verification", async () => {
  const seen = [];
  const io = record(seen, (host, step) => host === "codex" ? fail("modified-file")
    : step === "host-discovery" && !seen.some(([name, op]) => name === "claude" && op === "configure") ? missing : ready);
  const { value } = await bootstrapHosts(io, true, plan(["dependencies"]))();
  assert.deepEqual(seen, [
    ["codex", "inspect", "dependencies"],
    ["claude", "inspect", "dependencies"],
    ["claude", "inspect", "host-discovery"],
    ["claude", "configure", "host-discovery"],
    ["claude", "inspect", "host-discovery"],
  ]);
  assert.equal(value.hosts[1].tooling.status, "ready");
  assert.deepEqual(value.events.map(({ action }) => action), ["none"]);
});

test("restricted planning never runs host effects or recovery for omitted steps", async () => {
  const seen = [];
  const { value } = await bootstrapHosts(record(seen, () => missing), false, plan(["cli"]))();
  assert.deepEqual(seen, [["codex", "inspect", "cli"]]);
  assert.deepEqual(value.hosts.map(({ tooling }) => tooling.steps), [[], []]);
  assert.deepEqual(value.events, []);
});

test("setup retains separate network, authentication and optional capability outcomes", async () => {
  const seen = [];
  const io = record(seen, (_host, step) => step === 'cli' ? fail('network-unavailable')
    : step === 'tracker' ? fail('authentication-needed')
    : step === 'knowledge-server' ? fail('unsupported-operation') : ready);
  const { value } = await bootstrapHosts(io, false, { hosts: ['codex'], steps: ['cli', 'tracker', 'knowledge-server'] })();
  assert.deepEqual(value.project.steps.map(({ step, failure }) => [step, failure?.code]),
    [['cli', 'network-unavailable'], ['tracker', 'authentication-needed']]);
  assert.deepEqual(value.hosts[0].tooling.steps.map(({ step, failure }) => [step, failure?.code]),
    [['knowledge-server', 'unsupported-operation']]);
  assert.equal(seen.some(([, effect]) => effect === 'configure'), false);
});

test("all-ready combines readiness associatively and has a two-sided identity", () => {
  const statuses = ["ready", "action-required"];
  statuses.forEach((left) => {
    assert.equal(allReady.concat(left, allReady.empty), left);
    assert.equal(allReady.concat(allReady.empty, left), left);
    statuses.forEach((middle) => statuses.forEach((right) =>
      assert.equal(allReady.concat(allReady.concat(left, middle), right), allReady.concat(left, allReady.concat(middle, right)))));
  });
});

test("recovery events combine associatively while preserving their order", () => {
  const bronze = [{ host: "codex", step: "skills", code: "write-busy", action: "retry", attempt: 1 }];
  const silver = [{ ...bronze[0], attempt: 2 }];
  const gold = [{ ...bronze[0], host: "claude", attempt: 1 }];
  const { concat, empty } = recoveryEvents;
  assert.deepEqual(concat(empty, bronze), bronze);
  assert.deepEqual(concat(bronze, empty), bronze);
  assert.deepEqual(concat(concat(bronze, silver), gold), concat(bronze, concat(silver, gold)));
});

test("a timed-out step is retried once with a longer time limit, then stops", async () => {
  const limits = [];
  const io = (host, patience) => {
    limits.push(patience ?? 1);
    return record([], () => missing, () => fail("tool-timeout"))(host);
  };
  const { value } = await bootstrapHosts(io, true, { hosts: ["codex"], steps: ["cli"] })();
  assert.deepEqual(limits, [1, 2]);
  assert.deepEqual(value.events.map(({ action, attempt }) => [action, attempt]), [["retry-with-longer-limit", 1], ["none", 2]]);
  assert.match(value.project.steps[0].failure.recovery, /even with a longer time limit/);
});

test("a host configuration conflict is preserved without a retry", async () => {
  const seen = [];
  const { value } = await bootstrapHosts(record(seen, () => missing, () => fail("host-configuration-conflict")), true, { hosts: ["codex"], steps: ["skills"] })();
  assert.equal(seen.filter(([, call]) => call === "configure").length, 1);
  assert.deepEqual(value.events.map(({ action }) => action), ["none"]);
  assert.match(value.hosts[0].tooling.steps[0].failure.recovery, /was not written by the installer/);
});

test("local native review binds once after the Codex read server is ready", async () => {
  const seen=[];
  const selected={hosts:["claude","codex"],steps:["settings","knowledge-server","review","tracker"],
    workflows:["code-review","project-tracking","implementation"]};
  const io=record(seen,(host,step)=>step==="review" && !seen.some(([h,op,s])=>h==="codex"&&op==="inspect"&&s==="knowledge-server") ? missing : ready);
  const {value}=await bootstrapHosts(io,true,selected)();
  assert.deepEqual(seen,[
    ["claude","inspect","settings"],["claude","inspect","tracker"],["claude","inspect","knowledge-server"],
    ["codex","inspect","knowledge-server"],["codex","inspect","review"],
  ]);
  assert.deepEqual(value.project.steps.map(({step})=>step),["settings","tracker","review"]);
  assert.equal(value.project.status,"ready");
});

test("Claude-only review waits for the shared native runtime", async () => {
  const seen=[];
  const selected={hosts:["claude"],steps:["settings","knowledge-server","review","tracker"],
    workflows:["code-review","project-tracking","implementation"]};
  const io=record(seen,(_host,step)=>step==="review" && !seen.some(([h,op,s])=>h==="claude"&&op==="inspect"&&s==="knowledge-server") ? missing : ready);
  const {value}=await bootstrapHosts(io,true,selected)();
  assert.deepEqual(seen,[
    ["claude","inspect","settings"],["claude","inspect","tracker"],["claude","inspect","knowledge-server"],
    ["claude","inspect","review"],
  ]);
  assert.equal(value.project.status,"ready");
});

test('knowledge Git visibility distinguishes ignored, tracked and unavailable repositories', async () => {
  const { mkdtemp, mkdir, writeFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { execFileSync } = await import('node:child_process');
  const { knowledgeGitVisibility } = await import('../dist/tooling-node.js');
  const root = await mkdtemp(join(tmpdir(), 'upf-git-visibility-'));
  assert.match(await knowledgeGitVisibility(root, 'knowledge/catalog.tsv'), /unverified/);
  execFileSync('git', ['init', '-q', root]);
  await mkdir(join(root, 'knowledge'));
  await writeFile(join(root, 'knowledge', 'catalog.tsv'), 'id\tlabel\na\tA\n');
  await writeFile(join(root, '.gitignore'), 'knowledge/\n');
  assert.match(await knowledgeGitVisibility(root, 'knowledge/catalog.tsv'), /ignored by Git and is not tracked/);
  execFileSync('git', ['add', '-f', 'knowledge/catalog.tsv'], { cwd: root });
  assert.match(await knowledgeGitVisibility(root, 'knowledge/catalog.tsv'), /tracked by Git; publication to a remote is unverified/);
});

test('repeated bootstrap preserves retained hooks without recreating plugin registrations', { skip: process.platform === 'win32' }, async () => {
  const { mkdir, mkdtemp, readFile, writeFile } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { nodeToolingIO } = await import('../dist/tooling-node.js');
  const { parseBootstrap, forHost } = await import('../dist/tooling-input.js');
  const root = join(tmpdir(), 'upf-bug0002-lifecycle-focused');
  await mkdir(root, { recursive: true });
  const project = await mkdtemp(join(root, 'project-'));
  await mkdir(join(project, '.codex'));
  const group = command => ({ matcher: '', hooks: [{ type: 'command', command }] });
  const retained = [group('echo retained-one'), group('echo retained-two'), group('echo retained-three'), group('echo retained-four')];
  const hooksPath = join(project, '.codex/hooks.json');
  const configPath = join(project, '.codex/config.toml');
  await writeFile(hooksPath, JSON.stringify({ hooks: { Stop: retained }, userSetting: true }));
  const config = '[mcp_servers.user_service]\ncommand = "example"\n';
  await writeFile(configPath, config);
  const parsed = parseBootstrap({ host: 'codex', python: 'python3.12', workflows: ['knowledge', 'continuity', 'project-tracking', 'implementation'], pluginRoots: [], steps: ['knowledge-server'], knowledge: { knowledgeRoot: 'knowledge', documentMode: 'shared', docsRoot: 'docs', vaultRoot: 'docs' } });
  assert.equal(parsed.ok, true);
  const run = () => bootstrapHosts(host => nodeToolingIO(project, forHost(parsed.value, host), {}), true, parsed.value)();
  const first = await run();
  const second = await run();
  assert.equal(first.value.hosts[0].tooling.status, 'action-required');
  assert.equal(second.value.hosts[0].tooling.status, 'action-required');
  assert.equal(first.value.hosts[0].tooling.steps[0].failure.code, 'continuity-setup-needed');
  assert.equal(second.value.hosts[0].tooling.steps[0].failure.code, 'continuity-setup-needed');
  const hooks = JSON.parse(await readFile(hooksPath, 'utf8'));
  assert.deepEqual(hooks.hooks.Stop, retained);
  assert.equal(hooks.userSetting, true);
  assert.doesNotMatch(JSON.stringify(hooks), /codex-orientation\.py/);
  assert.doesNotMatch(JSON.stringify(hooks), /codex-continuity\.py|maks.*hook/);
  assert.equal(await readFile(configPath, 'utf8'), config);
  await assert.rejects(readFile(join(project, '.upf-tools/native-codex-workflows')), { code: 'ENOENT' });
});

test('owner-first TOML reaches orientation through normal bootstrap', { skip: process.platform === 'win32' }, async () => {
  const { mkdir, mkdtemp, readFile, writeFile } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { nodeToolingIO } = await import('../dist/tooling-node.js');
  const { parseBootstrap, forHost } = await import('../dist/tooling-input.js');
  const root = join(tmpdir(), 'upf-bug0002-review-fix-tests');
  await mkdir(root, { recursive: true });
  const project = await mkdtemp(join(root, 'owner-first-'));
  await mkdir(join(project, '.codex'));
  const config = join(project, '.codex/config.toml');
  const original = '[[hooks.SessionStart]]\nmatcher = "startup"\n\n[[hooks.SessionStart.hooks]]\ntype = "command"\ncommand = "owner-command"\n';
  await writeFile(config, original);
  const parsed = parseBootstrap({ host: 'codex', python: 'python3.12', workflows: ['discovery'], pluginRoots: [], steps: ['knowledge-server'], knowledge: { knowledgeRoot: 'knowledge', documentMode: 'shared', docsRoot: 'docs', vaultRoot: 'docs' } });
  assert.equal(parsed.ok, true);
  const run = () => bootstrapHosts(host => nodeToolingIO(project, forHost(parsed.value, host), {}), true, parsed.value)();
  const first = await run();
  assert.equal(first.value.hosts[0].tooling.steps[0].status, 'ready');
  const updated = await readFile(config, 'utf8');
  assert.ok(updated.startsWith(original));
  assert.match(updated, /codex-orientation\.py/);
  await assert.rejects(readFile(join(project, '.codex/hooks.json')), { code: 'ENOENT' });
  await run();
  assert.equal(await readFile(config, 'utf8'), updated);
});
