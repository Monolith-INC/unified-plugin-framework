# UPF user guide

## What UPF does

Use Unified Plugin Framework to guide your coding agent from an idea to an approved design, work items, implementation, review and continuity. Project knowledge records help carry evidence and decisions between workflows. The workflow skills are the public interface; you do not need to pick an upstream plugin for each operation.

## Installation

Complete interactive setup targets Linux with Codex, Claude Code or both. Requirements: Bash, curl, Node.js 22+, Python 3.12+ and access to GitHub releases. The installer can acquire a pinned private Python after consent. UPF installs project-local skills for Codex and Claude Code. Cursor has a separate vendor payload.

From the **project where you want to use UPF**, follow the [installation guide](../vendor-payload-installation.md#complete-framework-installation). Inspect the release and installer before execution; the documented interactive command is:

```sh
bash <(curl -fsSL https://github.com/Monolith-INC/unified-plugin-framework/releases/latest/download/install.sh)
```

The interactive launcher is available starting with v0.2.2. Set `UPF_VERSION` to select a release. Choose the project, hosts, workflows, tracker and language. The wizard preserves valid saved document paths and defaults new projects to `AI_Codex/`. Review the proposed changes and choose Install. Cancel is the default. See [tracker setup and authentication](../vendor-payload-installation.md#installer-readiness-and-tracker-scope).

Setup reports exit 0 for selected checks passing, 2 for outstanding handoffs/user actions, and 1 for stopped/conflicting setup; `--strict` converts 2 to 1. If a handoff remains, run `project-bootstrap` in the selected host and restart the session if requested. Successful setup checks do not certify a live host interaction.

Inspect the project configuration:

```sh
./.upf-tools/bin/agent-plugin project describe --project "$PWD"
```

### Start Discovery from a work-item link in Codex Desktop

After the Linux setup, review the new project hooks in Codex if prompted. Start a fresh chat in that project and paste the work-item link with your request. Use a link in the scope of the tracker selected during setup. UPF uses the project's registered connector to read the item and its related design evidence.

If the connector asks you to sign in, use the system-default browser and return to the same request. No second connector or numeric retry is needed for a supported link. A timeout means the read did not complete; it does not by itself mean you need to sign in again. Successful installation or a standalone tracker probe does not verify this live Desktop path.

## Choose the right workflow

| Situation | Ask the agent to use |
| --- | --- |
| Small clear change | `discover-quick` |
| A design needing pressure-testing | `discover-thorough` |
| Large or hard-to-reverse change | `discover-comprehensive` |
| Unknown facts drive decisions | `discover-research` |
| Approved design into work items | `track-from-design` |
| Refine or validate existing work | `enrich-work-item`, `validate-artifact`, `track-amend` |
| Break down work | `decompose-backlog`, `track-split`, `generate-breakdown-work-items` |
| Execute an approved plan | Native Superpowers execution after confirmed CWP Start, then `implement-verify` |
| Check a task/story/feature | `review-task`, `review-story`, `review-feature` |
| Save, resume or recover work | `continuity-checkpoint`, `continuity-continue`, `continuity-recover` |
| Check older notes for usable session evidence | [`continuity-reconcile`](../workflows/continuity.md#reconcile-earlier-session-evidence) |
| Set up, query or maintain knowledge | `knowledge-setup`, `knowledge-discover`, `knowledge-query`, `knowledge-refresh`, `knowledge-ingest`, `knowledge-publish` |

These are skill names, not shell commands. You can enter at any appropriate stage. Example: “Use discover-thorough to clarify this proposal, save the design, and ask me to approve it.” Then, once approved, “Use track-from-design to prepare the work items using our configured tracker.” Respect approval gates for changes, publishing or other consequential actions. Existing project language, tracker and artifacts location take precedence over upstream defaults.

### Managed work

Work runs inline by default. Ask for managed execution when your project and host permit delegation. The workflow loads `agent-management` and obtains guidance for its operation through `management handoff`; it then prepares bounded assignments and passes their returned handoffs to the host. Preserve a recorded mode when resuming. If a host or suitable profile is unavailable, follow the reported recovery instead of assuming delegation succeeded.

The manager retains your approval decisions, tracker IDs, review limits and existing checkpoints. Before retrying a write, it checks the destination through its owner. Knowledge and Continuity work requires the correct project, store or journal, and current revision. Publication and deletion still require their own authorization; preserve manual edits and resolve conflicts before proceeding.

The management CLI returns guidance and proposed host calls; it does not dispatch agents or verify their reports. Codex inherits its parent sandbox and its adapter reports role restrictions as instruction-only. Claude's generated role settings can exclude `Agent` and limit tools, but tool exclusion alone does not establish an indirect delegation boundary. Verify the selected host's actual settings and required controls before relying on them.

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
