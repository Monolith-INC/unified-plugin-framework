import type { PluginSkillRef, WorkflowAdapter } from "./adapter.js";

/** The code review workflow's contract with users and agents (ADR-001). */
export const CODE_REVIEW_OPERATIONS = Object.freeze(["review-task", "review-story", "review-feature"] as const);

export type CodeReviewOperation = (typeof CODE_REVIEW_OPERATIONS)[number];

export const CODE_REVIEW_CONTRACT_VERSION = "1.0.0";

export type CodeReviewAdapter = WorkflowAdapter<CodeReviewOperation>;

const TOOLKIT = "monolithic-code-review-toolkit";

const toolkit = (skill: string, use?: string): PluginSkillRef =>
  Object.freeze(use === undefined ? { plugin: TOOLKIT, skill } : { plugin: TOOLKIT, skill, use });

/** Code review fulfilled by the Monolithic Code Review Toolkit. */
export const reviewToolkitAdapter: CodeReviewAdapter = Object.freeze({
  workflow: "code-review",
  contractVersion: CODE_REVIEW_CONTRACT_VERSION,
  composition: "one-of",
  fulfil: Object.freeze({
    "review-task": Object.freeze([toolkit("review-task")] as const),
    "review-story": Object.freeze([
      toolkit("review-story-preflight", "Before the pull request exists: reviews the story branch and reports findings only."),
      toolkit("review-story-postflight", "Once the pull request is open: reviews the remote diff and posts review comments; confirm before posting."),
    ] as const),
    "review-feature": Object.freeze([toolkit("review-feature")] as const),
  }),
  catalog: Object.freeze([
    Object.freeze({
      plugin: "pr-review-canvas",
      skill: "pr-review-canvas",
      onRequestFor: "review-story",
      files: Object.freeze([
        "skills/pr-review-canvas/assemble.py",
        "skills/pr-review-canvas/renderer.js",
        "skills/pr-review-canvas/styles.css",
        "skills/pr-review-canvas/template.html",
      ]),
      use: [
        "After presenting the completed postflight review, run `node .upf-tools/bin/agent-plugin review-walkthrough offer <json>` with provider, repository, ref (the pull request identifier), and revision (the exact reviewed head). When it returns `offer`, offer the walkthrough once unless the user already requested it for this review. Treat that explicit request as acceptance. On acceptance or decline, run `review-walkthrough answer` with the same identity and answer set to `accepted` or `declined`. Proceed only when that call returns `accepted`. If the recorded status is `pending`, honor an explicit request or response without prompting again. Honor saved answers across sessions. After a fresh postflight for a moved head, `offer` updates the reviewed revision and keeps the same offer or answer. Replies for an old revision cannot authorize rendering.",
        "On acceptance, from the project root run `node .upf-tools/bin/agent-plugin adapter-check code-review --companion pr-review-canvas --project .` and use the returned `pluginRoot`. If a source checkout lacks the companion, resolve the declared pinned source and pass its directory as `--plugin-root pr-review-canvas=<path>`. If the check fails, report the recovery it returned and keep the review complete.",
        "Use the companion only for local assembly. Read evidence through the same provider mappings, repository identity, pull request identifier, and reviewed head as postflight. Reuse read-only evidence from the review or retrieve it through its configured `get_pull_request_diff` and metadata mappings. If the head has changed or the diff is unavailable, report the gap and offer to refresh the review.",
        "Create a private temporary directory. Write `files.json` as one array of pages with one page containing records with `filename` and `patch` (the exact path and unified patch for each file). Omit patches the provider did not supply. Write `body.html` with escaped provider text, review findings, and `data-diff` attributes for those same paths.",
        "Use the project's configured Python executable, or `python3` if unset, to run the verified `skills/pr-review-canvas/assemble.py` under `pluginRoot` against the temporary directory. Return the path to `index.html`. Comment posting uses its own confirmation.",
      ].join(" "),
    } as const),
  ]),
  bareSkillPlugins: Object.freeze(["pr-review-canvas"]),
  knowledgeStores: Object.freeze([
    Object.freeze({ plugin: TOOLKIT, file: ".monolithic-code-review/sources.json", key: ["knowledge", "root"] as const, setup: "review-setup" }),
  ]),
});
