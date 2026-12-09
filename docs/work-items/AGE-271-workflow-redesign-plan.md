# AGE-271: UPF workflow redesign delivery plan

**Status:** Historical design plan · [Linear AGE-271](https://linear.app/agentical-monolithics/issue/AGE-271)

The [UPF-5 plan](Implementation_Plans/UPF-5-checkpointed-delivery.md) consolidates the accepted continuation from bootstrap through closeout into one ticket. Use it for current delivery sequencing; retain this document for the first-slice design and history.

**Design:** [Workflow composition](../architecture/workflow-composition.md)

## Decision

Redesign the intended workflow directly. Do not trace the old workflow end to
end or require an inventory of old behavior before starting. Inspect a legacy
caller, hook, or saved record only when a specific replacement needs that
information to avoid breaking existing work.

UPF onboards plugins and connects their workflows. Each workflow tells the
agent what to do, in what order, when to call a named skill, what result to
check, and where to stop or go next. The agent calls the skill. There is no
UPF skill execution engine.

## Target journey

```text
New work -> choose Discovery mode -> approve the design
         -> draft the applicable work-item tree -> refine top-down
         -> ready ticket + linked requirements
         -> start that same ticket -> implement and verify
         -> review against requirements -> ship and record closeout
```

An already approved design enters at backlog refinement. An existing ready
ticket enters at implementation. If work is interrupted, resume from the last
verified output and approval. Do not rerun steps with completed effects.

## Work packages in order

These are proposed packages, not separate Linear tickets yet. Confirm the
design and the first slice before opening implementation work.

### 1. Specify the workflow instructions

Write one format for workflow instructions: entry condition, ordered steps,
exact plugin/skill or native command, inputs, expected output, condition for
advancing, and behavior when a condition fails. Define what can resume and
which approval is required before a side effect. Specify the five workflows
below in this format. Do not introduce a schema or runtime just to express
the sequence; start with instructions the agent can follow.

| Workflow | Owner and sequence | Exit and next step |
| --- | --- | --- |
| Discovery | UPF guides mode selection; the agent uses Superpowers brainstorming and applicable BMad design skills. Approve the design at its saved revision. | The agent carries the same approved design directly to Agile Backlog Toolkit. No new Discovery pass. |
| Work-item refinement | Agile Backlog Toolkit drafts the complete applicable hierarchy first. Then the agent uses its original enrichment skill on each item, top-down: Epic → Feature → User Story → Task. Review and approve the parent before refining its children. Use the native quality gate where appropriate, not two copies of it. | Ready, identifiable ticket with linked requirements, task traceability, and approval to publish where needed. |
| Implementation | Codex Workflows receives an existing ticket reference. Resolve a full reference or fetch a tracker ID in the configured project. Check that the exact item and requirements are readable. Then the agent calls native `/start-ticket` with that existing ticket. Use its specification, branching, and verification rules. | A change ready for review with the same ticket, linked requirements, code revision or PR, and verification evidence. |
| Code review | The Code Review Toolkit reviews the proposed change against linked requirements. The agent uses the appropriate native review entry point; processing PR threads is a separate SCM action, not a second requirements review. | Reviewed evidence for the current revision. Unresolved blocking findings return to implementation on the same ticket. |
| Shipping | The agent follows the approved merge or delivery path. Reuse native Codex Workflows closeout, such as `/resolve-ticket` for an applicable single-ticket flow. | Verified delivery, linked PR or release evidence, and confirmed tracker closeout. Task completion alone is not story acceptance. |

Keep safety and approval boundaries explicit: design approval does not
authorize tracker publication, code changes, or a merge. If a required
plugin, ticket, link, or approval is missing, name it and stop at that step.
Never enter Codex Workflows' standalone create-ticket path from this workflow.

**Done when:** A reader can follow one example from idea to closeout and tell at
each boundary which plugin does the work and what authorizes the next step.

### 2. Bootstrap the onboarded plugins using their native setup

Treat native initialization as part of initial UPF project setup, not a later
workflow task. For every onboarded plugin, record its pinned version, supported
host, native install/init entry point, required settings, and the hooks, MCP
servers and other resources it supplies. Run the supported native setup for the
project, or reuse an existing setup once verified. If a plugin has no separate
initializer, record that and verify its packaged resources load. Do not invent
a replacement installer, quality gate, hook, or settings format.

- **Agile Backlog Toolkit:** Choose one supported install path for the host.
  Run its native initialization where required and use its bundled orchestrator
  MCP for the checks its skills assign to it. Prove discovery and one real
  validation on a sample draft; a listed MCP server is not enough. Do not
  register the marketplace and installer variants of that server together.
  See the [native setup and orchestrator guide](https://github.com/theocarranza/agile-backlog-toolkit#orchestrator).
- **Codex Workflows:** Use its supported installer/bootstrap path to wire its
  hooks and tracker/SCM bindings. Verify it can read the same tracker project
  and test item as Agile Backlog Toolkit. Keep native state mappings and branch
  settings authoritative. See the [native configuration guide](https://github.com/Monolith-INC/codex-workflows-plugin#configuration).
- **All other onboarded plugins:** Verify the resources their workflows depend
  on, including native hooks, settings, skills, tools, and reference files where
  applicable. Use the resources through their supported entry points.

Run setup in the requested project and host scope. Report which native steps
ran, which existing settings were reused, and what was verified. A rerun must
not duplicate hooks or servers or overwrite user configuration. If a required
resource is missing or conflicts with existing setup, report it and hold the
dependent workflow instead of substituting a UPF implementation.

**Done when:** A fresh supported session exercises each required native resource,
including an Agile Backlog Toolkit MCP-backed validation. The setup receipt
distinguishes installed, verified, and blocked. Rerunning setup preserves
settings and does not create duplicate registrations.

### 3. Deliver the first end-to-end slice to implementation entry

Build and qualify only **approved design → ready story → same ticket started**.
Choose one supported host and one tracker path as the first test combination;
use the verified native setup from package 2 before testing the handoff. UPF v0.9.0 does not onboard Codex Workflows.

- Make original Agile Backlog Toolkit skills the default targets for drafting
  and enrichment. Use the complete draft tree as the condition for enrichment.
- Give each User Story a requirements document with stable IDs. Derive tasks
  from those requirements. Record how each requirement will be verified.
- Pass the design revision, tracker/project identity, ticket reference, and
  requirements reference. If the implementation plugin cannot resolve the
  exact same ticket and requirements, stop without opening a new ticket or
  starting work.
- Leave other workflow routes in place until the new slice is qualified.

**Done when:** An installed host demonstrates the correct sequence, opens the
original enrichment skill, and starts exactly one existing ticket. An invalid
ticket or unreadable requirements blocks the call. Reopening after approval
uses the same design and does not repeat Discovery or redraft completed items.

### 4. Add entry orientation

Add a UPF SessionStart hook modeled on Superpowers. Inject **Using Unified
Plugin Framework** guidance that tells the agent which workflow or Discovery
mode to select for new work. Honor an explicit mode. On resume, use recorded
state; on unrelated requests, do nothing. The hook does not start work or
invoke skills and does not replace the plugins' own hooks.

**Done when:** A fresh session receives the orientation, new work selects the
correct mode, and explicit mode, resume, missing dependency, and unrelated
request cases behave as specified.

### 5. Finish implementation, review, and shipping handoffs

Extend the same qualified story beyond start. Carry the ticket, requirements,
PR or delivery reference, and evidence forward; do not rebuild the work item at
each stage. Verify against the requirements before review. Review the actual
revision to ship. Close only after delivery is verified and requirement
evidence has been reviewed. Record the blocked and rework paths as well as the
successful path.

**Done when:** The same story is started, verified, reviewed, shipped, and
closed. A blocking finding returns it for rework without ticket duplication or
premature closeout.

### 6. Retire duplicated paths and update the architecture record

Use the registry to point to onboarded skills directly. Keep a UPF context
skill only where it adds a real brief, follows the `skills/track-enrich`
template structure, and names exactly one original target as
`{plugin-folder}/{skill-name}`. Move multi-skill sequences into workflows.
Use a targeted caller and resume check before retiring each old entry point;
do not silently replace an onboarded plugin or lose saved progress.

After design approval, explicitly supersede the conflicting decision in
[ADR-001](../adr/ADR-001-workflow-adapter-interface.md), preserve its history,
and update user-facing architecture and installation guidance as the new paths
ship.

**Done when:** Each replaced behavior has one authoritative route. A new
installation and an applicable upgrade both resolve the intended skills.

## First acceptance example

Use a disposable project and a sample story with a linked requirements
document. Work from one saved approved design. Draft the entire applicable
tree, then enrich top-down. Publish only with approval. Verify full-reference and tracker-ID inputs in
separate runs. Each run must resolve and start only its existing story, without
creating another ticket. Repeat with a missing requirements reference and with
mismatched tracker bindings. In both cases,
record where the agent stopped and verify that it created no substitute ticket
and started no implementation. Retain the installed host and plugin versions,
the actual skill source opened, and the story identity in the evidence.

## Session-agent brief: start AGE-271

1. Open the original UPF checkout at `~/projects/unified-plugin-framework`.
   Read `AGENTS.md`, the design linked above, and the
   [AGE-271 intent and requirements brief](https://linear.app/agentical-monolithics/document/age-271-upf-product-intention-and-drift-review-8033f155243a).
   Start from synced `main` once this docs PR is merged. Check the active ticket
   and any existing implementation story before creating a branch or issue.
   Do not create another clone or worktree. If the docs delivery still holds
   the active ticket slot, flag it before starting a separate ticket. Do not
   mark AGE-271 Done just to clear the slot.
2. Start with work package 1. Draft one workflow description format and use
   one saved, approved design to show the handoff into backlog refinement.
   State the entry condition, ordered steps, exact native skill or command,
   inputs, output, approval to advance, and stop or resume behavior. The agent
   calls the skill; the workflow does not execute it. Do not trace the old
   system end to end or introduce a new execution engine.
3. Agree on one supported host and tracker project. Draft the first
   implementation story against the relevant work package. Link a requirements
   document with stable IDs, map each task to its requirement, and state the
   evidence needed to accept it. Reuse a matching issue if one exists. Confirm
   scope and obtain approval before publishing tracker items or changing
   runtime behavior. Do not open the later work packages all at once.
4. Verify native setup before exercising the first slice. Use Agile Backlog
   Toolkit's actual orchestrator MCP and Codex Workflows' native bootstrap and
   bindings. Prove both see the same test project and issue. Then take the
   saved design through drafting, top-down enrichment, and native
   `/start-ticket` with the same existing ready ticket and its requirements.
   If setup fails, bindings differ, or requirements are unreadable, stop
   and record why. Do not create a substitute ticket or start implementation.

The first session should leave a workflow example, a scoped story and
requirements draft, and a host/tracker choice for review. This docs merge
does not complete the feature or authorize later implementation stages.
