# Continuity

Continuity restores project orientation, decisions, evidence and unfinished work between sessions. Its three operations share one adapter and one dependency-owned session implementation:

| Operation | Result |
| --- | --- |
| `continuity-continue` | Start or resume the chat's session; a new chat picks up the latest readable context in the same checkout |
| `continuity-checkpoint` | Save observed progress once at a meaningful event, retaining retry identities |
| `continuity-recover` | Resume from readable evidence while preserving damaged records and identifying missing history |

The adapter maps these outcomes to Agent Continuity's `session-continue`, `session-checkpoint` and `session-recover` skills. The dependency owns the journal runtime; the framework owns project choices, workflow routing and the shared knowledge integration. The dependency is pinned to [v0.14.0](https://github.com/Monolith-INC/agent-continuity/releases/tag/v0.14.0), commit `78b14553780d4b61e75c02cfda8516e6bcef30b9`.

## Reconcile earlier session evidence

Invoke the shipped `continuity-reconcile` skill when requested. It scans configured project-relative `continuity.sourceRoots` and any individually named project-relative Markdown notes. Raw notes remain local. The skill runs `node .upf-tools/bin/agent-plugin reconcile preview --input <absolute-request-path>` first; preview does not write journals or locks and reports decisions, unfinished work, supported superseded claims and unresolved evidence with source links. It keeps the proposal private and asks for separate, current approval of that exact proposal before running Apply. Apply rechecks the source and calling-chat revision, conditionally saves through the pinned runtime and reports the actual receipt. Changed evidence requires a new preview and approval. A repeated exact Apply reports the existing receipt without adding a duplicate checkpoint. When setup selected a Python executable, include it as the request's `python` property and pass that same path with Apply's `--python <executable>` option. Host inventory checks cover Codex, Claude Code and Cursor; installed command behavior is qualified separately with the packaged CLI and pinned dependency in a disposable checkout. A commit in the default branch verifies an explicit request to land that commit. A reference mentioned as context leaves the work unresolved.

## Project setup

Reuse the project's saved language, document location and shared knowledge store. The journal location is `continuity.journalRoot` in `.unified-plugin-framework.json`. The interactive installer defaults this path to `AI_Codex/Agent_Sessions` for a new project with Continuity selected. If the path is still missing during agent-driven setup, `project-bootstrap` proposes `<artifactsPath>/sessions` and saves the accepted location. Existing journals and unrelated choices are preserved. On first-run onboarding, after Project Knowledge is ready, eligible older notes or checkpoints trigger one optional `continuity-reconcile` preview. Skipping or previewing leaves journals unchanged; applying requires separate approval. The first real Continuity invocation initializes a missing journal.

Tooling bootstrap selects the `continuity` workflow and a clean pinned dependency root. It stages the unmodified source, activates its skills through the existing host integration and verifies the discovered content. No additional installer, Python package or Obsidian application is required by the session runtime. Local journals do not require live tracker authentication. All work-item reads or updates still use project operations.

Establish capabilities once at session entry and reuse them. Missing setup or a failed operation resumes its specific recovery; checkpoints do not poll bootstrap before every skill.

## Saving and resuming

Use the host's stable chat identity and the actual checkout path. Each chat has its own session chain. A new chat seeds from the latest readable session in that checkout without closing or changing another chat's records. Historical approvals are evidence, not new execution authority; verify current work state from authoritative sources.

The seven checkpoint kinds cover first successful edit to each file per session, commit, rollback/amendment, task start/end, push, completed review and session end. Record observed results and source references. Replayed events retain their identity and payload; a suppressed repeated file edit retains a compact receipt without duplicating progress.

After eight elapsed hours, including idle time, the next operation closes the old session at its recorded expiry and creates one linked continuation carrying unfinished work. A stopped host cannot run a timer, so actual creation can occur later. It never invents activity or empty sessions for idle intervals.

Unreadable records remain intact. Recovery uses the last readable evidence, or starts fresh with an explicit missing-history diagnostic. Locks and atomic replacement protect writes; a failed save reports its recovery and lets the task continue. Journals link to authoritative documents and shared project knowledge rather than duplicating that store.

## Upgrade an existing installation

Before running a framework installer that pins Agent Continuity 0.14.0, close chats using the old hooks. Move the existing `.upf-tools/plugins/agent-continuity` directory to a backup outside the project. Also move the project's materialized `session-continue`, `session-checkpoint`, and `session-recover` directories from `.agents/skills` for Codex and `.claude/skills` for Claude Code, where present. A framework-managed skill has an `.upf-source` file beginning with `agent-continuity/`. Preserve these directories in the backup so any local changes can be recovered.

Run the [normal framework setup](tooling-bootstrap.md#interactive-installation) with Continuity selected. Keep `.unified-plugin-framework.json` and the configured journal directory in place. Setup stages the new dependency and installs the active skills. Start a new Codex chat after reviewing the updated hooks and verify that saved context is restored. Keep the backup until the new setup is verified.

## What is verified separately

Codex can restore project context when a chat starts or resumes and record a completed turn. The startup hook shows whether damaged records were recovered. The end-of-turn hook saves only if the journal still matches the version it read. It keeps newer progress and reports a skipped save if another writer updates the journal first. A runtime that cannot supply the journal version requires an upgrade before automatic saves can run.

These operations are explicitly invokable. Installing them or discovering their names does not establish automatic session entry or capture of host events. Each automatic entry point needs an observed host integration; otherwise invoke the relevant operation explicitly. Session archival and source-driven knowledge incorporation remain separate delivery work.

See the [AGE-97 plan](../work-items/2026-11-17-age-97-continuity-adapter.md) for ownership, delivery order and verification evidence.
