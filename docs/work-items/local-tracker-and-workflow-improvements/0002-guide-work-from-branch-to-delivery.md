---
date: 2026-12-15
type: ticket
work_item_type: User Story
title: Guide work from branch to delivery
provider: local
provider_id: "STORY-0002"
parent_id: "FEATURE-0001"
story_points: 5
language: en
tags: [ticket, user-story]
---

# Guide work from branch to delivery

**December 16, 2026 · In Progress** — [Remaining tasks, evidence and closeout blocker](story-0002-recovery/03-remaining-work.md). TASK-0003 is next after approval. Past implementation checks below describe candidate evidence.

## 🎯 What

A person can start, pause, resume, and finish work from its ticket. The workflow restores the association between the ticket and its branch and helps the person recover when a project safeguard interrupts progress.

## 💡 Why

A later session or another contributor can pick up work with its context intact. The ticket records completion when the project can verify what shipped.

## 📋 Expected Behavior

Setup records the project’s safeguard and sharing choices in structured Markdown. Each selected safeguard can warn or block the affected action and gives the user a way to recover. The project can choose branch and pull request naming conventions. An upgrade preserves an existing branch rule and offers a choice about changing it.

```text
Start, pause, or resume the ticket
                 |
                 v
   Verify checks, review, delivery
                 |
                 v
 Mark Done and refresh the source branch
```

## ✅ Acceptance Criteria

- [ ] When starting work, safely refresh a clean source branch if it is behind. Create the work branch automatically when conditions are met. Record its primary ticket and any related references with their tracker and scope. Each ticket has one work branch and can also appear as a related reference on another branch. Preserve the original association if the project switches trackers.
- [ ] Pause for urgent work and resume with the original branch and saved work available. When setup or tracker access fails, preserve progress, identify the concrete problem, start missing setup, and offer viable choices. Switch trackers only after the user chooses to do so.
- [ ] For small edits without a ticket, offer to use or create a ticket, or continue when project policy permits it. When the change expands the agreed scope, show what changed and offer a scope review.
- [ ] Refresh affected checks and review when code changes after verification. If another pull request delivered the work, verify the actual changes before reconciling the ticket. Verify the parent’s acceptance criteria after its tasks finish. A canceled task permits parent completion when the parent criteria are met.
- [ ] Mark the ticket Done automatically once delivery and the required evidence are verified. After verified delivery, return to and refresh the configured source branch when the checkout is clean, then offer work-branch cleanup. Correct an erroneous Done on the same ticket with an explanation. Open a new ticket if completed work returns.

## 🔧 Technical Notes

This story follows the Markdown board story. Use the project’s completion rules at closeout. Evaluate the workflow locally before carrying proven changes into the owned plugin repositories. The project owner decides the fate of existing safeguards. Evaluate UPF’s single-checkout safeguard after testing and establish that the scope-review replacement works before seeking approval to retire the file-inventory guard. BMad and Superpowers are integration subjects for follow-up investigation.

### Upstream prerequisites

Before starting this story, pin Agile Backlog Toolkit [v0.13.0](https://github.com/theocarranza/agile-backlog-toolkit/releases/tag/v0.13.0) in UPF at commit `cc29da071fc0cac5277de9cc9ed0d7ed0cb10667`. Pin the Codex Workflows Plugin release that delivers [#48](https://github.com/Monolith-INC/codex-workflows-plugin/issues/48) and [#49](https://github.com/Monolith-INC/codex-workflows-plugin/issues/49), then verify both pins together in the existing UPF fixture. Keep STORY-0002 in Backlog until that verification passes.

@TODO (decide in breakdown): Confirm how branch associations are shared and recovered, which checks and delivery evidence each project policy requires, and how verification failures can be resumed.

## 📊 Complexity

**5 points, provisional**. Scope=5, Uncertainty=5, Integrations=5, Data=3, QA=5, Rollout=3. The estimate assumes start, resume, and closeout can use the existing tracker and Git interfaces. Verify that assumption during breakdown.

## 📄 Original Description

> The workflow connects tickets to branches and helps people continue when setup, checks, or delivery evidence are incomplete.
>
> A person can start, pause, and resume work on the right branch. The workflow preserves progress and offers a concrete recovery path when something fails. It marks work Done automatically once delivery and the project’s required evidence are verified.

## Definition of Done

- [ ] Verify the acceptance criteria and preserve fixture evidence for the selected ticket and installed packages.
- [ ] Review the exact implementation and delivery revisions, complete required checks, and resolve findings.
- [ ] Verify delivery, read back the same ticket and receipt, and complete the project closeout before marking the Story Done.

## Implementation progress

- [x] Verify branch associations and recovery in the fixture (TASK-0003).
- [x] Verify pause, resume, and preservation of uncommitted changes (TASK-0004).
- [x] Verify activation, Ready, Start, and retry recovery with the current source candidate.
- [x] Verify delivery receipt recovery and stale child and parent evidence against the current source candidate.
- [x] Delegate Discovery's verification and review evidence assessment to Codex Workflows.
- [x] Delegate Discovery's Ready, Start, and Done resume decisions to Codex Workflows; verify the Ready and Start paths in the fixture.
- [x] Add one-ticket warn/block selection and verify that warning mode preserves multiple ticket and pause records.
- [ ] Complete configurable safeguards and tracker folder migration.
- [ ] Qualify the packaged plugin and UPF integration in the fixture.
- [ ] Complete delivery verification, required checks, review, and Story closeout.
