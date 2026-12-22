import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { run } from "../dist/index.js";
import { orientationGroups } from "../dist/tooling-orientation.js";
import { continuityGroups } from "../dist/tooling-continuity.js";
import { maksGroups, maksPath } from "../dist/tooling-runtime.js";

test("expected MCP servers reflect selection and registry availability", async () => {
  const root = await mkdtemp(join(tmpdir(), "expected-mcp-"));
  await Promise.all([".upf-tools", ".codex", ".claude"].map((dir) => mkdir(join(root, dir))));
  const plan = { hosts: ["codex", "claude"], python: "python3.12", workflows: ["project-tracking", "implementation", "discovery"], pluginRoots: [], consent: { codexQuestions: true }, knowledge: { knowledgeRoot: "knowledge", documentMode: "shared", docsRoot: "docs", vaultRoot: "docs" } };
  const preview = async () => {
    const output = [];
    assert.equal(await run(["project", "registration-preview", "--python", "python3.12", "--project", root], { out: (line) => output.push(line), err: (line) => output.push(line), cwd: () => root, claudeState: () => root }), 0);
    return JSON.parse(output[0]).value.expectedMcp;
  };
  const planPath = join(root, ".upf-tools/setup-plan.json");
  await writeFile(planPath, JSON.stringify(plan));
  const initial = await preview();
  assert.equal(initial.status, "available");
  assert.ok(initial.expectations.some((item) => item.name === "upf_discovery" && item.state === "missing"));
  if (process.platform === "linux") assert.equal(initial.expectations.filter((item) => item.name === "agentic-orchestrator").length, 2);
  const config = '[mcp_servers.upf_discovery]\ncommand = "node"\n';
  const mcp = JSON.stringify({ mcpServers: { "agentic-orchestrator": { command: "node" } } });
  await writeFile(join(root, ".codex/config.toml"), config);
  await writeFile(join(root, ".mcp.json"), mcp);
  const present = await preview();
  assert.ok(present.expectations.some((item) => item.name === "upf_discovery" && item.state === "present"));
  if (process.platform === "linux") assert.ok(present.expectations.some((item) => item.host === "claude" && item.name === "agentic-orchestrator" && item.state === "present"));
  assert.equal(await readFile(join(root, ".codex/config.toml"), "utf8"), config);
  assert.equal(await readFile(join(root, ".mcp.json"), "utf8"), mcp);
  await writeFile(join(root, ".codex/config.toml"), "[");
  assert.ok((await preview()).expectations.some((item) => item.host === "codex" && item.state === "unavailable"));
  await writeFile(planPath, JSON.stringify({ ...plan, workflows: ["continuity"], consent: {} }));
  assert.deepEqual(await preview(), { status: "available", expectations: [] });
});

