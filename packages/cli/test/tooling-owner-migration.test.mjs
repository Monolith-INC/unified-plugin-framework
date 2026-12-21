import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { releaseIdentity } from "../dist/tooling-upgrade-journal.js";
import { bridge, retired, replacement, edited } from "./controlled-owner.mjs";

const child = fileURLToPath(new URL("owner-migration-child.mjs", import.meta.url));
const fixture = async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "upf-owner-")));
  const project = join(root, "project");
  const state = join(root, "state");
  const config = join(project, "hooks.json");
  await mkdir(project);
  await writeFile(config, bridge);
  return { project, state, config, log: join(root, "owner.log"), journal: join(state, releaseIdentity(project) + ".json") };
};
const text = path => readFile(path, "utf8");
const events = f => text(f.log).then(content => content.trim().split("\n"));
const run = (f, trial = "resume", expectedStatus = 0) => {
  const result = spawnSync(process.execPath, [child, f.project, f.state, f.log, trial], { encoding: "utf8" });
  assert.equal(result.status, expectedStatus, result.error?.message ?? result.stderr);
  return expectedStatus === 0 ? JSON.parse(result.stdout) : null;
};
const assertPhase = async (f, owner, overall) => {
  const state = JSON.parse(await text(f.journal));
  assert.equal(state.owner.phase, owner);
  assert.equal(state.phase, overall);
  assert.equal(state.owner.intent.bridge, bridge);
  assert.equal(state.owner.intent.bridgeDigest, releaseIdentity(bridge));
};
const assertHooks = async (f, expected) => {
  const { hooks, unrelated } = JSON.parse(await text(f.config));
  assert.equal(unrelated, "preserve");
  assert.deepEqual(hooks, expected === null ? {} : { SessionStart: [expected], Stop: [expected] });
};

["before-install", "after-install", "before-record", "after-record"].forEach(trial =>
  test(`R5 ${trial}: verifies before any retry and converges with one install and one active lifecycle integration`, async t => {
    const f = await fixture();
    run(f, trial, 42);
    await assertPhase(f, trial === "after-record" ? "complete" : "installing", "intent");
    assert.equal(await text(f.config), trial === "before-install" ? retired : replacement);
    const before = await events(f);
    assert.equal(before.filter(event => event === "install").length, trial === "before-install" ? 0 : 1);
    assert.equal(run(f, "without-verification").error.code, "upgrade-owner-required");

    assert.equal(run(f).ok, true);
    const recovered = await events(f);
    assert.equal(recovered[before.length], "verify");
    assert.equal(recovered.filter(event => event === "install").length, 1);
    await assertPhase(f, "complete", "complete");
    await assertHooks(f, "owner");
    const saved = await text(f.journal);
    const live = await text(f.config);
    assert.equal(run(f).ok, true);
    assert.equal(await text(f.journal), saved);
    assert.equal(await text(f.config), live);
    assert.equal((await events(f)).filter(event => event === "install").length, 1);
    t.diagnostic(`owner calls before interruption: ${before.join(", ")}; after recovery and repeat: ${(await events(f)).join(", ")}`);
  }));

["failure", "failure-edit", "before-restore", "after-restore", "edit-before-resume"].forEach(trial =>
  test(`R6 ${trial}: restores only exact retired bytes, preserves edits and withholds readiness`, async t => {
    const f = await fixture();
    const editedAfterExit = trial === "edit-before-resume";
    const intervening = trial === "failure-edit" || editedAfterExit;
    const interrupted = trial.endsWith("-restore") || editedAfterExit;
    const expectedError = intervening ? "owner-migration-conflict" : "owner-migration-restored";
    const first = run(f, editedAfterExit ? "before-restore" : trial, interrupted ? 42 : 0);
    assert.equal(first?.error.code ?? expectedError, expectedError);
    await assertPhase(f, trial === "failure" ? "restored" : "restoring", "intent");
    if (editedAfterExit) {
      assert.equal(await text(f.config), retired);
      await writeFile(f.config, edited);
    }
    assert.equal(await text(f.config), intervening ? edited : trial === "before-restore" ? retired : bridge);

    const before = await events(f);
    assert.equal(run(f).error.code, expectedError);
    assert.equal((await events(f))[before.length], "verify");
    await assertPhase(f, intervening ? "restoring" : "restored", "intent");
    assert.equal(await text(f.config), intervening ? edited : bridge);
    await assertHooks(f, intervening ? null : "bridge");
    const saved = await text(f.journal);
    assert.equal(run(f).error.code, expectedError);
    assert.equal(await text(f.journal), saved);
    assert.equal(await text(f.config), intervening ? edited : bridge);
    assert.equal((await events(f)).filter(event => event === "install").length, 1);
    t.diagnostic(`owner calls after recoveries: ${(await events(f)).join(", ")}; one install, readiness withheld`);
  }));

test("completed journal checks live owner evidence and refuses newly introduced overlap", async () => {
  const f = await fixture();
  assert.equal(run(f).ok, true);
  const persisted = await text(f.journal);
  assert.equal(run(f, "without-owner").error.code, "upgrade-owner-required");
  const overlap = JSON.stringify({ hooks: { SessionStart: ["owner", "bridge"], Stop: ["owner", "bridge"] }, unrelated: "preserve" });
  await writeFile(f.config, overlap);
  assert.equal(run(f).error.code, "owner-migration-conflict");
  assert.equal(await text(f.config), overlap);
  assert.equal(await text(f.journal), persisted);
  assert.equal((await events(f)).filter(event => event === "install").length, 1);
});
