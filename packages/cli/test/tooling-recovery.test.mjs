import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { RECOVERY_CODES, UNEXPECTED, exitCodeOf, headlessDiscovery, recoveryFor } from "../dist/tooling-recovery.js";

const expected = {
  auto: ["network-unavailable", "checksum-mismatch", "python-missing", "invalid-saved-plan", "stale-lock", "write-busy", "host-cli-missing", "tool-timeout", "tool-command-failed", "partial-step", "dependency-fetch", "knowledge-discovery-needed", "tooling-missing", "host-unavailable", "host-skill-errors", "host-activation-needed", "tooling-storage"],
  "hand-off": ["review-setup-needed", "continuity-setup-needed"],
  "user-action": ["native-review-rejected", "workflows-owner-unqualified", "workflow-unavailable", "host-sign-in-needed", "azure-desktop-sign-in", "azure-item-required", "knowledge-catalog-unavailable", "tracker-attention", "authentication-needed", "connection-unavailable", "tracker-error", "outcome-unknown", "invalid-reply", "invalid-scope", "setup-needed", "invalid-pagination", "invalid-parent", "invalid-request", "not-found", "outside-project", "unmapped-kind", "unmapped-state", "unsupported-operation"],
  stop: ["retired-tracker", "checkpoint-conflict", "platform-unsupported", "extractor-missing", "unsupported-runtime", "invalid-settings", "write-denied", "storage-error", "project-busy", "state-conflict", "activation-incomplete", "invalid-json", "unreadable-input", "usage", "answers-required", "invalid-bootstrap", "missing-workflow-dependency", "bootstrap-request-unverified", "host-required", "distribution-incomplete", "handoff-storage", "handoff-state-access", "handoff-evidence-missing", "handoff-task-uncertain", "upgrade-state-access", "upgrade-evidence-missing", "upgrade-plan-conflict", "upgrade-owner-required", "owner-migration-restored", "missing-input"],
  preserve: ["review-owner-conflict", "review-owner-source", "owner-registration-pending", "owner-verification-failed", "owner-capability-unavailable", "continuity-owner-conflict", "continuity-owner-script-unverified", "continuity-hooks-disabled", "owner-migration-shared-registry", "owner-migration-approval-required", "knowledge-owner-conflict", "knowledge-owner-script-unverified", "host-configuration-conflict", "settings-changed", "unsupported-settings", "symlink-escape", "modified-file", "unmanaged-file", "active-skill-drift", "skill-backup-conflict", "handoff-evidence-conflict", "upgrade-evidence-conflict", "owner-migration-conflict", "dependency-fetch-mismatch", "dependency-source", "dependency-pin", "dependency-binding", "artifact-conflict", "backlog-artifacts-conflict", "bmad-output-conflict", "create-request-conflict", "invalid-local-store", "invalid-codex-config"],
};
const ownerMigrationRecovery = {
  "owner-migration-conflict": ["preserve", /Preserve the live lifecycle configuration and the legacy backup.*Reconcile the registrations/],
  "owner-migration-restored": ["stop", /verified legacy configuration was restored.*Resolve the owner installer failure/],
  "upgrade-owner-required": ["stop", /original accepted plan with the owner migration adapter.*Preserve the private upgrade journal/],
};

