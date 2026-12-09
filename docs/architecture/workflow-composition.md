# Workflow composition

**Status:** AGE-271 design baseline. The delivery direction was accepted on 2026-12-09 in [ADR-009](../adr/ADR-009-checkpointed-native-delivery.md); implementation and qualification remain pending in [UPF-5](../work-items/Tickets/Ready/UPF-5-checkpointed-delivery.md). Use the [main-session delivery checkpoints](delivery-checkpoints.md) for the path through review and closeout.

This document describes the intended design, not the behavior of a released
version. The first slice ends when an approved story is ready for implementation
on its existing ticket. Review and shipping are shown to make the lifecycle
boundary clear; their detailed contracts are not part of this slice.

## Responsibility

UPF onboards plugins and guides the agent through the work. A workflow describes
where to start, what to do in order, what condition must be met before advancing,
and where to finish. When a step needs a skill, the workflow names the exact
plugin and skill. **The agent invokes it. The workflow does not execute skills.**
When no skill is needed, the agent follows the instruction directly.

The plugin owns the work it already knows how to do. UPF owns the handoff between
plugins, including which input to pass, which result to check, and what to do if
the handoff cannot proceed. Reuse native installation, project initialization,
tracker bindings, and state mappings where supported. Verify that both plugins
see the same project and tracker item rather than making another copy or adding
a competing writer.

## Initial plugin bootstrap

Before handing off any work, run or verify each onboarded plugin's supported
native install and project initialization for the selected host. Use its own
hooks, settings, skills, tools, and MCP services where supplied. In particular,
the Agile Backlog Toolkit quality gate must use its native orchestrator MCP,
not a copy in UPF. Use Codex Workflows' own tracker and SCM bindings. Confirm
both plugins can see the same project. Do not install duplicate server or hook
registrations. If native setup is missing or broken, stop the dependent
workflow and report the exact blocker.

UPF coordinates setup and verifies readiness. It does not make one plugin
adopt another plugin's settings format or reimplement the plugin's setup.

The registry should point to original onboarded skills by default. Retain a UPF
skill only when it adds a useful project-specific brief or context before
directing the agent to exactly one onboarded skill. Name that target as
`{plugin-folder}/{skill-name}` and use one template, based on the structure of
`skills/track-enrich`, not its current behavior. If the brief adds nothing, use
the original skill directly. If more than one skill is needed, describe the
sequence in a workflow. Do not copy upstream instructions or hide a plugin
replacement behind a stable proxy; select and verify replacements deliberately.

## Delivery sequence

```text
New idea or proposal
  -> Discovery: shape and approve the design
  -> Agile Backlog Toolkit: draft, refine, and validate the work-item tree
  -> Codex Workflows: start the existing ready ticket and implement
  -> Review: check the proposed change against the requirements
  -> Ship: integrate authorized changes, record evidence, and close the work
```

Each stage has its own workflow. An approved design can enter at backlog
refinement; a ready story can enter at implementation. For work already in
progress, use its recorded outputs and approvals rather than repeating a
completed stage.

### 1. Discovery: approve the design

Start at the depth the work needs: brainstorming for a new idea, design for a
concrete proposal, or the next applicable stage for work that is already
structured. For brainstorming, the intended upstream skill is
`superpowers/brainstorming`; use the relevant BMad skills when the selected mode
needs deeper design work. This scaffold does not select the full set of BMad
entry points or modes.

The exit is the approved design and a stable reference to the approved version.
Approval ends the design stage, not the delivery flow. The agent takes the same
approved design into backlog refinement without restarting Discovery. This does
not by itself authorize publishing work items or changing code.

### 2. Agile Backlog Toolkit: turn the approved design into ready work

1. Read the approved design. Identify the work items it needs and their
   parent-child relationships. For example, draft an epic, its features, their
   stories, and the corresponding tasks. Use only the levels the work needs.
2. Draft the complete applicable tree before enrichment starts. Use
   `agile-backlog-toolkit/generate-work-item` for raw item drafts. Give each
   story its own linked requirements document with stable requirement IDs.
   Derive its tasks from those requirements, not just the story description.
3. With the tree drafted, call `agile-backlog-toolkit/enrich-work-item` one item
   at a time from the top down: epic, features, stories, tasks. Review and
   approve the parent text before refining its children. Follow the plugin's
   native approval and validation behavior; do not add a second validation
   pass just because UPF coordinates the workflow.
4. Confirm the hierarchy, requirement links, and task coverage. Leave the
   story in draft if any ready condition is missing. Where publication is
   authorized, record the existing or newly published tracker item identity.
   A story is ready for handoff when its approved scope, requirements, and task
   links can be read by the implementation stage. It is accepted only when
   each requirement has reviewed verification evidence, not merely when its
   tasks are closed.

### 3. Codex Workflows: start the same ready ticket

Accept a full reference to the existing ready ticket or a tracker ID. Resolve
it in the configured tracker to one provider, project, and stable item ID.
Pass that identity, the approved design reference, and the story's linked
requirements reference. Before starting, confirm that the configured Codex Workflows binding
can resolve that exact story in the same tracker project and read the referenced
requirements. Use Codex Workflows' native `/start-ticket` entry point with the
existing ticket ID once starting implementation is authorized. The native plugin
owns branch setup, permitted state transitions, and its specification
prerequisites.

If either plugin is missing, the bindings disagree, the item is unreadable, or
the requirements are unavailable, stop at the handoff and report the specific
prerequisite that failed. Do not use a text-only start, create a substitute
ticket, or duplicate tracker configuration to get past the check. After a fix,
resume at the failed check using the same approved inputs.

## First review and qualification

Use one approved sample design and carry one of its stories across both
handoffs. Record the following evidence on a supported installed host:

- Design approval leads to backlog drafting using the same design reference.
- The full draft hierarchy exists before the agent opens the original
  enrichment skill; approval and enrichment proceed top-down.
- The story has a linked requirements document, and each task identifies the
  requirement it implements or verifies.
- Codex Workflows opens the existing ready story and reads its requirements.
  No second ticket is created. Repeat with an unreadable requirements reference
  or a mismatched tracker project: the handoff stops before implementation
  starts and states what needs fixing.

This is a proposed qualification, not evidence of a passing run. The
[Agile Backlog Toolkit README](https://github.com/theocarranza/agile-backlog-toolkit#orchestrator)
and [Codex Workflows README](https://github.com/Monolith-INC/codex-workflows-plugin#commands-and-skills)
document the native entry points. The
[UPF v0.9.0 dependency lock](https://github.com/Monolith-INC/unified-plugin-framework/blob/v0.9.0/io.github.monolith-inc.upf/onboarded.lock.json)
does not include Codex Workflows. Onboarding its pinned version and proving the
chosen tracker path are follow-up work, not assumptions about the current
release.

## After this design is reviewed

Follow the [redesign delivery plan](../work-items/AGE-271-workflow-redesign-plan.md).
Design and qualify the new path directly; do not require a trace of the old
path as a prerequisite. Inspect old callers and saved state only when a
specific replacement needs it. After design approval, explicitly update the
conflicting decision in [ADR-001](../adr/ADR-001-workflow-adapter-interface.md)
and preserve its history. The startup orientation hook supplies guidance for
selecting a mode; it does not start work or invoke skills.
