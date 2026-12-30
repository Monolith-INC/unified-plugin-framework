---
name: implement-work
description: Execute or resume approved story/task work, verify focused changes and prepare the existing review handoff.
---
{{generated}}

# Implement approved work

Use the project's selected language, document paths, coding rules, branch policy, review depth and permissions. Reuse established capabilities; the readiness steps below apply when a required capability is missing, not as a repeated setup interview.

## Select execution mode

Select inline unless the user explicitly requests delegation or the project workflow authorizes managed execution. On resume restore the recorded mode before tracker, checkout or knowledge work. Preserve the selected mode and existing journal pointer with the session and checkpoint. For managed work also record the structured assignment, ownership, current status, completed effects, interruption evidence and remaining recovery in that existing journal; do not create another persistence mechanism. Do not silently switch after failure. An explicit change of mode must respect existing approvals and reconcile running work first.

Load the selected instructions with `node .upf-tools/bin/agent-plugin management mode <inline|managed>` and follow the selected mode alongside the shared workflow below. For managed mode, load `agent-management` once and follow its assignment and review handoff. Direct preflight tracker, checkout and knowledge reads to Discovery, and checkpoint and continuity recovery to Knowledge. Pass only the returned workerGuidance for the role and the bounded assignment to agents. The manager does not implement, research or review delegated production work. Complete the protected Start and scope prerequisites below before dispatching implementation; continue at the existing checkpoint only when its evidence is verified.

If the CLI is unavailable and inline mode is selected, work through the plan in this session without a separate implementer or reviewer per task. Continue between tasks, use proportionate checks and investigate failures. Resolve routine choices within scope; ask when a change exceeds it or needs the user. Match claims to evidence before the final review. Do not run native conductors or create extra workspaces or ledgers unless project requirements call for them.

{{delegate}}

## Start a ready ticket in a project configured for Codex Workflows

Use `project-operations` to verify the selected ticket's stable ID and linked requirements in the configured tracker. Follow Codex Workflows for the branch association. Reuse the active branch and work session for that ticket. When preparing or resuming a branch still requires action, use the configured ticket-flow procedure under the project's existing authorization before previewing Start. Stop for an unresolved association or scope mismatch.

For the protected `start-ticket` handoff on a Story with verified Ready evidence, use `project native-start --input <start.json>` as the entry point. Supply the exact `id`, canonical `key`, current ticket-flow `branch` and `readyDigest` for the same Story. Codex Workflows checks the current branch and returns the Start preview for that scope. Show the preview and obtain explicit implementation authorization if the exact action still needs it. Apply that preview once with the same input and `--approve-digest`. Proceed only after `native-start-confirmed` for the selected Story, branch and Ready revision. Ready and status-only activation each have their own scope. Neither grants permission to implement.

After an uncertain Start write, use `next` in the matching saved Discovery session to resume from the verified `workflow`. If the session cannot confirm Start, use `project recover-story-start --input <start.json>` with the same `id`, `branch` and `readyDigest`. A matching `story-start-recovered` confirms the existing receipt. If Codex Workflows confirms that the receipt is absent and the original inputs and approval still apply, retry the exact request. If the inputs changed, show the new preview and obtain approval for it. Keep the same ticket and provider during recovery. For an unverified status or missing evidence, follow the reported prerequisite before editing.

{{readiness}}

## Establish the authorized scope

Read the story/task and linked approved plan through `project-operations`. Read current checkout/diff and the relevant shared knowledge through catalog, search and targeted fetch. A chat outline is not an approved implementation plan: when no durable plan file exists under `artifactsPath` or as a linked artifact, or when a feature/epic lacks an implementable story/task plan, stop before coding and use `generate-breakdown-work-items` (or the appropriate existing tracking operation) to create and save the plan first; preserve its original requirements rather than creating another plan here.

Before editing any file, ensure the approved implementation plan includes an explicit **File Inventory** listing every existing file to modify or delete and every new file to create. Treat that inventory as the authorized edit boundary: if implementation requires touching any file outside the approved inventory, pause and ask the user for permission before editing it, then record the approved addition.

Proceed within existing implementation authorization. Ask only for missing decisions that change scope or authority; historical session approvals do not grant new permission. Follow the project's branch policy and preserve unrelated edits. Do not mandate an extra worktree, branch stack or agent/reviewer per task. For a project using one branch from main, finish that branch before starting the next.

## Execute and resume

Use `continuity-continue` to restore progress when it is available, then verify recorded completion against current commits, files and check evidence. Resume the first unfinished authorized task. If Continuity is missing, follow its workflow readiness/tooling setup; failed journal persistence reports degraded continuity and lets coding proceed with the existing plan and available evidence. Do not create another ledger engine.

At task start and completion, call `continuity-checkpoint` with stable event identities, observed outcomes and unfinished work. Reuse the same event payload on a retry. Work-item reads, updates and artifacts use `project-operations`; resolve an uncertain write before replaying it. Missing project setup resumes through existing bootstrap, without selecting a tracker in this skill.

## Finish at the existing review boundary

Use `implement-verify` to prepare acceptance coverage and the review handoff. Preserve unresolved gaps with concrete recovery. Commit, push, publication, merge, deletion and tracker completion follow the project's existing bindings and approvals; preparing a handoff does not perform or prove any of those actions. Continue recoverable work without asking after every task.