test("discovery runs zero-MCP stdlib query.py curate without legacy MCP servers", () => {
  const input = { project: "/repo with spaces", python: "python3.12", queryScript: "/repo with spaces/.upf-tools/plugins/monolithic-agent-knowledge-store/source/scripts/query.py", isolatedDirectory: "/isolated/session", knowledgeRoot: "/repo with spaces/Project_Knowledge" };
  const codex = headlessDiscovery("codex", input);
  assert.equal(codex[codex.indexOf("-C") + 1], input.project);
  assert.ok(codex.includes("--ignore-user-config"));
  assert.ok(!codex.some((arg) => arg.includes("mcp_servers.")));
  assert.match(codex.at(-1), /"python3\.12" -B "[^"]+query\.py" curate --project/);
  assert.match(codex.at(-1), /"python3\.12" -B "[^"]+query\.py" catalog --project/);
  assert.match(codex.at(-1), /Do not run `query\.py setup`/);
  const claude = headlessDiscovery("claude", input);
  assert.ok(!claude.includes("--strict-mcp-config"));
  assert.equal(claude[claude.indexOf("--add-dir") + 1], input.project);
  assert.equal(claude[claude.indexOf("--allowedTools") + 1], "Read,Glob,Grep,Bash");
  assert.match(claude.at(-1), /query\.py" curate --project/);
});

test("uncompleted knowledge discovery has the first-session hand-off and exit code 2", () => {
  const { onFailure } = recoveryFor("knowledge-content", "knowledge-discovery-needed");
  assert.equal(onFailure.class, "hand-off");
  assert.equal(exitCodeOf(onFailure.class), 2);
  assert.match(onFailure.instruction, /Use the project-bootstrap skill to finish setup/);
});

test("each recovery has its approved class, exit and bounded fallback", () => {
  assert.deepEqual([...RECOVERY_CODES].sort(), Object.values(expected).flat().sort());
  Object.entries(expected).forEach(([kind, codes]) => codes.forEach((code) => {
    const entry = recoveryFor("settings", code);
    assert.equal(entry.class, kind, code);
    assert.equal(exitCodeOf(entry.class), { auto: 0, "hand-off": 2, "user-action": 2, stop: 1, preserve: 1 }[kind], code);
    assert.ok(entry.onFailure.instruction.length > 0, code);
    assert.ok(Number.isInteger(entry.attempts) && entry.attempts >= 0, code);
    assert.notEqual(entry.onFailure.class, "auto", code);
  }));
  assert.equal(recoveryFor("settings", "not-a-known-failure"), UNEXPECTED);
});

test("owner migration stops with specific recovery for each setup error", () => {
  Object.entries(ownerMigrationRecovery).forEach(([code, [kind, instruction]]) => {
    const entry = recoveryFor("launcher", code);
    assert.equal(entry.class, kind, code);
    assert.equal(entry.onFailure.class, kind, code);
    assert.equal(exitCodeOf(kind), 1, code);
    assert.deepEqual(entry.action, { kind: "none" }, code);
    assert.equal(entry.attempts, 0, code);
    assert.match(entry.onFailure.instruction, instruction, code);
  });
});

test("an invalid Discovery selection requires a corrected accepted plan, not an automatic retry", () => {
  const entry = recoveryFor("launcher", "missing-workflow-dependency");
  assert.equal(entry.class, "stop");
  assert.equal(entry.onFailure.class, "stop");
  assert.equal(exitCodeOf(entry.class), 1);
  assert.deepEqual(entry.action, { kind: "none" });
  assert.equal(entry.attempts, 0);
  assert.match(entry.onFailure.instruction, /Add the knowledge workflow to the accepted setup plan \(workflows\), then rerun.*Existing setup and receipts are preserved/);
});

test("an unverified bootstrap request must be checked before resubmitting", () => {
  const entry = recoveryFor("launcher", "bootstrap-request-unverified");
  assert.equal(entry.onFailure.class, "stop");
  assert.deepEqual(entry.action, { kind: "none" });
  assert.equal(entry.attempts, 0);
  assert.match(entry.onFailure.instruction, /Check whether the request already took effect\..*agent-plugin project request --input <request\.json> --project <directory>/);
});

test("the table covers literal failures emitted directly by setup", async () => {
  const files = (await readdir(new URL("../src/", import.meta.url))).filter((file) => file.endsWith(".ts"));
  const sources = await Promise.all(files.map((file) => readFile(new URL(`../src/${file}`, import.meta.url), "utf8")));
  const emitted = sources.flatMap((source) => [...source.matchAll(/(?:fail|inputNeeded)\("([a-z][a-z-]+)"/g)].map((match) => match[1]));
  assert.deepEqual([...new Set(emitted.filter((code) => !RECOVERY_CODES.includes(code)))], []);
});

test("the table covers failures propagated by project settings and tracker setup", async () => {
  const files = ["settings.ts", "node.ts", "linear.ts", "local.ts", "model.ts"];
  const sources = await Promise.all(files.map((file) => readFile(new URL(`../../project/src/${file}`, import.meta.url), "utf8")));
  const emitted = sources.flatMap((source) => [...source.matchAll(/fail\("([a-z][a-z-]+)"/g)].map((match) => match[1]));
  assert.deepEqual([...new Set(emitted.filter((code) => !RECOVERY_CODES.includes(code)))].sort(), []);
});

test("Azure sign-in follows the local desktop instead of requesting tracker credentials", () => {
  const { onFailure } = recoveryFor("tracker", "azure-desktop-sign-in");
  assert.equal(onFailure.class, "user-action");
  assert.match(onFailure.instruction, /local desktop.*system-default browser/);
  assert.match(onFailure.instruction, /Do not enter a PAT/);
  assert.match(recoveryFor("tracker", "authentication-needed").onFailure.instruction, /credential/);
});
