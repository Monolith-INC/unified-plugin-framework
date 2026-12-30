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

## Subsequent native handoff qualification

The live retest exposed separate ownership and artifact gaps after the corrected intake. The accepted release scope covers these additional, owner-specific corrections:

- UPF requires the native BMad finalized requirements before Agile refinement, including Quick Discovery with no optional steps. The native CWP assessor verifies planning completeness rather than treating an existing plan as sufficient.
- Agile owns drafting, enrichment, validation and breakdown. CWP owns approved native Markdown board publication and persisted Task states, including the verified completed Breakdown. UPF forwards the exact native references; it does not implement a second tracker or planning review.
- Retire the UPF `implement-work` projection. Route a verified active Story to CWP's native `codex_workflows` entry point, preserving exact Ready/Start and artifact coverage. Forward CWP's local verification result to the MCRT `review-story-preflight` entry point without requiring a pull request.
- Check actual framework skill names against the portable source inventory rather than a historical minimum count. Preserve safeguards, exact receipts, and recovery on failure.

## Release qualification, 30 December 2026

The initial dev.8 runtime (`8afe084`) passed installed red-before/green-after execution and verification handoff regressions. The inventory check was corrected separately (`a067321`); the packaged runtime remained unchanged. CWP 0.5.36-dev.6 (`780c60e`) passed its native quality gate. The full UPF suite passed 950 tests, with three timeout cancellations passing on isolated rerun and 65 platform/opt-in skips. All three host payloads, offline host specifications and the artifact-only distribution contract passed; the initial installer timeout probe passed in isolation. The native Agile/CWP publication regression also passed with actual archived draft and specification bytes.

A fresh install in the actual fixture on the unchanged `develop` base (`5ee8ef7`) verified empty tracker, direct unpublished intake, requirements-first handoff, one standalone Story plus five Tasks, native Breakdown Done, complete planning and native Ready/Start. The wrong-branch Start preview refused correctly. The real installed regression verified CWP as execution owner. The clean-state qualification reused the earlier genuinely assessed design and plan bytes and replayed the exact previously tested Git commit (`ef6bce4`) with provenance-labeled verification evidence. CWP returned `review-story-preflight`; UPF advanced to Verification with MCRT as owner and no PR prerequisite. No new application development or product acceptance was asserted; this deterministic replay is not a separate fresh model-authoring run. The earlier live committed-scope review had an inconclusive application-specific accessibility criterion, outside the UPF release acceptance scope.

Release dependency order: publish CWP first, verify the published archive checksum, pin that exact CWP release in UPF, run CI and verify the released UPF assets. Keep fixture branches and qualification evidence local.

### Release review corrections

The independent correctness and architecture review found two additional intake/publication edges and one stale recovery diagnostic. A readable malformed index with no matching file and no mention of the requested key no longer blocks a published tracker reference; positively matched or uncertain draft searches still fail closed. Standalone Story publication rejects a substitute requirements file and binds the complete approved BMad source. The retired implementation template diagnostic points exclusively to native CWP. The installed verification regression now permits the Review Task to remain pending at native preflight. The three behavior regressions failed before correction and passed after it; the real native publication test rejected the substituted requirements with zero tracker items, then published the intended Story and Tasks. The pending-Review installed verification check passed. Multi-Story partition verification and broader historical binding cleanup remain outside the qualified standalone scope.

The [CWP v0.5.36 release](https://github.com/Monolith-INC/codex-workflows-plugin/releases/tag/v0.5.36) was published from `df61aab09ecec091075a0aa61695de252279946e`. GitHub asset `972347212` had SHA-256 `4fc9f987371ee58ca0ef55ceb189cafbfc3ae38c9749b20e8882729a62beb1c0`, verified by downloading the attached archive and checking every member against the qualified dev.6 archive. Only version, changelog and generated manifest metadata differ.
