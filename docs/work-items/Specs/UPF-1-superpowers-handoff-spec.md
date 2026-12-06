---
type: spec
work_item_type: Task
ticket: UPF-1
area: discovery
stack: [TypeScript, Codex]
tags: [spec, discovery]
created: 2026-12-06
source: [AGE-271-workflow-redesign-plan.md, superpowers@7.0.0]
---

# Superpowers Brainstorming handoff — Work Item Spec

## Problem

Superpowers concludes software design by starting implementation planning. In UPF Discovery, the user wants to review proposed work items first.

## Technical details to preserve

Use the original onboarded brainstorming skill for discovery. UPF owns the return from that skill and the recorded approval for the exact design revision.

## Expected behavior

- Save and present the design, then wait for approval.
- On approval, present the editable work-item hierarchy in the same chat.
- A design edit requires fresh approval. Publishing requires a separate decision.

## Tech stack

The TypeScript Discovery renderer supplies the instructions to installed Codex.

## Research summary

The pinned brainstorming skill routes approved software designs to writing-plans. The AGE-274 handler already supplies the preview when Discovery records approval.

## Acceptance criteria

- [x] Observe the original skill in an installed Codex session started from an idea.
- [x] Approve the written design and see its hierarchy in the same chat.
- [x] Edit the design and approve its new revision before the next preview.
- [x] Observe zero tracker writes and zero invocations of writing-plans during the walkthrough.

## References

[Approved design](../AGE-271-workflow-redesign-plan.md) · [Pinned Superpowers skill](https://github.com/obra/superpowers/blob/v7.0.0/skills/brainstorming/SKILL.md)

## Installed Codex walkthrough

Codex CLI 0.172.0 opened the installed Superpowers 7.0.0 brainstorming skill from an idea about copying meeting decisions into an email. The installed skill matched the pinned file byte for byte. All six turns used chat `01a24c9f-9919-7dc3-8b33-0e71e5183cf6`.

| User action | Observed result |
| --- | --- |
| Selected Quick Discovery and continued without optional steps | Codex presented the saved design with an active review for revision `6b7dbc53`. |
| “I approve this design.” | Discovery recorded approval and Codex displayed preview story P1. |
| Asked for the meeting title on the first line | Codex saved revision `db70328f` and presented it for fresh approval. |
| “I approve the revised design.” | The preview included the meeting title. |
| Asked to split formatting and clipboard work | Both proposed tasks, T1 and T2, linked to P1. |

The local tracker stayed empty. A filesystem monitor recorded zero tracker writes, and the transcript showed no invocation of writing-plans. The fixture's missing knowledge launcher prevented a separate knowledge-store update. It did not block design review or the preview.

## Open questions

None.

## Original description

Implement the Superpowers Brainstorming handoff and verify in installed Codex that approving the design opens the work-item preview in the same chat.
