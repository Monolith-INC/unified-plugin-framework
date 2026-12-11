import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { continuityJournalReady } from "../dist/tooling-continuity.js";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const unrelated = {
  hooks: {
    SessionStart: [{ matcher: "startup", hooks: [{ type: "command", command: "echo startup" }] }],
    Stop: [{ matcher: "", hooks: [{ type: "command", command: "echo stop" }] }],
    PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "echo before" }] }],
  },
};

const setup = async (workflow, hasJournal = true) => {
  const project = await mkdtemp(join(tmpdir(), "upf-continuity-project-"));
  const path = join(project, ".codex", "hooks.json");
  const plan = join(project, "plan.json");
  await mkdir(join(project, ".codex"));
  await writeFile(path, JSON.stringify(unrelated, null, 2));
  const journal = join(project, "tracker", "sessions");
  if (hasJournal) {
    await mkdir(journal, { recursive: true });
    await writeFile(join(project, ".unified-plugin-framework.json"), JSON.stringify({ continuity: { journalRoot: "tracker/sessions" } }));
  }
  const apply = async (python = "python3.12") => {
    await writeFile(plan, JSON.stringify({
      host: "codex", python, workflows: [workflow], pluginRoots: [],
      steps: ["knowledge-server"],
      knowledge: { knowledgeRoot: "knowledge", documentMode: "shared", docsRoot: "docs", vaultRoot: "docs" },
    }));
    const result = spawnSync(process.execPath,
      [cli, "project", "bootstrap", "--input", plan, "--project", project, "--apply"], { encoding: "utf8" });
    assert.ok(result.stdout, result.stderr);
    return { code: result.status, ...JSON.parse(result.stdout) };
  };
  return { path, apply };
};

test("Codex Continuity setup appends both hooks in place and preserves bytes on re-entry",
  { skip: process.platform === "win32" }, async () => {
    const { path, apply } = await setup("continuity");
    assert.equal((await apply()).value.tooling.status, "ready");
    const installed = await readFile(path, "utf8");
    const { hooks } = JSON.parse(installed);
    assert.deepEqual(hooks.SessionStart.slice(0, 1), unrelated.hooks.SessionStart);
    assert.deepEqual(hooks.Stop.slice(0, 1), unrelated.hooks.Stop);
    assert.deepEqual(hooks.PreToolUse, unrelated.hooks.PreToolUse);
    assert.equal(hooks.SessionStart.length, 3);
    assert.equal(hooks.Stop.length, 2);
    assert.equal(hooks.SessionStart[1].matcher, "startup|resume");
    assert.equal(hooks.Stop[1].matcher, "");
    assert.equal(hooks.Stop[1].hooks[0].timeout, 10);
    assert.match(hooks.Stop[1].hooks[0].command, /codex-continuity\.py/);
    assert.equal((await apply()).value.tooling.status, "ready");
    assert.equal(await readFile(path, "utf8"), installed);
  });

test("implementation setup adds orientation without Continuity or changes to unrelated groups",
  { skip: process.platform === "win32" }, async () => {
    const { path, apply } = await setup("implementation");
    assert.equal((await apply()).value.tooling.status, "ready");
    const bytes = await readFile(path, "utf8");
    const { hooks } = JSON.parse(bytes);
    assert.deepEqual(hooks.SessionStart.slice(0, 1), unrelated.hooks.SessionStart);
    assert.deepEqual(hooks.Stop, unrelated.hooks.Stop);
    assert.deepEqual(hooks.PreToolUse, unrelated.hooks.PreToolUse);
    assert.equal(hooks.SessionStart.length, 2);
    assert.match(hooks.SessionStart[1].hooks[0].command, /codex-orientation\.py/);
    assert.equal((await apply()).value.tooling.status, "ready");
    assert.equal(await readFile(path, "utf8"), bytes);
  });


