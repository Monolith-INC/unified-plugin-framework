codex-workflows-artifact:v1 {"kind": "implementation_plan", "revision": "1", "title": "Plugin registration implementation plan"}
# BUG-0002 · Plugin registration implementation plan

[Migration plan](migration_plan--Plugin-registration-migration-plan--r1.md) · BUG-0008 recovery plan r1 (local artifact, see [BUG-0008](../BUG-0008.md))

**BUG-0008 is a mandatory prerequisite for T4–T12.** Complete and verify recovery before changing plugin pins in existing installations or migrating their registrations. Check TASK-0017–TASK-0023 for recovery behavior, TASK-0024 for interrupted owner operations and TASK-0025–TASK-0026 for staging and review. TASK-0027 records the breakdown only.

T1–T3 cover inventory, contracts and controlled fresh setup. Use T1–T13 to match the plan to tracker descriptions. Only T13 starts Done. BUG-0002 remains in Backlog. The cases below are planned tests.

## Parent acceptance criteria and responsibilities

- **AC1** — Verify BUG-0008 recovery before upgrading existing installations. Distinguish previous generated content from genuine edits and recover interrupted manifest and receipt writes without repeating completed work. (T4, T12)
- **AC2** — On Codex and Claude Code, delegate setup, upgrade, repair and removal to each owner. UPF retains discovery and orientation. Repeated bootstrap generates no plugin commands, MCP definitions or gateway settings. (T2, T3, T5, T6, T7, T8, T9)
- **AC3** — Back up configurations and receipts before migration. Replace only proven UPF entries and adopt eligible matches through the owner. Preserve existing owner entries, user edits, trust, tracker and SCM bindings, unrelated services and project data. Preserve and report disputed entries or capability gaps. (T1, T4)
- **AC4** — Demonstrate safe rollback and resumption after interruption. Restore known-good state when safe, preserve concurrent edits and provide a recovery path for unresolved conflicts. (T4, T10)
- **AC5** — Verify Knowledge Store orientation, injection, tool checks and Stop reminder each run once per eligible event. (T5)
- **AC6** — Verify Agent Continuity restores the same journal on startup and resume, saves one eligible Stop checkpoint and skips incomplete events. The legacy bridge never runs alongside owner hooks. (T6)
- **AC7** — Verify both Codex Workflows servers initialize without the UPF gateway. Confirm tool discovery, project and tracker identity, item and child reads, SCM bindings and checkpoint save and recovery. (T7)
- **AC8** — Verify Review Toolkit agents, approval guard and knowledge catalog against the selected root. Reconcile existing knowledge registrations through the owner and preserve the held review. (T8)
- **AC9** — Exercise fresh and repeated setup, both installation orders, upgrade from 0.14.10, missing-entry repair, invalid or edited settings and owner uninstall and reinstall on both hosts. Confirm unrelated handlers and data survive. (T10, T11)
- **AC10** — After restart, verify one active hook format per layer, no competing-registry warning and no unintended duplicate execution. Distinguish withheld trust from successful live execution. Retain fixture inventories, owner results, configuration differences, invocation counts, MCP responses and recovery evidence. (T9, T10, T11, T12)

## Delivery sequence

### T1 · Inventory registrations and determine ownership

Dependencies — None

Independent preparation only. Leave existing installations unchanged until BUG-0008 is complete and verified.

BUG-0002 criteria AC3

#### Acceptance criteria

- [ ] Inventory hook and MCP settings for Codex and Claude Code.
- [ ] Record commands, arguments, matchers, handler positions, runtime paths and installation receipts.
- [ ] Distinguish UPF-generated, owner-managed, user-modified, missing and uncertain entries.
- [ ] Detect conflicting hook formats and duplicates.
- [ ] Preserve tracker, SCM, knowledge and trust selections.
- [ ] Produce a read-only preview with a decision for every affected registration.

#### Test coverage

Primary responsibility for O1, O2, O3, O4, O5.

- O1 — Recognize genuine UPF registrations
- O2 — Recognize existing owner registrations
- O3 — Preserve user-modified registrations
- O4 — Detect uncertain ownership
- O5 — Detect competing registries and duplicate entries

Cover Codex and Claude Code where applicable. For recovery cases verify a second restart without further changes.

### T2 · Verify and qualify the four upstream installer contracts

Dependencies — None

Independent preparation only. Leave existing installations unchanged until BUG-0008 is complete and verified.

BUG-0002 criteria AC2

#### Acceptance criteria

