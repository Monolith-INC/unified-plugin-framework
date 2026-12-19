# Monolithic Agent Management Toolkit (MAMT)

**Design draft · 19 December 2026 · UPF source baseline ae01fea**

The twelve management rules and the decision to keep MAMT inside UPF are approved. The contracts, mappings and rollout below are proposed. No runtime support or host qualification is implied by this document.

## Decision and scope

UPF owns how its workflows delegate. A project can use the same workflow, approval record and project knowledge with different hosts, subscriptions and model providers. Changing provider must require no change to a workflow, role prompt, policy, assignment or acceptance test. A provider that cannot enforce a required constraint must report that limitation.

Ship one management skill and four portable roles with UPF. The skill is shared by the six workflows. Keep one release, installer, workflow registry and checkpoint system. Avoid a separate plugin, service, general-purpose scheduler, parallel tracker or second knowledge store. A role is a reusable definition. Each assignment normally gets a new execution context.

### Existing behavior and design changes

| Observed in UPF | Required change |
|---|---|
| The [manifest](../../plugin.json) and [workflow registry](../../packages/core/src/onboarded.ts) expose UPF-owned skills backed by plugins. | Add a common management entry point. Preserve the owning workflow and its operation identifiers. |
| [Workflow contracts](../../packages/workflows/src/adapter.ts) describe immutable plugin bindings. | Resolve role capabilities against the selected operation and locked bindings. Runtime effects stay outside these declarations. |
| [Implementation content](../../packages/workflows/src/implementation-content.ts) selects inline execution from an upstream release. | Keep that selection for inline mode only. Select compatible managed instructions at assembly time. Never inject both instructions or edit generated content or upstream sources by hand. |
| [Native delivery checkpoints](delivery-checkpoints.md) resolve facts from their owners. | Manager checks evidence and advances the same checkpoints. A worker's report alone cannot complete a stage. |
| [Project instructions](../../AGENTS.md) apply a general mid-tier rule and limit review repetition. | Reconcile the blanket tier instruction with role bounds before activation. Preserve review budgets, one-checkout rules and authorization gates. |

## Mandatory architecture compliance

Every change must satisfy [UPF invariants INV-001 through INV-012](invariants.md), [ADR-001](../adr/ADR-001-workflow-adapter-interface.md), [ADR-009](../adr/ADR-009-checkpointed-native-delivery.md) and the [architecture policy](policy.json). Apply these constraints to source, generated skills, installation, tests and release artifacts. A missing proof blocks the affected capability claim.

The following AI_Tools references are design inputs. Their relative paths identify the sources under the AI_Tools workspace. Installed projects need no checkout of that workspace.

| Reference | Mandatory application |
|---|---|
| Plugins/Open_Plugin_Template | Validate the existing UPF package and manifest against the Agent Plugins 1.0.0 schemas. Keep portable skill entry points usable when a client ignores extensions. |
| Plugins/agent-plugins-compliance/io.github.monolith-inc.agents/README.md | Use the v1 agent extension, portable templates and host profiles. Materialize native definitions only through UPF adapters. |
| References/agentic-workflow/ARCHITECTURE.md | Separate management, execution and independent validation. Bind approvals to an exact scope and revision. Use our four roles and single delegation level. |
| References/agentic-workflow/PROMPT-ARCHITECTURE.md | Keep entry prompts thin. Load canonical policy, role brief and task data by reference. Do not duplicate rules in prompts, hooks or generated definitions. |
| Skills/onboard-upf-dependency/references/integration.md | Verify existing plugin bindings, effects, version compatibility and evidence before relying on a capability. |

### Dependency direction

```text
UPF workflow skill → management skill → portable decision functions
                                            ↓
                              immutable decisions and requests
                                            ↓
                     UPF execution boundary invokes typed ports
                        ├─ host adapter → isolated role session
                        ├─ model profile adapter → eligible binding
                        ├─ workflow adapter → onboarded operation
                        └─ evidence adapter → native checkpoint owner
```