test("Codex setup issues the existing Continuity hand-off while the journal is missing",
  { skip: process.platform === "win32" }, async () => {
    const { path, apply } = await setup("continuity", false);
    const result = await apply();
    assert.equal(result.code, 2);
    assert.deepEqual(result.value.handoffs, ["continuity-setup"]);
    const { hooks } = JSON.parse(await readFile(path, "utf8"));
    assert.equal(hooks.SessionStart.length, 3);
    assert.equal(hooks.Stop.length, 2);
  });

test("reinstalling with another Python path replaces the managed hooks in place",
  { skip: process.platform === "win32" }, async () => {
    const { path, apply } = await setup("continuity");
    assert.equal((await apply()).value.tooling.status, "ready");
    const before = JSON.parse(await readFile(path, "utf8")).hooks;
    const python = spawnSync("python3.12", ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" }).stdout.trim();
    assert.notEqual(python, "python3.12");
    assert.equal((await apply(python)).value.tooling.status, "ready");
    const after = JSON.parse(await readFile(path, "utf8")).hooks;
    assert.deepEqual(after.PreToolUse, before.PreToolUse);
    assert.equal(after.SessionStart.length, 3);
    assert.equal(after.Stop.length, 2);
    assert.deepEqual(after.SessionStart[0], before.SessionStart[0]);
    assert.deepEqual(after.Stop[0], before.Stop[0]);
    assert.ok(after.Stop[1].hooks[0].command.startsWith("'" + python + "'"));
  });


test("a missing safe journal path is ready, while a file or escaping path is rejected", async () => {
  const project = await mkdtemp(join(tmpdir(), "upf-journal-ready-"));
  const settings = join(project, ".unified-plugin-framework.json");
  const save = (journalRoot) => writeFile(settings, JSON.stringify({ continuity: { journalRoot } }));
  await save("new/sessions");
  assert.equal(await continuityJournalReady(project, "python3"), true);
  await assert.rejects(readFile(join(project, "new")));
  await writeFile(join(project, "file"), "preserve");
  await save("file");
  assert.equal(await continuityJournalReady(project, "python3"), false);
  await save("../outside");
  assert.equal(await continuityJournalReady(project, "python3"), false);
  assert.equal(await readFile(join(project, "file"), "utf8"), "preserve");
});

test("Claude uses its adapter's local hook registry and keeps unrelated hook groups and permissions",
  { skip: process.platform === "win32" }, async (t) => {
    const { wireAutomaticContinuity, installedAutomaticContinuity } = await import("../dist/tooling-continuity.js");
    const { rm } = await import("node:fs/promises");
    const project = await mkdtemp(join(tmpdir(), "upf-claude-continuity-"));
    t.after(() => rm(project, { recursive: true, force: true }));
    const path = join(project, ".claude", "settings.local.json");
    await mkdir(join(project, ".claude"));
    const permissions = { deny: ["Bash(example)"] };
    await writeFile(path, JSON.stringify({ ...unrelated, permissions }));
    assert.equal((await wireAutomaticContinuity(project, "python3", "claude")).value,
      join(await realpath(project), ".claude", "settings.local.json"));
    const bytes = await readFile(path, "utf8");
    const config = JSON.parse(bytes);
    assert.deepEqual(config.permissions, permissions);
    assert.deepEqual(config.hooks.PreToolUse, unrelated.hooks.PreToolUse);
    for (const event of ["SessionStart", "Stop"]) {
      const commands = config.hooks[event].flatMap(({ hooks }) => hooks.map(({ command }) => command));
      assert.equal(commands.filter((command) => /codex-continuity\.py.* 'claude'$/.test(command)).length, 1);
      assert.deepEqual(config.hooks[event][0], unrelated.hooks[event][0]);
    }
    assert.deepEqual(await installedAutomaticContinuity(project, "python3", "claude"), {ok:true,value:true});
    await wireAutomaticContinuity(project, "python3", "claude");
    assert.equal(await readFile(path, "utf8"), bytes);
    await assert.rejects(readFile(join(project, ".codex", "hooks.json")));
  });
