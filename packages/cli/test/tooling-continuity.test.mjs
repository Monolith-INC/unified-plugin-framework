import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile, cp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { continuityJournalReady } from "../dist/tooling-continuity.js";
import { fileURLToPath } from "node:url";

const ownerSource=process.env.UPF_TEST_CONTINUITY_SOURCE;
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
  if(workflow==="continuity"&&ownerSource){
    const staged=join(project,".upf-tools/plugins/agent-continuity/source");
    await mkdir(staged,{recursive:true});
    await cp(join(ownerSource,"scripts"),join(staged,"scripts"),{recursive:true});
    await cp(join(ownerSource,"skills"),join(staged,"skills"),{recursive:true});
  }
  const state=await mkdtemp(join(tmpdir(),"upf-continuity-test-state-"));
  const apply = async (python = "python3.12") => {
    await writeFile(plan, JSON.stringify({
      host: "codex", python, workflows: [workflow], pluginRoots: [],
      steps: ["knowledge-server"],
      knowledge: { knowledgeRoot: "knowledge", documentMode: "shared", docsRoot: "docs", vaultRoot: "docs" },
    }));
    const result = spawnSync(process.execPath,
      [cli, "project", "bootstrap", "--input", plan, "--project", project, "--apply"], { encoding: "utf8",env:{...process.env,XDG_STATE_HOME:state} });
    assert.ok(result.stdout, result.stderr);
    return { code: result.status, ...JSON.parse(result.stdout) };
  };
  return { path, apply };
};

test("Codex native Continuity setup appends both hooks and preserves bytes on re-entry",
  { skip: process.platform === "win32" || !ownerSource }, async () => {
    const { path, apply } = await setup("continuity");
    assert.equal((await apply()).value.tooling.status, "ready");
    const installed = await readFile(path, "utf8");
    const { hooks } = JSON.parse(installed);
    assert.deepEqual(hooks.SessionStart.slice(0, 1), unrelated.hooks.SessionStart);
    assert.deepEqual(hooks.Stop.slice(0, 1), unrelated.hooks.Stop);
    assert.deepEqual(hooks.PreToolUse, unrelated.hooks.PreToolUse);
    assert.equal(hooks.SessionStart.length, 3);
    assert.equal(hooks.Stop.length, 2);
    assert.equal(hooks.SessionStart[1].matcher, undefined);
    assert.equal(hooks.Stop[1].matcher, undefined);
    assert.match(hooks.Stop[1].hooks[0].command, /skills\/session-continue\/scripts\/lifecycle\.py/);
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
    assert.deepEqual(hooks,unrelated.hooks);
  });

test("reinstalling with another Python path preserves owner-managed hook commands",
  { skip: process.platform === "win32" || !ownerSource }, async () => {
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
    assert.equal(after.Stop[1].hooks[0].command,before.Stop[1].hooks[0].command);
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

// Native Claude lifecycle, permissions and unrelated groups are exercised in tooling-owner-continuity.test.mjs.


test("fresh project without configured journal root hands off rather than reporting ownership conflict",async()=>{
  const {readContinuityRoot}=await import("../dist/tooling-owner-continuity.js");
  const testPython=process.platform==="win32"?"python":"python3.12";
  const project=await mkdtemp(join(tmpdir(),"upf-continuity-fresh-root-"));
  const path=join(project,".unified-plugin-framework.json");
  for(const settings of [{schemaVersion:1},{schemaVersion:1,continuity:{}}]){
    await writeFile(path,JSON.stringify(settings));
    assert.equal((await readContinuityRoot(project,testPython)).error.code,"continuity-setup-needed");
  }
  for(const settings of [{continuity:null},{continuity:{journalRoot:"../outside"}},{continuity:{journalRoot:null}}]){
    await writeFile(path,JSON.stringify(settings));
    assert.equal((await readContinuityRoot(project,testPython)).error.code,"continuity-owner-conflict");
  }
  await writeFile(path,"{");
  assert.equal((await readContinuityRoot(project,testPython)).error.code,"continuity-owner-conflict");
});
