import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { loadPluginRoot } from "@agent-plugins/core";
import { fileURLToPath } from "node:url";
import {
  backlogTrackingAdapter as adapter, TRACKING_OPERATIONS, NATIVE_TRACKING_OPERATIONS, checkPluginBinding,
  checkAdapterReadiness, findWorkflow, mappingDigest, renderSkill, selectContent, providerLeak, pinFor,
} from "../dist/index.js";

const root = new URL("../../../", import.meta.url);
const lock = JSON.parse(readFileSync(new URL("io.github.monolith-inc.upf/onboarded.lock.json", root), "utf8"));
const template = (name) => readFileSync(new URL(`skills/${name}/SKILL.md`, root), "utf8");
const pin = pinFor(lock, "agile-backlog-toolkit", "project-tracking");
const plugin = {
  version: pin.version, checksum: pin.checksum,
  skills: Object.values(adapter.fulfil).flat().map(({ skill }) => skill),
  contentSource: { checksum: "source", files: Object.fromEntries(adapter.contentViews.map(({ path, sourceDigest }) => [path, sourceDigest])) },
};
const facts = {
  adapter, lock, onboarded: loadPluginRoot(fileURLToPath(root)).onboardedPlugins,
  installed: new Map([[pin.plugin, plugin]]), projectStore: "/project/knowledge", pluginStores: new Map(),
};

test("tracking contract is total, registered, declared and pinned at the reviewed release", () => {
  assert.equal(findWorkflow("project-tracking"), adapter);
  assert.equal(Object.isFrozen(adapter), true);
  assert.deepEqual(Object.keys(adapter.fulfil), [...TRACKING_OPERATIONS]);
  assert.equal(pin.version, "0.13.2");
  assert.equal(pin.mappingDigest, mappingDigest(adapter));
  assert.deepEqual(checkAdapterReadiness(facts), { status: "ready" });
});

