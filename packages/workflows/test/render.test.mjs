import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { CODE_REVIEW_OPERATIONS, DISCOVERY_OPERATIONS, brainstormingDiscoveryAdapter, renderSkill, reviewToolkitAdapter } from "../dist/index.js";

const templateText = (operation) =>
  readFileSync(new URL(`../../../skills/${operation}/SKILL.md`, import.meta.url), "utf8");

const committedLock = JSON.parse(
  readFileSync(new URL("../../../io.github.monolith-inc.upf/onboarded.lock.json", import.meta.url), "utf8"),
);

const rendered = (operation) => renderSkill(templateText(operation), reviewToolkitAdapter, operation, committedLock);

test("templates never name a plugin; only the adapter does", () => {
  CODE_REVIEW_OPERATIONS.map((operation) => {
    assert.doesNotMatch(templateText(operation), /monolithic-code-review|review-setup|review-story-preflight/);
    return operation;
  });
});

test("Discovery templates name no plugin and no plugin skill either", () => {
  DISCOVERY_OPERATIONS.map((operation) => {
    assert.doesNotMatch(templateText(operation), /superpowers|bmad|brainstorming/i);
    return operation;
  });
});

test("rendering fills every placeholder from the adapter", () => {
  const operations = new Set(CODE_REVIEW_OPERATIONS);
  CODE_REVIEW_OPERATIONS.map((operation) => {
    const result = rendered(operation);
    assert.equal(result.ok, true, result.message);
    assert.doesNotMatch(result.text, /\{\{/);
    reviewToolkitAdapter.fulfil[operation].map(({ plugin, skill }) => {
      const expected = operations.has(skill) ? `${plugin}-${skill}` : skill;
      assert.match(result.text, new RegExp(`\`${expected}\``));
    });
    assert.match(result.text, /\.monolithic-code-review\/sources\.json/);
    assert.match(result.text, /`review-setup`/);
    assert.match(result.text, /`setup-project-knowledge`/);
    return operation;
  });
});

test("skills with several plugin skills list when to use each", () => {
  const text = rendered("review-story").text;
  assert.match(text, /review-story-preflight` — Before the pull request exists/);
  assert.match(text, /review-story-postflight` — Once the pull request is open/);
});

test("story review selects the project stage before delegating and preserves posting approval", () => {
  const result = rendered("review-story");
  assert.equal(result.ok, true, result.message);
  const [policy, routes] = result.text.split("Hand the work to the skill that fits:");
  assert.match(policy, /Select one requirements review stage allowed by the operating project's rules/);
  assert.match(policy, /authorized scope and reviewed revision still match/);
  assert.match(policy, /refresh the affected verification and review according to project policy/);
  assert.match(policy, /For UPF development, use the requirements postflight on the open pull request/);
  assert.match(policy, /separate Thermos requirement.*Small UPF changes follow the project's self-check/);
  assert.match(policy, /Get separate user confirmation before posting findings/);
  assert.match(routes, /review-story-postflight.*confirm before posting/);
  assert.doesNotMatch(routes, /when the review before the pull request finishes/i);
});

test("rendering rejects unknown placeholders and unknown operations", () => {
  assert.equal(renderSkill("{{surprise}}", reviewToolkitAdapter, "review-task", committedLock).ok, false);
  assert.equal(renderSkill("{{delegate}}", reviewToolkitAdapter, "review-everything", committedLock).ok, false);
});

test("the readiness step names the pinned toolkit version as a one-line heads-up, not a stop", () => {
  const text = rendered("review-task").text;
  const pin=committedLock.plugins.find(plugin=>plugin.plugin==="monolithic-code-review-toolkit");
  assert.ok(pin);
  assert.ok(text.includes(`This workflow is tested with \`monolithic-code-review-toolkit\` ${pin.version}.`));
  assert.match(text, /mention it to the user once, in one line, and continue/);
});

test("rendering fails when a served plugin has no pin, naming the plugin and the fix", () => {
  const result = renderSkill(templateText("review-task"), reviewToolkitAdapter, "review-task", { lockVersion: 1, plugins: [] });
  assert.equal(result.ok, false);
  assert.match(result.message, /monolithic-code-review-toolkit has no pin in io\.github\.monolith-inc\.upf\/onboarded\.lock\.json: pin it with agent-plugin upgrade-check/);
});

test("rendered discovery skills require offering fitting BMad paths before starting and non-empty knowledge readiness", () => {
  const result = renderSkill(templateText("discover-quick"), brainstormingDiscoveryAdapter, "discover-quick", committedLock);
  assert.equal(result.ok, true, result.message);
  assert.match(result.text, /The adapter offers these extra steps before the lead workflow begins/);
  assert.match(result.text, /Route every fixed choice through the installed UPF Discovery adapter tool `upf_discovery_entry`/);
  assert.match(result.text, /native skills own method selection and interpretation/);
  assert.doesNotMatch(result.text, /scope: 'elicitation-methods'/);
  assert.match(result.text, /question route <json>/);
  assert.match(result.text, /Keep internal `presentation.diagnostic`, identifiers and tool details out of user-facing text/);
  assert.doesNotMatch(result.text, /upf_discovery_question|request_user_input|question (prepare|next) <json>/);
  assert.match(result.text, /## Presenting Discovery choices/);
  assert.match(result.text, /### Shape & Ideate/);
  assert.match(result.text, /bmad-forge-idea/);
  assert.match(result.text, /never report ready while the store is empty/);
  assert.match(result.text, /node \.upf-tools\/bin\/maks curate/);
  assert.match(result.text, /node \.upf-tools\/bin\/maks find --project \./);
  assert.match(result.text, /node \.upf-tools\/bin\/maks fetch --project \./);
});

test("completed postflight offers the companion once and renders only accepted provider evidence", () => {
  const story = rendered("review-story").text;
  const readiness = story.split("## Run the review")[0];
  const companion = story.split("## On-request companions")[1];
  assert.match(readiness, /Available:.*review-story-preflight.*review-story-postflight/);
  assert.doesNotMatch(readiness, /pr-review-canvas/);
  assert.match(companion, /offer the walkthrough once/);
  assert.match(companion, /review-walkthrough offer/);
  assert.match(companion, /review-walkthrough answer/);
  assert.match(companion, /Honor saved answers across sessions/);
  assert.match(companion, /node \.upf-tools\/bin\/agent-plugin adapter-check code-review --companion pr-review-canvas/);
  assert.match(companion, /get_pull_request_diff/);
  assert.match(companion, /files\.json/);
  assert.match(companion, /assemble\.py/);
  assert.doesNotMatch(companion, /gh api/);
  assert.doesNotMatch(templateText("review-story"), /pr-review-canvas/);
  assert.doesNotMatch(rendered("review-task").text, /pr-review-canvas/);
  assert.doesNotMatch(rendered("review-feature").text, /pr-review-canvas/);
});
