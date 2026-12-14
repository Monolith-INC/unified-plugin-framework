---
date: 2026-12-12
type: ticket
work_item_type: User Story
title: Manage work from the Markdown board
provider: local
provider_id: "STORY-0001"
parent_id: "FEATURE-0001"
story_points: 5
language: en
tags: [ticket, user-story]
---

# Manage work from the Markdown board

## 🎯 What

A team can manage new and existing tickets from a Markdown board. It can adopt work from files or a configured tracker and keep linked tickets current when people edit either copy.

## 💡 Why

The team can keep using its project folders and ticket format while retaining the history and context of work already tracked elsewhere.

## 📋 Expected Behavior

Setup suggests the folders it finds and lets the user confirm the board location, lane names, and sharing choices. For this project, the board uses `AI_Codex/Tickets` with Backlog, Ready, Active, Done, and Canceled.

```text
Create on the board or preview an import
                     |
                     v
              Manage the ticket
                     |
                     v
   Refresh linked tickets during tracker work
```

## ✅ Acceptance Criteria

- [ ] Create a Markdown ticket with a readable filename based on its work-item type, four-digit ID, and title. Issue IDs from one sequence in the tracker root across all work-item types. Preserve both records and offer guided reconciliation if disconnected copies issue the same ID. Retain issued IDs permanently.
- [ ] When someone moves a ticket, apply the chosen lane and reconcile its status and recognized project links on the next tracker action. When the title changes, rename the file and reconcile its links. Ready records preparation and implementation approval remains separate. Record known cancellation reasons. Keep a manual move to Done visible while missing completion evidence is checked.
- [ ] Offer Agile Backlog Toolkit templates first. When the project chooses a different set, adopt a usable copy, map or add required fields, and reshape managed tickets. Keep useful information outside the selected template in linked documents. If the toolkit is unavailable, preserve progress and help set it up.
- [ ] Preview selected Markdown, legacy JSON, or configured tracker items before import. Propose Backlog for drafts without status outside the board. Show changes for a matching source and offer a merge. Treat a manual import without a stable source ID as a new item. Preserve the original creation date and the source provider, scope, and ID separately from the local ticket’s identity.
- [ ] When importing a task, show its parent and sibling tasks for selection and require a Story or Bug parent before adoption. Copy and link accessible attachments, continue with valid items, and retain unresolved items for recovery. Import unverified Azure Resolved bugs as Active.
- [ ] Link imported external items for two-way synchronization by default. Sync supported changes during tracker work. Preserve local fields the source cannot represent, queue offline edits, and show pending changes and conflicts on the ticket. Keep the local ticket when its source is missing and help distinguish access problems from confirmed deletion.
- [ ] Import newly discovered source tasks with stable IDs under their parents. Preserve task details for recovery when automatic discovery finds a task without a stable ID. Mirror formatting where supported and show one review for bulk external template updates. Verify completion before applying or propagating Done.

## Definition of Done

- [ ] The Markdown board, import, and synchronization behavior has been verified against all seven acceptance criteria, with fixture results recorded.
- [ ] A disposable live Azure DevOps item has completed a round trip. A stale Azure revision is rejected and the item is read back to confirm its contents.
- [ ] Linear can refresh linked tickets and retain outbound changes in the local queue without sending an unguarded write.
- [ ] A Done transition with missing evidence stays pending. The fixture verifies that a satisfied Definition of Done permits completion.
- [ ] The implementation and evidence have been reviewed, and the agreed delivery checks have passed before the story is marked Done.

## 🔧 Technical Notes

Agile Backlog Toolkit owns ticket structure, creation, editing, and validation. The tracker uses that format for its managed records. The project’s existing Azure timeout draft and report are a preview case. The Azure timeout investigation and historical record assimilation remain separate work.

@TODO (decide in breakdown): Confirm the policy after ID `9999`, the exact fields and timestamp meanings, which links the tracker recognizes, the import handoff between plugins, and provider-specific mappings and recovery choices.

## 📊 Complexity

**5 points, provisional**. Scope=5, Uncertainty=5, Integrations=5, Data=5, QA=5, Rollout=3. The estimate assumes the existing tracker adapters can support the import and synchronization flow. Verify that assumption during breakdown.

## 📄 Original Description

> A project can use its existing ticket folders and manage readable, templated Markdown tickets with stable IDs.
>
> Someone can create a ticket, rename it, or move it to another lane. The tracker reconciles the status and repairs recognized links. Agile Backlog Toolkit handles the ticket format.
>
> A project can adopt work from Markdown, legacy JSON, or a configured external tracker.
>
> The user previews what will come in and sees existing matches before merging. The import retains source identity, parent relationships, and accessible attachments. An unresolved item stays visible while valid items continue.
>
> After import, people can keep working in either the Markdown board or the original tracker.
>
> Supported changes flow both ways during tracker work. Offline edits wait safely, conflicts are visible and recoverable, and a source status change only moves a ticket to Done once completion is verified.
