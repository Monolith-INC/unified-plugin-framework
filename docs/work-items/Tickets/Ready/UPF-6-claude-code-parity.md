---
type: ticket
work_item_type: Task
provider: local
provider_id: '80439c80-0e8d-42aa-96c1-c372425d01b5'
key: UPF-6
parent_id: ''
language: en
---

# Qualify Claude Code delivery parity

[Implementation and verification plan](../../Implementation_Plans/UPF-6-claude-code-parity.md) · [Delivery checkpoints](../../../architecture/delivery-checkpoints.md)

Use the same delivery rules and local tracker for Claude Code and Codex. Fix the installer refusal on the project-local shared-skills alias without following unsafe links or replacing existing files.

## Shared release scope

UPF-6 and installer follow-ups UPF-7 through UPF-11 use this same source branch and one release candidate. See the [batch requirements](../../Specs/UPF-installer-readiness-release.md) and [combined implementation plan](../../Implementation_Plans/UPF-installer-readiness-release.md). The individual IDs identify requirements and verification; they do not create separate source branches.

The [proposed architecture decision](../../../adr/ADR-010-adapter-owned-bootstrap-and-readiness.md) and [acceptance checks](../../Implementation_Plans/UPF-installer-readiness-verification.md) apply to the same branch.
