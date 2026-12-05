# SPEC-001-Unified Plugin Framework

> Version 1.0 — approved architecture consultation; pending repository review and integration.
> Consultation baseline: `502b4c2d5b58c781f119bcae0cfb678155900c1f` (`upf-source.zip`). Current-state sections checked against `d844975a1c20ff6a6842a0c4159c0d4c84b799d3` (main after AGE-239).
> Audiences: end users, developers and AI agents. Scope: AS-IS and TO-BE.
> All seven consultation stages approved; approval is of the design, not evidence of implementation or release acceptance.

## Background

AI-assisted software development involves multiple hosts, specialized workflow plugins, incomplete session context and inconsistent project operations. UPF was forked from Agent Plugins Toolkit to provide a common, portable workflow contract across these tools. Existing plugins remain independent; project knowledge and session records allow approved decisions to carry forward. The source README and ADR-001 establish this contract-first approach.

**Product vision:** a consistent AI-assisted software development lifecycle orchestration framework for humans and agents, not merely a plugin installer and not a proprietary agent platform.

**Deployment:** local-first, repository-scoped and host-independent, with optional external integrations; no mandatory centralized infrastructure. Existing project settings, source-backed knowledge and tracker adapters remain authoritative.

UPF owns contracts, composition, integration and governance. Host agents execute skills; independent plugins perform specialist work. Humans authorize consequential operations. Workflows can be entered at any appropriate stage.

## Requirements

MoSCoW priorities from the approved consultation. Baseline statuses describe source mechanisms, not freshly executed tests. The approved roadmap gives governance and native interaction P0 priority. The Codex terminal scope of AGE-196 is complete.

### Must have

| ID | Requirement | Baseline status | Evidence / reference |
| --- | --- | --- | --- |
| M01 | Portable, host-independent plugin contracts | Implemented | `packages/core/src/index.ts`, `packages/compiler/src/index.ts` |
| M02 | Versioned, typed workflow adapters | Implemented | `packages/workflows/src/adapter.ts`, ADR-001 |
| M03 | Six software-development workflow domains | Implemented | `packages/workflows/src/index.ts`; 25 operations |
| M04 | Deterministic, verifiable release compilation | Implemented; execution not repeated | `packages/compiler/src/index.ts`, `.github/workflows/release.yml` |
| M05 | Pinned dependencies and compatibility checks | Implemented | `plugin.json`, `io.github.monolith-inc.upf/onboarded.lock.json` |
| M06 | Transactional installation and rollback | Implemented; tests not rerun | `packages/installer/src/index.ts` |
| M07 | Persistent, source-backed project knowledge | Integrated dependency | `packages/workflows/src/knowledge.ts`, `docs/knowledge/README.md` |
| M08 | Repository-scoped project configuration | Implemented | `packages/project/src/settings.ts`, `service.ts` |
| M09 | Explicit failure recovery and continuation | Implemented mechanisms; qualification partial | `packages/workflows/src/question-recovery.ts`, ADR-001 |
| M10 | Host-neutral interactive decision contracts | Partial end-to-end verification | `packages/workflows/src/question-channel.ts`, AGE-196 |
| M11 | Human authorization of protected operations | Partial end-to-end verification | `packages/workflows/src/discovery-next.ts`, AGE-196 |
| M12 | Mandatory functional architecture and isolated effects | Established rule; additional fitness proposed | `AGENTS.md`, ADR-002 |
| M13 | Preserve original upstream plugin source | Established implementation constraint | `AGENTS.md`, ADR-001 |


### Should have

| ID | Requirement | Baseline status | Evidence / reference |
| --- | --- | --- | --- |
| S01 | Native host answer/continuation integration | Verified on the Codex terminal | [AGE-196 evidence](bug-196-connect-codex-native-question-responses-to-workflow-decision/age-202-live-handoff-evidence.md) |
| S02 | End-to-end workflow traceability | Proposed | TO-BE and verification strategy |
| S03 | Standardized plugin onboarding | Partial; existing lock/readiness | ADR-001 |
| S04 | Cross-platform installation qualification | Partial | `docs/workflows/tooling-bootstrap.md` |
| S05 | Machine-readable architecture/capability docs | Proposed continuous generation | ADR-005 |
| S06 | Automated documentation drift detection | Proposed | ADR-005 |
| S07 | Consistent cross-workflow knowledge contracts | Partial/integrated | `docs/knowledge/README.md`, ADR-001 |
| S08 | Live host integration testing | Codex terminal evidence recorded. Other surfaces require qualification | AGE-196 |


