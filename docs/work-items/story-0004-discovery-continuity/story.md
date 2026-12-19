---
date: 2026-12-18
type: ticket
work_item_type: User Story
provider: local
parent_id: "FEATURE-0003"
story_points: 8
language: en
tags: [ticket, user-story]
---

# Guide a named backlog item to selected Stories for planning
STORY-0004 under FEATURE-0003 · [Requirements](requirements.md) · [Plan](plan.md) · [Technical specification](technical-specification.md)

TASK-0013 covers intake and decisions. TASK-0014 covers Agile handoff and Story selection. TASK-0015 covers installed qualification.

## 🎯 What

As a project user, I want a continuous journey from a named backlog item to a deliberate choice of verified Stories for planning, so I can trust the context and decisions carried between stages.

## 💡 Why

A draft can lose its identity, choices can be repeated, and the evidence behind review or publication can be difficult to verify.

## 📋 Expected Behavior

The journey identifies the item, grounds decisions in evidence and visual alternatives, and preserves decisions through interruptions and targeted revisions. Agile Backlog Toolkit owns work-item drafting, refinement, validation and review gates. The user reviews complete material at each gate, including the Feature before publication and the proposed Story split before drafting. The published parent is verified before its children are drafted. The attached Discovery requirements artifact details the expected behavior and checks.

## ✅ Acceptance Criteria

- [ ] A named tracker item or uniquely verified project draft enters Discovery with the correct project and provenance. Missing, ambiguous, inaccessible and failed lookups have distinct safe outcomes; no unintended write occurs, and setup and capability status are accurate.
- [ ] Users see progress, evidence and alternatives before dependent choices. Accessible choices retain trusted answer identity across interruption; a material change reopens affected decisions while unrelated approvals remain intact.
- [ ] Agile-owned gates present complete Feature and Story drafts and the Story split. Approval binds exact bodies, destination and evidence; read-back verifies published content, artifacts and hierarchy.
- [ ] Installed Codex Workflows is qualified for the exact operation and same scoped local store, covering guarded keyed create and recovery, artifact publication and read-back, revisions, hierarchy, fresh installation, upgrade and applicable lifecycle guards. The existing writer remains until each operation qualifies; no second store or writer is introduced, and unsupported operations keep their existing path.
- [ ] Resume uses verified publication facts and presents actual child Stories. Only explicitly selected canonical IDs enter planning; changed candidates and stale approvals require reconsideration.
- [ ] Targeted checks and an installed end-to-end host replay substantiate the journey and record limitations. One requirements review covers the completed change.

## 🔧 Technical Notes

The affected areas are Discovery entry and continuity, host presentation and evidence, Agile handoffs, tracker integration and installation. Plan one pull request. Do not edit original dependency source files. Planning selection is separate from Ready, Start and implementation authorization.

## 📊 Complexity

**8 points** — Largest driver: Scope=8, Uncertainty=8, Integrations=8, Data=5, QA=8, Rollout=8 → 8 points. Cross-project integration, qualification uncertainty, extensive regression and coordinated transition justify the maximum. The user explicitly approved one Story above the default five-point ceiling; one-sprint fit remains unproven.

## 📄 Original Description

- Safe named-item intake, draft provenance, truthful setup and capability reporting. (DISC-B01, DISC-E01–E03)
- Guided research, visual alternatives, accessible choices, decision-level review and targeted recovery. (DISC-S01–S02, DISC-A01–A02, DISC-R01–R02)
- Agile-owned drafting, refinement, validation and review gates, followed by verified publication and Story selection. (DISC-T01–T02, DISC-C01–C02)
- Qualification of the installed Codex Workflows runtime against the same scoped local store, with one writer per operation and scope. Keep the existing writer until that operation qualifies; switch only qualified operations. (DISC-T03)
