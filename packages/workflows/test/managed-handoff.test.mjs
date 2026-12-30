import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { assembleSkills, renderManagedHandoff, WORKFLOWS, isNativeTrackingOperation } from "../dist/index.js";

const root = new URL("../../../", import.meta.url);
const lock = JSON.parse(readFileSync(new URL("io.github.monolith-inc.upf/onboarded.lock.json", root), "utf8"));

test("all actual workflow entries select a bounded operation-specific managed handoff", () => {
  const entries = Object.values(WORKFLOWS).flatMap((adapter) => Object.keys(adapter.fulfil).filter(operation => !isNativeTrackingOperation(operation)).map((operation) => [adapter, operation]));
  for (const [adapter, operation] of entries) {
    const source = readFileSync(new URL(`skills/${operation}/SKILL.md`, root), "utf8");
    const assembled = assembleSkills(new Map([[operation, source]]), lock);
    assert.equal(assembled.ok, true, assembled.problems?.join("; "));
    const text = assembled.skills.get(operation);
    assert.match(text, new RegExp(`management handoff ${operation}`));
    assert.match(text, /Use inline mode by default/);
    assert.match(text, /shared workflow instructions below in the main session/);
    const handoff = renderManagedHandoff(operation);
    assert.equal(handoff.ok, true);
    assert.match(handoff.guidance, new RegExp(`Managed operation: ${operation}`));
    if (adapter.composition === "content-view") {
      for (const ref of adapter.fulfil[operation]) assert.doesNotMatch(handoff.guidance, new RegExp(`Adapter binding candidates.*${ref.skill}`));
    }
    assert.match(handoff.guidance, /owner/);
    assert.doesNotMatch(handoff.guidance, /Execute the plan yourself|no implementer\s+subagent per task/);
    assert.match(handoff.guidance, /never run an orchestrator/);
    for (const worker of Object.values(handoff.workerGuidance)) {
      assert.match(worker, /Do not delegate|do not publish, delegate/);
      assert.doesNotMatch(worker, /agent-management|prepare and supervise|dispatch|Adapter binding candidates|executing-plans|decompose-backlog|brainstorming|party-mode/i);
    }
  }
  assert.equal(renderManagedHandoff("unknown").ok, false);
});

test("managed entry keeps owner gates in the shared workflow before dependent dispatch", () => {
  const render = (operation) => assembleSkills(new Map([[operation, readFileSync(new URL(`skills/${operation}/SKILL.md`, root), "utf8")]]), lock).skills.get(operation);
  const work = render("implement-work");
  assert.match(work, /before dispatching implementation/);
  assert.match(work, /project native-start.*Start preview/s);
  assert.match(work, /approve-digest.*native-start-confirmed/s);
  assert.match(work, /recover-story-start.*same `id`, `branch` and `readyDigest`/s);
  const tracking = render("track-from-design");
  assert.match(tracking, /prepare-work-item-preview.*handoff revision/s);
  assert.match(tracking, /project draft-publication.*approve-digest/s);
  assert.match(tracking, /reconcile-publication.*same digest/s);
  const discovery = render("discover-quick");
  assert.match(discovery, /Discovery directions/);
  assert.match(discovery, /recorded complete state confirms approval/);
});

test("role routes and sensitive operations retain their boundaries", () => {
  assert.match(renderManagedHandoff("review-story").guidance, /upf-reviewer.*quota/s);
  assert.match(renderManagedHandoff("review-story").guidance, /explicit publication approval/);
  assert.equal(renderManagedHandoff("track-enrich").ok, false);
  assert.match(renderManagedHandoff("knowledge-publish").guidance, /upf-knowledge.*Publication and deletion/s);
  assert.match(renderManagedHandoff("continuity-recover").guidance, /upf-knowledge.*journal/s);
  assert.doesNotMatch(renderManagedHandoff("knowledge-query").guidance, /approved plan, file scope/);
});
