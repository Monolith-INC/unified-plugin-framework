# Implementation Plan: UPF-19 first-request Discovery

| Field | Value |
| -- | -- |
| Purpose | Deliver the selected-adapter fix with reviewable requirements and a reproducible acceptance gate. |
| Agent Workflow | Read this plan before resuming. Read and record the linked documents at the gates below. Execute the approved scope. Gate PASS is recorded separately against exact evidence. |
| Status | Approved for execution; release gates pending |
| Owner | Not assigned; Théo Carranza is the approval point |
| Linear Project | [local UPF-19](../Tickets/Backlog/UPF-19-host-azure-discovery.md) remains authoritative |
| Parent Spec / PRD | [PRD](../Specs/UPF-19-product-requirements.md) · [Technical Spec](../Specs/UPF-19-technical-spec.md) |
| Target Cycle / Date | Unassigned |

> **Goal:** After a normal interactive install, a fresh Codex Desktop request using the pasted link reaches the correct Discovery outcome on the same item, with the selected adapter and registered host tool doing the reads.

## 1. Scope & Non-Goals

**In scope:** Scoped input, native host routing and setup, stable continuation, item and linked-design evidence, typed failure handling, and documented live qualification. Reconcile existing branch work before editing it.

**Out of scope:** Tracker writes, tool adoption, consumer fixes or duplication, new credential or UI systems, broad parity claims, and unrelated knowledge/review warnings.

### Required reading and binding

