import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, readdir, realpath, rename, stat, writeFile, copyFile, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { parseBootstrap } from "../dist/tooling-input.js";
import { readSkillUpgradeProof, releaseIdentity } from "../dist/tooling-upgrade-journal.js";

const child = fileURLToPath(new URL("transaction-child.mjs", import.meta.url));
const fixture = async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "upf-journal-")));
  const project = join(root, "project");
  const state = join(root, "user-state");
  const target = join(project, ".agents/skills/sample");
  await mkdir(target, { recursive: true });
  await writeFile(join(target, ".upf-source"), "sample/sample@1.0.0");
  await Promise.all([["v1", "old"], ["v2", "new"]].map(async ([name, contents]) => {
    const path = join(project, name);
    await mkdir(path);
    await writeFile(join(path, "SKILL.md"), contents);
  }));
  await writeFile(join(target, "SKILL.md"), "old");
  return { project, state, target };
};
const run = ({ project, state }, command = "resume") =>
  JSON.parse(execFileSync(process.execPath, [child, project, state, "-", "-", command], { encoding: "utf8" }));
const stop = ({ project, state }, trial, side) => {
  const result = spawnSync(process.execPath, [child, project, state, trial, side], { encoding: "utf8" });
  assert.equal(result.status, 42, result.stderr + result.stdout);
  return result.stdout;
};
const record = async ({ state }) => join(state, (await readdir(state)).find(name => name.endsWith(".json")));
const text = (path) => readFile(path, "utf8");

["intent", "resource", "stage", "staged", "complete"].forEach(trial => {
  ["before", "after"].forEach(side => test(`${trial} interrupted ${side}: restart and converge without replay`, async () => {
    const f = await fixture();
    stop(f, trial, side);
    assert.equal(await text(join(f.target, "SKILL.md")), trial === "complete" ? "new" : "old");
    const needsAcceptance = trial === "intent" && side === "before";
    if (needsAcceptance) {
      assert.equal(run(f).error.code, "upgrade-evidence-missing");
      assert.equal(await text(join(f.target, "SKILL.md")), "old");
    }
    if (trial === "intent" && side === "after") {
      const intent = JSON.parse(await text(await record(f)));
      const info = await stat(f.project, { bigint: true });
      assert.equal(intent.project, f.project);
      assert.equal(intent.identity, `${info.dev}:${info.ino}`);
      assert.equal(intent.release, releaseIdentity("fixture-v2"));
      assert.equal(intent.phase, "intent");
      assert.deepEqual(intent.resources, []);
      assert.deepEqual(JSON.parse(intent.plan).steps, ["dependencies"]);
      assert.equal(run(f, "changed").error.code, "upgrade-plan-conflict");
      assert.equal(await text(join(f.target, "SKILL.md")), "old");
    }
    if (trial === "complete") {
      const interrupted = JSON.parse(await text(await record(f)));
      assert.equal(interrupted.phase, side === "before" ? "intent" : "complete");
      assert.equal(interrupted.resources[0].progress, "verified");
    }
    assert.equal(run(f, needsAcceptance ? "accept" : "resume").ok, true);
    const journal = await record(f);
    assert.equal(dirname(journal), f.state);
    const bytes = await text(journal);
    const saved = JSON.parse(bytes);
    assert.equal(saved.project, f.project);
    assert.equal(saved.phase, "complete");
    assert.deepEqual(JSON.parse(saved.plan).steps, ["dependencies"]);
    assert.match(saved.release, /^[a-f0-9]{64}$/u);
    const [resource] = saved.resources;
    assert.equal(resource.progress, "verified");
    assert.equal(resource.target, join(".agents", "skills", "sample"));
    assert.equal(resource.previous.backup, join(".upf-tools", "retired-skills", "1.0.0", "codex", "sample"));
    assert.equal(resource.previous.owner, "sample/sample@1.0.0");
    assert.equal(resource.incoming.owner, "sample/sample@2.0.0");
    assert.match(resource.previous.digest, /^[a-f0-9]{64}$/u);
    assert.match(resource.incoming.digest, /^[a-f0-9]{64}$/u);
    assert.notEqual(resource.previous.digest, resource.incoming.digest);
    const backup = join(f.project, ".upf-tools/retired-skills/1.0.0/codex/sample/SKILL.md");
    assert.equal(await text(backup), "old");
    assert.equal(await text(join(f.target, "SKILL.md")), "new");
    const mtimes = await Promise.all([journal, backup, join(f.target, "SKILL.md")].map(path => stat(path).then(info => info.mtimeMs)));
    assert.equal(run(f).ok, true);
    assert.equal(await text(journal), bytes);
    assert.deepEqual(await Promise.all([journal, backup, join(f.target, "SKILL.md")].map(path => stat(path).then(info => info.mtimeMs))), mtimes);
  }));
});

