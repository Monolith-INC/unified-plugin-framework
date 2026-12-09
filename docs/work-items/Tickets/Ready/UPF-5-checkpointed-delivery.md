---
type: ticket
work_item_type: Task
provider: local
provider_id: '5ec78d67-fb48-45e3-bf0c-ae9658d96ed6'
key: UPF-5
parent_id: ''
language: en
---

# Carry approved work through native delivery checkpoints

[ADR-009](../../../adr/ADR-009-checkpointed-native-delivery.md) · [Main-session checkpoints](../../../architecture/delivery-checkpoints.md) · [Requirements and evidence](../../Specs/UPF-5-checkpointed-delivery.md) · [Implementation plan](../../Implementation_Plans/UPF-5-checkpointed-delivery.md)

Implement the accepted end-to-end UPF route in one delivery. The stages in the plan are not separate tickets. The existing Discovery storyboard remains authoritative inside Discovery. Continue from its approval receipt through native work-item preparation, approved same-ticket start, implementation, review, actual delivery and tracker closeout.

## Acceptance criteria

- R1–R2: One project-local bootstrap verifies the native capabilities, preserves selected-host hooks and trust, and adds guidance-only SessionStart orientation that routes the agent from the current verified checkpoint to the next applicable skill or operation.
- R3: An approved design yields a validated unpublished hierarchy on an empty tracker; publication is separate and verifies the real links. Local UUIDs do not cause filename validation failures.
- R4: Verified specifications, file inventory and explicit approval start exactly the existing Ready item on its mapped branch; invalid prerequisites cause no effects and the scoped grant does not persist.
- R5: The main session resumes from verified checkpoints, including review, actual delivery and closeout read-back; no false Done state.
- R6: The designated fixture proves the exact published build and matching locked SDK without the DAY-001 workarounds. Note fresh and upgrade evidence separately and preserve the stopped evidence run.
