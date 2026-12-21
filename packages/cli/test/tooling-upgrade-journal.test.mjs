import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, readdir, realpath, stat, writeFile, copyFile, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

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
};
const record = async ({ state }) => join(state, (await readdir(state)).find(name => name.endsWith(".json")));
const text = (path) => readFile(path, "utf8");

["intent", "resource", "stage", "staged", "complete"].forEach(trial => {
  ["before", "after"].forEach(side => test(`${trial} interrupted ${side}: restart and converge without replay`, async () => {
    const f = await fixture();
    stop(f, trial, side);
    assert.equal(await text(join(f.target, "SKILL.md")), trial === "complete" ? "new" : "old");
    if (trial === "intent" && side === "before") assert.equal(run(f).error.code, "upgrade-evidence-missing");
    assert.equal(run(f, "accept").ok, true);
    const journal = await record(f);
    const bytes = await text(journal);
    const saved = JSON.parse(bytes);
    assert.equal(saved.project, f.project);
    assert.equal(saved.phase, "complete");
    assert.deepEqual(JSON.parse(saved.plan).steps, ["dependencies"]);
    assert.match(saved.release, /^[a-f0-9]{64}$/u);
    const [resource] = saved.resources;
    assert.equal(resource.progress, "verified");
    assert.equal(resource.target, ".agents/skills/sample");
    assert.equal(resource.previous.backup, ".upf-tools/retired-skills/1.0.0/codex/sample");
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

test("a completed upgrade reports a changed backup on restart without repeating effects", async () => {
  const f = await fixture();
  assert.equal(run(f, "accept").ok, true);
  const journal = await record(f);
  const saved = await text(journal);
  const backup = join(f.project, JSON.parse(saved).resources[0].previous.backup, "SKILL.md");
  await writeFile(backup, "backup changed");
  assert.equal(run(f).error.code, "upgrade-evidence-conflict");
  assert.equal(await text(backup), "backup changed");
  assert.equal(await text(join(f.target, "SKILL.md")), "new");
  assert.equal(await text(journal), saved);
});
