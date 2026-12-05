# ADR-007: Local-first and repository-scoped deployment

> Approved decision record for integration. Consultation baseline: `502b4c2d5b58c781f119bcae0cfb678155900c1f` (`upf-source.zip`).

| Field | Value |
| --- | --- |
| Status | Accepted in architecture consultation; pending repository review/merge |
| Related specification | [SPEC-001](../work-items/SPEC-001-unified-plugin-framework.md) |
| Existing related ADR | [ADR-001](ADR-001-workflow-adapter-interface.md) |

## 1. Context

The existing framework installs into target projects and integrates optional tracker/knowledge/host capabilities. Central mandatory infrastructure is outside scope.

## 2. Decision

Maintain a repository-scoped, host-independent, local-first architecture with optional external integrations and no new mandatory infrastructure. Future optional synchronization requires separate design approval.

## 3. Considered options

Alternatives: centralized multi-project platform; mandatory remote store.

## 4. Consequences

Qualify actual host/platform capabilities separately. Preserve project settings, local and Linear abstractions, and existing host-specific edges. No proprietary agent engine.

## 5. Follow-up and verification

Use [roadmap](../architecture/implementation-roadmap.md), [invariants](../architecture/invariants.md) and [verification strategy](../architecture/verification-strategy.md). This ADR records a design decision, not completed implementation or an existing merged ADR.
