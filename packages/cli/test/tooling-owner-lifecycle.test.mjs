import assert from "node:assert/strict";
import { test } from "node:test";
import { OWNER_CAPABILITIES, planOwnerLifecycle, runOwnerLifecycle } from "../dist/tooling-owner-lifecycle.js";

const observed = (state) => ({ state, evidence: "scoped native observation" });
const plan = (owner, operation, state, approved = true) => planOwnerLifecycle(OWNER_CAPABILITIES[owner], operation, observed(state), approved);

test("owner capability distinction is explicit and unsupported operations do not dispatch", () => {
  assert.equal(plan("knowledge", "adopt", "adoptable").reason, "capability");
  assert.equal(plan("knowledge", "repair", "repairable").capability, "guarded-reinstall");
  assert.equal(plan("continuity", "upgrade", "upgradeable").status, "invoke");
  assert.equal(plan("workflows", "adopt", "adoptable").status, "invoke");
  assert.equal(plan("review", "upgrade", "upgradeable").reason, "capability");
});

test("pure plan handles fresh install, convergence, exact adoption, conflict and authorization", () => {
  for (const owner of Object.keys(OWNER_CAPABILITIES)) {
    assert.equal(plan(owner, "install", "absent").status, "invoke");
    assert.equal(plan(owner, "install", "verified", false).status, "unchanged");
    assert.equal(plan(owner, "install", "conflict").reason, "conflict");
    assert.equal(plan(owner, "install", "unknown").reason, "conflict");
    assert.equal(plan(owner, "install", "absent", false).reason, "authorization");
    assert.equal(plan(owner, "install", "repairable").reason, "recovery");
    assert.equal(plan(owner, "remove", "absent", false).status, "unchanged");
    assert.equal(plan(owner, "verify", "verified", false).status, "invoke");
    assert.equal(plan(owner, "inspect", "unknown", false).status, "observe");
    assert.equal(planOwnerLifecycle(OWNER_CAPABILITIES[owner], "install", { state: "absent", evidence: "" }, true).reason, "recovery");
  }
});

test("native owner action consumes exact scoped project choices and requires fresh readback", async () => {
  const context = Object.freeze({ project: "/accepted/project", host: "codex", knowledgeRoot: "knowledge", tracker: "local" });
  const events = [];
  let state = "absent";
  const adapter = {
    id: "workflows", capabilities: OWNER_CAPABILITIES.workflows,
    inspect: async (input) => { assert.equal(input, context); events.push("inspect"); return { ok: true, value: observed(state) }; },
    operations: { install: async (input) => { assert.equal(input, context); events.push("native install"); state = "verified"; return { ok: true, value: "receipt" }; } },
  };
  assert.equal((await runOwnerLifecycle(adapter, context, "install", true)).ok, true);
  assert.deepEqual(events, ["inspect", "native install", "inspect"]);
  assert.equal((await runOwnerLifecycle(adapter, context, "install", true)).ok, true);
  assert.deepEqual(events, ["inspect", "native install", "inspect", "inspect"]);
  state = "absent";
  assert.equal((await runOwnerLifecycle({ ...adapter, operations: { install: async () => ({ ok: true, value: "not proof" }) } }, context, "install", true)).error.code, "owner-verification-failed");
  assert.equal((await runOwnerLifecycle({ ...adapter, operations: {} }, context, "install", true)).error.code, "owner-capability-unavailable");
  assert.equal((await runOwnerLifecycle(adapter, context, "install", false)).error.code, "owner-lifecycle-authorization");
});
