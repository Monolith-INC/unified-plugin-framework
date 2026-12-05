# AGE-250 implementation plan — Validate the workspace policy and detect dependency cycles

[Linear Story plan](https://linear.app/agentical-monolithics/document/age-250-implementation-plan-validate-the-workspace-policy-and-detect-d7ec5215802c)

| Field | Value |
| -- | -- |
| Status | Draft for Story start |
| Feature | [AGE-249](<https://linear.app/agentical-monolithics/issue/AGE-249/enforce-architecture-fitness-on-protected-main>) |
| Requirements | [Decision and delivery requirements](<https://linear.app/agentical-monolithics/document/architecture-fitness-decision-and-delivery-requirements-5fbcdf432409>) · [Technical specification](<https://linear.app/agentical-monolithics/document/architecture-fitness-technical-specification-50d8954b2db4>) |
| Dependency | Reviewed workspace inventory on main. |

## 1. Scope

The first task defines the policy and validator from actual workspace manifests. The second uses that foundation to detect cycles in production and combined graphs.

Expected repository paths include `docs/architecture/policy.json` and focused checks under `scripts/architecture/`. No source import analysis or GitHub gate belongs in this Story.

## 2. Execution order

1. AGE-256 — Define and validate the architecture policy. IMP-001 · [FR-001](adr.md#fr-001) · [AC-FR-001-1](spec.md#ac-fr-001-1).
2. AGE-258 — Detect workspace dependency cycles. IMP-002 · [FR-002](adr.md#fr-002) · [AC-FR-002-1](spec.md#ac-fr-002-1).

## 3. Starting and verifying work

Follow the repository’s Story workflow. At intake, place the approved requirements, acceptance specification and ordered Story plan under `docs/work-items/` with the workflow binding file. Confirm the Tracker state and bind the Story before coding. Work one Task at a time.

Check the actual manifests plus missing, duplicate, unknown and invalid exception fixtures. Verify deterministic cycle reporting and failing exit status.

## 4. Completion review

Before closing, the Story reviewer reads the decision and requirements document and its acceptance specification, then verifies the delivered result against all accepted Tasks. Record the requirement and scenario, completed Task, reviewed revision, evidence link, and outcome. Reopen work for any unmet criterion.

Link the Story review and merged pull request for the Feature’s integration review.

## File inventory

| Task | Paths |
| --- | --- |
| Policy | `docs/architecture/policy.json`, `scripts/architecture/policy.mjs`, `scripts/architecture/test/policy.test.mjs` |
| Dependency graph | `scripts/architecture/dependencies.mjs`, `scripts/architecture/test/dependencies.test.mjs` |
| Story records | `docs/work-items/2026-12-05-architecture-fitness/adr.md`, `docs/work-items/2026-12-05-architecture-fitness/spec.md`, `docs/work-items/2026-12-05-architecture-fitness/plan.md`, `docs/work-items/2026-12-05-architecture-fitness/workflow.json` |
