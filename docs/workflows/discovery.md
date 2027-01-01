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
| `discover-quick` | Scope-appropriate native BMad elicitation; optional additional methods | — | — |
| `discover-thorough` | `bmad-advanced-elicitation` | `bmad-forge-idea` | `bmad-review` (adversarial and edge-case lenses) |
| `discover-comprehensive` | `bmad-advanced-elicitation`, `bmad-party-mode` | `bmad-forge-idea`, `bmad-prfaq` | `bmad-review`, `bmad-product-brief` or `bmad-prd` |
| `discover-research` | `bmad-deep-recon` | — | `bmad-review` (verification-gaps lens) |

The catalog adds `bmad-brainstorming`, `bmad-spec` and `bmad-ux` to these. BMad Method installs its skills without a plugin prefix, so the adapter lists it in `bareSkillPlugins` and the skills name them bare. The framework declares `superpowers` `^7.0.0` and `bmad-method` `^6.12.0`; the lock pins `7.0.0` and `6.12.0`.

## Approved design to work-item drafts

Superpowers leads Discovery and the selected BMad skills harden the design. When the user approves the saved revision, every mode converges on the native BMad requirements handoff. BMad reuses or finalizes scope-scaled named requirements from the approved design. UPF records the exact file and revision and passes both artifacts to Agile Backlog Toolkit’s original `generate-work-item` skill. The toolkit drafts work items and carries requirement IDs into delivery Tasks. Native CWP publishes the Story requirements, prepares the technical specification and refines the existing implementation plan. UPF advances from planning only on CWP’s successful planning assessment (a valid Ready preview, not an approval). The user then reviews those drafts and their parent links. A design edit requires fresh approval before the toolkit drafts against the new revision. Publication and starting implementation require separate authorization.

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

Discovery also requires the Knowledge workflow (MAKS) in the same accepted setup. The interactive installer includes Knowledge when Discovery is selected and shows the expanded selection before confirmation; headless knowledge discovery remains a separate consent. A noninteractive plan must explicitly include both `discovery` and `knowledge` in `workflows`. A plan omitting the required workflow is rejected before setup, rather than appearing ready while Discovery lacks its knowledge store.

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

The CLI and host adapter share the same project record under `.upf-tools/discovery-sessions/`. After the user's mode/extras choice the native lead conducts discovery directly. The runtime returns a `native-discovery` briefing with the selected skill, selected additional activities and exact design output request. A saved mode and source are enough to resume without stepping through internal direction nodes. The historical graph remains available for existing saved sessions and compatibility commands; it is not the normal native briefing.

After the native skill saves the proposed design, call `upf_discovery_entry` with `operation: 'design'`, project, session, chat and the actual project-relative `path`. With a session, the adapter verifies bytes and attaches the design to that session, opens the exact revision-bound review, or returns the remaining native work and a retry request. Without a session, `design` remains a read-only file receipt. Supply verified companion digests and selected idea keys where applicable. No separate brainstorming receipt is needed: the verified written design is the output, not an agent's assertion about its progress. A changed design closes the old review and requires a new matched approval. The existing question transport, user decisions, selected native review gates and requirements handoff remain enforced.

## Discovery host adapter

One host adapter dispatches entry, storyboard events, delegated choices and design approval. The runtime supplies typed question data, stable option keys and a saved decision instance. The adapter selects the host tool and presentation channel. The project session applies a matched answer once. Skills supply content and consume the returned state.

The installed tool is `upf_discovery_entry`. Include the absolute current project in the request.

| Request | Inputs |
| --- | --- |
| Backlog entry | `ref`, optional explicitly requested `mode` |
| Untracked idea | `operation: 'entry'`, `title`, `mode` |
| Resume or advance | `operation: 'next'`, `session`, optional `event` |
| Legacy storyboard direction | An `ask` event with project language and wording when needed; not part of the normal native path |
| Delegated fixed choice | An `ask-choice` event with a scope and keyed question |
| Native design review | `operation: 'design'`, `session`, project-relative `path`; optional `companions`, `selectedIdeaIds`, localized `wording` |
| Read-only design receipt | `operation: 'design'`, project-relative `path`, no session |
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

After verified Task publication, UPF returns the existing Story and Task IDs, plan path and linked artifact references, and the pinned Codex Workflows `write-spec` entry point. Codex Workflows owns refinement, review, canonical file persistence and publication through its configured tracker adapter. UPF never accepts or replays the candidate, fingerprints the plan inputs or writes the plan. After native publication, the storyboard supplies the existing plan revision and native `start-ticket` entry point. Further native artifacts or Task lifecycle changes do not reopen Agile refinement or planning. Ready and Start remain native decisions and require their separate approvals.

For native Task output with the explicit filesystem lifecycle marker `State: Done`, the approved publication includes that state. Once the exact keyed child IDs are verified, UPF uses the existing local tracker transition to reconcile that Task from Backlog to Done and verifies its read-back before handing off. A title or example does not authorize a transition; changed identity or an unexpected active state stops reconciliation. This is completed before the Task publication receipt is stored and native Codex Workflows takes ownership.
