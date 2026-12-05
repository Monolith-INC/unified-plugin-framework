# UPF user guide

> User-facing source-backed guide. Source baseline: `d844975a1c20ff6a6842a0c4159c0d4c84b799d3` (main after AGE-239).

## What UPF does

Use Unified Plugin Framework to guide your coding agent from an idea to an approved design, work items, implementation, review and continuity. Project knowledge records help carry evidence and decisions between workflows. The workflow skills are the public interface; you do not need to pick an upstream plugin for each operation.

## Installation (documented support in the supplied snapshot)

Complete interactive setup targets Linux with Codex, Claude Code or both. Requirements: Bash, curl, Node.js 22+, Python 3.12+ and access to GitHub releases. The installer can acquire a pinned private Python after consent; a missing host CLI may require authorized npm access. Cursor has a vendor payload adapter but is not documented as having the same complete bootstrap path.

From your **target project**, not the UPF source repository, follow the existing [installation guide](../vendor-payload-installation.md#complete-framework-installation). Inspect the release and installer before execution; the documented interactive command is:

```sh
bash <(curl -fsSL https://github.com/Monolith-INC/unified-plugin-framework/releases/latest/download/install.sh)
```

The README documents the interactive launcher beginning with v0.2.2. This does not certify what version is latest today. For reproducible setup use the documented `UPF_VERSION` pin and approved release artifact. Choose project, hosts, workflows, tracker, language and document location. Review planned changes and select Install only when acceptable; cancel is the default final choice. Use terminal controls or numbered fallback. Do not provide credentials in chat or plan files; use the supported environment credential mechanism.

Setup reports exit 0 for selected checks passing, 2 for outstanding handoffs/user actions, and 1 for stopped/conflicting setup; `--strict` converts 2 to 1. If a handoff remains, run `project-bootstrap` in the selected host and restart the session if requested. Successful setup checks do not certify a live host interaction.

Inspect the project configuration:

```sh
./.upf-tools/bin/agent-plugin project describe --project "$PWD"
```

## Choose the right workflow

| Situation | Ask the agent to use |
| --- | --- |
| Small clear change | `discover-quick` |
| A design needing pressure-testing | `discover-thorough` |
| Large or hard-to-reverse change | `discover-comprehensive` |
| Unknown facts drive decisions | `discover-research` |
| Approved design into work items | `track-from-design` |
| Refine or validate existing work | `track-enrich`, `track-validate`, `track-amend` |
| Break down work | `track-decompose`, `track-split`, `track-breakdown` |
| Execute an approved plan | `implement-work`, then `implement-verify` |
| Check a task/story/feature | `review-task`, `review-story`, `review-feature` |
| Save/resume/recover work | `continuity-checkpoint`, `continuity-continue`, `continuity-recover` |
| Set up, query or maintain knowledge | `knowledge-setup`, `knowledge-discover`, `knowledge-query`, `knowledge-refresh`, `knowledge-ingest`, `knowledge-publish` |

These are skill names, not shell commands. You can enter at any appropriate stage. Example: “Use discover-thorough to clarify this proposal, save the design, and ask me to approve it.” Then, once approved, “Use track-from-design to prepare the work items using our configured tracker.” Respect approval gates for changes, publishing or other consequential actions. Existing project language, tracker and artifacts location take precedence over upstream defaults.

## Troubleshooting

| Symptom | Recovery |
| --- | --- |
| Missing project choices | Use `project-bootstrap`; reuse existing settings and resume the original task |
| Missing or modified bundled dependency | Do not fetch an arbitrary replacement; use the documented distribution/recovery path |
| Question controls unavailable | Use the supported numbered/text fallback; if no reply channel, supply input when available |
| Interrupted Discovery | Resume the existing session; follow recorded recovery, do not repeat approvals blindly |
| Host skill appears stale | Obtain the absolute selected SKILL.md path and run the documented `project skill-source` command |
| Severe workflow failure | Use `repair-workflow`; follow the consent-gated recovery or exact manual next step |
| Uncertain tracker write | Read back/search the tracker before retrying |

To identify the actual skill loaded in a Codex session, run the documented example (replace placeholder):

```sh
node .upf-tools/bin/agent-plugin project skill-source codex "/absolute/path/to/selected/SKILL.md"
```

Automatic native continuation is verified for the Codex terminal. Check the workflow’s returned state to confirm that it received your answer. Continuity is explicitly invoked.

When opening a backlog ticket with more than one verified approval, Discovery asks which design revision to use. If a selected revision is no longer valid, choose a remaining verified revision or restart Discovery. The optional review walkthrough is offered after story review and can be declined.

## Further reference

- [User journey](../user-journey.md)
- [Setup and recovery](../workflows/tooling-bootstrap.md)
- [Discovery](../workflows/discovery.md), [project tracking](../workflows/project-tracking.md), [implementation](../workflows/implementation.md), [code review](../workflows/code-review.md), [continuity](../workflows/continuity.md)
- [Project knowledge](../knowledge/README.md)

This is a snapshot-based user guide, not proof that the installation commands have been run in this delivery. Existing installation and workflow guides remain the detailed operational authority.
