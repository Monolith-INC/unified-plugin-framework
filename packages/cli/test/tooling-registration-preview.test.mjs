import { rename } from "node:fs/promises";
import { distributionFiles } from "../dist/distribution.js";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { run } from "../dist/index.js";
import { orientationGroups } from "../dist/tooling-orientation.js";
import { continuityGroups } from "../dist/tooling-continuity.js";
import { maksGroups, maksPath } from "../dist/tooling-runtime.js";
const testPython=process.platform==="win32"?"python":"python3.12";

test("expected MCP servers reflect selection and registry availability", async () => {
  const root = await mkdtemp(join(tmpdir(), "expected-mcp-"));
  await Promise.all([".upf-tools", ".codex", ".claude"].map((dir) => mkdir(join(root, dir))));
  const plan = { hosts: ["codex", "claude"], python: testPython, workflows: ["project-tracking", "implementation", "discovery"], pluginRoots: [], consent: { codexQuestions: true }, knowledge: { knowledgeRoot: "knowledge", documentMode: "shared", docsRoot: "docs", vaultRoot: "docs" } };
  const preview = async () => {
    const output = [];
    assert.equal(await run(["project", "registration-preview", "--python", testPython, "--project", root], { out: (line) => output.push(line), err: (line) => output.push(line), cwd: () => root, claudeState: () => root }), 0);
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
  if (process.platform === "linux") assert.ok(present.expectations.some((item) => item.host === "claude" && item.name === "agentic-orchestrator" && item.state === "present" && item.ownerVerified === false));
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
  const plan = JSON.stringify({ hosts: ["codex", "claude"], python: testPython, workflows: ["continuity", "knowledge"], pluginRoots: [], knowledge: { knowledgeRoot: "knowledge", documentMode: "shared", docsRoot: "docs", vaultRoot: "docs" } });
  const preview = async () => {
    const output = [];
    assert.equal(await run(["project", "registration-preview", "--python", testPython, "--project", root], { out: (line) => output.push(line), err: (line) => output.push(line), cwd: () => root, claudeState: () => root }), 0);
    return JSON.parse(output[0]).value.expectedHooks;
  };
  assert.deepEqual(await preview(), { status: "unavailable", expectations: [] });
  await writeFile(planPath, "{");
  assert.deepEqual(await preview(), { status: "unavailable", expectations: [] });
  await writeFile(planPath, plan);
  const orientation = orientationGroups(root, testPython);
  const continuity = continuityGroups(root, testPython, "claude");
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
  assert.equal(expected.expectations.find(item=>item.host==="codex"&&item.name==="knowledge"&&item.event==="Stop").ownerVerified,false);
  assert.equal(expected.expectations.find(item=>item.host==="claude"&&item.name==="continuity"&&item.event==="Stop").ownerVerified,false);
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
  const code = await run(["project", "registration-preview", "--python", testPython, "--project", root], { out: (line) => output.push(line), err: (line) => output.push(line), cwd: () => root, claudeState: () => root });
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
  // Use the unambiguous forward-slash spelling that the preview accepts on either OS.
  const hook = `'${join(root, ".upf-tools/bin/maks").replaceAll("\\","/")}' orient secret-value`;
  const settings = JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: "command", command: hook, timeout: 10 }, { type: "command", command: "node x; secret-value", timeout: 5 }] }] } });
  const config = JSON.stringify({ mcpServers: { test: { command: "python3", args: ["-I", runtime, root, "secret-value", join(root, review), join(root, continuity), join(root, review.replace("0.6.0", "invalid")), `/outside/${continuity}`] } } });
  await writeFile(join(root, ".claude/settings.local.json"), settings);
  await writeFile(join(root, ".mcp.json"), config);
  const output = [];
  await run(["project", "registration-preview", "--python", testPython, "--project", root], { out: (line) => output.push(line), err: (line) => output.push(line), cwd: () => root, claudeState: () => root });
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
    assert.equal(await run(["project", "registration-preview", "--python", testPython, "--project", root], { out: (line) => output.push(line), err: (line) => output.push(line), cwd: () => root, claudeState: () => root }), 0);
    return JSON.parse(output[0]).value;
  };
  await writeFile(config, before + added);
  await writeFile(receipt, JSON.stringify({ schema_version: 1, config_edit: { action: "append", before, after: before + added } }));
  const report = await preview();
  assert.deepEqual(report.entries.map((entry) => entry.decision), ["uncertain", "owner"]);
  for (const hooks of [{}, { Stop: "invalid" }]) {
    await writeFile(join(root, ".codex/hooks.json"), JSON.stringify({ hooks }));
    const mixed = await preview();
    assert.equal(mixed.competingHookFormatSources.length, 2);
    assert.ok(mixed.entries.every((entry) => entry.decision === "uncertain"));
  }
  await writeFile(join(root, ".codex/hooks.json"), JSON.stringify({}));
  assert.equal((await preview()).competingHookFormatSources.length, 0);
  await writeFile(config, before + added + added);
  const duplicates = await preview();
  assert.deepEqual(duplicates.duplicateIndexes, [[1, 2]]);
  assert.ok(duplicates.entries.every((entry) => entry.decision === "uncertain"));
  await writeFile(config, before + added);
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

