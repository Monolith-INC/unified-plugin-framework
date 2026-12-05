# Architecture fitness — technical specification

[Linear specification](https://linear.app/agentical-monolithics/document/architecture-fitness-technical-specification-50d8954b2db4)

| Field | Value |
| -- | -- |
| Status | Draft for implementation review |
| Decision and requirements | [Delivery requirements](<https://linear.app/agentical-monolithics/document/architecture-fitness-decision-and-delivery-requirements-5fbcdf432409>) · [ADR-004](<https://github.com/Monolith-INC/unified-plugin-framework/blob/main/docs/adr/ADR-004-architecture-fitness.md>) |
| Verification strategy | [Architecture verification](<https://github.com/Monolith-INC/unified-plugin-framework/blob/main/docs/architecture/verification-strategy.md>) |

## Context and scope

Check the declared workspace graph first, then check resolved imports and configured pure modules. Compose the checks in the existing workflow and require the result on protected main. Reuse existing contract, algebraic law, and binding checks. Continuous documentation generation and host qualification remain in later roadmap milestones.

## System design and interfaces

The repository policy records its schema version, allowed dependency categories, pure-module selectors, forbidden imports, and explicit exceptions. Read package manifests and the project's TypeScript configuration. Emit stable machine-readable and human-readable diagnostics with the rule, path, and location where available. The final command returns a nonzero result when scope-relevant evidence is invalid. Authenticated repository settings are needed for GitHub branch protection.

## Acceptance scenarios and failure modes

### AC-FR-001-1

[FR-001](adr.md#fr-001) (IMP-001). Given the tracked workspace and a complete policy, when policy validation runs, then it accepts the valid baseline and rejects fixtures with missing, unknown, duplicate, or wildcard package entries and expired or incomplete exceptions.

### AC-FR-002-1

[FR-002](adr.md#fr-002) (IMP-002). Given the current manifests and cyclic fixtures, when the checker runs, then the current graph passes, an injected cycle reports its exact path and fails, and reordered inputs yield the same diagnostic.

### AC-FR-003-1

[FR-003](adr.md#fr-003) (IMP-003). Given TypeScript aliases and relative imports, when checks run on good and forbidden fixtures, then permitted imports pass and an undeclared or forbidden edge fails with a rule ID and source location.

### AC-FR-004-1

[FR-004](adr.md#fr-004) (IMP-004). Given a designated pure module and a permitted filesystem boundary, when checks run, then an injected effect or mutation fails with a rule ID and location, while the permitted boundary passes.

### AC-FR-005-1

[FR-005](adr.md#fr-005) (IMP-005). Given valid source and negative fulfillment, law, contract-version, and binding fixtures, when the command runs, then the baseline passes and every applicable violation fails with a traceable diagnostic.

### AC-FR-006-1

[FR-006](adr.md#fr-006) (IMP-006). Given separate conforming and violating pull requests, when the gate runs, then the valid check passes, the violating check fails, and branch protection prevents merging that violating change.

## Sign-off

Each Story’s reviewer checks its allocated criteria against the aggregate of accepted Tasks at the delivered revision. Feature review then checks all six criteria against the accepted Story reviews, verifies that the cross-Story interfaces work together, and records a valid and a blocked pull request as evidence for the GitHub gate.
