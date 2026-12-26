# Discovery workflow

Shape an idea, a proposal or an existing plan into a design the user approves, at the level of rigor the work needs. The design follows [ADR-001](../adr/ADR-001-workflow-adapter-interface.md).

## Contract v1

What users and agents rely on. It changes only by a deliberate contract version bump.

| Operation | Framework skill | When |
| --- | --- | --- |
| `discover-quick` | `skills/discover-quick` | A clear request, a small change or a first pass: one focused conversation |
| `discover-thorough` | `skills/discover-thorough` | The result must hold up: decisions are probed, the idea pressure-tested and the design reviewed |
| `discover-comprehensive` | `skills/discover-comprehensive` | Large, costly or hard-to-reverse work: several perspectives, a customer-side test, a reviewed design and formal documents |
| `discover-research` | `skills/discover-research` | The design depends on facts the user does not have yet: each decision rests on cited evidence |

Every mode also offers, once at the start, the optional skills of the catalog that it does not already use. Each session frames the active mode, stages and target written design up front, grounds itself in the starting idea file and project knowledge store before asking, progresses one focused decision-driving question at a time (never bundling broad open-ended prompts), and recaps stage progress until the user approves the written design. The skills in `skills/discover-*` are templates: they hold the contract and name no plugin or plugin skill. The contract type is `DiscoveryOperation` in `packages/workflows/src/discovery.ts`.

## Current adapter

`brainstormingDiscoveryAdapter` uses composition `lead-and-layers`. Superpowers' `brainstorming` flow leads every session, from the first question to the written design. BMad Method adds elicitation, hardening and verification skills at set stages of it:

| Operation | During the conversation | Before the written design | On the written design |
| --- | --- | --- | --- |
| `discover-quick` | — | — | — |
| `discover-thorough` | `bmad-advanced-elicitation` | `bmad-forge-idea` | `bmad-review` (adversarial and edge-case lenses) |
| `discover-comprehensive` | `bmad-advanced-elicitation`, `bmad-party-mode` | `bmad-forge-idea`, `bmad-prfaq` | `bmad-review`, `bmad-product-brief` or `bmad-prd` |
| `discover-research` | `bmad-deep-recon` | — | `bmad-review` (verification-gaps lens) |

The catalog adds `bmad-brainstorming`, `bmad-spec` and `bmad-ux` to these. BMad Method installs its skills without a plugin prefix, so the adapter lists it in `bareSkillPlugins` and the skills name them bare. The framework declares `superpowers` `^7.0.0` and `bmad-method` `^6.12.0`; the lock pins `7.0.0` and `6.12.0`.

## Approved design to work-item drafts

Superpowers leads Discovery and the selected BMad skills harden the design. When the user approves the saved revision, UPF passes that revision and project context to Agile Backlog Toolkit’s original `generate-work-item` skill. The toolkit drafts the work items. The user then reviews those drafts and their parent links. A design edit requires fresh approval before the toolkit drafts against the new revision. Publication and starting implementation require separate authorization.

## Visual design handoff

Use `bmad-design-handoff` in a BMAD UX workspace to explore a screen with BMAD's configured visual tools. The handoff saves the displayed choices in the workspace, so the user can return in a new chat, pick the same option number, and import that exact mockup. Both design documents link to it.

To offer the framework skill from BMAD's own handoff menu, add `"skill:bmad-design-handoff"` to `workflow.design_handoffs` in the project's `_bmad/custom/bmad-ux.toml`. If that key already exists, append to its list. Otherwise add the following under the existing `[workflow]` table or create the table if needed.

```toml
[workflow]
design_handoffs = ["skill:bmad-design-handoff"]
```

BMAD merges this list with its built-in handoff targets. Users can also invoke the framework skill directly.

## Readiness and recovery