test("preview identifies expected groups without changing configuration", async () => {
  const root = await mkdtemp(join(tmpdir(), "expected-registration-"));
  await Promise.all([".upf-tools", ".codex", ".claude"].map((dir) => mkdir(join(root, dir))));
  const planPath = join(root, ".upf-tools/setup-plan.json");
  const plan = JSON.stringify({ hosts: ["codex", "claude"], python: "python3.12", workflows: ["continuity", "knowledge"], pluginRoots: [], knowledge: { knowledgeRoot: "knowledge", documentMode: "shared", docsRoot: "docs", vaultRoot: "docs" } });
  const preview = async () => {
    const output = [];
    assert.equal(await run(["project", "registration-preview", "--python", "python3.12", "--project", root], { out: (line) => output.push(line), err: (line) => output.push(line), cwd: () => root, claudeState: () => root }), 0);
    return JSON.parse(output[0]).value.expectedHooks;
  };
  assert.deepEqual(await preview(), { status: "unavailable", expectations: [] });
  await writeFile(planPath, "{");
  assert.deepEqual(await preview(), { status: "unavailable", expectations: [] });
  await writeFile(planPath, plan);
  const orientation = orientationGroups(root, "python3.12");
  const continuity = continuityGroups(root, "python3.12", "claude");
  const knowledge = maksGroups(maksPath(root));
  const codex = JSON.stringify({ hooks: { SessionStart: [{ matcher: "", hooks: [{ type: "command", command: "unrelated" }] }], UserPromptSubmit: [orientation.find((group) => group.event === "UserPromptSubmit").desired], Stop: [knowledge.find((group) => group.event === "Stop").desired] } });
  const claude = JSON.stringify({ hooks: { Stop: [continuity.find((group) => group.event === "Stop").desired] } });
  const files = { ".codex/hooks.json": codex, ".claude/settings.local.json": claude };
  await Promise.all(Object.entries(files).map(([path, content]) => writeFile(join(root, path), content)));
  const expected = await preview();
  const state = (host, name, event) => expected.expectations.find((item) => item.host === host && item.name === name && item.event === event).state;
  assert.equal(expected.status, "available");
  assert.equal(state("codex", "orientation", "SessionStart"), "missing");
  assert.equal(state("codex", "orientation", "UserPromptSubmit"), "present");
  assert.equal(state("codex", "knowledge", "Stop"), "present");
  assert.equal(state("claude", "continuity", "Stop"), "present");
  await Promise.all(Object.entries(files).map(async ([path, content]) => assert.equal(await readFile(join(root, path), "utf8"), content)));
  assert.equal(await readFile(planPath, "utf8"), plan);
  await writeFile(join(root, ".codex/hooks.json"), JSON.stringify({ hooks: { SessionStart: "invalid" } }));
  assert.equal((await preview()).expectations.find((item) => item.host === "codex" && item.name === "orientation" && item.event === "SessionStart").state, "unavailable");
});

test("preview reports ordered registrations without exposing commands or changing files", async () => {
  const root = await mkdtemp(join(tmpdir(), "registration-preview-"));
  await mkdir(join(root, ".codex"));
  await mkdir(join(root, ".claude"));
  const files = {
    ".codex/hooks.json": JSON.stringify({ hooks: { Stop: [{ matcher: "secret-matcher", hooks: [{ command: "secret-hook" }, { command: "other-secret" }] }] } }),
    ".codex/config.toml": '[hooks]\nStop = []\n[mcp_servers.example]\ncommand = "node"\nargs = ["secret-arg"]\n',
    ".claude/settings.local.json": JSON.stringify({ hooks: { Stop: [{ matcher: "", hooks: [{ command: "claude-secret" }] }] } }),
    ".mcp.json": JSON.stringify({ mcpServers: { example: { command: "/secret/path", args: ["secret-arg"], env: { KEY: "secret-env" } } } }),
  };
  await Promise.all(Object.entries(files).map(([name, content]) => writeFile(join(root, name), content)));
  const output = [];
  const code = await run(["project", "registration-preview", "--python", "python3.12", "--project", root], { out: (line) => output.push(line), err: (line) => output.push(line), cwd: () => root, claudeState: () => root });
  assert.equal(code, 0);
  assert.doesNotMatch(output[0], /secret/);
  const report = JSON.parse(output[0]).value;
  assert.deepEqual(report.entries.filter((entry) => entry.host === "codex" && entry.kind === "hook").map((entry) => entry.handlerIndex), [0, 1]);
  assert.deepEqual(report.duplicateIndexes, []);
  assert.equal(report.competingHookFormatSources.length, 2);
  assert.ok(report.entries.some((entry) => entry.host === "claude" && entry.kind === "mcp"));
  assert.ok(report.entries.every((entry) => entry.decision === "uncertain"));
  assert.ok(report.sources.some((source) => source.status === "absent"));
  await Promise.all(Object.entries(files).map(async ([name, content]) => assert.equal(await readFile(join(root, name), "utf8"), content)));
});

