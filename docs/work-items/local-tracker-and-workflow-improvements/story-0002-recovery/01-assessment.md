# I · Assess requirements and existing work

[Recovery plan](README.md) → **Assess** → [Decide](02-design-decisions.md)

**Deliverable** — A read-only report that accounts for each requirement and each significant change. The entries below are starting evidence. Final assessments are open.

## 1. Establish the baseline

- [ ] Compare the [story and its five criteria](../0002-guide-work-from-branch-to-delivery.md#-acceptance-criteria), [implementation plan](../story-0002-implementation-plan.md) and FEATURE-0001 specification with the live story and attached artifacts. Use the original wording when adjudicating a difference.
- [ ] Check the original decisions in the local planning record, then the later ownership correction and latest session. Distinguish owner decisions from earlier proposals. Record conflicts with dates and sources.
- [ ] Refresh HEAD, branch, changed files, untracked files, open PRs, installed runtime and fixture status. Check staged and unstaged differences. Record a content digest or exact revision for evidence comparisons. A branch tip alone cannot identify uncommitted code.
- [ ] Group changes by behavior. Account for new tests and removed coverage. Compare each group with the pre-story implementation and the dependency version actually installed.

| December 16 starting point | Branch | Base HEAD | Changed or untracked paths before this packet |
| --- | --- | --- | ---: |
| Unified Plugin Framework (UPF) | feature/STORY-0002-guide-work-from-branch-to-delivery | 10c7286 | 23 |
| Codex Workflows Plugin (CWP) | codex/story-0002-ticket-lifecycle | 8199812 | 46 |

### Local source index

Paths below are relative to the UPF checkout. These private records stay local. Resolve the live root from `.codex-workflows/integrations.json` first.

| Source | Location |
| --- | --- |
| Original decisions | `AI_Codex/Tickets/Backlog/draft-local-tracker-and-workflow-improvements.md` |
| Tracker and attached plans | `AI_Codex/Tickets/{in_progress,backlog,done,artifacts}/` |
| Later ownership direction | `AI_Codex/Agent_Reports/STORY-0002-ticket-policy-migration-progress.md` |
| Last pause | `AI_Codex/Agent_Sessions/` · event `pause:story-0002-2026-12-16` |
| Results below | `AI_Codex/Agent_Reports/STORY-0002-evidence/` · append `.json` to each result name |

## 2. Check each outcome

| Criterion and owner | Evidence to inspect | What still needs a conclusion |
| --- | --- | --- |
| AC1 · CWP branch association · TASK-0003 | `packaged-associations-exact-final-result`, `branch-conventions-fixture-result` | Clean behind source refresh, branch creation, scoped primary and related identities, tracker switch, competing claims and interrupted publication. Distinguish local from shared mode. |
| AC2 · CWP recovery · TASK-0004 | `TASK-0004-fixture-result`, `TASK-0004-outage-fixture-result`, `discovery-resume-fixture-result` | Compare file bytes and index, changed tip, urgent work policy, missing setup, access failure and explicit consent to switch trackers. |
| AC3 · CWP safeguards | `scope-modes-fixture-result`, `installed-small-edit-hook-result`, `upgrade-settings-fixture-result`, `pr-title-setup-fixture-result` | Check use/create/continue choices, scope diff and review, structured Markdown, prior conventions and per-safeguard warn/block behavior. The hook smoke test applied no patch. |
| AC4 · CWP decisions with UPF provider evidence | `alternate-delivery-content-fixture-result`, `parent-criteria-final-fixture-result`, `delivery-write-races-current` | Match evidence to the reviewed change, invalidate stale checks, reject reverted delivery and verify the parent's own criteria after cancellation. |
| AC5 · CWP closeout with UPF writes and readback | `automatic-closeout-assisted-fixture-result`, `finish-readback-fixture-result`, `delivery-write-races-current` | Prove the same ticket and receipt with normal installed configuration. Earlier reads were adapted. Check source refresh, optional cleanup, mistaken Done correction and recurrence as a new ticket. |
| Later direction · CWP tracker layout | `capitalized-lanes-installer-upgrade` | Candidate preserved settings and an artifact. Check existing mixed lanes, collisions, active session and all identities before proposing a live move. |

## 3. Return the findings

Use one row per distinct behavior. Split a criterion when results differ. Use **verified**, **partial**, **missing**, **blocked** or **unknown**. Identify the exact candidate, assistance and limitations. Missing evidence alone does not prove missing code.

| Requirement or dated decision | Prior behavior → current change and files | Result and evidence | Remaining gap | Disposition and reason |
| --- | --- | --- | --- | --- |
| Copy per finding | — | — | — | — |

Choose retain, complete, simplify, relocate, consolidate, defer or propose removal. Flag changes without a requirement. Identify what would fail if each disputed mechanism were omitted.

**Exit** — Account for every changed path and every criterion, list conflicting records and evidence gaps, then send the owner the decision list. No code, tracker, branch or fixture changes in this phase.
