# Source baseline inventory

> Static snapshot. Source baseline: `d844975a1c20ff6a6842a0c4159c0d4c84b799d3` (main after AGE-239).

This inventory comes from source inspection. The companion [JSON snapshot](baseline-inventory.json) records source identity, dependency bindings and contract operations. Continuous generation is proposed.

## Workspace manifests

| Package | Production workspace dependencies | Development workspace dependencies | External runtime dependencies |
| --- | --- | --- | --- |
| adapter-claude | compiler, core | testing, workflows | None |
| adapter-codex | compiler, core, workflows | testing | @modelcontextprotocol/sdk 1.32.2 |
| adapter-cursor | compiler, core | testing, workflows | None |
| cli | adapter-claude, adapter-codex, adapter-cursor, compiler, core, installer, project, workflows | None | @modelcontextprotocol/sdk 1.32.2 |
| compiler | core | None | None |
| core | None | None | None |
| installer | compiler, core | None | None |
| project | None | None | @modelcontextprotocol/sdk 1.32.2 |
| testing | compiler, core | None | None |
| workflows | compiler, core | None | None |


Production and combined production/development declared internal dependency graphs are acyclic. Import-level enforcement is not implied.

## Onboarded dependencies

Lock schema version: 2. Source: `plugin.json` and `io.github.monolith-inc.upf/onboarded.lock.json`.

| Plugin | Declared | Locked | Workflow binding |
| --- | --- | --- | --- |
| agent-continuity | 0.14.0 | 0.14.0 | continuity |
| agile-backlog-toolkit | 0.12.1 | 0.12.1 | project-tracking |
| bmad-method | ^6.12.0 | 6.12.0 | discovery |
| monolithic-agent-knowledge-store | ^0.4.1 | 0.4.1 | knowledge |
| monolithic-code-review-toolkit | ^0.6.0 | 0.6.0 | code-review |
| pr-review-canvas | 0.0.3 | 0.0.3 | code-review |
| superpowers | ^7.0.0 | 7.0.0 | discovery, implementation |


A shared plugin (Superpowers) has separate workflow bindings. Declared version ranges are not the pinned versions. Seven plugins are declared and locked, including the on-request PR Review Canvas companion.

## Workflow contracts

| Workflow | Contract | Composition | Operations |
| --- | --- | --- | --- |
| discovery | 1.0.0 | lead-and-layers | `discover-quick`, `discover-thorough`, `discover-comprehensive`, `discover-research` |
| project-tracking | 1.0.0 | content-view | `track-from-design`, `track-enrich`, `track-validate`, `track-decompose`, `track-split`, `track-breakdown`, `track-amend` |
| implementation | 1.0.0 | content-view | `implement-work`, `implement-verify` |
| code-review | 1.0.0 | one-of | `review-task`, `review-story`, `review-feature` |
| continuity | 1.0.0 | one-of | `continuity-continue`, `continuity-checkpoint`, `continuity-recover` |
| knowledge | 1.0.0 | one-of | `knowledge-setup`, `knowledge-discover`, `knowledge-query`, `knowledge-refresh`, `knowledge-ingest`, `knowledge-publish` |


25 contract operations; all have root skill definitions. 29 root skill files in total. Additional support skills: `bmad-design-handoff`, `project-bootstrap`, `project-operations`, `repair-workflow`.

## Static verification

- 566 files at the source revision, including 82 `*.test.mjs` files under package test directories.
- No build, test execution or live host qualification performed.
- Source paths: `packages/*/package.json`, `packages/workflows/src/`, `skills/`, `plugin.json`, and `io.github.monolith-inc.upf/onboarded.lock.json`.