test("preview exposes only allowlisted runtime tokens in order", async () => {
  const root = await mkdtemp(join(tmpdir(), "registration-safe-"));
  await mkdir(join(root, ".codex"));
  await mkdir(join(root, ".claude"));
  const runtime = join(root, ".upf-tools/native-codex-workflows/0.5.32/scripts/orchestrator/run_mcp_server.py");
  const review = ".upf-tools/distributions/0.14.10/dependencies/monolithic-code-review-toolkit@0.6.0/adapters/codex/mcrt_review_hook.py";
  const continuity = ".upf-tools/distributions/0.14.10/dependencies/agent-continuity@0.15.0/skills/session-continue/scripts/lifecycle.py";
  const hook = `'${join(root, ".upf-tools/bin/maks")}' orient secret-value`;
  const settings = JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: "command", command: hook, timeout: 10 }, { type: "command", command: "node x; secret-value", timeout: 5 }] }] } });
  const config = JSON.stringify({ mcpServers: { test: { command: "python3", args: ["-I", runtime, root, "secret-value", join(root, review), join(root, continuity), join(root, review.replace("0.6.0", "invalid")), `/outside/${continuity}`] } } });
  await writeFile(join(root, ".claude/settings.local.json"), settings);
  await writeFile(join(root, ".mcp.json"), config);
  const output = [];
  await run(["project", "registration-preview", "--python", "python3.12", "--project", root], { out: (line) => output.push(line), err: (line) => output.push(line), cwd: () => root, claudeState: () => root });
  assert.doesNotMatch(output[0], /secret-value/);
  const entries = JSON.parse(output[0]).value.entries;
  const hooks = entries.filter((entry) => entry.host === "claude" && entry.kind === "hook");
  assert.equal(hooks[0].command, "<project>/.upf-tools/bin/maks");
  assert.deepEqual(hooks[0].arguments, ["orient", "[redacted]"]);
  assert.equal(hooks[1].command, "[redacted]");
  assert.equal(hooks[1].timeout, 5);
  const server = entries.find((entry) => entry.kind === "mcp");
  assert.deepEqual(server.arguments, ["-I", "<project>/.upf-tools/native-codex-workflows/0.5.32/scripts/orchestrator/run_mcp_server.py", "<project>", "[redacted]", `<project>/${review}`, `<project>/${continuity}`, "[redacted]", "[redacted]"]);
  assert.equal(await readFile(join(root, ".claude/settings.local.json"), "utf8"), settings);
  assert.equal(await readFile(join(root, ".mcp.json"), "utf8"), config);
});

test("Review receipt proves only unique new TOML hooks with exact current definitions", async () => {
  const root = await mkdtemp(join(tmpdir(), "review-receipt-"));
  await mkdir(join(root, ".codex"));
  const before = '[[hooks.PreToolUse]]\nmatcher = "old"\nhooks = [{ command = "old" }]\n';
  const added = '[[hooks.PreToolUse]]\nmatcher = "new"\nhooks = [{ command = "new" }]\n';
  const config = join(root, ".codex/config.toml");
  const receipt = join(root, ".codex/mcrt-codex-review-adapter-install.json");
  const preview = async () => {
    const output = [];
    assert.equal(await run(["project", "registration-preview", "--python", "python3.12", "--project", root], { out: (line) => output.push(line), err: (line) => output.push(line), cwd: () => root, claudeState: () => root }), 0);
    return JSON.parse(output[0]).value;
  };
  await writeFile(config, before + added);
  await writeFile(receipt, JSON.stringify({ schema_version: 1, config_edit: { action: "append", before, after: before + added } }));
  const report = await preview();
  assert.deepEqual(report.entries.map((entry) => entry.decision), ["uncertain", "owner"]);
  assert.equal(report.reviewReceipt.status, "parsed");
  assert.equal(await readFile(config, "utf8"), before + added);
  await writeFile(config, before + added.replace('command = "new"', 'command = "changed"'));
  assert.ok((await preview()).entries.every((entry) => entry.decision === "uncertain"));
  await writeFile(receipt, "{");
  assert.equal((await preview()).reviewReceipt.status, "malformed");
  await writeFile(receipt, JSON.stringify({ schema_version: 1, config_edit: { action: "append", before, after: before + added } }));
  await writeFile(config, before + added.replaceAll("PreToolUse", "PostToolUse"));
  assert.ok((await preview()).entries.every((entry) => entry.decision === "uncertain"));
});