test("Review receipt retains unique modified handler identity", async () => {
  const root = await mkdtemp(join(tmpdir(), "review-modified-"));
  await mkdir(join(root, ".codex"));
  const config = join(root, ".codex/config.toml");
  const original = '[[hooks.PreToolUse]]\nmatcher = "Bash"\nhooks = [{ type = "command", command = "private-command", timeout = 10 }]\n';
  await writeFile(join(root, ".codex/mcrt-codex-review-adapter-install.json"), JSON.stringify({ schema_version: 1, config_edit: { action: "append", before: "", after: original } }));
  const preview = async (content) => {
    await writeFile(config, content);
    const output = [];
    assert.equal(await run(["project", "registration-preview", "--python", testPython, "--project", root], { out: (line) => output.push(line), err: (line) => output.push(line), cwd: () => root, claudeState: () => root }), 0);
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
  await writeFile(join(root, ".codex/mcrt-codex-review-adapter-install.json"), JSON.stringify({ schema_version: 1, config_edit: { action: "append", before: "", after: original + original.replace("timeout = 10", "timeout = 11") } }));
  assert.deepEqual(await preview(changed), ["uncertain"]);
  await writeFile(join(root, ".codex/hooks.json"), JSON.stringify({ hooks: { Stop: [] } }));
  assert.deepEqual(await preview(changed), ["uncertain"]);
});

test("unverified external Continuity receipt is not proof of ownership and does not disclose its path", async () => {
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
    assert.deepEqual(report.entries.filter((item) => item.host === host).map((item) => item.decision), ["uncertain", "uncertain"]);
    assert.equal(await readFile(join(root, file), "utf8"), config);
    assert.equal(await readFile(join(root, `.agent-continuity/project-hooks-${host}.json`), "utf8"), marker);
    if (host === "codex") {
      const toml = join(root, ".codex/config.toml");
      await writeFile(toml, "[");
      const conflict = await preview();
      assert.equal(conflict.codexHookRegistry.status, "unavailable");
      assert.ok(conflict.entries.filter((item) => item.host === host).every((item) => item.decision === "uncertain"));
      await rename(toml, join(root, "malformed-toml-backup"));
    }
    await writeFile(join(root, file), JSON.stringify({ hooks: { SessionStart: [{ hooks: [...entry.hooks, ...entry.hooks] }] } }));
    const repeatedHandlers = await preview();
    assert.ok(repeatedHandlers.entries.filter((item) => item.host === host).every((item) => item.decision === "uncertain"));
    await writeFile(join(root, file), JSON.stringify({ hooks: { SessionStart: [entry, entry], Stop: [{ hooks: [{ type: "command", command: "changed" }] }] } }));
    assert.ok((await preview()).entries.filter((item) => item.host === host).every((item) => item.decision === "uncertain"));
    await writeFile(join(root, `.agent-continuity/project-hooks-${host}.json`), JSON.stringify({ schema: 1, host, root: "../foreign", entry }));
    assert.equal((await preview()).continuityReceipts.find((item) => item.path.endsWith(`${host}.json`)).status, "malformed");
  }
});

