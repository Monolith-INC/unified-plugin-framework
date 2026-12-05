# ADR-006: Repository-local durable workflow continuation

> Approved decision record for integration. Consultation baseline: `502b4c2d5b58c781f119bcae0cfb678155900c1f` (`upf-source.zip`).

| Field | Value |
| --- | --- |
| Status | Accepted in architecture consultation; pending repository review/merge |
| Related specification | [SPEC-001](../work-items/SPEC-001-unified-plugin-framework.md) |
| Existing related ADR | [ADR-001](ADR-001-workflow-adapter-interface.md) |

## 1. Context

Discovery already persists immutable versioned-by-filename session records; AGE-196 delivered the Codex terminal continuation. Broader recovery remains part of this decision. Not every question needs durable storage.

## 2. Decision

Extend existing repository-local persistence for workflows requiring durable continuation. Use backward-compatible versioned records, atomic publication, explicit recovery and minimal sensitive data. Ordinary interactions remain session-scoped.

## 3. Considered options

Alternatives: session-only state; mandatory database/service; competing local store. Existing mechanism is preferred.

## 4. Consequences

Persist claims before effects; reconcile uncertain outcomes and avoid blind retries. No claim of exactly-once remote execution from filesystem atomicity. Protect records, define retention, test crashes and concurrent writers.

## 5. Follow-up and verification

Use [roadmap](../architecture/implementation-roadmap.md), [invariants](../architecture/invariants.md) and [verification strategy](../architecture/verification-strategy.md). This ADR records a design decision, not completed implementation or an existing merged ADR.
