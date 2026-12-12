# UPF-20 · Implementation plan
Status: Approved for implementation on 2026-12-12.
Ticket: UPF-20, local adapter item 5286b9d6-c162-4795-b6e7-c5708a187e34

## Goal
Make the existing installer understandable at a glance without changing what it installs, how it decides readiness, or what automation receives.

## Read and check at each gate
| Document | Checkpoint |
|---|---|
| [Requirements](../Specs/UPF-20-requirements.md) | Product owner before starting; reviewer traces R1–R6 to exact changes and tests. |
| [Design brief](../Specs/UPF-20-design-brief.md) and separately attached PDF / HTML | Review the stable layout and report copy before implementation; compare real PTY captures at qualification. |
| [Technical specification](../Specs/UPF-20-technical-spec.md) | Review output ownership and CLI boundary before modifying source, then check the exact diff for contract changes. |
| [Verification plan](../Specs/UPF-20-verification-plan.md) | Implementer records V1–V3; reviewer checks V4–V5 evidence before promotion/closeout. |

## Ordered slices
1. **Baseline and ownership.** Start from the exact checked UPF-19 correction; the owner directed that UPF-20 ship in the same stable release. Map current installer streams and capture existing tests for machine output and exit semantics. Confirm worker event transport before touching rendering. Deliverable: existing/target output map and tests protecting current machine output.
2. **State and rendering.** Build one presenter state model and route both launcher and worker events to it. Implement redraw, timing suppression, deduplication, prompt handoff and plain fallback. Deliverable: stable row and bounded terminal lifecycle, verified by V1 and V3.
3. **Final summary.** Replace default plugin dump with the outcome and actionable consequences. Keep full detail in the current log/receipt. Verify success, deferred, stopped and interrupted copy against actual result types. Deliverable: V2 and updated user documentation where needed.
4. **Run the real installer.** Replay two representative scenarios using the approved fixture and exact built artifact. Record before/after captures, run existing full checks, review only the tracked scope, then qualify through the standard release flow. Deliverable: V4 and V5; do not close until recorded.

## Stop rules
Keep the installer change independently reviewable. Do not release either correction before the UPF-20 checks pass. Do not start without product/design approval. A missing log, filtered-out failure, unexplained exit change, duplicate redraw, or stale displayed state blocks qualification. If the UI fails at runtime, preserve the installation and receipt and use the plain fallback; no parallel renderer.

## Changes requiring another decision
A new public flag, changed structured schema, a broad dashboard or separate renderer per host is out of scope. The proposed 5-second timing threshold is open to design review. No feature flag or migration is assumed for this presentation-only change.