Keep policy in a focused module within packages/workflows initially. Keep shared portable types at the lowest existing layer that needs them. The composition boundary supplies implementations. Portable modules cannot import concrete adapters, SDKs, native tool names, command lines, environment variables or vendor model identifiers. Never branch on a provider in a skill. Use the same ports in production, examples and tests. Direct native calls belong only inside the corresponding adapter.

Use immutable inputs, pure decisions, exhaustive result variants and explicit deferred effects. Supply clocks, IDs and observations at the boundary. A policy result contains the next authorized request or a typed reason and recovery action. Adapters translate and execute requests. They cannot reinterpret approvals, relax ceilings or decide workflow completion.

## Twelve operating rules

1. **Exclusive management.** After managed mode starts, the main session briefs, assigns, monitors, answers questions, resolves dependencies, redirects drift, evaluates reports and communicates results. It performs no research, implementation, review or other delegated production work. Reassign incomplete work. Never finish it silently in the manager.
2. **Proportional resources.** Select the least costly qualified binding for the task within the role limits below. Record tier, effort and rationale. No implicit inheritance of a more expensive parent model.
3. **Minimum capabilities.** Grant only required tools to each role. Knowledge receives the explicit full-tool exception below. No child can create, control or indirectly delegate to another agent. Apply available host controls and include remaining restrictions in the brief.
4. **Fresh context.** Start an empty session per assignment with a bounded brief. The manager may retain an unfinished session for clarification or correction within unchanged scope. Record why, the original assignment and unchanged permissions. Close completed sessions. New tasks, revisions requiring a new review, or changed privileges require fresh contexts.
5. **Explicit assignment.** Supply objective, inputs, permitted operations, exclusions, acceptance criteria, limits and reporting contract. Reject incomplete briefs before dispatch.
6. **Exclusive ownership.** Reserve each mutable resource for one writer at a time, including generated files, tracker items, knowledge units and journals. Parallelize only independent scopes. Serialize when overlap is uncertain.
7. **Structured reporting.** Require status, evidence, effects, checks, uncertainty and next action. Reject unsupported completion claims.
8. **Independent verification.** Give the reviewer original requirements, approved revisions, change set and reproducible checks. Withhold the implementer's conclusions until the first assessment. The reviewer cannot fix or publish findings.
9. **Failure and escalation.** Report blockers to the manager. No self-expansion, unauthorized substitute or bypass. The manager clarifies, reassigns, retries within budget or asks the user for a decision only they can make.
10. **Resource management.** Bound concurrency, quota, time and retries by the strictest applicable host, workflow and project limits. Avoid duplicate investigation and review. Stop obsolete work and reconcile effects before releasing ownership.
11. **Authority boundaries.** Tool availability confers no approval. Preserve implementation, deletion, publication, external communication and project-specific gates. No agent may grant itself authority. Invalidate approvals when their bound scope changes.
12. **Evidence and traceability.** Link decisions to sources, revisions and checks. Manager ensures the Knowledge role records significant outcomes and unresolved issues through established continuity and knowledge operations. Keep secrets and raw private transcripts out of durable reports.

## Four role contracts

The portable identifiers use the extension's kebab-case convention. Host adapters may encode native names differently. The manager is the existing main session, outside the role catalog.

| Role | Tier policy | Effort | Responsibility and boundaries |
|---|---|---|---|
| upf-discovery | fast ceiling | medium minimum, low only for a trivial lookup | Read source and relevant project knowledge, trace dependencies and return references. No writes, including automatic index updates. |
| upf-implementer | balanced default and ceiling | Manager selects by complexity | Change assigned code and documentation, run authorized checks and execute scoped workflow mutations. Require detailed steps, invariants, examples and clear stop conditions. Split hard tasks before considering any policy change. |
| upf-reviewer | deep ceiling | medium minimum | Independently assess requirements and evidence, report defects with suggested fixes. Read-only, no publication. |
| upf-knowledge | deep floor | medium or high | Own project knowledge and continuity throughout their lifecycle. All available tools except agent management, subject to scope and authorization. |

### Model resolution

