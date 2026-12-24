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
  assert.equal(state.owners[0].phase, owner);
  assert.equal(state.phase, overall);
  assert.equal(state.owners[0].intent.bridge, bridge);
  assert.equal(state.owners[0].intent.bridgeDigest, releaseIdentity(bridge));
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

test("two approved owner intents cannot be dropped, replayed or completed independently", async () => {
  const { openUpgradeJournal } = await import("../dist/tooling-upgrade-journal.js");
  const { ownerMigrationIntent, recoverOwnerMigration } = await import("../dist/tooling-owner-migration.js");
  const { controlledOwner } = await import("./controlled-owner.mjs");
  const f = await fixture();
  const other = join(f.project, "other.json");
  await writeFile(other, bridge);
  const plan = { hosts: ["codex"], steps: ["dependencies"], workflows: ["code-review"], pluginRoots: [], python: "python3",
    knowledge: { knowledgeRoot: "knowledge", documentMode: "shared", docsRoot: "docs", vaultRoot: "docs" },
    consent: { privatePython: false, installHostClis: false, headlessDiscovery: false, codexQuestions: false } };
  const a = controlledOwner(f.config, f.log, "resume");
  const b = { ...controlledOwner(other, f.log, "resume"), id: "second-owner" };
  const ia = ownerMigrationIntent({ path: "hooks.json", owner: a.id, bridge, retired });
  const ib = ownerMigrationIntent({ path: "other.json", owner: b.id, bridge, retired });
  const release = releaseIdentity("two-owner-migration");
  const open = (intents) => openUpgradeJournal(f.project, f.state, plan, release, true, intents);
  const first = await open([ia, ib]);
  assert.equal(first.ok, true);
  const migrate = (journal, adapter, intent) => recoverOwnerMigration({ project: f.project, intent, python: "python3", adapter, journal });
  const aa = await migrate(first.value, a, ia);
  assert.equal(aa.ok, true);
  assert.equal((await first.value.complete(undefined, aa.value)).error.code, "upgrade-owner-required");
  assert.equal((await open([ia])).error.code, "upgrade-owner-required");
  const restarted = await open([ib, ia]);
  assert.equal(restarted.ok, true);
  const retry = await migrate(restarted.value, a, ia);
  assert.equal(retry.ok, true);
  const bb = await migrate(restarted.value, b, ib);
  assert.equal(bb.ok, true);
  assert.equal((await restarted.value.complete(undefined, intent => intent.owner === a.id ? aa.value(intent) : bb.value(intent))).ok, true);
  assert.deepEqual(JSON.parse(await text(f.journal)).owners.map(record => record.phase), ["complete", "complete"]);
  assert.equal((await events(f)).filter(event => event === "install").length, 2);
  const next = await openUpgradeJournal(f.project, f.state, plan, releaseIdentity("next-release"), true);
  assert.equal(next.ok, true);
  assert.equal(JSON.parse(await text(f.journal)).previous.ownerHistory.length, 2);
  assert.equal(await text(f.config), replacement);
  assert.equal(await text(other), replacement);
});

test("receipt fingerprints are backed up before mutation and concurrent receipt edits block restoration", async () => {
  const { openUpgradeJournal } = await import("../dist/tooling-upgrade-journal.js");
  const { ownerMigrationIntent, recoverOwnerMigration } = await import("../dist/tooling-owner-migration.js");
  const f = await fixture();
  const receipt = join(f.project, "owner.json");
  const before = "{\"legacy\":true}";
  await writeFile(receipt, before);
  const plan = { hosts: ["codex"], steps: ["dependencies"], workflows: ["code-review"], pluginRoots: [], python: "python3",
    knowledge: { knowledgeRoot: "knowledge", documentMode: "shared", docsRoot: "docs", vaultRoot: "docs" },
    consent: { privatePython: false, installHostClis: false, headlessDiscovery: false, codexQuestions: false } };
  const intent = ownerMigrationIntent({ owner: "controlled-owner", path: "hooks.json", bridge, retired,
    receipts: [{ path: "owner.json", before, digest: releaseIdentity(before) }] });
  const journal = await openUpgradeJournal(f.project, f.state, plan, releaseIdentity("receipt-migration"), true, intent);
  assert.equal(journal.ok, true);
  const adapter = { id: intent.owner, verify: async () => ({ ok: true, value: "absent" }),
    install: async () => { await writeFile(receipt, "{\"concurrent\":true}"); return { ok: false, error: { code: "failure", message: "test", recovery: "test" } }; } };
  const result = await recoverOwnerMigration({ project: f.project, intent, python: "python3", adapter, journal: journal.value });
  assert.equal(result.error.code, "owner-migration-conflict");
  assert.equal(await text(f.config), retired);
  assert.equal(await text(receipt), "{\"concurrent\":true}");
  const stored = JSON.parse(await text(f.journal));
  assert.equal(stored.owners[0].intent.receipts[0].before, before);
  assert.equal(stored.owners[0].intent.receipts[0].digest, releaseIdentity(before));
  assert.equal(stored.owners[0].phase, "restoring");
  assert.equal((await journal.value.complete(undefined, async () => ({ ok: true, value: "test" }))).error.code, "upgrade-owner-required");
});

