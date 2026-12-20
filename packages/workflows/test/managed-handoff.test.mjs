import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { assembleSkills, renderManagedHandoff, WORKFLOWS } from "../dist/index.js";

const root = new URL("../../../", import.meta.url);
const lock = JSON.parse(readFileSync(new URL("io.github.monolith-inc.upf/onboarded.lock.json", root), "utf8"));

test("all actual workflow entries select a bounded operation-specific managed handoff", () => {
  const entries = Object.values(WORKFLOWS).flatMap((adapter) => Object.keys(adapter.fulfil).map((operation) => [adapter, operation]));
  for (const [adapter, operation] of entries) {
    const source = readFileSync(new URL(`skills/${operation}/SKILL.md`, root), "utf8");
    const assembled = assembleSkills(new Map([[operation, source]]), lock);
    assert.equal(assembled.ok, true, assembled.problems?.join("; "));
    const text = assembled.skills.get(operation);
    assert.match(text, new RegExp(`management handoff ${operation}`));
    assert.match(text, /Use inline mode by default/);
    assert.match(text, /Do not continue into the inline section in managed mode/);
    const handoff = renderManagedHandoff(operation);
    assert.equal(handoff.ok, true);
    assert.match(handoff.guidance, new RegExp(`Managed operation: ${operation}`));
    assert.match(handoff.guidance, new RegExp(adapter.fulfil[operation][0].skill));
    assert.match(handoff.guidance, /owner/);
    assert.doesNotMatch(handoff.guidance, /Execute the plan yourself|no implementer\s+subagent per task/);
    assert.match(handoff.guidance, /never run an orchestrator/);
  }
  assert.equal(renderManagedHandoff("unknown").ok, false);
});

test("role routes and sensitive operations retain their boundaries", () => {
  assert.match(renderManagedHandoff("review-story").guidance, /upf-reviewer.*quota/s);
  assert.match(renderManagedHandoff("review-story").guidance, /explicit publication approval/);
  assert.match(renderManagedHandoff("track-enrich").guidance, /Reuse item IDs/);
  assert.match(renderManagedHandoff("knowledge-publish").guidance, /upf-knowledge.*Publication and deletion/s);
  assert.match(renderManagedHandoff("continuity-recover").guidance, /upf-knowledge.*journal/s);
  assert.doesNotMatch(renderManagedHandoff("knowledge-query").guidance, /approved plan, file scope/);
});
