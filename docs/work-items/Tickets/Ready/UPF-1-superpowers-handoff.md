---
type: ticket
work_item_type: Task
provider: local
provider_id: 'ce783002-18c6-4ebb-9cc9-2545cefb8806'
key: UPF-1
parent_id: ''
language: en
---

# Return from Superpowers Brainstorming to the work-item preview

[[Specs/UPF-1-superpowers-handoff-spec]]

## 🎯 What

Let a user who approves a written design review the proposed work items in the same Discovery chat.

## 📋 Expected Behavior

Superpowers leads the design conversation. UPF passes the approved revision to Agile Backlog Toolkit. Its original generator drafts the work items and returns them for user review. Publication requires separate approval.

## ✅ Acceptance Criteria

- [x] Open the installed original brainstorming skill from an idea.
- [x] Display the parent and child proposals on approval in the same chat.
- [x] Require fresh approval after a design change.
- [x] Leave the tracker untouched throughout the preview and keep implementation planning outside this handoff.

## 🔧 Technical Notes

Design source: AGE-271. Reuse the approval and preview from AGE-275 and AGE-274. See the [specification and installed-host evidence](../../Specs/UPF-1-superpowers-handoff-spec.md).

## 📄 Original Description

Implement the Superpowers Brainstorming handoff and verify in installed Codex that approving the design opens the work-item preview in the same chat.
