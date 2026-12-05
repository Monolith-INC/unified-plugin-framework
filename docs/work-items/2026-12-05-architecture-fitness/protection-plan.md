# AGE-259 implementation plan — Require and verify the hosted check

[Feature requirements](adr.md) · [Technical specification](spec.md)

The hosted job from AGE-252 must be on main before making it required. Preserve existing rules and keep the deliberately failing proof pull request outside main. Verify GitHub evidence before closing the Feature and publishing a release.

## Ordered tasks

1. AGE-257. Make the GitHub Actions check required on main, verify that a deliberate fitness violation is blocked, retain a conforming result, and record independent proof before release. [FR-006](adr.md#fr-006) · [AC-FR-006-1](spec.md#ac-fr-006-1).

Review the aggregate Story against the linked requirements and exact accepted Task evidence before delivery.

## File inventory

- `CHANGELOG.md`
- `docs/architecture/invariants.md`
- `docs/work-items/2026-12-05-architecture-fitness/protection-evidence.md`
- `docs/work-items/2026-12-05-architecture-fitness/protection-plan.md`
- `docs/work-items/2026-12-05-architecture-fitness/protection-workflow.json`
