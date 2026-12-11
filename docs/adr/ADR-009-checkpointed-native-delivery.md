# ADR-009: Checkpointed delivery through native workflows

| Field | Value |
| --- | --- |
| Status | Accepted and shipped in v0.12.0; see the [roadmap](../architecture/implementation-roadmap.md#current-delivery-checkpointed-native-workflow) for qualification scope |
| Decision date | 2026-12-09 |
| Delivery | [UPF-5 ticket](../work-items/Tickets/Ready/UPF-5-checkpointed-delivery.md) |
| Related decisions | [ADR-001](ADR-001-workflow-adapter-interface.md), [ADR-003](ADR-003-contract-based-orchestration.md), [ADR-006](ADR-006-durable-workflow-continuation.md) |
| Predecessor | [AGE-271 workflow composition](../architecture/workflow-composition.md) |

## Context

UPF v0.11.0 records Discovery through approval of a saved design revision. The DAY-001 fixture run used that record, but required manual repairs and separate evidence to proceed from drafting through verification. The run is evidence for the change, not a passing qualification of an untouched installer-to-delivery path. See the [requirements and evidence](../work-items/Specs/UPF-5-checkpointed-delivery.md).

## Decision

**UPF owns the handoff and the record of what happened. Native plugins own their specialist actions.** Keep the existing Discovery storyboard and its approval records. At the approved-design boundary, continue into the same logical lifecycle from the main session, following the [checkpoint contract](../architecture/delivery-checkpoints.md) through actual delivery and read-back of closeout. Keep one UPF tracker and one provider ID per published work item. A checkpoint stores stable references to native facts, not competing copies of the design, ticket, requirements, or journal.

Keep typed adapter contracts for readiness, data, and effect boundaries. For this lifecycle, this decision supersedes the assumption in ADR-001 that plugin substitutions are transparent behind one unchanged workflow name. Select supported native operations explicitly and qualify replacements. Do not add an engine that executes skills, a second critic, a second tracker or writer, or a copy of the Discovery graph. Extend the existing durable record conventions in ADR-006 rather than making a parallel journal. Use pure transitions and explicit effect results; a requested action or tool plan is not an observed effect.

One project-local UPF bootstrap installs or reuses each required native resource, then verifies execution on the supported host. It owns the combined hook registrations without replacing other plugins' hooks or bypassing host trust. A short **Using Unified Plugin Framework** orientation is injected at SessionStart, following the [Superpowers pattern](https://github.com/obra/superpowers/blob/v7.0.0/hooks/session-start#L18-L41); it guides the agent on the next request, not the hook into invoking a skill or starting work. The agent first checks the current work and its last verified checkpoint, then calls the next supported skill or operation, from Discovery and Agile Backlog Toolkit drafting and enrichment through native start, implementation, review, delivery and closeout. The user's explicit mode wins without skipping prerequisites. The [orientation routing](../architecture/delivery-checkpoints.md#sessionstart-orientation) applies only to relevant work and never substitutes for an approval.

Separate local draft identity from tracker identity. Draft and validate the full applicable tree without publishing parents first. Where the selected project policy requires a parent, enforce its type and resolve its real ID at publication, after separate approval. Keep the design revision, published ID, branch, approved specifications, and requirement evidence consistent through native start, review and closeout. A passed test, a proposed PR, and a Done state are different facts.

## Alternatives and consequences

- A prose-only runbook is useful to readers, but cannot detect stale approvals or an interrupted write. Use documentation to explain the persisted checkpoints, not as their substitute.
- A new all-purpose storyboard engine would duplicate Discovery and native routing. Use the existing graph for its own stage and record the larger lifecycle with explicit handoff checks.
- Publishing placeholder parents or manually supplying lasting write permissions masks bootstrap and approval defects. Neither is an accepted product route.

First qualify one installed Linux/Codex and local-tracker path. Do not expand host claims or retire the existing routes until their affected fresh-install and upgrade behavior is verified. All production fixes and the qualification belong to UPF-5, as one ticket; the plan's stages are not child tickets.
