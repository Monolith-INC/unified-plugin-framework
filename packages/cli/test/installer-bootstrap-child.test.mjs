import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, stat, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { openUpgradeJournal, releaseIdentity } from "../dist/tooling-upgrade-journal.js";
import { manageHandoffs, recordHandoffs } from "../dist/tooling-handoffs.js";
import { digest } from "../dist/tooling-handoff-state.js";
import { parseBootstrap, planFile } from "../dist/tooling-input.js";

test("the release bootstrap child requires the accepted private intent before writing live settings", {
  skip: process.platform === "win32",
}, async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "upf-release-child-")));
  const distribution = join(root, "distribution");
  const dist = join(distribution, "packages", "cli", "dist");
  const project = join(root, "project");
  const state = join(root, "state", "unified-plugin-framework", "upgrades");
  const manifest = JSON.stringify({ format: "upf-distribution/1", version: "fixture" });
  const compiled = fileURLToPath(new URL("../dist", import.meta.url));
  const child = join(dist, "installer-bootstrap-child.js");
  await Promise.all([mkdir(join(distribution, "packages", "cli"), { recursive: true }), mkdir(project)]);
  await Promise.all([
    writeFile(join(distribution, "package.json"), JSON.stringify({ type: "module" })),
    writeFile(join(distribution, "distribution.json"), manifest),
    cp(compiled, dist, { recursive: true }),
    ...["node_modules", "scripts"].map(folder => symlink(join(dirname(compiled), folder), join(dirname(dist), folder))),
  ]);
  const input = join(root, "accepted.json");
  const savedPlan = {
    hosts: ["codex"], python: "python3", workflows: ["continuity"], steps: ["settings"], pluginRoots: [],
    knowledge: { knowledgeRoot: "knowledge", documentMode: "shared", docsRoot: "docs", vaultRoot: "docs" },
    answers: { language: "en", artifactsPath: "docs/work-items", tracker: { adapter: "local", values: {} } },
  };
  const plan = parseBootstrap(savedPlan);
  assert.equal(plan.ok, true);
  await writeFile(input, JSON.stringify(savedPlan));
  const run = async (trial) => {
    const report = join(root, trial + ".json");
    const result = spawnSync(process.execPath, [child, report, "project", "bootstrap", "--apply", "--project", project, "--input", input],
      { encoding: "utf8", env: { ...process.env, XDG_STATE_HOME: join(root, "state") } });
    assert.equal(result.error, undefined);
    return [result.status, JSON.parse(await readFile(report, "utf8"))];
  };
  const [refused, refusal] = await run("missing");
  assert.equal(refused, 1);
  assert.equal(refusal.error.code, "upgrade-evidence-missing");
  assert.deepEqual(await readdir(project), []);

  const release = releaseIdentity(manifest);
  assert.equal((await openUpgradeJournal(project, state, plan.value, release, true)).ok, true);
  const runDirect = (runtime = dist, ...args) => spawnSync(process.execPath, [join(runtime, "index.js"), "project", "bootstrap", "--apply", "--project", project, "--input", input, ...args],
    { encoding: "utf8", env: { ...process.env, XDG_STATE_HOME: join(root, "state") } });
  const direct = runDirect(compiled);
  assert.equal(direct.status, 1, direct.stderr);
  const blocked = JSON.parse(direct.stdout);
  assert.equal(blocked.error.code, "upgrade-plan-conflict");
  assert.match(blocked.error.recovery, /Resume the prior accepted plan and release/);
  assert.deepEqual(await readdir(project), [".upf-tools"]);
  assert.deepEqual(await readdir(join(project, ".upf-tools")), []);

  const [applied, result] = await run("applied");
  assert.equal(applied, 0);
  assert.equal(result.value.tooling.steps[0].status, "ready");
  assert.deepEqual(result.value.handoffs, []);
  const receipt = join(state, (await readdir(state))[0]);
  const settings = join(project, ".unified-plugin-framework.json");
  const [before, receiptTime, settingsTime] = await Promise.all([
    readFile(receipt, "utf8"), stat(receipt).then(x => x.mtimeMs), stat(settings).then(x => x.mtimeMs),
  ]);
  assert.equal(JSON.parse(before).phase, "complete");
  assert.equal((await run("repeat"))[0], 0);
  assert.equal(await readFile(receipt, "utf8"), before);
  assert.equal((await stat(receipt)).mtimeMs, receiptTime);
  assert.equal((await stat(settings)).mtimeMs, settingsTime);

  const changed = { ...savedPlan, steps: [] };
  await writeFile(input, JSON.stringify(changed));
  const [stale, staleResult] = await run("stale");
  assert.equal(stale, 1);
  assert.equal(staleResult.error.code, "upgrade-plan-conflict");
  const nextPlan = parseBootstrap(changed).value;
  const next = await openUpgradeJournal(project, state, nextPlan, release, true);
  assert.equal(next.ok, true);
  const handoffs = join(root, "state", "unified-plugin-framework", "handoffs");
  assert.equal((await recordHandoffs(project, handoffs, nextPlan, ["review-setup"], next.value)).ok, true);
  const privateReceipt = join(handoffs, (await readdir(handoffs))[0]);
  const original = await readFile(privateReceipt, "utf8");
  await unlink(privateReceipt);
  assert.equal((await run("newly-accepted"))[0], 0);
  assert.equal(await readFile(privateReceipt, "utf8"), original);
  assert.deepEqual((await manageHandoffs(project, handoffs, { kind: "list" }, async () => false)).value.tasks, ["review-setup"]);
  assert.equal(JSON.parse(await readFile(receipt, "utf8")).previous.plan, JSON.parse(before).plan);
  const recovered = await stat(privateReceipt, { bigint: true });
  assert.equal((await run("recovered-repeat"))[0], 0);
  assert.equal((await stat(privateReceipt, { bigint: true })).mtimeNs, recovered.mtimeNs);
  // R1 exercises the normal release bootstrap with the historical receipt format.
  const legacyPlan = { ...savedPlan, workflows: ["knowledge", "implementation"], steps: ["settings", "knowledge-content", "review"] };
  const accepted = parseBootstrap(legacyPlan).value;
  await writeFile(input, JSON.stringify(legacyPlan));
  assert.equal((await openUpgradeJournal(project, state, accepted, release, true)).ok, true);
  const legacyManifest = JSON.stringify({ version: 1, tasks: [], plan: planFile(accepted) });
  const candidate = digest(JSON.stringify({ version: 1, tasks: ["review-setup"], plan: planFile(accepted) }));
  const pending = join(project, ".upf-tools", "pending-tasks.json");

  assert.equal((await recordHandoffs(project, handoffs, accepted, ["review-setup"])).ok, true);
  assert.equal((await manageHandoffs(project, handoffs, { kind: "claim", task: "review-setup" }, async () => true)).value.status, "ready");
  const doneFile = join(handoffs, (await readdir(handoffs)).find(path => path.endsWith("-review-setup.json")));
  const priorDone = await readFile(doneFile, "utf8");
  await writeFile(pending, legacyManifest);
  await writeFile(privateReceipt, candidate);
  const probe = async () => assert.fail("legacy mismatch and private completion must not invoke readiness");
  const review = { kind: "claim", task: "review-setup" };
  assert.equal((await manageHandoffs(project, handoffs, review, probe)).value.status, "ignored");
  const [migrationExit, migration] = await run("legacy-mismatch");
  assert.equal(migrationExit, 2, JSON.stringify(migration));
  assert.deepEqual(migration.value.handoffs, ["knowledge-discovery"]);
  assert.deepEqual((await manageHandoffs(project, handoffs, { kind: "list" }, probe)).value.tasks, ["knowledge-discovery"]);
  assert.equal((await manageHandoffs(project, handoffs, review, probe)).value.status, "not-claimed");
  assert.deepEqual(JSON.parse(await readFile(pending, "utf8")).tasks, ["knowledge-discovery"]);
  assert.equal(await readFile(doneFile, "utf8"), priorDone);
  const archive = join(handoffs, (await readdir(handoffs)).find(path => path.includes(".legacy-")));
  assert.deepEqual(JSON.parse(await readFile(archive, "utf8")), { manifest: legacyManifest, receipt: candidate });
  assert.equal((await stat(archive)).mode & 0o077, 0);
  const recoveredFiles = [archive, pending, privateReceipt, doneFile];
  const snapshot = () => Promise.all(recoveredFiles.map(async (path) => {
    const { ino, mtimeNs } = await stat(path, { bigint: true });
    return [ino, mtimeNs, await readFile(path, "utf8")];
  }));
  const beforeRepeat = await snapshot();
  const resumed = runDirect();
  assert.equal(resumed.status, 2, resumed.stderr + resumed.stdout);
  assert.deepEqual(JSON.parse(resumed.stdout).value.handoffs, ["knowledge-discovery"]);
  assert.deepEqual(await snapshot(), beforeRepeat);

});
