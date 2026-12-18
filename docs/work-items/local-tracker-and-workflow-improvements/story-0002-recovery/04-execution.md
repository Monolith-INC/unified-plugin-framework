# IV · Execute and close STORY-0002

[Recovery plan](README.md) → [Replan](03-tracker-plan.md) → **Deliver**

**Entry** — Confirm the selected task, agreed scope, current session and explicit `IMPLEMENTATION APPROVED` for the applicable work. Deletions require `CODEX DELETION AUTHORIZED`. A planning decision does not grant either permission.

## One task at a time

- [ ] **Before** — Read the tracker, session, branch, open PRs and working changes in both repositories. Resume the existing story branch. Preserve unrelated and uncommitted work. Checkpoint the task ID, criterion, file scope, current revision and next action.
- [ ] **Implement** — Reproduce the gap with the narrowest useful test. Reuse the agreed owner. Keep decisions pure and isolate provider effects. Work only on the selected outcome.
- [ ] **Verify** — Run focused tests against the affected package. Use compiled JavaScript for TypeScript tests and keep type checking separate. Record actual outcomes, including failures and assisted steps.
- [ ] **Record** — Check the scoped diff. Preserve a coherent commit where authorized. Link evidence and update the selected task through the tracker. Read back its status. Explain any difference between acceptance evidence and the current state.
- [ ] **After** — Checkpoint the result, remaining gaps, branch, revision, pending files and next action. If scope, ownership or estimate changes materially, bring the specific decision back to [Phase II](02-design-decisions.md) before expanding work.

### Reusable checkpoint

| Task / criterion | Repository, branch and revision or digest | Expected → observed | Test and evidence path | Tracker readback | Blocker or next action |
| --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | — |

## Integrated qualification

1. Identify the exact CWP package and UPF revision. Verify the normal installer selects the intended runtime and tracker. Check fresh setup and upgrade, local and shared modes, and required host paths. Label assisted evidence explicitly.
2. Use only the existing UPF fixture on clean `develop` through `bash scripts/dev-hooks/fixture-test.sh`. Use the actual issue number and repository naming rules. Save evidence outside the fixture. Preserve dirty work or unmerged commits and follow the branch deletion guard.
3. For any approved live migration, verify the released runtime first. Capture the inventory and recoverable backup. Compare IDs, contents, links, settings and active session before and after. Stop on collisions or mismatches. Preserve both records and use the tested restoration path.
4. Run each repository's required checks against the final candidate before pushing. For UPF run frozen install, build, separate typecheck, tests, payload verification and hook tests. Reuse evidence only when it matches the candidate. Record skipped cases.
5. For the behavior change, use one requirements postflight on the open PR and one Thermos pass per applicable project rules. Post only with confirmation. Resolve findings together. Refresh affected evidence after changes. Track CWP delivery and the verified UPF dependency pin separately.

## Final acceptance report

Fill each row with a result and evidence for the delivered revision. Record failed, blocked and unverified outcomes explicitly.

| Required outcome | Exact evidence and result |
| --- | --- |
| AC1 · Start and recover scoped branches | Pending |
| AC2 · Preserve paused work and recover access | Pending |
| AC3 · Apply selected safeguards and scope review | Pending |
| AC4 · Revalidate changes, alternate delivery and parent criteria | Pending |
| AC5 · Confirm completion, correction and recurrence | Pending |
| Definition of Done 1 · Installed fixture evidence for all criteria | Pending |
| Definition of Done 2 · Checks, exact reviews and findings resolved | Pending |
| Definition of Done 3 · Merged change, same ticket, receipt and project closeout | Pending |

**Closeout order** — Verify the merged PR matches the branch tip. Run the configured ticket-flow helper with `closeout <PR>`. Confirm delivery evidence and the selected ticket's Done state, using the existing receipt if already written. Read back the same identity and receipt before `finish --done STORY-0002`. Verify clean local `main` matches `origin/main`. Report any pending recovery. Evaluate the parent separately against its own completion rule.
