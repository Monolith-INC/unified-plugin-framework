# ADR-008: No mandatory centralized telemetry

> Approved decision record for integration. Consultation baseline: `502b4c2d5b58c781f119bcae0cfb678155900c1f` (`upf-source.zip`).

| Field | Value |
| --- | --- |
| Status | Accepted in architecture consultation; pending repository review/merge |
| Related specification | [SPEC-001](../work-items/SPEC-001-unified-plugin-framework.md) |
| Existing related ADR | [ADR-001](ADR-001-workflow-adapter-interface.md) |

## 1. Context

Release quality requires evidence, but the deployment model is local-first and records may contain sensitive project context.

## 2. Decision

Use local diagnostics, reproducible issues, regression tests, explicit feedback and versioned qualification records. Do not require centralized telemetry.

## 3. Considered options

Alternatives: mandatory analytics service; no operational evidence at all.

## 4. Consequences

Redact sensitive data and make sharing explicit. Missing evidence is unverified, not a passing result. Retain the approved release targets and inspect real failures.

## 5. Follow-up and verification

Use [roadmap](../architecture/implementation-roadmap.md), [invariants](../architecture/invariants.md) and [verification strategy](../architecture/verification-strategy.md). This ADR records a design decision, not completed implementation or an existing merged ADR.
