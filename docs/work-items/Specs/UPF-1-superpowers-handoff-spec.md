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

Superpowers delivers a written design. Its standalone software workflow proceeds to implementation planning after approval. The approved UPF design hands the revision to Agile Backlog Toolkit to generate proposals for review. Tracker publication requires separate approval.

## Technical details to preserve

Use the original onboarded brainstorming skill for discovery. UPF owns the return from that skill and the recorded approval for the exact design revision.

## Expected behavior

- Save and present the design, then wait for approval.
- On approval, hand the approved revision to Agile Backlog Toolkit. Present the drafts it produces for review in the same chat.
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

## Initial walkthrough before native drafting

Codex CLI 0.172.0 opened the installed Superpowers 7.0.0 brainstorming skill from an idea about copying meeting decisions into an email. The installed skill matched the pinned file byte for byte. All six turns used chat `01a24c9f-9919-7dc3-8b33-0e71e5183cf6`.

| User action | Observed result |
| --- | --- |
| Selected Quick Discovery and continued without optional steps | Codex presented the saved design with an active review for revision `6b7dbc53`. |
| “I approve this design.” | Discovery recorded approval and Codex displayed preview story P1. |
| Asked for the meeting title on the first line | Codex saved revision `db70328f` and presented it for fresh approval. |
| “I approve the revised design.” | The preview included the meeting title. |
| Asked to split formatting and clipboard work | Both proposed tasks, T1 and T2, linked to P1. |

The local tracker stayed empty. A filesystem monitor recorded zero tracker writes, and the transcript showed no invocation of writing-plans. The fixture's missing knowledge launcher prevented a separate knowledge-store update. It did not block design review or the preview.

## Native generator walkthrough

In installed Codex chat `01a24cbf-fae4-7693-bc92-f422504d67e7`, the fixture had an existing meeting notebook story BOOK-3 under BOOK-2. The original generator could resolve that parent through the local tracker. Quick Discovery offered optional BMad steps; the fixture chose none.

- Superpowers produced design revision `64248914`. On “I approve this design,” Codex opened the original staged Agile Backlog Toolkit `generate-work-item/SKILL.md`, its task template, workflow references and spec blueprint.
- That approval turn produced two task drafts and two supporting specs. Both task files recorded `parent_id: "BOOK-3"`. Codex linked them in its reply and showed their shared parent.
- Asking for a meeting date in the first CSV column produced revision `ee7932b5`. Discovery returned to waiting. Only the revised design file changed in that turn.
- “I approve the revised design” completed that revision and updated the export draft to include the date column.

The tracker monitor observed zero writes throughout. The tracker file matched its original bytes. Codex used the installed CLI text route. The final packaged direct entry rendered the native generator handoff, and its Discovery response matched the live distribution's handoff exactly.

## Installed Daybook walkthrough without a parent

The guarded fixture branch started on clean Daybook `develop`. The local tracker contained an empty list. Installed Codex used project-local skills and the installed CLI text route in chat `01a24e18-16cd-7443-97c5-d8650ffd80f8`. The opening prompt was “I'd like to explore the weekly routines idea in Daybook's backlog. Every Sunday I copy last week's chores by hand. Let's use Quick Discovery to work out a design together, then show me the proposed work before adding anything to the backlog.”

| User action | Installed behavior |
| --- | --- |
| Opened the weekly routines idea | Codex read `backlog/IDEA-001-weekly-routines.md`. Discovery paused for the missing knowledge catalog. After local setup, Codex populated it from Daybook's docs and resumed the same chat. |
| Described Laundry and Groceries, one tap per week and skipping weeks | Superpowers produced a design for review. Its Sunday revision was `206a9d9f`. |
| “I approve this design.” | Codex opened the staged Agile Backlog Toolkit 0.12.1 `generate-work-item/SKILL.md`. It searched the local tracker and asked for a parent Epic before drafting the Feature. |
| Asked for the proposed parent in chat | The toolkit presented **Plan recurring chores**, a root Epic with requirements and acceptance criteria. **Add weekly chores in one tap** remained a proposed Feature. |
| Edited the saved design outside Codex and asked Track from Design to use it | Direct entry reopened the recorded Discovery session. The Sunday approval no longer matched. Codex showed the Monday revision `2ee28373` for fresh approval in the same chat. |
| Approved the Monday revision and requested files for review | The toolkit saved `Tickets/Ready/0-plan-recurring-chores.md` and `Specs/0-plan-recurring-chores-spec.md` under `docs/work-items/`. Both specify Monday. The spec identifies the full approved revision. |

A filesystem monitor watched the local tracker directory during each of the eight Codex turns. It recorded zero write events. The empty tracker file retained SHA-256 `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570` before and after every turn. The staged generator matched its pinned source byte for byte. After evidence capture, the fixture guard restored clean `develop` and deleted the local test branch.

## Work-item generation boundary

The Discovery approval handoff invokes Agile Backlog Toolkit’s installed `generate-work-item` skill with the approved revision and project context. The toolkit prepares drafts for user review. If it needs a parent reference, it requests one. Tracker publication and starting implementation each require separate approval.

## Local tracker closeout verification

A single disposable Git checkout started on a main revision that predated the tracker ignore rule. It used a local bare remote, a simulated merged PR response, the real ticket-flow script, and the installed local tracker adapter.

1. Created the fixture ticket and marked it In Progress.
2. Ran `closeout` and confirmed the ticket still existed after switching to refreshed main.
3. Transitioned the ticket to Done through the local adapter and read it back. Git reported a clean checkout.
4. Ran `finish --done UPF-1` and verified that the active binding cleared, the item still read Done, and main matched origin/main.

## Open questions

The pinned generator requires a resolvable parent for non-epic items. When it cannot resolve a proposed parent, the handoff must surface its request for input.

## Original description

Implement the Superpowers Brainstorming handoff and verify in installed Codex that approving the design opens the work-item preview in the same chat.
