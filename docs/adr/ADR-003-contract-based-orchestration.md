# ADR-003: Contract-based orchestration rather than a workflow engine

> Approved decision record for integration. Consultation baseline: `502b4c2d5b58c781f119bcae0cfb678155900c1f` (`upf-source.zip`).

| Field | Value |
| --- | --- |
| Status | Accepted in architecture consultation; pending repository review/merge |
| Related specification | [SPEC-001](../work-items/SPEC-001-unified-plugin-framework.md) |
| Existing related ADR | [ADR-001](ADR-001-workflow-adapter-interface.md) |

## 1. Context

ADR-001 uses versioned typed adapters mapping operations to agent-executed skills. Building a scheduler would create competing semantics and infrastructure.

## 2. Decision

Keep contracts, deterministic transitions, readiness and recovery in UPF. Hosts and agents execute assembled skills. Retain the current package boundaries unless concrete evidence warrants a new boundary.

## 3. Considered options

Alternatives: general-purpose execution engine; unconstrained agent prompts. The former is disproportionate; the latter lacks stable verification.

## 4. Consequences

Keep ADR-001 intact, use stable identities and explicit continuation for decisions; preserve host neutrality, local-first model and safe fallbacks. Native qualification remains distinct from compilation.

## 5. Follow-up and verification

Use [roadmap](../architecture/implementation-roadmap.md), [invariants](../architecture/invariants.md) and [verification strategy](../architecture/verification-strategy.md). This ADR records a design decision, not completed implementation or an existing merged ADR.