- [ ] Verify release artifacts, checksums and installation layouts for Knowledge Store 0.4.2, Agent Continuity 0.15.0, Codex Workflows 0.5.34 and Review Toolkit 0.6.1.
- [ ] Qualify supported installation, inspection, upgrade, repair and removal operations.
- [ ] Identify entries eligible for direct adoption.
- [ ] Document required runtime paths and host restrictions.
- [ ] Verify fresh installation in controlled tests.
- [ ] Report missing owner capabilities without recreating them in UPF.
- [ ] Leave existing installation pins unchanged during qualification.

#### Test coverage

Primary responsibility for C1, C2, C3, C4.

- C1 — Verify Knowledge Store installer contract
- C2 — Verify Agent Continuity installer contract
- C3 — Verify Codex Workflows installer contract
- C4 — Verify Review Toolkit installer contract

Cover Codex and Claude Code where applicable. Owner decision 24 December 2026: T2 qualifies controlled owner operations. Remaining native second-restart checks are transferred to T10/T11 without waiver, avoiding duplicate qualification before and after migration. C2 Codex native restart readback is already observed (untrusted callbacks were not executed).

### T3 · Introduce a shared plugin lifecycle interface

Dependencies — T1, T2

Independent preparation only. Leave existing installations unchanged until BUG-0008 is complete and verified.

BUG-0002 criteria AC2

#### Acceptance criteria

- [ ] Define shared inspection, planning, installation, verification, repair, upgrade and removal operations.
- [ ] Represent differences in owner capabilities explicitly.
- [ ] Separate pure migration decisions from filesystem and process effects.
- [ ] Return typed outcomes for success, conflicts, missing capabilities and recovery requirements.
- [ ] Pass project choices through adapters without duplicating plugin configuration logic.
- [ ] Test decisions independently from installer execution.

#### Test coverage

Primary responsibility for L1, L2, L3.

- C1 — Verify Knowledge Store installer contract
- C2 — Verify Agent Continuity installer contract
- C3 — Verify Codex Workflows installer contract
- C4 — Verify Review Toolkit installer contract
- L1 — Fresh installation
- L2 — Repeated installation converges
- L3 — Owner-first and UPF-first installation

Cover Codex and Claude Code where applicable. For recovery cases verify a second restart without further changes.

### T4 · Integrate BUG-0008 recovery into registration migration

Dependencies — BUG-0008 (complete and verified), T3

**BUG-0008 is a mandatory prerequisite for T4–T12.** Complete and verify recovery before changing plugin pins in existing installations or migrating their registrations. Check TASK-0017–TASK-0023 for recovery behavior, TASK-0024 for interrupted owner operations and TASK-0025–TASK-0026 for staging and review. TASK-0027 records the breakdown only.

BUG-0002 criteria AC1, AC3, AC4

#### Acceptance criteria

- [ ] Require completed and verified BUG-0008 before enabling existing installation migration.
- [ ] Reuse its transaction, backup and recovery mechanisms.
- [ ] Capture registration fingerprints and owner receipts before changes.
- [ ] Record each owner operation and verification outcome.
- [ ] Verify actual owner state before retrying interrupted work.
- [ ] Restore the known-good configuration automatically when safe.
- [ ] Preserve concurrent edits and disputed registrations.
- [ ] Prevent duplicate operations and false readiness.

#### Test coverage

Primary responsibility for R1, R2, R3, R4, R5, R6, R7.

- R1 — Interruption before legacy retirement
- R2 — Interruption after legacy retirement
- R3 — Owner succeeds before UPF records completion
- R4 — Owner fails and previous configuration is restored
- R5 — User edits configuration during recovery
- R6 — Missing or invalid ownership evidence
- R7 — Repeated recovery produces no duplicate effects

Cover Codex and Claude Code where applicable. For recovery cases verify a second restart without further changes.

### T5 · Delegate Knowledge Store hooks to the owner installer

**Release target amendment (2026-12-24):** T5 and T6 use the verified owner patch releases 0.4.3 and 0.15.1, which correct the shared Codex registry-format conflict found during T2. T2 historical evidence remains unchanged. The MAKS maintainer deferred macOS owner CI; Linux and Windows passed. All UPF integration criteria remain required.

Dependencies — BUG-0008 (complete and verified), T4

**BUG-0008 is a mandatory prerequisite for T4–T12.** Complete and verify recovery before changing plugin pins in existing installations or migrating their registrations. Check TASK-0017–TASK-0023 for recovery behavior, TASK-0024 for interrupted owner operations and TASK-0025–TASK-0026 for staging and review. TASK-0027 records the breakdown only.

