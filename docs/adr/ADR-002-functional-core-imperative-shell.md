# ADR-002: Functional Core, Imperative Shell and hexagonal boundaries

> Approved decision record for integration. Consultation baseline: `502b4c2d5b58c781f119bcae0cfb678155900c1f` (`upf-source.zip`).

| Field | Value |
| --- | --- |
| Status | Accepted in architecture consultation; pending repository review/merge |
| Related specification | [SPEC-001](../work-items/SPEC-001-unified-plugin-framework.md) |
| Existing related ADR | [ADR-001](ADR-001-workflow-adapter-interface.md) |

## 1. Context

The repository already mandates functional programming in `AGENTS.md` and separates typed decisions from explicit effects. Source-level modularity alone does not guarantee purity.

## 2. Decision

Make Functional Core, Imperative Shell the primary architecture; use hexagonal boundaries at host, tracker, filesystem/network/process integrations. Require immutability, explicit typed results, deferred/isolated effects, ADTs and applicable algebraic laws.

## 3. Considered options

Alternatives: conventional mutable service classes, or a new FP abstraction framework. Neither is necessary; reuse existing patterns.

## 4. Consequences

Review pure module boundaries and enforce mechanical rules with fitness tests. Core may contain explicit filesystem boundary code; do not equate portable with globally pure. Some semantic constraints require review.

## 5. Follow-up and verification

Use [roadmap](../architecture/implementation-roadmap.md), [invariants](../architecture/invariants.md) and [verification strategy](../architecture/verification-strategy.md). This ADR records a design decision, not completed implementation or an existing merged ADR.
