# STORY-0002 implementation plan

**December 16, 2026** — Use the [Phase III task sequence and evidence gaps](story-0002-recovery/03-remaining-work.md) for remaining work. The milestones below preserve the original scope. The owner accepted the Phase II ownership amendment. The Phase IV implementation decision is pending.

## Scope

Product intent and acceptance criteria are in [STORY-0002](0002-guide-work-from-branch-to-delivery.md). The dependency pins were qualified together in the existing fixture before this Story started. This plan records the decisions approved on 2026-12-15.

## Milestones

STORY-0002-1: During setup, save the selected safeguard behavior and branch and PR conventions. Preserve existing conventions on upgrade until the project opts into a change. Start from a verified clean and current source branch and preserve the primary ticket's original identity across tracker changes.

STORY-0002-2: Restore the existing branch and work session after pause or interrupted setup. Preserve progress when configuration or tracker access fails. Let the owner decide before switching trackers.

STORY-0002-3: For a small untracked edit, offer to use or create a ticket, or proceed where configured policy permits. Show changes beyond the agreed scope and offer scope review.

STORY-0002-4: Revalidate affected evidence after code changes. Verify work delivered through another PR, and evaluate a parent's own acceptance criteria after its children finish or are canceled.

STORY-0002-5: Record Done for the selected ticket only once delivery and policy evidence are verified and the state is read back. Refresh the configured source branch when clean and offer branch cleanup. Correct an erroneous Done on the original ticket and use a new ticket when completed work recurs.

| Order | Proposed Task | Coverage | Observable completion |
| --- | --- | --- | --- |
| 1 | Make branch association and recovery durable | 1, 2 | Recover a verified primary identity and related references after restart. Two simultaneous writers cannot claim two primary branches for one scoped ticket. A tracker change preserves the old identity. |
| 2 | Preserve a paused work session in the single checkout | 2 | Pause leaves branch, file contents and index unchanged. Resume detects a changed branch tip. A tracker outage preserves the session and a second ticket still needs a policy exception. |
| 3 | Apply configured setup and scope safeguards | 1, 3 | An upgrade retains its prior conventions. A small edit and a change outside the approved inventory show the configured paths to proceed. |
| 4 | Verify delivery and close the selected ticket | 4, 5 | Stale or reverted evidence blocks closeout. Verified alternate delivery can qualify when enabled. A lost write response can recover the same completion receipt. A canceled child alone never closes its parent. |
| 5 | Qualify the packaged changes in the UPF fixture | 1–5 | Run the normal installer and test both local-only and shared modes with disposable local data and refs. Preserve evidence and use the fixture guard for cleanup. |
| 6 | Review STORY-0002 against its acceptance criteria | 1–5 | Record the measured result for each criterion and collect review for the delivered revision under UPF's existing rules. |

Existing children retain their identities. TASK-0002 is Done and covers dependency and gateway qualification. TASK-0001 covers Thermos evidence for the reviewed PR and stays on its existing upstream dependency. Match the proposer’s breakdown record to planning coverage if the selected approval flow requires one.

## Technical boundaries

**Ticket policy ownership.** Codex Workflows owns ticket decisions, including
branch and active-ticket safeguards, Ready and Start prerequisites, hierarchy,
parent completion, and closeout. UPF provides generic tracker and delivery
capabilities and adapts their provider-specific effects. Migrate existing UPF
policy and its tests to Codex Workflows without adding a parallel policy
implementation. Keep existing sessions and receipts recoverable during the
transition. Each plugin safeguard must support the selected warn or block mode;
this project keeps its one-ticket safeguard blocking through the plugin.

**Tracker folders.** The current JSON tracker uses lower-case lanes under
`AI_Codex/Tickets`. Before removing them, the owning tracker must support and
verify the capitalized lanes and artifact directory. Preserve the records,
artifact references, and active session; do not switch the live tracker until
the new runtime is available and its migration has been validated.

**Branch association.** Extend the Codex Workflows ticket-flow record to preserve repository, work and source branch, primary tracker, scope and stable item ID, and related references. Keep the current local configuration and its recovery as the local entry point. For projects that opt in, one protected Git metadata branch serializes claims through fast-forward publication by authorized writers. If publication loses a race, reread and revalidate before retrying. Local-only mode never claims cross-checkout uniqueness. A branch inferred from its name is a candidate to reconcile when the verified record is missing. Leave session data, dirty-file inventory, and ticket descriptions out of shared metadata. Evaluate the shared mode against an isolated remote before any live adoption.