The proposed fast, balanced and deep bands represent the approved discovery, routine implementation and specialist capability levels respectively. Bind the agreed reference models in adapter qualification data only. Tier equivalence requires evidence on representative tasks, cost and reasoning controls. A marketing label, version number or subscription alone proves no equivalence. Review has a ceiling. Knowledge has a floor. The main session's model is independent.

1. Resolve the active host's capabilities and the project's available model profiles through adapters. Filter unavailable subscriptions, unsupported effort controls and unverified equivalents.
2. Intersect the role bounds, project policy, assignment requirements and remaining budget. Prefer the routine balanced profile for implementation. Use lower tiers only when fit is established. No automatic promotion above a ceiling or downgrade below a floor.
3. Choose deterministically among equivalent candidates using project preference, known cost and stable profile ID. Record the binding reference and requested effort. Check the selected settings where the host reports them.
4. If no candidate qualifies, return a specific unavailable-capability result. Offer a compatible configured profile or explicit mode change. Never require a particular provider or a subscription upgrade.

### Permissions and tool ownership

Use the extension fields id, role, template, modelTier, reasoningEffort and access for portable defaults. Keep bounds, exceptions and operation grants in a single versioned UPF policy keyed by role ID. Derive defaults and generated definitions from it. The extension's read-only/read-write flag cannot express the entire policy.

Use the host's native read-only mode, tool selection and delegation limits where available. Omit agent management from every child definition. State all restrictions in the brief. Distinguish host-enforced controls from instruction-only rules in the adapter profile. Missing fine-grained controls alone do not block a run. If a project explicitly requires enforced isolation, respect that requirement. Stop and report observed violations. Do not build a second sandbox or attempt to prove that bypass is impossible.

Knowledge has full access except agent management. Its remit covers discovery, query, links, add, patch, put, ingestion, curation, publication, reconciliation, refresh, validation, checkpointing and recovery. Use [Knowledge](../../packages/workflows/src/knowledge.ts) and [Continuity](../../packages/workflows/src/continuity.ts) bindings. Resolve semantically equivalent operations through adapters. Never assume a tool with a similar name targets the same store. Verify project identity, store locator and revision first. Keep source passages and provenance, preserve external edits, and stop on conflicts. Publication and deletion retain their own approval gates.

Knowledge owns generated knowledge regions. Implementer owns surrounding project prose and source. Serialize edits to the same document. Discovery may use verified read-only retrieval directly. Delegate broad synthesis, ingestion or any lookup with bookkeeping writes to Knowledge. The manager passes results between roles.

## Running an assignment

Keep inline execution as the existing default. Enter managed mode on explicit delegation or a project workflow that authorizes it. Load the management skill once. Confirm the workflow checkpoint, available bindings and approvals from existing records. Ask only for missing decisions. A task that needs no delegation can stay inline.

```text
Select mode → brief → dispatch → supervise → assess report → advance checkpoint
                          ↑           │              │
                          └── clarify or reassign ───┘
```

Use the existing host session controls through the adapter. The manager decides what comes next. Give agents only the relevant source references and approved scope. Start serially unless independent work benefits from parallelism. Ask for progress at meaningful boundaries such as the first failing test, a scope conflict or completion. Keep the manager available for questions. End managed mode after all assignments close or the user explicitly changes mode. A failed dispatch cannot silently move implementation to the manager.

### Reusable brief and report

| Brief supplied by manager | Report returned by agent |
|---|---|
| Assignment ID, role, workflow operation and objective | Same ID and status (complete, partial, blocked or cancelled) |
| Approved input revision, evidence links and relevant constraints | Sources consulted, versions and findings |
| Owned resources, permitted actions and explicit exclusions | Actual changes, unexpected effects and remaining work |
| Acceptance checks, effort and stopping conditions | Checks performed, results, gaps and recommended next action |

On a blocker, preserve existing work and report the smallest missing decision. Before retrying a write, check the destination through its owning adapter. Reuse an already completed result. On interruption, record the last verified checkpoint and outstanding changes. Resume with a fresh brief from that record. No new queue, database or background monitor is required.

## Integration with the six workflows

