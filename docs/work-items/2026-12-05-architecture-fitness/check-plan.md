# AGE-252 implementation plan — Architecture fitness command and hosted check

[Feature requirements](adr.md) · [Technical specification](spec.md)

This Story follows the accepted boundary checks from AGE-251. It delivers FR-005 and the hosted check portion of FR-006. Review the GitHub check source here, then require it separately when the check exists on main.

## Ordered tasks

1. AGE-254. Compose policy, dependency, import, pure-module, workflow contract, and existing law checks into the verification command. Test negative contract and suite outcomes. [FR-005](adr.md#fr-005) · [AC-FR-005-1](spec.md#ac-fr-005-1).
2. AGE-260. Run the command as a named GitHub check for pull requests and existing release validation. AGE-259 activates branch protection after this has shipped. [FR-006](adr.md#fr-006) · [AC-FR-006-1](spec.md#ac-fr-006-1).

Review the aggregate Story against the linked requirements and exact accepted Task evidence before delivery.

## File inventory

- `package.json`
- `scripts/architecture/check.mjs`
- `scripts/architecture/test/check.test.mjs`
- `docs/architecture/invariants.md`
- `.github/workflows/ci.yml`
- `docs/work-items/2026-12-05-architecture-fitness/check-plan.md`
- `docs/work-items/2026-12-05-architecture-fitness/check-workflow.json`