test("preview reports malformed structures without disclosing their contents", async () => {
  const root = await mkdtemp(join(tmpdir(), "malformed-registration-"));
  await mkdir(join(root, ".claude"));
  await writeFile(join(root, ".claude/settings.json"), JSON.stringify({ hooks: { SecretEvent: [null, { hooks: [null, { type: "command", command: "node" }] }], Other: "private" } }));
  await writeFile(join(root, ".mcp.json"), JSON.stringify({ mcpServers: { secret: null, valid: { command: "node" } } }));
  const output = [];
  assert.equal(await run(["project", "registration-preview", "--python", "python3", "--project", root], { out: (line) => output.push(line), err: (line) => output.push(line), cwd: () => root, claudeState: () => root }), 0);
  const report = JSON.parse(output[0]).value;
  assert.deepEqual(report.unavailable.map((item) => item.part).sort(), ["hook-group", "hook-groups", "hook-handler", "mcp-entry"]);
  assert.ok(report.unavailable.every((item) => item.status === "unavailable"));
  assert.ok(!JSON.stringify(report.unavailable).includes("SecretEvent"));
  assert.ok(report.entries.some((entry) => entry.kind === "hook" && entry.command === "node"));
  assert.ok(report.entries.some((entry) => entry.kind === "mcp" && entry.name === "valid"));
});

test("Claude Knowledge receipt requires an exact written definition and preserves files across previews", async () => {
  const root = await mkdtemp(join(tmpdir(), "knowledge-receipt-"));
  const distribution = join(root, ".upf-tools/distributions/0.99.1");
  const owner = join(distribution, "dependencies/monolithic-code-review-toolkit@0.6.0");
  const adapter = join(owner, "adapters/knowledge");
  await Promise.all([mkdir(join(root, ".claude")), mkdir(adapter, { recursive: true })]);
  await writeFile(join(adapter, "mcrt_knowledge_mcp.py"), "# installed entry\n");
  await mkdir(join(owner, "plugins/monolithic-code-review-toolkit"), { recursive: true });
  await writeFile(join(owner, "plugins/monolithic-code-review-toolkit/plugin.json"), JSON.stringify({ name: "monolithic-code-review-toolkit", version: "0.6.0" }));
  await writeFile(join(distribution, "distribution.json"), JSON.stringify({ format: "upf-distribution/1", version: "0.99.1", plugins: [{ plugin: "monolithic-code-review-toolkit", version: "0.6.0", files: distributionFiles(owner) }] }));
  const receiptPath = join(root, ".claude/mcrt-knowledge-adapter-install.json");
  const configPath = join(root, ".mcp.json");
  const receipt = { schema_version: 1, config_action: "append", config_path: configPath, adapter_root: adapter, knowledge_root: join(root, "knowledge") };
  const entry = { command: "python3.12", args: [join(adapter, "mcrt_knowledge_mcp.py")], env: { MCRT_KNOWLEDGE_ROOT: receipt.knowledge_root } };
  const preview = async () => {
    const output = [];
    assert.equal(await run(["project", "registration-preview", "--python", "python3", "--project", root], { out: (line) => output.push(line), err: (line) => output.push(line), cwd: () => root, claudeState: () => root }), 0);
    return JSON.parse(output[0]).value.entries;
  };
  const config = JSON.stringify({ mcpServers: { "mcrt-knowledge": entry, other: { command: "node" } } });
  const marker = JSON.stringify(receipt);
  await writeFile(configPath, config);
  assert.equal((await preview())[0].decision, "uncertain");
  await writeFile(receiptPath, marker);
  assert.deepEqual((await preview()).map((item) => item.decision), ["owner", "uncertain"]);
  assert.deepEqual((await preview()).map((item) => item.decision), ["owner", "uncertain"]);
  await rename(join(owner, "plugins/monolithic-code-review-toolkit/plugin.json"), join(root, "saved-plugin.json"));
  assert.equal((await preview())[0].decision, "uncertain");
  await rename(join(root, "saved-plugin.json"), join(owner, "plugins/monolithic-code-review-toolkit/plugin.json"));
  const distributionPath = join(distribution, "distribution.json");
  const distributionRecord = await readFile(distributionPath, "utf8");
  await writeFile(join(owner, "plugins/monolithic-code-review-toolkit/plugin.json"), JSON.stringify({ name: "monolithic-code-review-toolkit", version: "0.7.0" }));
  assert.equal((await preview())[0].decision, "uncertain");
  await writeFile(distributionPath, JSON.stringify({ format: "upf-distribution/1", version: "0.99.1", plugins: [{ plugin: "monolithic-code-review-toolkit", version: "0.6.0", files: distributionFiles(owner) }] }));
  assert.equal((await preview())[0].decision, "uncertain");
  await writeFile(join(owner, "plugins/monolithic-code-review-toolkit/plugin.json"), JSON.stringify({ name: "monolithic-code-review-toolkit", version: "0.6.0" }));
  await writeFile(distributionPath, distributionRecord);
  assert.equal(await readFile(configPath, "utf8"), config);
  assert.equal(await readFile(receiptPath, "utf8"), marker);
  await writeFile(receiptPath, JSON.stringify({ ...receipt, config_action: "replace" }));
  assert.equal((await preview())[0].decision, "owner");
  for (const invalid of [{ ...receipt, config_action: "none" }, { ...receipt, config_path: join(root, "elsewhere") }, { ...receipt, adapter_root: join(root, "elsewhere") }, { ...receipt, schema_version: 2 }]) {
    await writeFile(receiptPath, JSON.stringify(invalid));
    assert.equal((await preview())[0].decision, "uncertain");
  }
  await writeFile(receiptPath, "{");
  assert.equal((await preview())[0].decision, "uncertain");
  await writeFile(receiptPath, marker);
  await writeFile(configPath, JSON.stringify({ mcpServers: { "mcrt-knowledge": { ...entry, env: { ...entry.env, EXTRA: "changed" } } } }));
  assert.equal((await preview())[0].decision, "uncertain");
  await writeFile(configPath, JSON.stringify({ mcpServers: {} }));
  assert.deepEqual(await preview(), []);
});

