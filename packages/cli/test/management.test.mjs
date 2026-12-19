import assert from "node:assert/strict";
import test from "node:test";
import { run } from "../dist/index.js";

const request = {
  host: "codex",
  profiles: [{ id: "profile-a", tier: "fast", available: true, qualified: true, efforts: ["medium"], cost: 1, preference: 0 }],
  availableOperations: ["read"],
  readOperations: ["read"],
  managementOperations: [],
  assignment: { role: "upf-discovery", effort: "medium", trivial: false, allowedTiers: ["fast"], maximumCost: 2, operations: ["read"], requiredEnforcedControls: [] },
  brief: { objective: "Inspect the source", inputs: ["source"], exclusions: ["edits"], acceptanceCriteria: ["cite evidence"], limits: ["read only"], reportingContract: ["report findings"] },
};
const prepare = (input) => {
  const output = [];
  const errors = [];
  const code = run(["management", "prepare", JSON.stringify(input)], { out: (x) => output.push(x), err: (x) => errors.push(x), cwd: () => ".", claudeState: () => "." });
  return { code, value: output.length ? JSON.parse(output[0]) : undefined, errors };
};

test("host adapters prepare profile swaps without dispatch and disclose instruction-only limits", () => {
  const first = prepare(request);
  const second = prepare({ ...request, host: "claude", profiles: [{ ...request.profiles[0], id: "profile-b" }] });
  assert.equal(first.code, 0);
  assert.equal(first.value.nativeSettings.model, "profile-a");
  assert.equal(first.value.nativeSettings.model_reasoning_effort, "medium");
  assert.equal(second.code, 0);
  assert.equal(second.value.nativeSettings.model, "profile-b");
  assert.deepEqual(second.value.nativeSettings.disallowedTools, ["Agent"]);
  assert.deepEqual(second.value.nativeSettings.tools, ["Read", "Grep", "Glob"]);
  assert.deepEqual(first.value.brief.instructionOnly, ["no-agent-management", "read-only"]);
  assert.deepEqual(second.value.brief.instructionOnly, first.value.brief.instructionOnly);
});

test("unavailable profiles and required enforcement stop preparation", () => {
  const missing = prepare({ ...request, profiles: [{ ...request.profiles[0], qualified: false }] });
  assert.equal(missing.code, 1);
  assert.equal(missing.value.reason, "profile");
  const control = prepare({ ...request, assignment: { ...request.assignment, requiredEnforcedControls: ["read-only"] } });
  assert.equal(control.value.reason, "control");
  assert.equal(control.value.nativeSettings, undefined);
});

test("invalid external observations fail before reaching the resolver", () => {
  assert.equal(prepare({ ...request, host: "toString" }).code, 2);
  assert.equal(prepare({ ...request, profiles: [{ ...request.profiles[0], tier: "unknown" }] }).code, 2);
  assert.equal(prepare({ ...request, readOperations: ["unknown"] }).code, 2);
});

test("semantic operations and management exclusions pass through the CLI boundary", () => {
  const common = { ...request, availableOperations: ["catalog.query", "tracker.update", "continuity.checkpoint", "agents.spawn"], readOperations: ["catalog.query", "agents.spawn"], managementOperations: ["agents.spawn"] };
  assert.equal(prepare({ ...common, assignment: { ...request.assignment, operations: ["catalog.query"] } }).code, 0);
  assert.equal(prepare({ ...common, assignment: { ...request.assignment, operations: ["agents.spawn"] } }).value.reason, "permission");
  const knowledge = { ...common, host: "claude", profiles: [{ ...request.profiles[0], tier: "deep" }], assignment: { ...request.assignment, role: "upf-knowledge", allowedTiers: ["deep"], operations: ["tracker.update", "continuity.checkpoint"], ownedResources: ["item", "journal"], approvedGrants: [{ operation: "tracker.update", resource: "item" }, { operation: "continuity.checkpoint", resource: "journal" }] } };
  const prepared = prepare(knowledge);
  assert.equal(prepared.code, 0);
  assert.equal(prepared.value.nativeSettings.tools, undefined);
});
