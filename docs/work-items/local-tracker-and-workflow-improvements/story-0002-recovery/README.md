# STORY-0002 recovery plan

**December 16, 2026 · Phase III plan prepared · Implementation paused**

[Open the remaining work, blockers, task IDs and estimate](03-remaining-work.md). Next after implementation approval is TASK-0003. No task has been activated. The proposed TASK-0001 parent change remains open.

The goal is to finish [Guide work from branch to delivery](../0002-guide-work-from-branch-to-delivery.md) with one owner for each workflow decision and a tracker that shows the remaining work. Keep FEATURE-0001 and its two stories. Preserve the current branches and all local changes.

## Start here

| Phase | Who does the work | Output to bring back | Decision for the project owner |
| --- | --- | --- | --- |
| [I — Assess](01-assessment.md) | Analyst | Evidence for each requirement, change inventory and gaps | Which findings change the scope or require design work? |
| [II — Decide](02-design-decisions.md) | Architect | Smallest sufficient design and explicit exclusions | Which changes and dependencies belong in this story? |
| [III — Replan](03-tracker-plan.md) | Planner | Tracker reconciliation preview, ordered tasks and remaining estimate | Does this plan cover the agreed scope at an acceptable cost? |
| [IV — Deliver](04-execution.md) | Implementer and reviewers | Verified changes, delivery receipts and tracker readback | Does the delivered story meet its Definition of Done? |

Use the same story throughout. The roles describe responsibilities and can be performed sequentially. These worksheets confer no approvals. The [current plan](../story-0002-implementation-plan.md) remains in effect until an agreed revision replaces it.

## Historical baseline before Phase I

- **Delivered** — STORY-0001, TASK-0002 and BUG-0001. Preserve that work.
- **Candidate evidence** — Branch associations, pause and resume, safeguards, activation and closeout have recorded results. Their applicability to the final packages is open.
- **Tracker conflict** — TASK-0003 and TASK-0004 are in Backlog with all criteria checked. The story's implementation checklist and Definition of Done appear in the repository document but are missing from the live description.
- **Dependency** — TASK-0001 awaits [Toolkit issue 11](https://github.com/Monolith-INC/monolithic-code-review-toolkit/issues/11). Its effect on story closeout needs a decision.
- **Estimate** — The original five points assumed reuse of existing interfaces. Retire the preliminary percentages for planning. Estimate remaining work after Phase II.

## Original Phase I assignment · completed

> Run Phase I for STORY-0002 using 01-assessment.md. Inspect both working trees including untracked files, the live tracker, decisions and fixture evidence. Return a populated assessment, unresolved questions and proposed dispositions in the response. Keep the checkouts, tracker and fixture read-only. Stop before changing the design or implementing fixes.

## Decision record

Record the actual decision, date, owner and evidence link when each decision is made. Carry accepted changes into the owning specification and tracker in Phase III. After reconciliation, use the tracker for daily progress.

| Decision | Current state | Decision, date, owner and evidence |
| --- | --- | --- |
| I → II · Assessment accepted | Complete | Owner authorized Phase II on December 16, 2026. |
| II → III · Scope and ownership agreed | Complete | Owner approved the revised D1–D8 design and skill amendment and authorized Phase III on December 16, 2026. |
| III → IV · Plan and estimate accepted | Pending | [Remaining work and readback](03-remaining-work.md). Phase IV has not started. |
| IV · Delivery verified | Pending | — |