test("orientation writer receipt proves only inserted entries on each host", async () => {
  const { wireOrientation } = await import("../dist/tooling-orientation.js");
  const { registrationPreview } = await import("../dist/tooling-registration-preview.js");
  const base = "/tmp/upf-o1-orientation-tests";
  await mkdir(base, { recursive: true });
  for (const host of ["codex", "claude"]) {
    const root = await mkdtemp(join(base, `${host}-`));
    const registry = host === "codex" ? ".codex/hooks.json" : ".claude/settings.local.json";
    const result = await wireOrientation(root, "python3", host);
    assert.equal(result.ok, true);
    const before = await readFile(join(root, registry), "utf8");
    const report = await registrationPreview(root, "python3");
    assert.deepEqual(report.entries.filter((entry) => entry.host === host && entry.kind === "hook").map((entry) => entry.decision), ["upf", "upf"]);
    assert.equal(await readFile(join(root, registry), "utf8"), before);
    const old = await mkdtemp(join(base, `${host}-existing-`));
    await mkdir(join(old, host === "codex" ? ".codex" : ".claude"));
    const groups = orientationGroups(old, "python3");
    await writeFile(join(old, registry), JSON.stringify({ hooks: Object.fromEntries(groups.map((group) => [group.event, [group.desired]])) }));
    assert.equal((await wireOrientation(old, "python3", host)).ok, true);
    const existing = await registrationPreview(old, "python3");
    assert.deepEqual(existing.entries.filter((entry) => entry.host === host && entry.kind === "hook").map((entry) => entry.decision), ["uncertain", "uncertain"]);
  }
});


