# III · Reconcile the tracker and estimate remaining work

[Recovery plan](README.md) → [Decide](02-design-decisions.md) → **Replan** → [Deliver](04-execution.md)

**Entry** — Use the accepted scope and evidence from Phases I and II. Produce a before-and-after preview first. This worksheet is a proposal. No task IDs have been allocated.

## Reconciliation preview

| Record | Observed December 16 | Proposed action and check |
| --- | --- | --- |
| FEATURE-0001 | Active with two stories | Preserve hierarchy and delivered STORY-0001. Show what remains for STORY-0002. |
| STORY-0002 | In Progress, five unchecked criteria | Compare [story](../0002-guide-work-from-branch-to-delivery.md) and [plan](../story-0002-implementation-plan.md) with live text and attached revisions. Preserve original requirements. Add the agreed Definition of Done, evidence links, next action and blockers. |
| TASK-0001 | Backlog, upstream dependency | Record dependency, current release check and whether it gates closeout. Keep its ID. |
| TASK-0002 and BUG-0001 | Done | Preserve history. Reference prerequisite evidence without reopening delivered work. |
| TASK-0003 | Backlog, four criteria checked | Verify AC1 evidence against its task completion rule. Propose the supported state and record any missing proof. |
| TASK-0004 | Backlog, three criteria checked | Verify AC2 evidence and the selected one-ticket policy. Distinguish verified behavior from formal completion. |
| Tracker configuration | Capitalized Markdown and lowercase JSON coexist | Identify the configured store, readers and writers. Reconcile conflicting instructions. Keep data movement separate from ticket updates. |
| Agent orientation | Points to an earlier prerequisite | After reconciliation, point to the selected story, active task and next action. Keep historical evidence intact. |

## Candidate work in dependency order

Use the existing task if it covers the outcome. Drop rows already satisfied. Split independent changes that cannot be verified together. These labels are planning references only.

| Proposed outcome | Coverage and owner | Depends on | Observable completion |
| --- | --- | --- | --- |
| Resolve remaining lifecycle duplication | AC1–2, AC4–5 · CWP and UPF | Accepted ownership findings | Each disputed decision runs once. Existing sessions survive a retry. |
| Finish safeguard configuration | AC3 · CWP, UPF selection | Agreed safeguards | Upgrade preserves conventions. Allowed edits, warnings, blocking and scope review work through installed entry points. |
| Verify closeout and correction gaps | AC4–5 · CWP with UPF providers | Agreed evidence rules | Stale evidence fails, verified delivery reads back once, correction and recurrence take different paths. |
| Qualify tracker migration if included | Later direction · CWP | Agreed layout and collision handling | Existing fixture preserves every ID, link, artifact and active session. Record restoration proof. |
| Qualify installed packages | AC1–5 · UPF | Accepted changes available together | Normal installer and both sharing modes tested in the designated fixture. Record exact versions and exceptions. |
| Adopt verified layout if included | Owner decision · UPF | Verified runtime available, migration proof and authorization | Live readback matches the inventory. Preserve conflicting data. |
| Review and deliver | Story Definition of Done · repository owners | Required proof and review path available | Checks and reviews match the delivered revisions. Verified receipt and project closeout recorded. |

### Task brief and estimate

For each retained row, capture the following in the approved task template. Keep planning references distinct from tracker IDs.

| Field | What to write |
| --- | --- |
| Parent, outcome and scope | STORY-0002, exact criterion or owner decision, expected user behavior, exclusions |
| Ownership | Repository, affected files, existing capability to reuse |
| Acceptance | Starting state, action, expected result, failure or recovery case and evidence location |
| Dependencies | Predecessor, external blocker, owner and release condition |
| Remaining effort | Low–high hands-on hours for implementation and verification, confidence and assumptions. Track external wait separately. |
| Progress | State, next action, latest evidence and outstanding gap |

Sum remaining ranges once for the sequential plan. Count integrated qualification and review once. Exclude completed effort and show unresolved waits separately. If a dependency has no known release date, leave the delivery date open.

## Apply and verify when authorized

- [ ] Present the exact record changes, new tasks, estimate and unresolved gates. Recheck IDs and revisions before writing.
- [ ] Use the configured tracker workflow. Preserve existing IDs and parent links. Keep one selected task in progress. Reconcile factual status separately from implementation approval.
- [ ] Read back each affected record, hierarchy and artifact revision. On an uncertain write, read before retrying. Resolve conflicts without overwriting newer work.
- [ ] Open the tracker as a reader. Confirm it answers what is active, what passed, what remains, what is blocked and what happens next.

**Exit** — Return the revised plan, actual task IDs, estimate and readback. If writes are pending, label the result a preview. Record the owner's scope and implementation decision before Phase IV.
