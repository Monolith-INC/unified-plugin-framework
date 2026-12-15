---
name: implement-work
description: Execute or resume approved story/task work, verify focused changes and prepare the existing review handoff.
---
{{generated}}

# Implement approved work

Use the project's selected language, document paths, coding rules, branch policy, review depth and permissions. Reuse established capabilities; the readiness steps below apply when a required capability is missing, not as a repeated setup interview.

## Start a ready ticket in a project configured for Codex Workflows

Use `project-operations` to identify the existing ticket, its stable tracker ID, and its linked requirements. Check that Codex Workflows can resolve the same item through the configured UPF tracker provider. Ask for explicit implementation approval for that ticket before allowing any tracker or branch change.

When CWP ticket-flow hands off to `/start-ticket` and the installed UPF tracker binding is read-only, use the protected UPF entry point on that same branch. Use `project native-start` for a Story with a Ready checkpoint. For a status change at any hierarchy level, follow `project-operations` and use `project native-activate`. Both entry points run CWP's activation action through the scoped UPF bridge.

After approval, use Codex Workflows’ native `start-ticket` orchestrator tool with the existing ticket ID. For a Story prepared by `story-readiness`, preview `project native-start --input <start.json>` with the exact `id`, canonical `key`, chosen issue `branch` and `readyDigest`. The preview uses the installed stock gateway and orchestrator to read the existing Story and named specifications; it does not change the branch or tracker. Ask for separate implementation approval of this exact target, then use the branch convention to switch or create the approved branch and run the same command with its `--approve-digest`. The installed tracker binding stays read-only. UPF grants the temporary CWP activation operation access to the exact ticket and eligible ancestors shown in the preview. CWP verifies those states before UPF records a Start receipt for the selected Story. The Ready digest is evidence for the prerequisites, not approval to start. If the native plan was invoked with only the ID, its missing-spec list is provisional: reconcile it against the actual artifact read-back and do not recreate verified specs. Confirm the same item in In Progress by read-back from UPF. If the start reply was lost, run `project recover-story-start --input <start.json>` with the same `id`, `readyDigest` and `branch`. A verified Start receipt permits continuing. An Active Story without that receipt still needs its own approved Start. If CWP reports incomplete activation, preview the pending transitions and approve the updated plan before continuing. If the native tool or requirements are unavailable, or if the tracker identity differs, stop with the failed prerequisite.

{{readiness}}

## Establish the authorized scope

Read the story/task and linked approved plan through `project-operations`. Read current checkout/diff and the relevant shared knowledge through catalog, search and targeted fetch. A chat outline is not an approved implementation plan: when no durable plan file exists under `artifactsPath` or as a linked artifact, or when a feature/epic lacks an implementable story/task plan, stop before coding and use `track-breakdown` (or the appropriate existing tracking operation) to create and save the plan first; preserve its original requirements rather than creating another plan here.

Before editing any file, ensure the approved implementation plan includes an explicit **File Inventory** listing every existing file to modify or delete and every new file to create. Treat that inventory as the authorized edit boundary: if implementation requires touching any file outside the approved inventory, pause and ask the user for permission before editing it, then record the approved addition.

Proceed within existing implementation authorization. Ask only for missing decisions that change scope or authority; historical session approvals do not grant new permission. Follow the project's branch policy and preserve unrelated edits. Do not mandate an extra worktree, branch stack or agent/reviewer per task. For a project using one branch from main, finish that branch before starting the next.

## Execute and resume

Use `continuity-continue` to restore progress when it is available, then verify recorded completion against current commits, files and check evidence. Resume the first unfinished authorized task. If Continuity is missing, follow its workflow readiness/tooling setup; failed journal persistence reports degraded continuity and lets coding proceed with the existing plan and available evidence. Do not create another ledger engine.

At task start and completion, call `continuity-checkpoint` with stable event identities, observed outcomes and unfinished work. Reuse the same event payload on a retry. Work-item reads, updates and artifacts use `project-operations`; resolve an uncertain write before replaying it. Missing project setup resumes through existing bootstrap, without selecting a tracker in this skill.

{{delegate}}

Execute inline by default. The excerpts supply bounded guidance; they do not authorize native helper scripts, extra workspaces, a second ledger, mandatory full tests after every task or native review/finishing conductors. Project requirements govern those choices. Use meaningful test-first work when appropriate and the narrow check that answers the current question; trivial prose or reversible low-impact edits need proportionate verification.

On failure, preserve completed work, reproduce the issue, find its cause and rerun the affected check after the fix. Resolve routine implementation choices within the approved scope; ask when the necessary change exceeds that scope or only the user can supply a decision. Never turn a failing check into a completion claim or restart unrelated tasks.

## Finish at the existing review boundary

Use `implement-verify` to prepare acceptance coverage and the review handoff. Preserve unresolved gaps with concrete recovery. Commit, push, publication, merge, deletion and tracker completion follow the project's existing bindings and approvals; preparing a handoff does not perform or prove any of those actions. Continue recoverable work without asking after every task.
