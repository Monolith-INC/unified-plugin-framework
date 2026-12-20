---
name: implement-work
description: Execute or resume approved story/task work, verify focused changes and prepare the existing review handoff.
---
{{generated}}

# Implement approved work

Use the project's selected language, document paths, coding rules, branch policy, review depth and permissions. Reuse established capabilities; the readiness steps below apply when a required capability is missing, not as a repeated setup interview.

## Start a ready ticket in a project configured for Codex Workflows

Use `project-operations` to verify the selected ticket's stable ID and linked requirements in the configured tracker. Follow Codex Workflows for the branch association. Reuse the active branch and work session for that ticket. When preparing or resuming a branch still requires action, use the configured ticket-flow procedure under the project's existing authorization before previewing Start. Stop for an unresolved association or scope mismatch.

For the protected `start-ticket` handoff on a Story with verified Ready evidence, use `project native-start --input <start.json>` as the entry point. Supply the exact `id`, canonical `key`, current ticket-flow `branch` and `readyDigest` for the same Story. Codex Workflows checks the current branch and returns the Start preview for that scope. Show the preview and obtain explicit implementation authorization if the exact action still needs it. Apply that preview once with the same input and `--approve-digest`. Proceed only after `native-start-confirmed` for the selected Story, branch and Ready revision. Ready and status-only activation each have their own scope. Neither grants permission to implement.

After an uncertain Start write, use `next` in the matching saved Discovery session to resume from the verified `workflow`. If the session cannot confirm Start, use `project recover-story-start --input <start.json>` with the same `id`, `branch` and `readyDigest`. A matching `story-start-recovered` confirms the existing receipt. If Codex Workflows confirms that the receipt is absent and the original inputs and approval still apply, retry the exact request. If the inputs changed, show the new preview and obtain approval for it. Keep the same ticket and provider during recovery. For an unverified status or missing evidence, follow the reported prerequisite before editing.

{{readiness}}

## Establish the authorized scope

Read the story/task and linked approved plan through `project-operations`. Read current checkout/diff and the relevant shared knowledge through catalog, search and targeted fetch. A chat outline is not an approved implementation plan: when no durable plan file exists under `artifactsPath` or as a linked artifact, or when a feature/epic lacks an implementable story/task plan, stop before coding and use `track-breakdown` (or the appropriate existing tracking operation) to create and save the plan first; preserve its original requirements rather than creating another plan here.

Before editing any file, ensure the approved implementation plan includes an explicit **File Inventory** listing every existing file to modify or delete and every new file to create. Treat that inventory as the authorized edit boundary: if implementation requires touching any file outside the approved inventory, pause and ask the user for permission before editing it, then record the approved addition.

Proceed within existing implementation authorization. Ask only for missing decisions that change scope or authority; historical session approvals do not grant new permission. Follow the project's branch policy and preserve unrelated edits. Do not mandate an extra worktree, branch stack or agent/reviewer per task. For a project using one branch from main, finish that branch before starting the next.

## Execute and resume

Use `continuity-continue` to restore progress when it is available, then verify recorded completion against current commits, files and check evidence. Resume the first unfinished authorized task. If Continuity is missing, follow its workflow readiness/tooling setup; failed journal persistence reports degraded continuity and lets coding proceed with the existing plan and available evidence. Do not create another ledger engine.

At task start and completion, call `continuity-checkpoint` with stable event identities, observed outcomes and unfinished work. Reuse the same event payload on a retry. Work-item reads, updates and artifacts use `project-operations`; resolve an uncertain write before replaying it. Missing project setup resumes through existing bootstrap, without selecting a tracker in this skill.

## Select execution mode

Select inline unless the user explicitly requests delegation or the project workflow authorizes managed execution. Preserve the selected mode with the existing session and checkpoint; on resume use that recorded mode and recover its unfinished effects. Do not silently switch after failure. An explicit change of mode must respect the existing approvals and reconcile running work first.

For managed mode, load `agent-management` once and follow its assignment and review handoff. Assemble the request's instructions with `node .upf-tools/bin/agent-plugin management mode managed`; pass the returned managed guidance and the bounded assignment to agents, never the inline section below or this entire skill. The manager does not implement, research or review delegated production work. After the managed handoff, continue at the existing checkpoint only when its evidence is verified; skip the inline execution instructions below.

For inline mode, use the inline guidance below; it remains available without the management CLI.

{{delegate}}

In inline mode execute the work yourself. The excerpts supply bounded guidance; they do not authorize native helper scripts, extra workspaces, a second ledger, mandatory full tests after every task or native review/finishing conductors. Project requirements govern those choices. Use meaningful test-first work when appropriate and the narrow check that answers the current question; trivial prose or reversible low-impact edits need proportionate verification.

In inline mode, on failure, preserve completed work, reproduce the issue, find its cause and rerun the affected check after the fix. Resolve routine implementation choices within the approved scope; ask when the necessary change exceeds that scope or only the user can supply a decision. Never turn a failing check into a completion claim or restart unrelated tasks.

## Finish at the existing review boundary

Use `implement-verify` to prepare acceptance coverage and the review handoff. Preserve unresolved gaps with concrete recovery. Commit, push, publication, merge, deletion and tracker completion follow the project's existing bindings and approvals; preparing a handoff does not perform or prove any of those actions. Continue recoverable work without asking after every task.