Both plugins are required, including for the catalog: readiness is never partial. The steps and recoveries are those of every workflow (see the [code review workflow](code-review.md#readiness-and-recovery)): declared, installed inside the declared range and matching the lock, every mapped and catalog skill present, and the project knowledge store configured.

## Pinning and upgrading

Superpowers is read as a Claude Code plugin: its name and version come from `.claude-plugin/plugin.json`. BMad Method is read as a folder of skills with no manifest, so name it on the command line, and give the release's version as `bmad-method@<version>=<dir>`. Without a version it is taken to be the declared range's starting version, so a newer release given no version is refused as new content under the pinned version. For both, the checksum covers the parsed manifest, if any, and every file in each skill folder, not only `SKILL.md`, with text line endings normalised. A plugin given no version whose content matches a pin takes that pin's version, so an adopted release needs no version afterwards.

```sh
pnpm --filter @agent-plugins/cli exec agent-plugin upgrade-check discovery \
  --framework . \
  --plugin-root <superpowers-plugin> \
  --plugin-root bmad-method@<version>=<bmad-method-checkout>
```

A version given this way must agree with the plugin's own manifest when it has one.

`adapter-check discovery` takes the same `--plugin-root` values, plus `--project`.

## Recorded Discovery sessions

Use the project launcher to start at the storyboard's context node. The CLI and Codex question adapter share a project record under `.upf-tools/discovery-sessions/`. Read its current state by session ID and apply events to that state. Recovery returns the current state when the caller supplies an older one. A native form is recorded before it opens. If the connection is lost, read the pending state and submit `recover-input` for its decision instance to obtain a new decision. A numbered menu carries the exact rows it accepts, including Continue without extra steps when optional choices may be skipped.

Use `question design` to get the saved project file's link and content revision. Show both before asking for approval, and submit the answer against the pending decision. If the file changes during review, create and display a new receipt and apply a revision event. The recorded complete state is the approval receipt. Reopening the same backlog item by reference checks the current project’s approved session records and tracker artifacts. If verified approvals disagree, show the candidate revisions and pass the user’s choice as `approvedRevision` with the item reference.

## Discovery host adapter

One host adapter dispatches entry, storyboard events, delegated choices and design approval. The runtime supplies typed question data, stable option keys and a saved decision instance. The adapter selects the host tool and presentation channel. The project session applies a matched answer once. Skills supply content and consume the returned state.

The installed tool is `upf_discovery_entry`. Include the absolute current project in the request.

| Request | Inputs |
| --- | --- |
| Backlog entry | `ref`, optional explicitly requested `mode` |
| Untracked idea | `operation: 'entry'`, `title`, `mode` |
| Resume or advance | `operation: 'next'`, `session`, optional `event` |
| Storyboard direction | An `ask` event with project language and wording when needed |
| Delegated fixed choice | An `ask-choice` event with a scope and keyed question |
| Saved design receipt | `operation: 'design'`, project-relative `path` |
| Text response | `session` and the `response` returned by the displayed decision |
| Unavailable view | `session` and `fallback` with the affected decision instance |

For Advanced Elicitation, the `elicitation-methods` scope records the method shortlist and applies the selected keys to the existing reducer. Keep Reshuffle and List all as standalone actions. Proceed is an explicit empty selection. The `elicitation-review` scope applies an explicit accept or decline to the recorded method result.

The versioned `upf.choice` blueprint supplies typed labels, descriptions, action labels and stable keys. The same view serves single choice, multi-select and confirmation. A capable host renders it in place. With a suitable native control, the adapter waits inside the tool call. A numbered decision includes an internal diagnostic when the requested interaction cannot be displayed. Keep diagnostics and session IDs out of user-facing prose.

Codex setup registers the project adapter when Discovery is selected and the user opts into question configuration. It preserves explicit feature settings. The same adapter serves hosted clients over MCP and compatibility commands through the launcher. Use the same request with `node .upf-tools/bin/agent-plugin question route <json>` when the tool is unavailable. The legacy `question serve-codex` and recorded CLI commands forward to the same dispatcher.

For another MCP Apps client, start the project-scoped stdio launcher with `question serve-entry --project <absolute-project>`. Treat that client as qualified only after a live run records actual choices. The recorded route rejects a different project's path before reading its tracker.


## Backlog refinement boundary

After the design is approved, Discovery is complete. The next handoff is **Backlog refinement**: the approved Design Document and its linked artifacts go to the pinned Agile Backlog Toolkit. UPF records the verified publication and Story selection, then supplies the native breakdown entry point. The native toolkit determines and refines work items, produces its required draft plan and proposes Tasks; UPF does not reproduce that sequence.

For an existing standalone published Story, `refinement-task-selection` records the native Agile several-choice question, selected keys and exact native plan revision. The native skill completes its filesystem artifact output without writing to the tracker. `refinement-complete` receives the selected option keys mapped to project-relative native Task Markdown files. UPF checks artifact identity, exact selected titles, parent and bytes, without re-implementing Agile. The stage then becomes **publication**. Review and approve the exact Task batch once; a separate `refinement-publish` event with the returned digest invokes the existing keyed local project writer, reads back the exact children, and records the verified result. Restart reuses the same tracked approval and deterministic keys. No authority to implement or change Ready/Start status is implied. This initial boundary covers one selected Story and the configured local tracker; multi-Story and remote publication remain separately qualified.

## Implementation planning boundary

After verified Task publication, the storyboard returns `implementation-planning`, the existing Story and Task IDs, the original plan path/revision, the linked Story artifacts and the pinned Codex Workflows `write-spec` skill. Native Codex Workflows refines the Agile Implementation Plan into its execution-ready revision. The agent submits the complete proposed Markdown with `next` event `{kind:"implementation-plan-review",story:"<Story ID>",content:"<Markdown>"}`. UPF invokes the verified native Actor-Critic service with those exact normalized bytes and the linked Story, Task and artifact inputs. A rejected review returns the native critique and does not write the plan or tracker.

On acceptance, the immutable session record saves the original draft bytes, accepted content, revision, native invocation identity and input digest. The next action is `persist-implementation-plan`: call `next` without an event. UPF replaces the same canonical file with the accepted revision and publishes it through the existing local Story artifact writer. Both surfaces must read back the exact accepted revision before the storyboard advances to implementation. Interrupted writes resume the same saved intent; changed files or conflicting artifacts stop without replacement. The original Agile plan remains in revision evidence, not a second active document. The verified plan does not authorize Ready, Start, or code changes; comply with the native readiness and implementation gates.

For native Task output with the explicit filesystem lifecycle marker `State: Done`, the approved publication includes that state. Once the exact keyed child IDs are verified, UPF uses the existing local tracker transition to reconcile that Task from Backlog to Done and verifies its read-back before handing off. A title or example does not authorize a transition; changed identity or an unexpected active state stops reconciliation. Previously published dev.9 Tasks can be reconciled in place. The verified plan revision remains accepted when the sole historical input difference is that explicit native completion state; no plan rewrite or second approval.
