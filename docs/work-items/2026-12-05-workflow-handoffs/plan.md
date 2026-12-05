# Implementation Plan — Workflow handoffs

[AGE-239](https://linear.app/agentical-monolithics/issue/AGE-239/fix-discovery-approval-handoff-optional-review-setup-and-menu-language) · [Technical Spec](spec.md)

## Scope and execution order

1. AGE-241. Resolve exact project-local and linked approvals by ticket and revision. [FR-001](adr.md#fr-001) CLI integration covering an approved session, multiple receipts, stale bytes and cross-project isolation.
2. AGE-242. Separate core readiness and optional rendering. Offer the walkthrough once when review completes. [FR-002](adr.md#fr-002) Test core and companion checks, generated review steps, and local rendering using non-GitHub review evidence.
3. AGE-243. Use project language when presenting entry choices. [FR-003](adr.md#fr-003) Exercise CLI and a connected host using the same recorded choices for each language.

4. AGE-244. Preserve the walkthrough decision across sessions and give actionable recovery for expired approvals and unavailable companion sources. [FR-001](adr.md#fr-001) · [FR-002](adr.md#fr-002) Verify the decision across CLI processes and cover both recovery paths.

5. AGE-245. Verify the complete release keeps core setup independent from the optional renderer while rejecting a damaged renderer on demand. [FR-002](adr.md#fr-002) Run the distribution installation and integrity checks.

## Verification and rollout

Review and close each task in order. Verify the integration on the branch, run the full project checks, merge through its pull request, and refresh main in the regular checkout. If a regression ships, revert the pull request and keep project records.
