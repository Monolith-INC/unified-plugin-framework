import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const bridge = fileURLToPath(new URL("./fixtures/legacy-registration/codex-continuity.py", import.meta.url));
const python = process.platform === "win32" ? "python" : "python3.12";
const revision = "a".repeat(64);
const emptyProgress = { orientation: [], decisions: [], evidence: [], unfinished: [] };

const fixture = async (t, { notes = [], progress = emptyProgress, hasRevision = true, recordedTurn = false, checkpointCode } = {}) => {
  const project = await mkdtemp(join(tmpdir(), "upf-codex-continuity-"));
  t.after(() => rm(project, { recursive: true, force: true }));
  const runtime = join(project, ".upf-tools/plugins/agent-continuity/source/skills/session-continue/scripts/session.py");
  const fixturePath = join(project, "runtime-fixture.json");
  const receiptPath = join(project, "checkpoint.json");
  await mkdir(dirname(runtime), { recursive: true });
  await writeFile(join(project, ".unified-plugin-framework.json"), JSON.stringify({ continuity: { journalRoot: "sessions" } }));
  await writeFile(fixturePath, JSON.stringify({ notes, progress, checkpointCode, recordedTurn, ...(hasRevision ? { revision } : {}) }));
  await writeFile(runtime, [
    "import json, sys",
    "from pathlib import Path",
    "request = json.load(sys.stdin)",
    "project = Path(sys.argv[sys.argv.index('--project') + 1])",
    "fixture = json.loads((project / 'runtime-fixture.json').read_text())",
    "receipt = project / 'checkpoint.json'",
    "if request['operation'] == 'continue':",
    "    events = [{'event': json.loads(receipt.read_text())['event']}] if receipt.exists() else []",
    "    if fixture['recordedTurn']: events.append({'event': {'id': 'codex:stop:finished-turn'}})",
    "    response = {'ok': True, 'session': {'events': events, 'notes': fixture['notes'], 'progress': fixture['progress']}}",
    "    if 'revision' in fixture:",
    "        response['revision'] = fixture['revision']",
    "    assert sys.flags.utf8_mode == 1",
    "    print(json.dumps(response, ensure_ascii=False))",
    "elif fixture.get('checkpointCode'):",
    "    receipt.write_text(json.dumps(request))",
    "    print(json.dumps({'ok': False, 'code': fixture['checkpointCode']}))",
    "    sys.exit(1)",
    "else:",
    "    if receipt.exists(): sys.exit(2)",
    "    receipt.write_text(json.dumps(request))",
    "    print(json.dumps({'ok': True, 'session': {}}))",
  ].join("\n"));
  const run = (event, { host, fields, configDir } = {}) => {
    const input = { cwd: project, session_id: "chat", hook_event_name: event,
      turn_id: "finished-turn", last_assistant_message: "Work finished", ...fields };
    const result = spawnSync(python, ["-I", bridge, project, ...(host ? [host] : [])], { input: JSON.stringify(input), encoding: "utf8",
      env: configDir ? { ...process.env, CLAUDE_CONFIG_DIR: configDir } : process.env });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  const receipt = async () => JSON.parse(await readFile(receiptPath, "utf8"));
  return { run, receipt, project };
};

test("a completed turn carries the read revision and a retry leaves exactly one checkpoint", async (t) => {
  const progress = { ...emptyProgress, decisions: ["Preserve the active decision"] };
  const { run, receipt } = await fixture(t, { progress });
  assert.deepEqual(run("Stop"), {});
  const saved = await receipt();
  assert.equal(saved.expectedRevision, revision);
  assert.deepEqual(saved.event.progress, progress);
  assert.deepEqual(run("Stop"), {});
  assert.deepEqual(await receipt(), saved);
});

test("a stale automatic checkpoint reports that newer progress was kept", async (t) => {
  const { run, receipt } = await fixture(t, { checkpointCode: "stale-revision" });
  assert.match(run("Stop").systemMessage, /newer progress/i);
  assert.equal((await receipt()).expectedRevision, revision);
});

test("a competing checkpoint for the same turn is kept", async (t) => {
  const { run, receipt } = await fixture(t, { checkpointCode: "event-conflict" });
  assert.match(run("Stop").systemMessage, /kept the existing checkpoint/i);
  assert.equal((await receipt()).expectedRevision, revision);
});

test("a runtime without revisions cannot perform an unconditional automatic save", async (t) => {
  const { run, receipt } = await fixture(t, { hasRevision: false, recordedTurn: true });
  assert.match(run("Stop").systemMessage, /upgrade Agent Continuity/i);
  await assert.rejects(receipt, { code: "ENOENT" });
});

test("session start reports missing history even with empty progress", async (t) => {
  const { run } = await fixture(t, { notes: ["history-unavailable"] });
  const result = run("SessionStart");
  assert.match(result.systemMessage, /could not recover.*history/i);
  assert.match(result.hookSpecificOutput.additionalContext, /could not recover.*history/i);
});

test("session start reports partial recovery and keeps the readable context", async (t) => {
  const { run } = await fixture(t, {
    notes: ["restored-readable-history"],
    progress: { ...emptyProgress, unfinished: ["Verificar a versão — 日本語"] },
  });
  const result = run("SessionStart");
  assert.match(result.systemMessage, /readable history/i);
  assert.match(result.hookSpecificOutput.additionalContext, /Verificar a versão — 日本語/);
});

test("a normal fresh session emits no recovery warning", async (t) => {
  const { run } = await fixture(t);
  assert.deepEqual(run("SessionStart"), {});
});

test("Claude Stop uses the persisted assistant ID and does not copy transcript text", async (t) => {
  const { run, receipt, project } = await fixture(t);
  const configDir = join(project, "claude-test");
  const sessions = join(configDir, "projects", "work");
  const chat = "a14ac521-7545-4a37-93c2-0ff039111222";
  const id = "a14ac521-7545-4a37-93c2-0ff039111223";
  const path = join(sessions, chat + ".jsonl");
  await mkdir(sessions, { recursive: true });
  await writeFile(path, [
    JSON.stringify({type:"assistant", sessionId:chat, uuid:id, message:{content:"Synthetic private marker"}}),
    JSON.stringify({type:"assistant", sessionId:chat, uuid:chat, isSidechain:true}),
    JSON.stringify({type:"summary"}),
  ].join("\n"));
  const fields = { session_id: chat, turn_id: undefined, transcript_path: path };
  assert.deepEqual(run("Stop", { host:"claude", configDir, fields:{...fields, stop_hook_active:true} }), {});
  assert.deepEqual(run("Stop", { host:"claude", configDir, fields:{...fields, transcript_path:join(project, chat+".jsonl")} }), {});
  await assert.rejects(receipt, { code:"ENOENT" });
  assert.deepEqual(run("Stop", { host:"claude", configDir, fields }), {});
  const saved = await receipt();
  assert.equal(saved.event.id, "claude:stop:" + id);
  assert.equal(saved.expectedRevision, revision);
  assert.ok(!JSON.stringify(saved).includes("Synthetic private marker"));
  assert.deepEqual(run("Stop", { host:"claude", configDir, fields }), {});
  assert.deepEqual(await receipt(), saved);
});
