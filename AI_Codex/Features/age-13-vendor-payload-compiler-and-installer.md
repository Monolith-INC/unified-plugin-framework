---
type: feature
id: AGE-13
title: Vendor Payload Compiler and Transactional Installer
milestone: M4 — Vendor Payload Compiler & Transactional Installer
target: 2026-09-25

---

# AGE-13 — Vendor Payload Compiler and Transactional Installer

Historical document status: planned.

## Outcome

Extend the portable toolkit with required Claude, Cursor, and Codex adapters. Each adapter owns its vendor schemas, deterministic transformation logic, payload validation, installation-plan rules, and shipped prebuilt payload. Users install one selected payload through one transactional `agent-plugin install` operation.

Compilation is a release-time responsibility. Installation never compiles, wires, generates after installation, selects an alternate delivery mechanism, or enters a second activation workflow.

## Specs

- Accepted: [[Features/age-13-design-doc]]
- Accepted: [[Features/age-13-tech-spec]]
- Accepted: [[Features/age-13-api-contract]]
- Accepted: [[Features/age-13-implementation-plan]]

## Linear Breakdown

| Ticket | Deliverable | Due |
| --- | --- | --- |
| AGE-14 | Canonical source, bundle, and installation contracts | 2026-08-14 |
| AGE-15 | Adapter SDK and conformance harness | 2026-08-21 |
| AGE-16 | Deterministic compiler and shipped-payload pipeline | 2026-08-28 |
| AGE-17 | Cursor adapter and payload | 2026-09-04 |
| AGE-18 | Claude adapter and payload | 2026-09-04 |
| AGE-19 | Codex adapter and payload | 2026-09-11 |
| AGE-20 | Common transactional installer | 2026-09-11 |
| AGE-21 | Single install command | 2026-09-18 |
| AGE-22 | End-to-end conformance, security, drift, and rollback | 2026-09-23 |
| AGE-23 | Documentation and release | 2026-09-25 |

## Architectural Invariants

1. Canonical plugin content has exactly one authored source.
2. Claude, Cursor, and Codex are the complete vendor set for M4.
3. Each vendor has exactly one registered adapter.
4. Each adapter produces and ships exactly one complete payload for a plugin version.
5. Generated payloads are reproducible and never edited directly.
6. `agent-plugin install` is the only installation operation.
7. Every vendor uses the same transaction engine.
8. Failure restores the exact pre-install target state.
9. `@agent-plugins/core` remains portable and vendor-neutral.
10. No install-time compilation, wire command, dynamic artifact service, post-install generation, fallback adapter, or alternate delivery workflow exists.