### Could have

| ID | Requirement | Baseline status | Evidence / reference |
| --- | --- | --- | --- |
| C01 | Additional host adapters | Optional | Separate future design |
| C02 | Additional project tracker adapters | Optional | Separate future design |
| C03 | Local workflow observability/metrics | Optional | ADR-008 |
| C04 | Visual workflow/dependency exploration | Optional | Separate future design |
| C05 | Optional centralized knowledge synchronization | Optional | ADR-007; separate approval |
| C06 | Plugin compatibility certification | Optional | Separate future design |


### Won't have in this scope

Mandatory cloud infrastructure, proprietary AI model/agent engine, mandatory centralized database or telemetry, tight coupling to a single host/tracker, modification of original upstream plugin source, or replacement of established workflow plugins with duplicate implementations. No general-purpose workflow execution engine.

### Approved cross-cutting constraints

Functional Core, Imperative Shell with hexagonal integration boundaries; immutable typed adapters; explicit results and recovery; acyclic workspace graph; automated architecture fitness as required CI merge protection; Docs-as-Code with generated architecture facts committed (vendor payloads remain uncommitted); repository-local persistence only for workflows that need durable continuation; no mandatory telemetry.

## Method

### AS-IS

The source contains ten TypeScript workspace packages, 25 operations across six version-1 contracts, 29 root skill files and seven declared/locked upstream dependencies. Current vendor adapter packages cover Claude Code, Codex and Cursor; complete setup is documented for Linux Codex and Claude Code, with live host checks separate. The baseline graph is acyclic for production and combined declared dependencies.

`core` owns portable inspection and diagnostics; `compiler` canonicalizes source and verifies bundles; `workflows` defines immutable adapters, readiness and assembly; `project` supplies settings and local/Linear operations; `installer` applies verified plans transactionally; three vendor adapters isolate host differences; `cli` coordinates effects; `testing` provides shared fixtures. Vendor payloads are built from assembled source, verified, distributed and installed; runtime agents interpret installed skills. No resident general workflow engine is necessary.

Persistence uses project-local settings, local tracker records or optional Linear, lock v2 and installer metadata, immutable Discovery records, and the separate project knowledge plugin. See [AS-IS](../architecture/as-is.md) for actual file/schema boundaries, workflow and trust details; [baseline inventory](../architecture/generated/baseline-inventory.md) for exact facts.

```plantuml
@startuml
actor Developer
component "AI coding host" as Host
component "UPF skills and CLI" as UPF
component "Independent plugins" as Plugins
component "Project operations" as Project
database "Repository-local records" as Records
cloud "Optional Linear" as Linear
Developer --> Host : intent / approval
Host --> UPF : invoke skill / command
UPF --> Plugins : mapped guidance
UPF --> Project : typed requests
Project --> Records
Project --> Linear
UPF --> Records : recovery / settings
@enduml
```

The diagram is conceptual, not an import graph. Exact standalone PlantUML sources are provided under `docs/architecture/diagrams/`.

### Architectural gaps

GAP-001 fitness coverage; GAP-002 qualification of additional native host surfaces; GAP-003 mechanical functional rule enforcement; GAP-004 inventory drift after initial reconciliation; GAP-005 fragmented host qualification; GAP-006 possible adapter coupling; GAP-007 live session evidence; GAP-008 machine-readable inventory. See [gap register](../architecture/gap-analysis.md) for evidence, risk and priority.

### TO-BE

Retain the ten package boundaries and existing technology stack. Add a deterministic fitness policy/checker to the current CI. Evolve existing host-neutral question contracts with actual response delivery, identity-preserving normalization, safe consent and explicit recovery. Extend the current immutable Discovery storage with compatible schema versioning and durable effect receipts only where justified. A local claim is not a remote transaction: reconcile ambiguous effects or fail closed. No mandatory database or new production dependency.

Generate factual Markdown/JSON/PlantUML inventories from authoritative source, commit them and reject stale bytes in CI. Human-maintain ADRs and design rationale. Qualify host capabilities individually by actual version, platform and evidence; never infer end-to-end native support from payload compilation. Keep local diagnostics and explicit feedback instead of mandatory telemetry.

See [TO-BE](../architecture/to-be.md) for data contracts, transition algorithms and persistence design; [invariants](../architecture/invariants.md) for policy and enforcement; [verification strategy](../architecture/verification-strategy.md) for test scenarios.

### Existing approaches and rationale