| Document | Authority | Required check |
| -- | -- | -- |
| [PRD](../Specs/UPF-19-product-requirements.md) | Outcome, scope, success | Product owner at G0; requirements reviewer and release owner at G2/G3 compare scope to claims |
| [ADR and anchored requirements](../../adr/ADR-011-discovery-through-the-selected-host-adapter.md#requirements) | Ownership and normative requirements | Implementer before relevant slice; reviewer checks exact diff and regressions at G2 |
| [Design Brief](../Specs/UPF-19-design-brief.md) | User flow, choice, and copy | Review before changing user feedback; verify visible state in G2/G3 |
| [Technical Spec](../Specs/UPF-19-technical-spec.md) | Interfaces, evidence, failures, setup safety | Implementer and reviewer at G0–G2 |
| [Acceptance Spec](../Specs/UPF-19-acceptance-spec.md#scenarios) | Observable Given/When/Then by requirement | Read before each slice; reviewer records results, release owner checks live subset |
| [Verification and release record](../Specs/UPF-19-verification.md) | Required evidence, qualification, and stop rules | Maintainer at G2, release owner at G3, owner/maintainer at G4 |

A document is checked only when its revision, reviewer, requirement IDs, and finding/evidence are recorded. Missing or stale records block the next gate. Place the record in the existing ticket/PR/release checkpoints; do not create a parallel workflow. If a mechanical enforcement hook is needed, use the existing ticket and release check entry points after approval, requiring the same receipt rather than another source of truth.

## 2. Execution Phases & Linear Issues

These are ordered slices of the **existing local Story**, not newly published issues. No duplicate Linear tickets or tracker transitions in this plan.

- [ ] **A. Reconcile baseline and confirm contract.** Record exact head plus existing working changes; compare the existing Story and AC1–AC5 with this pack. Get G0 sign-off. Do not restart clean or discard current work.
- [ ] **B. Finish scoped entry and host continuation** ([FR-001](../../adr/ADR-011-discovery-through-the-selected-host-adapter.md#fr-001), [FR-002](../../adr/ADR-011-discovery-through-the-selected-host-adapter.md#fr-002), [FR-004](../../adr/ADR-011-discovery-through-the-selected-host-adapter.md#fr-004)). Prove the same reference on entry/resume, no extra connector, typed errors, and no writes; run matching cases before review.
- [ ] **C. Finish linked evidence and protect delivery** ([FR-003](../../adr/ADR-011-discovery-through-the-selected-host-adapter.md#fr-003)). Verify local precedence and complete provider reads; prove Discovery-only evidence does not affect existing delivery paths.
- [ ] **D. Finish installed host configuration** ([FR-005](../../adr/ADR-011-discovery-through-the-selected-host-adapter.md#fr-005)). Use adapter-selected profile through host configuration and normal installer; verify fresh supported, repeated, preview, and unsupported/custom cases.
- [ ] **E. Qualify and close** ([FR-006](../../adr/ADR-011-discovery-through-the-selected-host-adapter.md#fr-006), [NFR-SAFETY-001](../../adr/ADR-011-discovery-through-the-selected-host-adapter.md#nfr-safety-001)). Complete G2, publish candidate only when authorized, run G3, then perform G4 under existing repository rules.

### Release-blocking correction: no entry prerequisites

The v0.14.7 live installer exposed a violation of the existing open-input rule. Do not reclassify the Idea, substitute another item, or repair the fixture. Before G2, remove the wizard’s requirement for a sample item. The selected adapter verifies read access using a bounded project-scoped query; delivery type mapping stays at the delivery boundary. Use the existing Discovery entry for references and untracked input.

G2 must check [open input and setup](../Specs/UPF-19-acceptance-spec.md#ac-fr-001-2-open-first-input), [read-only installer verification](../Specs/UPF-19-acceptance-spec.md#ac-fr-005-2-setup-does-not-depend-on-a-work-item), and unchanged delivery checks. G3 requires a new exact candidate, the normal installer in the same fixture, and the original first Desktop request. The failed v0.14.7 candidate is not eligible for promotion.

## 3. Dependency & Sequencing

```mermaid
flowchart LR
    A[G0 approved baseline] --> B[Scoped entry]
    B --> C[Complete linked evidence]
    B --> D[Native installed host setup]
    C --> R[G2 exact-head review]
    D --> R
    R --> P[Authorized prerelease]
    P --> V[G3 interactive Desktop pass]
    V --> X[G4 delivery and closeout]
```

| Dependency | Type | Owner / Team | Status | Mitigation if Blocked |
| -- | -- | -- | -- | -- |
| Existing UPF-19 work | Internal | Maintainer | Review pending | Preserve uncommitted changes and review by slice |
| Existing supported host registration and normal trust | Integration | Fixture owner / reviewer | Must be observed | Record blocked boundary; do not patch around it |
| Published prerelease | Release | Release owner | Unverified in supplied session | Follow authorized release path; local package remains intermediate |
| Existing fixture convention | Verification | Maintainer | Distinct routine and consumer fixtures | Use the explicit private case card for the named consumer exception; never create another fixture |

## 4. Technical Approach & Key Touchpoints

| Component / Module | Change Summary | Files / Services Affected |
| -- | -- | -- |
| Tracker capability | Scoped reference and supported profile; decode provider read/evidence | `packages/project/src/tracker-adapters.ts`, `packages/project/src/adapters/azure/` |
| Shared workflow and host transport | Correlate, request, resume, report; no provider selection by name | `packages/cli/src/discovery-host-read.ts`, `packages/cli/src/discovery-runtime.ts`, `packages/adapter-codex/src/discovery-host.ts` |
| Interactive setup | Apply only the selected compatible profile, preserve owned configuration and native trust | `packages/cli/src/tooling-node.ts`, `packages/cli/src/host-table.ts`, shipped `scripts/install.sh` acceptance surface |
| Qualification | One authoritative matrix and exact release proof | [Acceptance Spec](../Specs/UPF-19-acceptance-spec.md), [Verification Record](../Specs/UPF-19-verification.md) |

## 5. Testing & Verification Plan

Source tests prove the adapter and installation contracts with synthetic cases. Run focused tests while editing, then the repository’s full checks once on the final proposed snapshot. Run one requirements postflight and one Thermos pass per repo policy for this behavior change; post the review only as authorized. Record the exact published candidate and live steps under G3. No partial pass substitutes for G3, even if the PR had to merge before building the prerelease.

## 6. Rollout, Feature Flags & Rollback

No new flag or backfill. Publish an approved prerelease through the normal release process; do not promote the fix or close the Story until the live gate passes. Follow the [rollback and monitoring procedure](../Specs/UPF-19-verification.md#5-user-documentation-and-rollout); do not fall back to a private connector.

## 7. Risks & Open Questions

- [ ] Review which current uncommitted changes meet requirements and which still cross adapter boundaries.
- [ ] Confirm named review and release owners, candidate tag, and approved snapshot before resuming.
- [ ] Keep the exact private case and its raw evidence out of the public change set. Sanitize or keep private any pre-existing tracked Story/plan text that contains consuming-project identifiers before publishing the branch; preserve the acceptance intent and Story identity.
