# ADR-004: Required architectural fitness checks

> Approved decision record for integration. Consultation baseline: `502b4c2d5b58c781f119bcae0cfb678155900c1f` (`upf-source.zip`).

| Field | Value |
| --- | --- |
| Status | Accepted in architecture consultation; pending repository review/merge |
| Related specification | [SPEC-001](../work-items/SPEC-001-unified-plugin-framework.md) |
| Existing related ADR | [ADR-001](ADR-001-workflow-adapter-interface.md) |

## 1. Context

The declared dependency graph is acyclic and existing CI checks behavior, but allowed dependency directions and additional architectural invariants need executable enforcement.

## 2. Decision

Implement required CI fitness checks, reject new violations, permit only scoped reviewed legacy exceptions with expiry. Configure protected main to require the gate.

## 3. Considered options

Alternatives: manual review only; separate governance service. Neither provides the chosen lightweight enforcement model.

## 4. Consequences

Reuse existing checks; add rule IDs, negative fixtures, diagnostics and deterministic inventory. Static checks are not proof of universal purity. See invariant design.

## 5. Follow-up and verification

Use [roadmap](../architecture/implementation-roadmap.md), [invariants](../architecture/invariants.md) and [verification strategy](../architecture/verification-strategy.md). This ADR records a design decision, not completed implementation or an existing merged ADR.
