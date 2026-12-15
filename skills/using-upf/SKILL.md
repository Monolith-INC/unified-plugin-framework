---
name: using-upf
description: Route relevant project-work requests through UPF before choosing a workflow or changing project state.
---

# Using Unified Plugin Framework

For a request to work on an idea, card, backlog item, or project change, use UPF to establish the next step before choosing another workflow or acting. Preserve the user’s reference and intent. The agent, not the hook, invokes the next applicable entry point. This orientation never runs a skill, grants approval, or replaces host permissions.

- **Fresh work with a reference:** invoke the installed `project-operations` skill and call `upf_discovery_entry` with the actual `ref` from the request. An Idea is a source, not a requirement to create a Feature. Keep the same provider and item. Do not call `next` first simply because the source is already in a tracker.
- **Fresh Discovery without a tracker reference:** start the existing UPF Discovery entry with the user’s input, whether it is a word, a sentence, a draft, a Markdown path, or something else. For a document, use the available document context and keep the original path. Pass the original text to the title/context field without inventing a reference. If intent is unclear, ask one focused question. Do not require or create a ticket to begin.
- **Continue existing work:** use `next` with the saved session, or the current host chat for Continuity recovery, and verify that it belongs to the same work. If there is no checkpoint and the current request identifies fresh work, use the fresh entry above. Never resume a different item.
- **Blocked lookup or missing capability:** keep the same request. Report the precise blocker and follow the returned recovery; do not substitute a project refinement skill, tracker or synthetic work record. When the user explicitly requests a different workflow, honor that choice without bypassing prerequisites.

| If the work is here | Invoke next |
| --- | --- |
| Required project setup is missing | UPF `project-bootstrap`; verify readiness before continuing. |
| New work needs design, or Discovery is unfinished | The appropriate UPF Discovery skill; resume the saved storyboard when present. |
| The design is approved and its draft tree is incomplete | Agile Backlog Toolkit `generate-work-item`, using that exact design revision. |
| The draft tree exists but is not ready | Agile Backlog Toolkit `enrich-work-item` from parent to child, then native validation. Publish through the configured tracker only after separate approval; read back the Ready item. |
| The same ticket is Ready and start prerequisites are met | Use `implement-work` for the protected Codex Workflows `start-ticket` handoff. |
| The ticket is In Progress and implementation is not verified | Use `implement-work` to check its Start evidence. Resume approved work and use `implement-verify` for evidence. If the Story only has tracker activity, prepare a separate Start. |
| Implementation is verified but the target revision is not accepted | Invoke the configured requirements review, such as `review-story-postflight` for an open PR. Fix blocking findings on the same ticket. |
| The reviewed revision is accepted and delivery is authorized | Use the configured delivery and closeout operations. Verify delivery before closing the same tracker item; read back its final state. |

If intake reports a delivery capability limit, state it before planning an end-to-end run. Continue allowed Discovery or drafting without swapping trackers or promising unsupported delivery.

Check the actual result after every handoff. Follow the named native skill, not a new imitation of it. If a prerequisite, approval, or tool is missing, pause at that step. Reconcile uncertain writes before retrying. For unrelated or completed work, do not invoke a workflow.