| UPF entry skills | Managed execution | Evidence for handoff |
|---|---|---|
| discover-quick, discover-thorough, discover-comprehensive, discover-research | Discovery traces the codebase. Knowledge supplies historical decisions. Implementer records the design where requested. Manager conducts user decisions through the existing storyboard. | Approved design revision and open questions. Discovery completion does not imply delivery. |
| track-from-design, track-enrich, track-validate, track-breakdown | Discovery checks existing items. Implementer uses the bound tracker operation for approved drafts and updates. Reviewer checks coverage when needed. | Existing or new item IDs, parent links and confirmed tracker state. No duplicate creation on resume. |
| implement-work, implement-verify | Implementer receives the approved plan, precise file scope and targeted tests. Manager sequences dependent changes. Reviewer checks the integrated result against the original criteria. | Change revision, test results and unresolved criteria. Carry forward existing checks. |
| review-task, review-story, review-feature | Manager uses the review adapter's existing sequence and quota rules. Assign read-only discovery and independent review directly. Keep findings on hold. Route explicitly approved posting through the owning operation with an authorized writer. | Reviewed revision, evidence, recommendations and separate publication receipt when applicable. |
| continuity-continue, continuity-checkpoint, continuity-recover | Knowledge restores or records the session through Continuity. Manager uses the recovered decisions to brief fresh agents. | Journal reference, verified checkpoint and outstanding work. |
| knowledge-setup, knowledge-discover, knowledge-query, knowledge-refresh, knowledge-ingest, knowledge-publish | Knowledge resolves the project store, executes the requested operation and verifies resulting records. Preserve provenance and manual edits. | Source references, affected records, versions, conflicts and publication status. |

An existing plugin that expects its orchestrator to spawn workers cannot run as a child orchestrator. Reuse its supported individual operations from the main session through the workflow adapter. If it only supports nested delegation, keep that operation outside managed mode and explain the limitation. Do not fork its implementation or schedule a second review.

### Example

For an approved workflow change, the manager asks Discovery to locate the binding and Knowledge to retrieve prior decisions. They can run independently. The manager passes the relevant evidence to one fresh Implementer with the exact contract, exclusions and expected tests. A fresh Reviewer receives the original criteria and resulting diff. The manager consolidates findings, assigns any necessary correction and asks Knowledge to checkpoint the verified result. A simple one-file task can remain inline and skip this sequence.

## First release and acceptance

1. Add the thin management skill, four templates and one policy module. Bind them to existing UPF skill assembly and host adapters. Reuse the installer for UPF-owned resources. Leave other plugins' hooks and settings alone. Add a hook only for a demonstrated need.
2. Exercise one managed implementation from approved plan through verification and continuity. Reuse that path for the workflow handoffs above. Keep inline execution available throughout.
3. Run the same behavioral tests against a fake adapter and each supported real adapter through the UPF interface. Record actual host support and limitations. Verify installation and upgrade in the existing UPF fixture using the project helper. Run the existing architecture and package compliance checks for release.

| Acceptance case | Expected observation |
|---|---|
| Swap model provider or subscription profile | Identical workflow and role policy. Only adapter bindings change. An unavailable tier produces an actionable result. |
| Change host | Equivalent brief and report. Native role format and available controls may differ. No host-specific code in shared logic. |
| Inline vs managed | Inline still runs directly. Managed execution issues one assignment per intended task and no main-session implementation. |
| Exercise all four roles | Check tier limits, reviewer effort floor, trivial discovery exception, Knowledge full tools and absence of delegation in child instructions and supported tool filters. |
| Fresh task and scoped clarification | New context for the next task. A documented clarification can continue unfinished work. |
| Overlap, interruption and retry | Serialize competing writers. Preserve partial work and avoid duplicating successful writes. |
| Review and publication | Independent review stays read-only. No posting before explicit authorization. |
| Install twice and run the six handoffs | No duplicate definitions or hooks. Existing approvals, tracker bindings, knowledge and continuity remain usable. |

**Scope discipline.** Ship the smallest working path through the existing abstractions. Record observed limitations honestly. Introduce additional infrastructure only when a concrete use case demonstrates the need.
