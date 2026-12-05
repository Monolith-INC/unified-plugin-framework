# ADR-005: Docs-as-Code and committed generated architecture facts

> Approved decision record for integration. Consultation baseline: `502b4c2d5b58c781f119bcae0cfb678155900c1f` (`upf-source.zip`).

| Field | Value |
| --- | --- |
| Status | Accepted in architecture consultation; pending repository review/merge |
| Related specification | [SPEC-001](../work-items/SPEC-001-unified-plugin-framework.md) |
| Existing related ADR | [ADR-001](ADR-001-workflow-adapter-interface.md) |

## 1. Context

At consultation, the README listed six of seven pins and the architecture guide omitted the project package. The reference integration reconciles both. Agents need current facts as well as humans.

## 2. Decision

Generate deterministic Markdown/JSON/PlantUML facts from authoritative contracts, manifests, locks and evidence; commit generated architecture outputs and fail CI on drift. Keep rationale, specifications and ADRs human-maintained.

## 3. Considered options

Alternatives: all prose maintained manually; CI-only generated outputs. The first drifts; the second hides facts from local readers/agents.

## 4. Consequences

Do not commit generated vendor payloads. Exclude volatile timestamps and self-referential commit IDs. Respect release-document traversal and packaging. Included baseline inventory is historical; implement continuous generation separately.

## 5. Follow-up and verification

Use [roadmap](../architecture/implementation-roadmap.md), [invariants](../architecture/invariants.md) and [verification strategy](../architecture/verification-strategy.md). This ADR records a design decision, not completed implementation or an existing merged ADR.