test("capture approved retirement reads exact fingerprint and owner receipt without writing", async () => {
  const { captureOwnerMigrationIntent } = await import("../dist/tooling-owner-migration.js");
  const f = await fixture();
  const metadata = join(f.project, "owner.json");
  const raw = "old receipt";
  await writeFile(metadata, raw);
  const approved = { owner: "controlled", path: "hooks.json", beforeDigest: releaseIdentity(bridge),
    retired, retiredDigest: releaseIdentity(retired), receiptPaths: ["owner.json", "absent.json"] };
  const result = await captureOwnerMigrationIntent(f.project, "python3", approved);
  assert.equal(result.ok, true);
  assert.deepEqual(result.value.receipts, [{ path: "owner.json", before: raw, digest: releaseIdentity(raw) }, { path: "absent.json", before: null, digest: null }]);
  assert.equal(await text(f.config), bridge);
  assert.equal(await text(metadata), raw);
  assert.equal((await captureOwnerMigrationIntent(f.project, "python3", { ...approved, beforeDigest: releaseIdentity(edited) })).error.code, "owner-migration-conflict");
  assert.equal((await captureOwnerMigrationIntent(f.project, "python3", { ...approved, retiredDigest: releaseIdentity(edited) })).error.code, "owner-migration-conflict");
  assert.equal((await captureOwnerMigrationIntent(f.project, "python3", { ...approved, receiptPaths: ["../outside"] })).ok, false);
});

test("empty owner plan is explicit; resume cannot acquire owner mutation authorization", async () => {
  const { openUpgradeJournal } = await import("../dist/tooling-upgrade-journal.js");
  const { ownerMigrationIntent } = await import("../dist/tooling-owner-migration.js");
  const f = await fixture();
  const plan = { hosts: ["codex"], steps: ["dependencies"], workflows: ["code-review"], pluginRoots: [], python: "python3",
    knowledge: { knowledgeRoot: "knowledge", documentMode: "shared", docsRoot: "docs", vaultRoot: "docs" },
    consent: { privatePython: false, installHostClis: false, headlessDiscovery: false, codexQuestions: false } };
  const release = releaseIdentity("explicit-empty-plan");
  const intent = ownerMigrationIntent({ owner: "test-owner", path: "hooks.json", bridge, retired });
  const opened = await openUpgradeJournal(f.project, f.state, plan, release, true);
  assert.equal(opened.ok, true);
  const raw = await text(f.journal);
  assert.deepEqual(JSON.parse(raw).ownerPlan, []);
  assert.equal((await openUpgradeJournal(f.project, f.state, plan, release, false, intent)).error.code, "upgrade-owner-required");
  assert.equal((await openUpgradeJournal(f.project, f.state, plan, release, true, intent)).error.code, "upgrade-owner-required");
  assert.equal(await text(f.journal), raw);
  // A pre-binding legacy record must not gain authority when it is merely resumed.
  const { ownerPlan, ...legacy } = JSON.parse(raw);
  await writeFile(f.journal, JSON.stringify(legacy));
  const legacyRaw = await text(f.journal);
  assert.equal((await openUpgradeJournal(f.project, f.state, plan, release, false, intent)).error.code, "upgrade-owner-required");
  assert.equal(await text(f.journal), legacyRaw);
  assert.equal((await openUpgradeJournal(f.project, f.state, plan, release, true, intent)).ok, true);
  assert.equal(JSON.parse(await text(f.journal)).ownerPlan.length, 1);
});