test("an interruption inside the candidate copy leaves the live skill usable and ignores partial output on restart", async () => {
  const f = await fixture();
  const auxiliary = "usage.txt";
  const auxiliaryBytes = "incoming supporting file";
  await writeFile(join(f.project, "v2", auxiliary), auxiliaryBytes);
  const partial = JSON.parse(stop(f, "stage", "during"));
  assert.equal(partial.copied.length, 1);
  assert.equal(partial.bytes, new Map([["SKILL.md", "new"], [auxiliary, auxiliaryBytes]]).get(partial.copied[0]));
  assert.deepEqual((await readdir(f.target)).sort(), [".upf-source", "SKILL.md"]);
  assert.equal(await text(join(f.target, "SKILL.md")), "old");
  assert.equal(await text(join(f.target, ".upf-source")), "sample/sample@1.0.0");
  const journal = await record(f);
  const pending = JSON.parse(await text(journal));
  assert.equal(pending.phase, "intent");
  assert.equal(pending.resources[0].progress, "resource");

  assert.equal(run(f).ok, true);
  const done = await text(journal);
  const saved = JSON.parse(done);
  assert.equal(saved.phase, "complete");
  assert.deepEqual(saved.resources, [{ ...pending.resources[0], progress: "verified" }]);
  const backup = join(f.project, saved.resources[0].previous.backup);
  const files = [journal, join(backup, ".upf-source"), join(backup, "SKILL.md"),
    join(f.target, ".upf-source"), join(f.target, "SKILL.md"), join(f.target, auxiliary)];
  const snapshot = () => Promise.all(files.map(async path => [await text(path), (await stat(path)).mtimeMs]));
  const completed = await snapshot();
  assert.deepEqual(completed.map(([bytes]) => bytes), [done, "sample/sample@1.0.0", "old", "sample/sample@2.0.0", "new", auxiliaryBytes]);
  assert.equal(run(f).ok, true);
  assert.equal(run(f).ok, true);
  assert.deepEqual(await snapshot(), completed);
  assert.deepEqual(await readdir(dirname(backup)), ["sample"]);
});

test("explicit acceptance preserves the previous verified installation", async () => {
  const f = await fixture();
  assert.equal(run(f, "accept").ok, true);
  const journal = await record(f);
  const baseline = JSON.parse(await text(journal));
  assert.equal(run(f, "changed").ok, true);
  const updated = JSON.parse(await text(journal));
  assert.deepEqual(updated.previous, { plan: baseline.plan, release: baseline.release, resources: baseline.resources });
  assert.notEqual(updated.plan, baseline.plan);
  assert.equal(await text(join(f.target, "SKILL.md")), "new");
});

test("invalid, copied, unreadable and incompatible records do not change live content", { skip: process.platform === "win32" }, async () => {
  const f = await fixture();
  stop(f, "staged", "after");
  assert.equal(run(f, "changed").error.code, "upgrade-plan-conflict");
  const original = await record(f);
  const other = await fixture();
  stop(other, "intent", "after");
  await copyFile(original, await record(other));
  assert.equal(run(other).error.code, "upgrade-evidence-conflict");
  await chmod(original, 0o644);
  assert.equal(run(f).error.code, "upgrade-state-access");
  await chmod(original, 0o600);
  await writeFile(original, "{");
  assert.equal(run(f).error.code, "upgrade-evidence-conflict");
  assert.equal(await text(join(f.target, "SKILL.md")), "old");
  assert.equal(await text(join(other.target, "SKILL.md")), "old");
});

test("staged recovery preserves an intervening edit", async () => {
  const f = await fixture();
  stop(f, "staged", "after");
  await writeFile(join(f.target, "SKILL.md"), "my edit");
  assert.equal(run(f).error.code, "upgrade-evidence-conflict");
  assert.equal(await text(join(f.target, "SKILL.md")), "my edit");
});

["missing", "corrupt"].forEach(scenario => {
  test(`preview and apply check a ${scenario} backup after journal completion`, async () => {
    const f = await fixture();
    assert.equal(run(f, "accept").ok, true);
    const journal = await record(f);
    const saved = JSON.parse(await text(journal));
    assert.equal(saved.phase, "complete");
    const plan = parseBootstrap(JSON.parse(saved.plan));
    assert.equal(plan.ok, true);
    const [resource] = saved.resources;
    const backup = join(f.project, resource.previous.backup);
    const preview = release => readSkillUpgradeProof(f.project, f.state, plan.value, release);
    const prove = result => {
      assert.equal(result.ok, true, JSON.stringify(result));
      assert.equal(result.value.proof(f.target, resource.incoming.owner), resource.incoming.digest);
    };
    const snapshot = retained => Promise.all([journal, join(f.target, "SKILL.md"), join(f.target, ".upf-source"),
      join(retained, "SKILL.md"), join(retained, ".upf-source")].map(async path => [await text(path), (await stat(path)).mtimeMs]));

    const valid = await snapshot(backup);
    prove(await preview(saved.release));
    assert.equal(run(f).ok, true);
    assert.deepEqual(await snapshot(backup), valid);

    const retained = scenario === "missing" ? `${backup}-unavailable` : backup;
    await (scenario === "missing" ? rename(backup, retained) : writeFile(join(backup, "SKILL.md"), "backup changed"));
    const invalid = await snapshot(retained);
    const blocked = await preview(saved.release);
    assert.equal(blocked.ok, false, "preview must reject the same completed upgrade as apply");
    assert.equal(blocked.error.code, "upgrade-evidence-conflict");
    assert.ok(blocked.error.message.includes(backup));
    assert.deepEqual(run(f), blocked);
    prove(await preview(releaseIdentity("fixture-v3")));
    assert.deepEqual(await snapshot(retained), invalid);
    assert.equal(await text(journal), valid[0][0]);
    assert.deepEqual(await readdir(dirname(backup)), [scenario === "missing" ? "sample-unavailable" : "sample"]);
  });
});