**Pause.** Save the branch, tip, association, session, change inventory, verification state and next action. Keep the existing per-branch guard and claim. With staged, unstaged or untracked work, leave the checkout and index in place. An owner may approve a scoped checkpoint commit. Starting urgent work follows the configured Codex Workflows ticket policy. A paused work session does not alter tracker state, Ready evidence or Start authorization.

**Completion.** Use the existing UPF delivery verifier and adapter checkpoint contract for exact verification and review, a landed revision and provider readback. Compose that path with CWP's existing branch closeout and its combined-delivery evidence instead of duplicating verification. Associate the evidence with the accepted criteria and project policy. Alternate delivery requires a comparison of the original change, intervening changes and the merged result. Keep the session recoverable until the adapter confirms the scoped Done state and receipt. Read before retrying an uncertain write.

## Candidate file inventory by owner

Confirm the exact list before Ready. These are existing entry points and ownership boundaries. Install and test the supported runtime through UPF's public workflows, then carry reusable workflow changes upstream. Do not edit the installed dependency files.

| Owner | Existing entry points to inspect for change |
| --- | --- |
| Codex Workflows Plugin | `scripts/ticket-flow/ticket-flow.py`, `scripts/ticket-flow/inventory-guard.py`, `scripts/ticket-flow/tests/test_ticket_flow.py`, and `scripts/integrations/config.py` |
| UPF source and checkout policy | `packages/cli/src/delivery-closeout.ts`, `packages/cli/src/native-codex-pin.ts`, `docs/guides/developer-guide.md`, and the STORY-0002 records under `docs/work-items/local-tracker-and-workflow-improvements/` |
| Provider adapter contracts | Keep state transitions and readback at the existing `packages/project/src` adapter boundary. Identify the exact file only if the packaged test finds a gap in the existing contract. |

Do not make a production metadata ref, change the one-ticket policy, or broaden provider write access during fixture qualification. Keep the existing safeguards until the replacement is verified and the owner makes the policy decision.

## Validation

For each milestone, run the observable completion check above and record its result against the fixture branch and tested revision. Include competing branch claims, pause with both staged and unstaged work, stale verification, reverted changes and an interrupted Done write. Run UPF's required checks once before proposing delivery. Inspect the final source and tracker state before declaring the Story complete.

## Technical specification

## Overview

Apply the approved branch recovery, pause and delivery rules through Codex Workflows and the UPF tracker integration. Reuse the existing ticket-flow registration, delivery verifier and tracker adapters. Implement each transition once at its owning boundary. The project sets sharing, safeguard and review policy during setup. UPF remains a single-checkout project.

## Data Model

- A branch association records repository, full work and source refs, one primary tracker, scope and stable item ID, and related references. Preserve an original scoped identity during tracker changes. A related reference may be the primary of a different branch.
- A pause checkpoint records the session, branch and tip, association, staged, unstaged and untracked inventory, verification progress and next action. Keep it local. The worktree and index retain the actual changes.
- A delivery record binds the selected scoped ticket to accepted criteria and policy revisions, reviewed and verified changes, the source ref, PR and landed revision. Reuse existing delivery receipt and adapter state contracts.

## API

- Extend existing ticket-flow start and resume behavior to validate the durable association. When setup opts into sharing, use a protected Git metadata ref. Reject a competing claim, reread the current ref and preserve disagreements for explicit reconciliation. Make recovery safe if the local branch or remote claim succeeded before interruption.
- Expose pause and resume through the existing workflow. A dirty pause keeps the claim, files and index intact. A scoped checkpoint commit requires explicit approval, and urgent work requires the project owner's separate policy exception. Prompt for missing setup or tracker access and preserve the selected tracker.
- Have closeout call the existing verification and tracker boundaries. Default delivery requires an exact merged PR from the selected work branch and a refreshed source ref. For approved alternate delivery, verify the original change through the actual landed result. Bind acceptance and verification evidence before Done, require readback of the exact item and receipt, and read first on retries with an unknown result.

## Implementation Plan

1. Qualify branch association and opt-in publication against a disposable fixture remote, including simultaneous claims and an interrupted publication.
2. Verify that pause preserves file bytes, index entries and branch identity, including when configuration or the tracker is unavailable.
3. Verify setup and upgrade choices plus the scope-review recovery path through the existing guards.
4. Test stale review, reverted alternate delivery, a canceled child, and a successful Done write whose response is lost.
5. Qualify the installer and verify the selected item, receipts and original branch associations in the existing fixture. Preserve change approval, Start approval and tracker status as separate facts.