test("plan-bearing inline Codex hooks resolve expectations and fail closed on competing input", async () => {
  const root = await mkdtemp(join(tmpdir(), "orientation-plan-toml-"));
  await Promise.all([".upf-tools", ".codex"].map((dir) => mkdir(join(root, dir))));
  const config = join(root, ".codex/config.toml");
  const json = join(root, ".codex/hooks.json");
  await writeFile(join(root, ".upf-tools/setup-plan.json"), JSON.stringify({ hosts: ["codex"], python: testPython, workflows: ["discovery"], pluginRoots: [], consent: {}, knowledge: { knowledgeRoot: "knowledge", documentMode: "shared", docsRoot: "docs", vaultRoot: "docs" } }));
  await writeFile(config, '[[hooks.Stop]]\n[[hooks.Stop.hooks]]\ntype = "command"\ncommand = "sentinel"\n');
  const { wireOrientation } = await import("../dist/tooling-orientation.js");
  const { registrationPreview } = await import("../dist/tooling-registration-preview.js");
  assert.equal((await wireOrientation(root, testPython, "codex")).ok, true);
  const valid = await registrationPreview(root, testPython);
  assert.equal(valid.codexHookRegistry.format, "toml");
  assert.deepEqual(valid.expectedHooks.expectations.map((entry) => entry.state), ["present", "present"]);
  await writeFile(json, "{");
  const malformed = await registrationPreview(root, testPython);
  assert.equal(malformed.codexHookRegistry.status, "unavailable");
  assert.deepEqual(malformed.expectedHooks.expectations.map((entry) => entry.state), ["unavailable", "unavailable"]);
  assert.ok(malformed.entries.every((entry) => entry.decision === "uncertain"));
  await writeFile(json, JSON.stringify({ hooks: {} }));
  const conflict = await registrationPreview(root, testPython);
  assert.equal(conflict.codexHookRegistry.status, "conflict");
  assert.deepEqual(conflict.expectedHooks.expectations.map((entry) => entry.state), ["unavailable", "unavailable"]);
  assert.ok(conflict.entries.every((entry) => entry.decision === "uncertain"));
});

test("orientation receipt cannot attribute unrelated or unsupported group identities", async () => {
  const root = await mkdtemp(join(tmpdir(), "orientation-forged-"));
  await mkdir(join(root, ".codex"));
  const config = join(root, ".codex/hooks.json");
  const sentinel = { matcher: "startup", hooks: [{ type: "command", command: "unrelated", timeout: 10 }] };
  await writeFile(config, JSON.stringify({ hooks: { SessionStart: [sentinel], Stop: [sentinel] } }));
  const { wireOrientation } = await import("../dist/tooling-orientation.js");
  const { registrationPreview } = await import("../dist/tooling-registration-preview.js");
  const { orientationDefinitionDigest } = await import("../dist/tooling-registration-receipts.js");
  const { stableJson } = await import("@agent-plugins/compiler");
  assert.equal((await wireOrientation(root, testPython, "codex")).ok, true);
  const receiptPath = join(root, ".upf-tools/orientation-receipt-codex.json");
  const receipt = JSON.parse(await readFile(receiptPath, "utf8"));
  const definitionDigest = orientationDefinitionDigest(stableJson({ matcher: sentinel.matcher, handler: sentinel.hooks[0] }));
  await writeFile(receiptPath, JSON.stringify({ ...receipt, entries: [{ event: "SessionStart", groupIndex: 0, handlerIndex: 0, definitionDigest }] }));
  assert.ok((await registrationPreview(root, testPython)).entries.every((entry) => entry.decision === "uncertain"));
  await writeFile(receiptPath, JSON.stringify({ ...receipt, entries: [...receipt.entries, { event: "Stop", groupIndex: 0, handlerIndex: 0, definitionDigest }] }));
  assert.ok((await registrationPreview(root, testPython)).entries.every((entry) => entry.decision === "uncertain"));
  await writeFile(receiptPath, JSON.stringify(receipt));
  await writeFile(join(root, ".codex/config.toml"), "[");
  const malformed = await registrationPreview(root, testPython);
  assert.equal(malformed.codexHookRegistry.status, "unavailable");
  assert.ok(malformed.entries.every((entry) => entry.decision === "uncertain"));
});
