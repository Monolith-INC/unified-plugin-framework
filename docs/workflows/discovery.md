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

Use `question design` to get the saved project file's link and content revision. Show both before asking for approval, and submit the answer against the pending decision. If the file changes during review, create and display a new receipt and apply a revision event. The recorded complete state is the approval receipt.

## Starting a backlog item

Start a named work item through `project-operations`. `question entry` reads that item and its artifacts through the configured tracker and records the approach and optional steps in the Discovery session. A linked `approved-design` artifact must carry its content and the matching `sha256:` revision. The tool does not search memory or other checkouts for approvals. For an item in Backlog without a linked approval, the user chooses an approach before the optional steps. An approach stated in the user's request bypasses that choice.

Run `node .upf-tools/bin/agent-plugin question entry '{"ref":"DAY-002"}'` from the project root to use the numbered channel. A saved choice can be reopened by session ID. Use the exact displayed rows and submit the user's reply verbatim. When an interactive view closes or fails, use `fallback` with its pending instance to replace it with numbered text. Its previous answer is then stale.

### Interactive chooser

The versioned `upf.choice` blueprint is in the workflows package under `src/presentation/blueprints`. The host consumes typed title, options, descriptions and action labels. The same view is used for single-choice approaches and multi-select extras. Only the server records answers. A view sends selected stable keys and the decision instance to the project session, where duplicate and stale submissions are rejected.

An MCP Apps client can start `node /absolute/project/.upf-tools/bin/agent-plugin question serve-entry --project /absolute/project`. Configure this as a project-scoped stdio server in the host's native MCP settings. The server exposes the interactive view only when the client advertises `io.modelcontextprotocol/ui` with `text/html;profile=mcp-app`. A client without that extension receives the numbered decision from the same tool. Resuming a pending view on a client without UI replaces the old decision. Each MCP entry request must include the absolute current project path so the server can reject a configuration for another checkout. The renderer is shared by compatible hosts. Verify the extension declaration and real submission on each target host version before claiming live integration support.

For Cursor, add this server to the project's `.cursor/mcp.json`. Preserve existing entries when adding it. Cursor also discovers the project-installed skills in `.agents/skills/`.

```json
{
  "mcpServers": {
    "upf-discovery": {
      "type": "stdio",
      "command": "node",
      "args": ["${workspaceFolder}/.upf-tools/bin/agent-plugin", "question", "serve-entry", "--project", "${workspaceFolder}"]
    }
  }
}
```

Use the same stdio command with the project's absolute path in other hosts' project MCP configuration. The stock installation can use the numbered path without an MCP server. The project-scoped chooser uses the local work item on both channels.