test("Review receipt identifies only uniquely anchored modified handlers", async () => {
  const root = await mkdtemp(join(tmpdir(), "review-modified-"));
  await mkdir(join(root, ".codex"));
  const config = join(root, ".codex/config.toml");
  const original = '[[hooks.PreToolUse]]\nmatcher = "Bash"\nhooks = [{ type = "command", command = "private-command", timeout = 10 }]\n';
  await writeFile(join(root, ".codex/mcrt-codex-review-adapter-install.json"), JSON.stringify({ schema_version: 1, config_edit: { action: "append", before: "", after: original } }));
  const preview = async (content) => {
    await writeFile(config, content);
    const output = [];
    assert.equal(await run(["project", "registration-preview", "--python", "python3.12", "--project", root], { out: (line) => output.push(line), err: (line) => output.push(line), cwd: () => root, claudeState: () => root }), 0);
    assert.equal(await readFile(config, "utf8"), content);
    assert.doesNotMatch(output[0], /private-command/);
    return JSON.parse(output[0]).value.entries.map((entry) => entry.decision);
  };
  assert.deepEqual(await preview(original), ["owner"]);
  const changed = original.replace("timeout = 10", "timeout = 20");
  assert.deepEqual(await preview(changed), ["modified"]);
  assert.deepEqual(await preview(changed.replace("private-command", "other")), ["uncertain"]);
  assert.deepEqual(await preview(changed.replace("Bash", "other")), ["uncertain"]);
  assert.deepEqual(await preview(changed + changed), ["uncertain", "uncertain"]);
  await writeFile(join(root, ".codex/hooks.json"), JSON.stringify({ hooks: { Stop: [] } }));
  assert.deepEqual(await preview(changed), ["uncertain"]);
});

test("Continuity receipt proves only scoped unique live groups without disclosure or writes", async () => {
  const root = await mkdtemp(join(tmpdir(), "continuity-receipt-"));
  await Promise.all([".codex", ".claude", ".agent-continuity", "journal"].map((dir) => mkdir(join(root, dir))));
  const preview = async () => {
    const output = [];
    assert.equal(await run(["project", "registration-preview", "--python", "python3", "--project", root], { out: (line) => output.push(line), err: (line) => output.push(line), cwd: () => root, claudeState: () => root }), 0);
    assert.doesNotMatch(output[0], /secret-lifecycle/);
    return JSON.parse(output[0]).value;
  };
  for (const [host, file] of [["codex", ".codex/hooks.json"], ["claude", ".claude/settings.local.json"]]) {
    const command = `python3 /secret-lifecycle/skills/session-continue/scripts/lifecycle.py --project ${root} --root journal --host ${host}`;
    const entry = { hooks: [{ type: "command", command }] };
    const marker = JSON.stringify({ schema: 1, host, root: "journal", entry });
    const config = JSON.stringify({ hooks: { SessionStart: [entry], Stop: [entry] } });
    await writeFile(join(root, `.agent-continuity/project-hooks-${host}.json`), marker);
    await writeFile(join(root, file), config);
    const report = await preview();
    assert.deepEqual(report.entries.filter((item) => item.host === host).map((item) => item.decision), ["owner", "owner"]);
    assert.equal(await readFile(join(root, file), "utf8"), config);
    assert.equal(await readFile(join(root, `.agent-continuity/project-hooks-${host}.json`), "utf8"), marker);
    await writeFile(join(root, file), JSON.stringify({ hooks: { SessionStart: [entry, entry], Stop: [{ hooks: [{ type: "command", command: "changed" }] }] } }));
    assert.ok((await preview()).entries.filter((item) => item.host === host).every((item) => item.decision === "uncertain"));
    await writeFile(join(root, `.agent-continuity/project-hooks-${host}.json`), JSON.stringify({ schema: 1, host, root: "../foreign", entry }));
    assert.equal((await preview()).continuityReceipts.find((item) => item.path.endsWith(`${host}.json`)).status, "malformed");
  }
});