BUG-0002 criteria AC2, AC5

#### Acceptance criteria

- [ ] Adopt verified Knowledge Store [0.4.3](https://github.com/Monolith-INC/monolithic-agent-knowledge-store/releases/tag/v0.4.3).
- [ ] Invoke the hooks-only installer with the absolute project launcher.
- [ ] Migrate proven registrations without duplicate commands.
- [ ] Preserve unrelated handlers and matcher behavior.
- [ ] Verify SessionStart orientation, UserPromptSubmit injection, PreToolUse gate and Stop curation reminder independently. Each runs once per eligible event.
- [ ] Delegate repair and removal to the owner.
- [ ] Preserve project knowledge through uninstall and reinstall.

#### Test coverage

Primary responsibility for K1, K2, K3, K4, K5.

- L1 — Fresh installation
- L2 — Repeated installation converges
- L3 — Owner-first and UPF-first installation
- L4 — Repair missing owner registration
- L5 — Owner uninstall and reinstall
- R1 — Interruption before legacy retirement
- R2 — Interruption after legacy retirement
- R3 — Owner succeeds before UPF records completion
- R4 — Owner fails and previous configuration is restored
- R5 — User edits configuration during recovery
- R6 — Missing or invalid ownership evidence
- R7 — Repeated recovery produces no duplicate effects
- K1 — Orientation runs once
- K2 — Knowledge injection runs once
- K3 — Tool gate respects its matcher
- K4 — Stop reminder survives migration
- K5 — Knowledge survives removal and reinstall

Cover Codex and Claude Code where applicable. For recovery cases verify a second restart without further changes.

### T6 · Replace the UPF Agent Continuity bridge

Dependencies — BUG-0008 (complete and verified), T5

**BUG-0008 is a mandatory prerequisite for T4–T12.** Complete and verify recovery before changing plugin pins in existing installations or migrating their registrations. Check TASK-0017–TASK-0023 for recovery behavior, TASK-0024 for interrupted owner operations and TASK-0025–TASK-0026 for staging and review. TASK-0027 records the breakdown only.

BUG-0002 criteria AC2, AC6

#### Acceptance criteria

- [ ] Adopt verified Agent Continuity [0.15.1](https://github.com/Monolith-INC/agent-continuity/releases/tag/v0.15.1).
- [ ] Detect existing lifecycle hooks and prove UPF ownership.
- [ ] Back up the legacy registrations and preserve the journal root.
- [ ] Retire the verified bridge before enabling owner hooks.
- [ ] Prevent simultaneous lifecycle implementations.
- [ ] Restore the previous bridge automatically on failure when safe.
- [ ] Verify startup and resume preserve the same journal chain. Verify one eligible Stop checkpoint and safe skips for missing identity or incomplete progress.
- [ ] Preserve UPF orientation hooks and journals through upgrade and removal.

#### Test coverage

Primary responsibility for A1, A2, A3, A4, A5, A6.

- L1 — Fresh installation
- L2 — Repeated installation converges
- L3 — Owner-first and UPF-first installation
- L4 — Repair missing owner registration
- L5 — Owner uninstall and reinstall
- R1 — Interruption before legacy retirement
- R2 — Interruption after legacy retirement
- R3 — Owner succeeds before UPF records completion
- R4 — Owner fails and previous configuration is restored
- R5 — User edits configuration during recovery
- R6 — Missing or invalid ownership evidence
- R7 — Repeated recovery produces no duplicate effects
- A1 — Startup restores the existing journal
- A2 — Resume preserves the session chain
- A3 — Eligible Stop creates one checkpoint
- A4 — Incomplete progress safely skips checkpoint
- A5 — Legacy bridge and owner hooks never overlap
- A6 — Journals survive upgrade and removal

Cover Codex and Claude Code where applicable. For recovery cases verify a second restart without further changes.

### T7 · Delegate MCP registration and gateway management to Codex Workflows

Dependencies — BUG-0008 (complete and verified), T6

**BUG-0008 is a mandatory prerequisite for T4–T12.** Complete and verify recovery before changing plugin pins in existing installations or migrating their registrations. Check TASK-0017–TASK-0023 for recovery behavior, TASK-0024 for interrupted owner operations and TASK-0025–TASK-0026 for staging and review. TASK-0027 records the breakdown only.

BUG-0002 criteria AC2, AC7

#### Acceptance criteria

- [ ] Adopt verified Codex Workflows 0.5.34 and retain its runtime at a stable project path.
- [ ] Inspect agentic-orchestrator and workflow-integrations separately.
- [ ] Adopt eligible exact matches through the owner.
- [ ] Replace incompatible UPF-generated gateway registrations through controlled migration.
- [ ] Preserve tracker, SCM and project bindings.
- [ ] Verify both servers initialize with the selected project, required tools remain available, item and child identities match, repository and provider stay unchanged and checkpoint save and recovery work.
- [ ] Prove functional equivalence before retiring the legacy gateway. Verify independence from upf-gateway.py.
- [ ] Delegate subsequent registration, verification, repair and removal to Codex Workflows.

#### Test coverage

Primary responsibility for W1, W2, W3, W4, W5, W6, W7.

- L1 — Fresh installation
- L2 — Repeated installation converges
- L3 — Owner-first and UPF-first installation
- L4 — Repair missing owner registration
- L5 — Owner uninstall and reinstall
- R1 — Interruption before legacy retirement
- R2 — Interruption after legacy retirement
- R3 — Owner succeeds before UPF records completion
- R4 — Owner fails and previous configuration is restored
- R5 — User edits configuration during recovery
- R6 — Missing or invalid ownership evidence
- R7 — Repeated recovery produces no duplicate effects
- W1 — Both MCP servers initialize
- W2 — Required tools remain discoverable
- W3 — Tracker and project identity remain unchanged
- W4 — Work-item and child queries remain correct
- W5 — SCM bindings remain unchanged
- W6 — Controlled checkpoint save and recovery
- W7 — Legacy UPF gateway no longer required

Cover Codex and Claude Code where applicable. For recovery cases verify a second restart without further changes.

### T8 · Delegate review hooks and knowledge registration to the Review Toolkit

Dependencies — BUG-0008 (complete and verified), T7

**BUG-0008 is a mandatory prerequisite for T4–T12.** Complete and verify recovery before changing plugin pins in existing installations or migrating their registrations. Check TASK-0017–TASK-0023 for recovery behavior, TASK-0024 for interrupted owner operations and TASK-0025–TASK-0026 for staging and review. TASK-0027 records the breakdown only.

BUG-0002 criteria AC2, AC8

#### Acceptance criteria

- [ ] Adopt verified Review Toolkit 0.6.1.
- [ ] Reconcile existing owner installation receipts.
- [ ] Delegate Codex and Claude review adapter setup to the respective owner installers.
- [ ] Reconcile existing knowledge registrations according to the owner's supported configuration. Report uncertain ownership or unsupported coexistence.
- [ ] Preserve the selected knowledge root, review providers and held review.
- [ ] Verify agent loading, knowledge catalog access and approval enforcement in isolation without sending a comment.
- [ ] Preserve host-managed trust decisions.
- [ ] Verify unrelated handlers survive upgrade and removal.

#### Test coverage

Primary responsibility for M1, M2, M3, M4, M5, M6.

- L1 — Fresh installation
- L2 — Repeated installation converges
- L3 — Owner-first and UPF-first installation
- L4 — Repair missing owner registration
- L5 — Owner uninstall and reinstall
- R1 — Interruption before legacy retirement
- R2 — Interruption after legacy retirement
- R3 — Owner succeeds before UPF records completion
- R4 — Owner fails and previous configuration is restored
- R5 — User edits configuration during recovery
- R6 — Missing or invalid ownership evidence
- R7 — Repeated recovery produces no duplicate effects
- M1 — Review agents load correctly
- M2 — Unapproved posting remains blocked
- M3 — Knowledge catalog resolves the selected root
- M4 — Existing knowledge registrations reconcile safely
- M5 — Held review remains resumable
- M6 — Review adapter preserves unrelated handlers

Cover Codex and Claude Code where applicable. For recovery cases verify a second restart without further changes.

### T9 · Retire overlapping UPF registration writers

Dependencies — BUG-0008 (complete and verified), T5, T6, T7, T8

**BUG-0008 is a mandatory prerequisite for T4–T12.** Complete and verify recovery before changing plugin pins in existing installations or migrating their registrations. Check TASK-0017–TASK-0023 for recovery behavior, TASK-0024 for interrupted owner operations and TASK-0025–TASK-0026 for staging and review. TASK-0027 records the breakdown only.

BUG-0002 criteria AC2, AC10

#### Acceptance criteria

- [ ] Retire overlapping writers only after each owner replacement passes verification. Cover knowledge callbacks, journal lifecycle, workflow MCP and gateway configuration, review hooks, agents and knowledge registration.
- [ ] Use the same delegation path for installation, bootstrap, upgrade and repair.
- [ ] Retain legacy recognition for migration of older installations.
- [ ] Preserve UPF discovery and orientation.
- [ ] Give an actionable failure for missing owner capabilities.
- [ ] Verify repeated bootstrap never recreates retired registrations.

#### Test coverage

Primary responsibility for D1, D2, D3, D4, D5.

- L2 — Repeated installation converges
- L3 — Owner-first and UPF-first installation
- D1 — UPF discovery remains operational
- D2 — UPF orientation remains operational
- D3 — Bootstrap does not recreate retired registrations
- D4 — Missing owner capability produces an actionable failure
- D5 — Host restart shows no competing registry warning

Cover Codex and Claude Code where applicable. For recovery cases verify a second restart without further changes.

### T10 · Verify the complete migration lifecycle

Dependencies — BUG-0008 (complete and verified), T9

**BUG-0008 is a mandatory prerequisite for T4–T12.** Complete and verify recovery before changing plugin pins in existing installations or migrating their registrations. Check TASK-0017–TASK-0023 for recovery behavior, TASK-0024 for interrupted owner operations and TASK-0025–TASK-0026 for staging and review. TASK-0027 records the breakdown only.

BUG-0002 criteria AC4, AC9, AC10

#### Acceptance criteria

- [ ] Exercise fresh installation and upgrade from UPF 0.14.10.
- [ ] Verify both installation orders.
- [ ] Verify repeated setup and repair converge.
- [ ] Exercise removal and reinstall for each owner.
- [ ] Interrupt migrations at each relevant publication boundary and verify a second restart produces no duplicate effects.
- [ ] Confirm preservation of user edits, host trust, project data and unrelated services.
- [ ] Measure actual hook invocations.
- [ ] Verify both hosts after restart, including one active hook format per layer and no competing registry warning.
- [ ] For C1–C4 on each applicable Codex/Claude owner/host combination, read back recovered registrations after two independent native host restarts and prove no further changes or duplicate effects. Preserve the C2 Codex readback as historical evidence; qualify the final candidate separately. If trust is withheld or a native readback is unsupported, record the exact limitation and do not claim callback execution.
- [ ] Report installation success separately from trusted execution readiness.

#### Test coverage

Primary responsibility for L4, L5.

Exercise all 50 scenarios in the implementation plan (O1–O5, C1–C4, L1–L5, R1–R7, K1–K5, A1–A6, W1–W7, M1–M6, D1–D5).

Cover Codex and Claude Code where applicable. For recovery cases verify a second restart without further changes.

### T11 · Staging

Dependencies — BUG-0008 (complete and verified), T10

**BUG-0008 is a mandatory prerequisite for T4–T12.** Complete and verify recovery before changing plugin pins in existing installations or migrating their registrations. Check TASK-0017–TASK-0023 for recovery behavior, TASK-0024 for interrupted owner operations and TASK-0025–TASK-0026 for staging and review. TASK-0027 records the breakdown only.

BUG-0002 criteria AC9, AC10

#### Acceptance criteria

- [ ] Qualify the assembled distribution in the designated existing fixture using the repository fixture helper. Start from clean develop and preserve unfinished work and the held review.
- [ ] Capture before-and-after inventories, owner results, configuration differences, invocation counts, MCP responses, warnings and recovery evidence outside the fixture.
- [ ] Record results for all 50 scenarios on applicable hosts and distinguish withheld trust from verified execution.
- [ ] Retain the transferred C1–C4 owner/host second-restart matrix with before/after fingerprints, native result and trust status, including explicitly blocked or unsupported cases; do not close BUG-0002 with unmet acceptance.

#### Test coverage

Stage and collect evidence for all 50 scenarios in the implementation plan (O1–O5, C1–C4, L1–L5, R1–R7, K1–K5, A1–A6, W1–W7, M1–M6, D1–D5).

Cover Codex and Claude Code where applicable. For recovery cases verify a second restart without further changes.

### T12 · Review

Dependencies — BUG-0008 (complete and verified), T11

**BUG-0008 is a mandatory prerequisite for T4–T12.** Complete and verify recovery before changing plugin pins in existing installations or migrating their registrations. Check TASK-0017–TASK-0023 for recovery behavior, TASK-0024 for interrupted owner operations and TASK-0025–TASK-0026 for staging and review. TASK-0027 records the breakdown only.

BUG-0002 criteria AC1, AC10

#### Acceptance criteria

- [ ] Verify all ten parent acceptance criteria and evidence for all 50 scenarios.
- [ ] Confirm functional programming compliance and the completed BUG-0008 prerequisite.
- [ ] Complete the required repository review process and record unresolved findings before declaring readiness.

#### Test coverage

Review the results for all 50 scenarios in the implementation plan (O1–O5, C1–C4, L1–L5, R1–R7, K1–K5, A1–A6, W1–W7, M1–M6, D1–D5).

Cover Codex and Claude Code where applicable. For recovery cases verify a second restart without further changes.

### T13 · Breakdown

Dependencies — Approval of the breakdown (received)

Administrative record of the approved breakdown. No tests executed by this task.

Covers the mapping for AC1–AC10.

#### Acceptance criteria

- [x] Record the approved implementation plan and dependencies, including the BUG-0008 prerequisite.
- [x] Confirm traceability for all ten parent criteria and all 50 scenarios.

#### Test coverage

Verify the mapping of all 50 scenarios in the implementation plan (O1–O5, C1–C4, L1–L5, R1–R7, K1–K5, A1–A6, W1–W7, M1–M6, D1–D5).

## Verification matrix

Apply each scenario on Codex and Claude Code where applicable. For R1–R7 verify a second restart leaves the result unchanged. T10 integrates the results, T11 captures fixture evidence and T12 reviews coverage. These IDs are scoped to BUG-0002.

| Case | Primary task | Scenario |
| --- | --- | --- |
| O1 | T1 | Recognize genuine UPF registrations |
| O2 | T1 | Recognize existing owner registrations |
| O3 | T1 | Preserve user-modified registrations |
| O4 | T1 | Detect uncertain ownership |
| O5 | T1 | Detect competing registries and duplicate entries |
| C1 | T2 | Verify Knowledge Store installer contract |
| C2 | T2 | Verify Agent Continuity installer contract |
| C3 | T2 | Verify Codex Workflows installer contract |
| C4 | T2 | Verify Review Toolkit installer contract |
| L1 | T3 | Fresh installation |
| L2 | T3 | Repeated installation converges |
| L3 | T3 | Owner-first and UPF-first installation |
| L4 | T10 | Repair missing owner registration |
| L5 | T10 | Owner uninstall and reinstall |
| R1 | T4 | Interruption before legacy retirement |
| R2 | T4 | Interruption after legacy retirement |
| R3 | T4 | Owner succeeds before UPF records completion |
| R4 | T4 | Owner fails and previous configuration is restored |
| R5 | T4 | User edits configuration during recovery |
| R6 | T4 | Missing or invalid ownership evidence |
| R7 | T4 | Repeated recovery produces no duplicate effects |
| K1 | T5 | Orientation runs once |
| K2 | T5 | Knowledge injection runs once |
| K3 | T5 | Tool gate respects its matcher |
| K4 | T5 | Stop reminder survives migration |
| K5 | T5 | Knowledge survives removal and reinstall |
| A1 | T6 | Startup restores the existing journal |
| A2 | T6 | Resume preserves the session chain |
| A3 | T6 | Eligible Stop creates one checkpoint |
| A4 | T6 | Incomplete progress safely skips checkpoint |
| A5 | T6 | Legacy bridge and owner hooks never overlap |
| A6 | T6 | Journals survive upgrade and removal |
| W1 | T7 | Both MCP servers initialize |
| W2 | T7 | Required tools remain discoverable |
| W3 | T7 | Tracker and project identity remain unchanged |
| W4 | T7 | Work-item and child queries remain correct |
| W5 | T7 | SCM bindings remain unchanged |
| W6 | T7 | Controlled checkpoint save and recovery |
| W7 | T7 | Legacy UPF gateway no longer required |
| M1 | T8 | Review agents load correctly |
| M2 | T8 | Unapproved posting remains blocked |
| M3 | T8 | Knowledge catalog resolves the selected root |
| M4 | T8 | Existing knowledge registrations reconcile safely |
| M5 | T8 | Held review remains resumable |
| M6 | T8 | Review adapter preserves unrelated handlers |
| D1 | T9 | UPF discovery remains operational |
| D2 | T9 | UPF orientation remains operational |
| D3 | T9 | Bootstrap does not recreate retired registrations |
| D4 | T9 | Missing owner capability produces an actionable failure |
| D5 | T9 | Host restart shows no competing registry warning |