# BUG-0019 — Fresh Discovery intake enters the tracker prematurely

## Failure and owner
Fresh public UPF 0.15.3 qualification, 29 December 2026: both `DAY-001` and `backlog/DAY-001-task-counts.md` returned the CWP native `work_item_not_found` recovery. The native tracker is deliberately empty; the indexed unpublished draft is present and verified. UPF owns Discovery entry and incorrectly looked up a tracker item before selecting the local intake source. CWP's result is correct; error-code translation alone does not correct ownership.

## Smallest correction
- Resolve an exact indexed backlog key or direct backlog Markdown path using the existing bounded, confined draft finder before opening any tracker session or reading any work item.
- Open Discovery with the canonical indexed key, original request, exact verified draft path and revision. Ambiguous, malformed or changed drafts remain failures requiring specific recovery. No publication or tracker write is authorized.
- Existing published references without a local draft retain the configured native tracker route and saved approval/continuation behavior. An explicitly selected approved revision stays on the tracker route.
- Keep source skill guidance consistent with the actual entry order. Do not change CWP, Agile, tracker storage or later workflow stages.

## Verification
Focused unit and integration regressions demonstrate the no-tracker-call requirement, equivalent bare key/path, exact path selection, traversal and stale source rejection, and preserved published entry. Local candidate only; native owner upgrade and public release are outside this correction until live retest is accepted.
