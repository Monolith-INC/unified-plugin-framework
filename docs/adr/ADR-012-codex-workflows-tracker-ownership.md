# ADR-012: Codex Workflows owns tracker operations

| | |
| --- | --- |
| Status | Accepted direction; implementation and qualification in progress |
| Scope | Tracker lifecycle, persistence and provider adapters |
| Related | [ADR-001](ADR-001-workflow-adapter-interface.md), [ADR-009](ADR-009-checkpointed-native-delivery.md), [ADR-010](ADR-010-adapter-owned-bootstrap-and-readiness.md) |

## Context

UPF composes workflows and records handoffs. Its current implementation also contains tracker operations and storage. The installed Codex Workflows runtime handles native workflow decisions, but the UPF-installed local binding currently calls back into UPF for local reads and guarded checkpoints. That bridge is distinct from a Codex Workflows owner checkout and does not establish that the owner runtime's tracker is the installed project's tracker. The existing routes and stores must be identified by their configured scope; matching display keys alone are insufficient.

The current bridge is visible in `packages/cli/src/tooling-native-codex.ts`, while `packages/project/src/tracker-adapters.ts` and `packages/project/src/local.ts` contain UPF tracker capabilities and local operations. The native workflow client invokes the installed gateway in `packages/cli/src/native-workflow-client.ts`. These are source observations, not a claim that the target routing is already installed or released.

## Decision

Codex Workflows owns ticket lifecycle decisions, tracker persistence and tracker adapters. UPF invokes its installed gateway for tracker operations. Local storage, Linear and Azure Boards are separate Codex Workflows adapter implementations behind that boundary. Source control management is selected separately; a tracker choice does not select an SCM provider.

```mermaid
flowchart LR
    UPF --> Gateway[Codex Workflows gateway]
    Gateway --> Local[Local tracker adapter]
    Gateway --> Linear[Linear adapter]
    Gateway --> Azure[Azure Boards adapter]
    UPF --> SCM[Selected SCM capability]
```

For each operation and selected scope, use one authoritative adapter and one writer. UPF retains workflow composition, host integration, approvals and references to native facts. It must not introduce a parallel tracker write or treat a gateway read as proof of write, review or delivery capability. This direction does not require every adapter to support the same operations: unsupported actions remain explicit and fail closed.

## Qualification and transition

The bridge and existing UPF operations remain in place until the replacement is qualified for the affected operation and scope. Before switching a caller or removing a duplicate, verify the exact installed package and configured destination; canonical identity, hierarchy, state, links, artifact contents and revisions; approved keyed creation and interrupted-response recovery; and the applicable guarded lifecycle transitions and receipt readback. Check scope and stale evidence at each effect boundary. Test fresh installation and upgrade with the normal distribution and selected host; distinguish assisted fixture results from release qualification.

Existing data needs an inventory before a compatibility or migration decision. Preserve IDs, history, receipts and outstanding publication records where relevant. This decision does not authorize a data move, automatic key replacement or a general migration. A copied receipt is not assumed valid in a changed scope. Keep existing behavior when evidence is missing, and document the specific unsupported capability or blocked transition.

Azure qualification includes organization and project scope, the configured authentication route, and revision-guarded writes. Linear qualification includes team and project scope and the actual connector contract; UPF's existing native Linear Ready, Start and verified Done support must not be inferred. SCM delivery proof and tracker receipt verification are separate checks.

## Consequences

UPF's public workflow can preserve its handoff and approval model while delegating tracker behavior to one owner. During the transition, the installed bridge and candidate gateway are different paths and must be labeled separately. Removal is a follow-up to evidence for each affected caller, not an immediate consequence of this decision. No reverse dependency from Codex Workflows documentation to UPF is required.

## Local native Markdown cutover candidate

For the installed local tracking + implementation workflow, UPF requests CWP's own native-board setup and verified registration upgrade. The visible board is selected and owned by CWP; UPF's project transport invokes the native gateway for reads, keyed creation, artifact writes and approved Task completion. The legacy bridge cannot serve requests after this binding is selected. Provider failure is not permission to fall back to UPF JSON. Published Story aliases are resolved and verified by CWP's native migration recovery; UPF forwards the canonical continuation ID.

A legacy nonempty UPF store remains available as the **original selected migration source** until the owner approves its exact native migration. It cannot be orphaned by fresh setup or implicit provider replacement. The developer checkout and unsupported tracker/host scopes retain their explicitly unconverted legacy contracts pending their own qualification. Neither the source candidate nor its automated tests establish live cutover or release delivery. The old historical records are retained as evidence, not a second active writer.