test("all entry points use provider-free reviewed content and the same project lifecycle", () => {
  TRACKING_OPERATIONS.filter(operation => !NATIVE_TRACKING_OPERATIONS.includes(operation)).map((operation) => {
    assert.doesNotMatch(template(operation), /Azure|Linear|Jira|Confluence/i);
    const result = renderSkill(template(operation), adapter, operation, lock);
    assert.equal(result.ok, true, result.message);
    assert.doesNotMatch(result.text, /\{\{/);
    assert.equal(providerLeak(result.text), false);
    if (operation === "track-from-design") {
      assert.match(result.text, /Follow the original pinned Agile generator/);
      assert.doesNotMatch(result.text, /They are content guidance, not calls to native workflow conductors/);
      return operation;
    }
    assert.match(result.text, /reviewed content excerpts/);
    assert.doesNotMatch(result.text, /Run `agile-backlog-toolkit:|Use `agile-backlog-toolkit:/);
    assert.match(result.text, /team template/);
    assert.match(result.text, /saved language/);
    assert.match(result.text, /uncertain create/);
    assert.match(result.text, /chat outline is never a reviewable planning deliverable/i);
    assert.match(result.text, /Report the saved file path and status clearly/i);
    assert.match(result.text, /MIT License/);
    assert.match(result.text, /Théo Carranza/);
    return operation;
  });
  const direct = renderSkill(template("track-from-design"), adapter, "track-from-design", lock).text;
  const gate = direct.slice(direct.indexOf("Generate drafts from an approved design"), direct.indexOf("Plan an existing work item"));
  assert.match(gate, /upf_discovery_entry/);
  assert.match(gate, /operation: "next"/);
  assert.match(gate, /prepare-work-item-preview/);
  assert.match(gate, /complete raw draft and its spec for feedback before enrichment/);
  assert.match(gate, /complete refined artifact before publication/);
  assert.match(gate, /wait for an explicit approval of that exact split before drafting Stories/);
  assert.match(gate, /each complete refined Story.*own publication approval/);
  assert.match(gate, /search is incomplete, missing or ambiguous/);
  assert.doesNotMatch(gate, /source\/skills\/generate-work-item/);
  const [publication, readiness] = gate.split("### Hand off Ready to Codex Workflows");
  assert.match(publication, /project prepare-publication.*native CWP publication proposal and preview/);
  assert.match(publication, /Native Agile validates the enriched draft; reuse the result/);
  assert.match(publication, /project draft-publication.*separate publication approval/);
  assert.match(publication, /project publication-receipt/);
  assert.doesNotMatch(publication, /project story-readiness/);
  assert.match(readiness, /After initial Story publication, use UPF `next` with the same session/);
  assert.match(readiness, /Follow native `write-spec`.*publication through its configured tracker/);
  assert.match(readiness, /native `start-ticket` skill.*follow native readiness and Start instructions/);
  assert.match(readiness, /do not authorize Ready or Start implicitly/);
  assert.doesNotMatch(readiness, /project story-readiness|plan-review event to UPF.*required/);
  const full = template("track-from-design");
  ["enrich-work-item", "validate-artifact", "decompose-backlog", "track-split", "generate-breakdown-work-items"].map((op) => assert.ok(full.includes(op)));
  NATIVE_TRACKING_OPERATIONS.forEach(operation => {
    assert.equal(existsSync(new URL(`skills/${operation}/SKILL.md`, root)), false);
    assert.equal(renderSkill("{{generated}} {{readiness}} {{delegate}} {{protocol}}", adapter, operation, lock).ok, false);
  });
  assert.match(template("track-from-design"), /Never ask for implementation approval when a plan exists only as a chat outline/);
});

test("missing plugin, version drift, source drift and knowledge failures all carry recovery", () => {
  [
    { ...facts, installed: new Map() },
    { ...facts, installed: new Map([[pin.plugin, { ...plugin, version: "0.12.2" }]]) },
    { ...facts, installed: new Map([[pin.plugin, { ...plugin, checksum: "changed" }]]) },
    { ...facts, installed: new Map([[pin.plugin, { ...plugin, contentSource: { checksum: "source", files: {} } }]]) },
    { ...facts, projectStore: undefined },
  ].map((input) => {
    const result = checkAdapterReadiness(input);
    assert.equal(result.status, "not-ready");
    assert.ok(result.reason.length > 0);
    assert.ok(result.recovery);
    return result;
  });
  const changed = checkPluginBinding({ ...facts, installed: new Map([[pin.plugin, { ...plugin, contentSource: { checksum: "source", files: {} } }]]) });
  assert.match(changed.reason, /Published content differs/);
});

test("selection expansion accepts unchanged source while any previously pinned source change is rejected", () => {
  const before = { ...pin, contentSource: { checksum: "base", files: { "LICENSE": "old" } } };
  const expanded = { ...plugin, checksum: "expanded", contentSource: { checksum: "base", files: { "LICENSE": "old", "README.md": "new" } } };
  const input = { ...facts, adapter: { ...adapter, contentViews: [] }, lock: { lockVersion: 1, plugins: [before] } };
  assert.equal(checkPluginBinding({ ...input, installed: new Map([[pin.plugin, expanded]]) }).status, "ready");
  [
    { ...expanded, contentSource: { ...expanded.contentSource, checksum: "modified-skills" } },
    { ...expanded, contentSource: { ...expanded.contentSource, files: { "LICENSE": "changed" } } },
    { ...expanded, contentSource: { ...expanded.contentSource, files: {} } },
  ].map((candidate) => {
    assert.match(checkPluginBinding({ ...input, installed: new Map([[pin.plugin, candidate]]) }).reason, /release must not change/);
    return candidate;
  });
});

test("an incomplete content view or missing lifecycle cannot assemble", () => {
  assert.equal(renderSkill(template("track-split"), { ...adapter, contentViews: [] }, "track-split", lock).ok, false);
  assert.equal(renderSkill(template("track-split").replace("{{protocol}}", ""), adapter, "track-split", lock).ok, false);
});

test("content selection rejects missing, ambiguous and provider-specific source sections", () => {
  const selection = { plugin: "p", skill: "s", path: "references/rules.md", heading: "Rules", start: "## Rules", end: "## Next" };
  const select = (source) => selectContent(new Map([[selection.path, source]]), [selection]);
  assert.equal(select("## Rules\nKeep requirements.\n## Next").ok, true);
  ["## Rules\nNo end", "## Rules\n## Rules\n## Next", "## Rules\nContent\n## Next\n## Next", "## Rules\nUse Azure tools.\n## Next", "## Rules\nCall wit_update_work_item\n## Next"].map((source) => {
    assert.equal(select(source).ok, false);
    return source;
  });
  const source = "## Rules\r\nPreserve scope.\r\n## Next\r\n";
  assert.deepEqual(select(source), select(source.replaceAll("\r\n", "\n")));
  assert.equal(selectContent(new Map(), [selection]).ok, false);
});