The inherited Agent Plugins Toolkit already supplies the portable `VendorAdapter` and canonical compilation pattern; UPF extends that same typed, frozen contract pattern to workflow adapters (ADR-001). The onboarded specialist plugins supply reusable brainstorming/design, tracking, verification, code review, continuity and knowledge capabilities rather than requiring UPF to duplicate them. This comparison is based on UPF's own integration evidence, not an independent audit of external repositories or a market survey. A generic engine would add competing orchestration semantics and is not the chosen direction.

### Decisions

Existing [ADR-001](../adr/ADR-001-workflow-adapter-interface.md) remains authoritative. New accepted design decisions (pending repository review):
- [ADR-002 — Functional Core, Imperative Shell and hexagonal boundaries](../adr/ADR-002-functional-core-imperative-shell.md)
- [ADR-003 — Contract-based orchestration rather than a workflow engine](../adr/ADR-003-contract-based-orchestration.md)
- [ADR-004 — Required architectural fitness checks](../adr/ADR-004-architecture-fitness.md)
- [ADR-005 — Docs-as-Code and committed generated architecture facts](../adr/ADR-005-docs-as-code.md)
- [ADR-006 — Repository-local durable workflow continuation](../adr/ADR-006-durable-workflow-continuation.md)
- [ADR-007 — Local-first and repository-scoped deployment](../adr/ADR-007-local-first-deployment.md)
- [ADR-008 — No mandatory centralized telemetry](../adr/ADR-008-no-mandatory-telemetry.md)

## Implementation

Follow existing ticket-first, one-ticket-at-a-time delivery in the UPF Linear project. Reuse AGE-196 instead of duplicating it. All new IMP identifiers are proposed, not remotely created tickets. Implement within existing packages, preserving functional constraints and current quality gates.

1. M1: IMP-001–006, architecture policy, dependency/import checks, functional rules and required CI.
2. M2: AGE-196 delivered Codex terminal continuation. Use the existing response seam and qualify additional advertised surfaces with live evidence.
3. M3: IMP-007–012, extend existing immutable records, schema compatibility, race/crash tests and recovery.
4. M4: IMP-013–019, deterministic generated facts, diagrams and drift gate; reconcile existing docs and release packaging.
5. M5: IMP-020–024, versioned capability evidence and release qualification.
6. M6: integrate, run applicable full checks and publish evidence; release only qualified claims.

[Implementation roadmap](../architecture/implementation-roadmap.md) specifies work items, paths, dependencies and per-task acceptance.

## Milestones

| Milestone | Completion criterion | Estimated engineer-days |
| --- | --- | ---: |
| M1 | Negative architecture fixture blocks required CI | 3–5 |
| M2 | Applicable native host round trip proved; unsafe responses blocked | 5–10 |
| M3 | Durable state recovery, race and uncertain effect handling tested | 3–5 |
| M4 | Committed factual output and CI drift validation | 4–6 |
| M5 | Advertised capabilities backed by host/platform evidence | 3–5 |
| M6 | Current quality gates pass; release report qualified | 2–3 |
| Total | Preliminary engineering effort | 20–34 |

Host integration feasibility is uncertain. The dependency order permits independent technical streams, but actual delivery follows repository work discipline.

## Gathering Results

Evaluate with current CI plus the proposed fitness, documentation and host qualification gates. Require zero new dependency/policy violations, zero unmapped operations, zero generated drift, full coverage of approved mechanical invariants, and evidence for every advertised capability. Require all defined native handoff, safe consent, durable recovery, rollback and reproducibility scenarios to pass; zero duplicate or unauthorized protected effects in those scenarios. These are measurable qualification targets, not universal guarantees.

Produce a versioned release report tied to actual source commit, check results and evidence references. Use local diagnostics, explicit user/developer feedback and reproducible reports for post-release evaluation; no mandatory telemetry. Review architectural changes before significant releases. See [verification strategy](../architecture/verification-strategy.md) for concrete scenario IDs and report shape.

### Evidence and limitations

The consultation used static source inspection. The [integration checks](../architecture/integration.md) cover the refresh after AGE-239. The new fitness policy, generalized effect receipts, verification scripts and metrics are proposed.

### Deliverables and integration

[Architecture index](../architecture/README.md) links the supporting docs, ADRs, and user/developer/agent references. [Integration notes](../architecture/integration.md) explain the additive package and existing release documentation constraints.

## Need Professional Help in Developing Your Architecture?

Please contact me at [sammuti.com](https://sammuti.com) :)
