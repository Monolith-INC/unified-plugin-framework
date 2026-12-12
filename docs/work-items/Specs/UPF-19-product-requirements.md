# PRD: First-request Discovery from an existing tracker item

| Field | Value |
| -- | -- |
| Purpose | Define what a developer must be able to do after a normal install. |
| Agent Workflow | Read before design, specifications, and planning. Product owner approves the requirements revision before execution. |
| Status | Draft |
| Product Owner | Théo Carranza, approval pending |
| Design / Eng Leads | Not assigned |
| Linear Project | [existing local Story](../Tickets/Backlog/UPF-19-host-azure-discovery.md) is authoritative for this fix. |
| Target Release | Unassigned; qualify a prerelease before promotion. |

> **TL;DR:** A developer pastes a supported work-item link and starts shaping that same item in a fresh Codex Desktop chat after the normal interactive install. The existing project connector supplies the evidence; UPF chooses the next Discovery step.

## 1. Problem & Opportunity

- **User Problem:** A valid first request can fail before a tracker call, route to the wrong skill, or wait on a connector that cannot complete sign-in from the host.
- **Evidence:** The released path rejected the pasted link. The installer’s successful read was for another item in another process. The candidate reached the correct result only after a fixture-local repair and did not prove the normal interactive install.
- **Business Impact:** A developer should not need to diagnose connector setup or burn agent quota to begin ordinary work.

## 2. Success Metrics

| Metric Type | Metric | Baseline | Target | Timeframe |
| -- | -- | -- | -- | -- |
| Primary | Complete required first-run scenario | Not demonstrated on the shipping path | One passing run on the exact candidate, with complete evidence; no statistical reliability claim | Before promotion |
| Secondary | Workarounds needed for the first request | Numeric retry or fixture repair in prior runs | Zero; normal hook approval and browser sign-in are allowed | Qualification |
| Guardrail | Tracker writes or additional private connector launches during Discovery | Older Discovery launched a private connector | Zero of either in the qualifying chat | Qualification |

## 3. Target Users & User Stories

- Developer using Codex Desktop on Linux with a project-scoped tracker configured.
- As a developer, I can paste an existing item link and reach the correct Discovery choice or continuation without re-entering the item or invoking a skill.
- As a developer, I can tell what blocked the current request and retry it without losing its identity.

## 4. Requirements

[ADR requirements](../../adr/ADR-011-discovery-through-the-selected-host-adapter.md#requirements) are normative; the [acceptance scenarios](UPF-19-acceptance-spec.md) define how to prove each one. Existing Story acceptance IDs remain in use.

| Priority | Requirement | Acceptance Criteria | Linear Issue |
| -- | -- | -- | -- |
| P0 | Open-ended Discovery intake; scoped validation only for a tracker read | [FR-001](../../adr/ADR-011-discovery-through-the-selected-host-adapter.md#fr-001), AC1 | Local UPF-19 |
| P0 | Host-backed read and safe handoff | [FR-002](../../adr/ADR-011-discovery-through-the-selected-host-adapter.md#fr-002), AC2 | Local UPF-19 |
| P0 | Complete linked-design decision | [FR-003](../../adr/ADR-011-discovery-through-the-selected-host-adapter.md#fr-003), AC3 | Local UPF-19 |
| P0 | Actionable recovery, repeatable setup, exact release evidence | [FR-004–006](../../adr/ADR-011-discovery-through-the-selected-host-adapter.md#fr-004), AC4–AC5 | Local UPF-19 |
| P0 | No tracker writes or disclosure of credentials | [NFR-SAFETY-001](../../adr/ADR-011-discovery-through-the-selected-host-adapter.md#nfr-safety-001) | Local UPF-19 |

## 5. Scope Boundaries (Out of Scope)

Tracker publication, Ready/Start, delivery closeout, an approval-marker publisher, other host parity, new widgets, credential managers, and the separate knowledge/review plugin warnings. A successful prerelease does not qualify the full product journey.

## 6. UX, Edge Cases & Dependencies

- [Design Brief](UPF-19-design-brief.md) owns user-visible flow and copy. No separately designed UI.
- [Technical Spec](UPF-19-technical-spec.md) owns interfaces and compatibility.
- The existing project registration, normal host trust review, and system-default browser are part of the supported path. A different project, stale tool result, incomplete revision history, and unavailable connector terminate or pause the current request without guessing.

## 7. Go-To-Market & Launch Checklist

- [ ] Product owner signs the exact requirement revision.
- [ ] User guide explains normal host trust and sign-in, and what an installer receipt establishes.
- [ ] Required source checks and exact-head reviews pass.
- [ ] Release owner reads the [qualification record](UPF-19-verification.md) before promotion; release notes describe only verified scope. No analytics rollout is required.
