# UPF architecture documentation

> Architecture reference. Source baseline: `d844975a1c20ff6a6842a0c4159c0d4c84b799d3` (main after AGE-239).

## Start here

- [MAMT design draft](mamt.md) — managing sub-agents across the six UPF workflows, role policies and adapter compliance.

- [Approved specification](../work-items/SPEC-001-unified-plugin-framework.md) — background, MoSCoW requirements, method, implementation, milestones, results.
- [AS-IS architecture](as-is.md) — source-backed components, contracts, storage and trust boundaries.
- [Gap analysis](gap-analysis.md) — known issues, proposed priorities and evidence.
- [TO-BE architecture](to-be.md) — approved direction and detailed implementation contracts.
- [Invariants](invariants.md) — architectural rules and fitness enforcement.
- [Implementation roadmap](implementation-roadmap.md) and [verification strategy](verification-strategy.md).
- [Baseline inventory](generated/baseline-inventory.md) — exact manifest/lock/contract snapshot.
- [User guide](../guides/user-guide.md), [developer guide](../guides/developer-guide.md), [AI agent reference](../guides/agent-reference.md).
- [Tracker ownership](../adr/ADR-012-codex-workflows-tracker-ownership.md) — current installed bridge, intended gateway boundary and qualification before replacement.
- [ADR-001](../adr/ADR-001-workflow-adapter-interface.md) remains authoritative for typed adapter boundaries. [ADR-009](../adr/ADR-009-checkpointed-native-delivery.md) governs native workflow composition, including the [main-session delivery checkpoints](delivery-checkpoints.md) and the limits of transparent plugin substitution.

## Evidence vocabulary

**Implemented** means a source path implements the mechanism; **recorded verification** means existing repository evidence reports a check; **independently verified** means a check was actually executed for this delivery (see the [integration notes](integration.md)). **Partial** means a mechanism exists but its full acceptance criteria are not demonstrated. **Planned** means a repository work item describes the work. **Proposed** means a new solution or detail, not delivered code.

## Scope

This reference is maintained in the source repository. The release guide links to it on GitHub. The snapshot describes the revision above. ADR-002 through ADR-008 retain the approved consultation decisions.

[Diagram sources](diagrams/) are standalone PlantUML files; use a local PlantUML renderer. They distinguish AS-IS dependencies from target behavior.
