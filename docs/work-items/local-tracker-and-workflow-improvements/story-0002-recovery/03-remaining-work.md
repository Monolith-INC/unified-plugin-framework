# STORY-0002 · Guide work from branch to delivery

**Phase III · December 16, 2026 · FEATURE-0001 / In Progress · Implementation paused**

**Next action** — Approve or revise the remaining plan. After explicit implementation approval, start with TASK-0003. No child is currently active. Treat this document as the planning baseline. Read current child states for subsequent progress.

**Outcome** — Resume the right ticket and branch after an interruption, then record Done only when the selected tracker confirms the same verified delivery. Use the configured Codex Workflows Plugin (CWP) tracker under `AI_Codex/Tickets` and the existing GitHub verification route. The native UPF fixture store is a different destination.

## Progress and open gate

- Delivered prerequisites are STORY-0001, TASK-0002 and BUG-0001. FEATURE-0001 retains its two stories.
- TASK-0003 and TASK-0004 have candidate fixture evidence and checked task criteria. They remain in Backlog because the final route and recovery cases below are unconfirmed. Do not conflate their checklists with delivery.
- TASK-0005 through TASK-0011 are planned Backlog work. Together with TASK-0003 and TASK-0004 they cover the remaining nine implementation and qualification steps. The tenth row is the story's own delivery gate.
- **Blocked for closeout** — TASK-0001 awaits [Toolkit issue 11](https://github.com/Monolith-INC/monolithic-code-review-toolkit/issues/11), open at inspection. It is still a nonterminal child. The proposed CWP parent rule requires terminal children. The required Thermos review is separate from adoption of the new integration. Dev Harness is outside UPF.
- **Proposed hierarchy change only** — Move TASK-0001, retaining its ID, history and dependency, to a separate Story “Adopt Toolkit-owned Thermos reviews” outside FEATURE-0001. No matching existing Story or Bug appeared in the live board. The configured connector cannot reparent. Confirm a valid destination and supported move before changing either record. Until then keep the blocker visible. No placeholder, duplicate or cancellation.

## Remaining work

Read in order, one task at a time. Prerequisites describe technical dependencies. CWP owns workflow decisions. UPF owns installation, connection and provider effects. Reuse the owner’s released behavior before extending it.

| Order | Item | Outcome | Owner | Prerequisite | Hours | Confidence |
| ---: | --- | --- | --- | --- | ---: | --- |
| 1 | TASK-0003 | Recover scoped branch associations | CWP | None | 2–4 | Medium |
| 2 | TASK-0004 | Restore the paused ticket and its pending work | CWP | TASK-0003 | 1–3 | Medium |
| 3 | TASK-0005 | Delegate Ready, Start and resume to Codex Workflows | CWP + UPF | TASK-0004 | 3–6 | Medium |
| 4 | TASK-0006 | Apply the selected safeguards consistently across entry points | CWP + UPF | TASK-0005 | 3–6 | Medium |
| 5 | TASK-0007 | Use verified GitHub delivery and current parent evidence | CWP + UPF | TASK-0005 | 3–6 | Medium |
| 6 | TASK-0008 | Record Done and its receipt in the selected tracker | CWP + UPF | TASK-0007 | 4–9 | Low |
| 7 | TASK-0009 | Distinguish an incorrect Done from recurring work | CWP | TASK-0008 | 2–4 | Medium |
| 8 | TASK-0010 | Prove a mixed tracker layout can be upgraded and restored | CWP | TASK-0006 | 2–5 | Low |
| 9 | TASK-0011 | Qualify the installed workflow against the selected tracker | CWP + UPF | TASK-0009, TASK-0010 | 3–6 | Low |
| 10 | Story gate | Complete project review and delivery | UPF + CWP | TASK-0011 | 2–5 | Low |

**25–54 hands-on hours** — 3–7 for associations and pause, 6–12 for the workflow and safeguards, 9–19 for proof, receipt and correction, 5–11 for migration rehearsal and installed qualification, 2–5 for review and delivery. These are planning estimates based on remaining gaps, not measured velocity. The high end allows for changes to shared writes and installer wiring. Re-estimate if the current recovery journal cannot safely support the selected store. Count focused checks within each task, integrated qualification once and final review once.

Excluded from the range are prior work, external release or CI waits, waiting for authorization, TASK-0001 integration, a production board move and general completion policy in FEATURE-0002. No reliable delivery date while dependencies are open. Keep the historical five-point estimate separate.

## Acceptance and evidence

All five story criteria remain partial. Evidence names below refer to files under `AI_Codex/Agent_Reports/STORY-0002-evidence/`. Record the actual package, revision, result and limits of new evidence. Source candidates, assisted tests and installed results are distinct.

| Criterion | Existing evidence and limit | Remaining proof |
| --- | --- | --- |
| AC1 · branch identity | `packaged-associations-exact-final-result.json` shows sequential rejection on an older archive. | TASK-0003, 0006, 0011 · clean refresh, concurrent claims, tracker change, independent related branch and recovery without a name-derived identity. |
| AC2 · recovery | `TASK-0004-fixture-result.json` and `TASK-0004-outage-fixture-result.json` show preserved work and refusal. | TASK-0004, 0005, 0011 · child recovery, interrupted Start, setup guidance and consent before changing trackers. |
| AC3 · scope | `scope-modes-fixture-result.json` shows both modes. `installed-small-edit-hook-result.json` applied no edit. | TASK-0006, 0011 · actual bounded edit, use/create/continue, review path, independent safeguards and upgrade choices. |
| AC4 · current evidence | `alternate-delivery-content-fixture-result.json` and `delivery-write-races-current.json` cover individual cases. | TASK-0007, 0008, 0011 · stale review, actual merged content, changed children and current parent review. |
| AC5 · complete and correct | `automatic-closeout-assisted-fixture-result.json` used adapted reads. | TASK-0008, 0009, 0011 · exact scoped receipt, lost response, same-ticket correction, linked recurrence and clean refresh. |
| D7 · layout | `capitalized-lanes-installer-upgrade.json` used fresh data. | TASK-0010 · preserve and restore a mixed board in the fixture. Live adoption stays separate. |

## Task briefs and file scope

The file lists identify likely inspection points. Confirm the exact approved inventory against the existing working changes before editing. No blanket write or deletion authority is granted.

### TASK-0003 · D1 · AC1–2

Keep the original scoped ID when settings change. Reconcile an absent binding before claiming a branch.

- [ ] Race two claims, interrupt publication, then reread. Only one primary survives and related items can have their own branch.

Inspect ticket-flow.py, ticket_flow_associations.py, test_ticket_flow.py.

### TASK-0004 · D2 · AC2

Restore the saved child and tip after a lost binding. Preserve the index and staged, unstaged and untracked bytes.

- [ ] Exercise missing setup, an outage and changed tip. Offer repair and retry, require consent to switch trackers and keep UPF blocking a second start.

Inspect ticket-flow.py, start-ticket, test_ticket_flow.py.

### TASK-0005 · D4 · AC1–2

Use one selected item and one approval per distinct action. Reuse ancestor activation. Separate drafting, readiness and implementation permission.

- [ ] Lose the Start response and resume through Discovery with exactly one receipt. Reject changed inputs. Check using-upf, project-operations, implement-work and track-from-design against the rendered route.

Inspect story_ready.py, gateway.py, native-start.ts, story-readiness.ts, discovery-runtime.ts and affected skill templates.

### TASK-0006 · D3 · AC1, AC3

Retain or remove naming conventions on upgrade without losing verified identity. Keep scope and one-ticket settings consistent across enabled hosts.

- [ ] Exercise use, create and permitted continue with a bounded edit. Show scope differences and review choices. Preserve other protections and edited settings. Confirm UPF blocks simultaneous work.

Inspect installer, branch_convention.py, hook_runtime.py, inventory-guard.py, host adapters and implement-verify.

### TASK-0007 · D5 · AC4

Reuse the released GitHub closeout result for the selected local ticket. Refresh only affected verification and review. Route review-story to one permitted review.

- [ ] Reject superseded review and omitted or reverted alternate delivery. Require current parent evidence even with canceled children. Prevent closing over open children.

Inspect ticket-flow.py, parent_completion.py, story_delivery.py, delivery-closeout.ts and review-story.

### TASK-0008 · D6 · AC5

Bind approved input, scoped item, reviewed and landed revisions to one recoverable state and receipt update. Reuse existing board and checkpoint primitives where supported.

- [ ] Interrupt writes and lose a reply. Recover one exact receipt. Reject a different approval for the same revisions, stale child state and a different store. Verify clean refresh and cleanup offer.

Inspect local_tracker.py, board_files.py, story_delivery.py, ticket-flow.py and provider bindings.

### TASK-0009 · D6 · AC5

Reopen a mistakenly completed item with a durable reason while preserving prior evidence. For recurrence create a new linked item.

- [ ] Replay each action after an interrupted response. Confirm the same corrected ticket or one new linked ticket with no duplicate.

Inspect resolve-ticket, tracker transitions and artifact operations.

### TASK-0010 · D7 · owner direction

Use existing board and import capabilities in the fixture. Compare both lane layouts, IDs, hierarchy, artifact revisions, links, session, association and receipt.

- [ ] Stop on conflicting identities. Restore the original inventory. No live move, deletion or automatic key replacement.

Inspect local_tracker.py, board_import.py, installer and fixture evidence.

### TASK-0011 · D8 · AC1–5

Record exact package identities. Use the normal installer and upgrade in the designated fixture. Confirm local and shared modes and affected generated host instructions.

- [ ] Trace one fixture ticket from branch to GitHub delivery and one matching receipt without a custom tracker bridge. Record assistance, missing capabilities and restoration. Use fixture data for parent checks.

Inspect native-codex-pin.ts, tooling-native-codex.ts, rendered payloads and designated fixture.

### Story gate · Definition of Done

Run required checks once for the final revisions. Complete required review and the separate Thermos pass, resolve findings, release the compatible plugin and confirm the adopted pin.

- [ ] Verify the merged revision, scoped ticket, receipt, source branch and closeout. Keep this as a story gate so delivery does not depend on a child that requires delivery.

Inspect Release, PR and tracker evidence.

## Working agreement

Preserve the current branches. Checkpoint the selected ID, evidence and next action before and after significant work. Keep one task selected. Refresh only changed checks. Use the designated fixture guard and retain evidence outside the fixture. A real delivery run needs the appropriate project permissions. Never report a local fixture ref as GitHub PR acceptance.

Limit instruction changes to using-upf, project-operations, implement-work, track-from-design, implement-verify and review-story where each affects the approved behavior. Inspect the renderer and affected host output. Preserve activation as distinct from implementation permission. Keep the original specifications and requirements. Review and delivery remain on the story so a child never depends on completion of its own parent.

## Definition of Done

- [ ] Verify the acceptance criteria and preserve fixture evidence for the selected ticket and installed packages.
- [ ] Review the exact implementation and delivery revisions, complete required checks, and resolve findings.
- [ ] Verify delivery, read back the same ticket and receipt, and complete the project closeout before marking the Story Done.

Confirm eligibility before the Done write. Read back the resulting ticket and receipt before reporting completion. Require one applicable requirements postflight and the separate Thermos pass. Use project closeout and confirm a clean refreshed source branch. Do not infer completion of FEATURE-0001.
