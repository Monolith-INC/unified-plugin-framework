# Installer readiness release implementation plan

One source branch: `feature/UPF-6-claude-code-parity`. One integrated candidate, PR, and release. UPF-6 through UPF-11 are scope and evidence IDs, not branch boundaries. The version is chosen after the scope and evidence are verified; the earlier local `0.12.1-rc.1` package is not the combined release.

[Release requirements](../Specs/UPF-installer-readiness-release.md) · [UPF-6 candidate evidence](UPF-6-claude-code-parity.md) · [Proposed ADR](../../adr/ADR-010-adapter-owned-bootstrap-and-readiness.md) · [Acceptance cases](UPF-installer-readiness-verification.md)

# Decision and delivery order

**Proposed architecture decision: shared setup, adapter-owned wiring.** UPF resolves the accepted project settings, ledger layout, selected tracker and pending handoffs once. The existing host adapters own host-specific paths, registration, hooks, and trust; plugin adapters own the supported native initialization and capability checks. Keep one project tracker and one knowledge store. Pass the accepted settings into native bootstrap when possible; otherwise stage generated settings, reconcile only the fields UPF owns, then activate through the host adapter. No second tracker, blanket native installer, new per-host settings source, symlink workaround, or modification of pinned vendor files. This applies the boundaries in ADR-001, ADR-006 and ADR-009; it doesn’t replace them.

**Order on the same branch: UPF-7 → UPF-9 → UPF-8 → UPF-11 → UPF-10, alongside the existing UPF-6 changes.** Give the first session a working knowledge command, resolve ledger defaults, resume bootstrap, prove each plugin, then add Azure Boards. Use focused commits as checkpoints; qualify the whole batch on one exact release candidate. UPF-6 is not a separate delivery gate before this work.

**Evidence behind the order.** In the original Aplicatudo checkout, the staged `query.py` matched the bundled copy; skill and hook guidance pointed elsewhere. A local launcher symlink restored the query, but is not a product fix. The v0.12.0 Desktop transcript showed accepted Review settings and no pending handoffs despite timed-out live work-item and PR reads. The separate UPF-6 candidate preserved the tracked Claude skills alias and verified the underlying Start path; live Claude model-driven delivery remained unverified. None of these results proves Azure Boards support.

# UPF-6 · Preserve and requalify Claude parity

Keep the current commits on this branch. Recheck the exact candidate with Claude-only, Codex-only, and both selected; preserve the tracked skills alias, existing hooks, scoped read-only tracker and real approved Start boundaries. A working Claude session is needed for live model-driven Startup/Stop and delivery evidence. Do not infer a live pass from the packaged runtime.

# UPF-7 · Resolve the installed knowledge launcher

**Implementation plan.** Start at `tooling-maks.ts`, `tooling-runtime.ts`, and the host adapter registry (`host-table.ts`). Trace the path from the accepted project plan to the launcher, then from the plugin's native skill binding and hook output to the command shown to the agent. Reuse one resolved launch contract at both boundaries. Prefer a supported parameter or renderer; if the pinned plugin cannot supply the same command, require a verified upstream change and pin rather than customizing its installed source. Keep host-specific resolution out of the shared workflow.

**Verification.** In the clean fixture with no legacy alias, open fresh Codex-only and Claude-only sessions, follow the command actually emitted and make a read-only source-backed query. Verify the ordinary next action succeeds under the normal gate. Exercise a missing launcher, an existing standalone configuration, and reinstall with unchanged unrelated hooks/settings. Record the emitted command and observed result, not just matching files on disk.

# UPF-9 · Default documentation to one AI Codex ledger

**Implementation plan.** Start with `installer-wizard.mjs`, `tooling-input.ts`, the project settings model and `tooling-backlog.ts`. Resolve the layout once, then project it into existing consumers through their adapters; do not introduce another saved locator. Evaluate Agent Continuity’s `init-vault` software-project scaffold for an approved, create-missing-only subset. It must not replace author-owned notes, instructions, or existing native journal formats. Keep advanced and `--input` overrides. In the preview, keep target, hosts/workflows and tracker visible; reuse language and Python defaults where valid. Keep explicit decisions for private downloads and host changes, and final Install/Cancel. Make headless discovery consent distinct from accepting defaults.

**Verification.** Add wizard tests for fresh, existing ledger, legacy overrides, conflicting locators, custom inputs, missing Python, Linear scope and cancel. In fixture installs, verify Codex-only, Claude-only and both resolve identical project paths; existing files and settings survive a rerun. Optional migration is out of scope. **Decision before promotion:** propose `AI_Codex/Agent_Sessions` for a brand-new compatible Continuity ledger based on the native scaffold; confirm it against the currently installed journal format before adopting it. Preserve an already accepted location such as `AI_Codex/sessions`.

# UPF-8 · Resume bootstrap on the first session

**Implementation plan.** Start with `tooling-handoffs.ts`, `tooling-command.ts`, `tooling-orientation.ts`, the existing orientation renderer, and `skills/project-bootstrap/SKILL.md`. Feed the host adapter’s startup guidance from the existing verified handoff listing, not raw manifest text, a new first-run flag, or installer-log inference. Keep list read-only. The first-session workflow uses existing claim/finish semantics, including busy/expiry, and confirms capabilities before resuming the same request. Keep optional reconciliation outside the required path. Preserve the manual entry point and normal host trust.

**Verification.** Prove a first ordinary request in a fresh Codex session and a fresh Claude session works without a manual bootstrap prompt when completion is authorized. Test ready, blocked, tampered/foreign receipt, interrupted claim, concurrent sessions, restart, and unavailable hook. Check zero hook writes/effects, no duplicated completion, and that a blocker doesn’t discard or execute the original request prematurely.

# UPF-11 · Bootstrap and verify every selected plugin

**Implementation plan.** Start with `tooling-bootstrap.ts`, `tooling-node.ts`, `tooling-acquisition.ts`, the host adapter registry and existing native adapters. Map each selected pin to the setup it actually needs and the read-only proof it can supply; reuse existing stages and handoff storage rather than adding a second pipeline. Preview configuration conflicts, bind native plugins to UPF’s accepted settings before activation, and distinguish a help/inventory check from a real capability probe. Update the install receipt and the setup guide to use the same status terms.

**Required native checks:** Agile Backlog Toolkit reads the effective planning path and validates an unpublished draft. Knowledge Store verifies locator, lineage, nonempty catalog and one real query. Codex Workflows reads the same ticket ID and named specs without a persistent write grant. Agent Continuity restores and records one real completed checkpoint without duplicating it on resume. Review Toolkit reads actual requirements and, for a remote SCM route, an approved non-production PR; a valid config alone is insufficient. BMad, Superpowers and the review walkthrough companion where selected use their supported setup/activation and a relevant entry-point check. Do not invent extra settings for a dependency that only needs activation.

**Verification.** Package exact candidate; compare fresh, upgrade, reinstall, already-configured and partial-failure retry. Run actual startup on both hosts. Include a Review connector timeout and a conflicting native config to verify visible, recoverable failures; compare all preserved files. Use Local for the baseline and report real remote provider verification separately. A failed host or capability stays visible even when the rest passes.

# UPF-10 · Offer Azure DevOps Boards

**Implementation plan.** Start with `packages/project/src/settings.ts`, `model.ts`, `service.ts`, `node.ts`, the installer wizard and existing tracker/host adapter contracts. Evaluate the pinned Azure adapter and discovery hooks before deciding whether to reuse or extend them. Introduce Azure's supported operations through the tracker boundary; reuse host adapters for registration and authentication prompts. First qualify scoped read/identity with the existing item. Unsupported write/Ready/closeout operations remain explicitly unverified or unavailable; do not make remote checkpoint parity a side effect of adding a picker row.

**Verification.** Test explicit Azure selection, saved Local/Linear re-entry, credible detection, remote-only and CI-only hints, ambiguity, absent credentials, wrong scope, unsupported providers, and verified item read. Use synthetic connector fixtures first; require an authorized read-only non-production Azure probe before claiming live support. Capture the exact returned scope and ID, and prove no provider writes or duplicate tickets.

## Requirement-to-work trace

### Story UPF-6 · Claude Code parity

<a id="i6-1"></a>
- **I6.1** ([R6.1](../Specs/UPF-installer-readiness-release.md#r6-1) → [V6.1](UPF-installer-readiness-verification.md#v6-1)): Preserve the accepted alias in `host-table.ts` and the skill-origin checks; do not change the repository’s link.
<a id="i6-2"></a>
- **I6.2** ([R6.2](../Specs/UPF-installer-readiness-release.md#r6-2) → [V6.2](UPF-installer-readiness-verification.md#v6-2)): Requalify the existing Claude MCP, orientation and Continuity registrations through the host adapter, keeping user approval intact.
<a id="i6-3"></a>
- **I6.3** ([R6.3](../Specs/UPF-installer-readiness-release.md#r6-3) → [V6.3](UPF-installer-readiness-verification.md#v6-3)): Reuse the shared native Start and receipt flow; no Claude-specific ticket writer.

### Story UPF-7 · Installed knowledge launcher

<a id="i7-1"></a>
- **I7.1** ([R7.1](../Specs/UPF-installer-readiness-release.md#r7-1) → [V7.1](UPF-installer-readiness-verification.md#v7-1)): Trace `tooling-maks.ts`, `tooling-runtime.ts`, and host registration. Feed the same launch contract to the emitted skill and hook guidance. Use a supported upstream change and verified pin if required; do not edit staged vendor code.
<a id="i7-2"></a>
- **I7.2** ([R7.2](../Specs/UPF-installer-readiness-release.md#r7-2) → [V7.2](UPF-installer-readiness-verification.md#v7-2)): Reuse the installed launcher and existing locator. Preserve the normal knowledge gate and the standalone contract.
<a id="i7-3"></a>
- **I7.3** ([R7.3](../Specs/UPF-installer-readiness-release.md#r7-3) → [V7.3](UPF-installer-readiness-verification.md#v7-3)): Make missing capability and conflicting layout explicit in the existing verification and recovery flow.

### Story UPF-9 · One AI Codex ledger

<a id="i9-1"></a>
- **I9.1** ([R9.1](../Specs/UPF-installer-readiness-release.md#r9-1) → [V9.1](UPF-installer-readiness-verification.md#v9-1)): Resolve the layout once in the wizard/project settings and pass it to existing consumers. Consider the supported Continuity scaffold only if it can create missing files without overwriting anything.
<a id="i9-2"></a>
- **I9.2** ([R9.2](../Specs/UPF-installer-readiness-release.md#r9-2) → [V9.2](UPF-installer-readiness-verification.md#v9-2)): Simplify `installer-wizard.mjs` and `tooling-input.ts`; retain shown tracker/host choices, explicit private-runtime permission, final consent and `--input` compatibility.
<a id="i9-3"></a>
- **I9.3** ([R9.3](../Specs/UPF-installer-readiness-release.md#r9-3) → [V9.3](UPF-installer-readiness-verification.md#v9-3)): Project the shared values into current adapters; no second locator. Keep `AI_Codex/Project_Knowledge`; confirm the proposed `AI_Codex/Agent_Sessions` default against the installed native journal format before coding and preserve any existing valid location.

### Story UPF-8 · First-session setup

<a id="i8-1"></a>
- **I8.1** ([R8.1](../Specs/UPF-installer-readiness-release.md#r8-1) → [V8.1](UPF-installer-readiness-verification.md#v8-1)): Use existing handoff listing and claim/finish logic with project bootstrap and adapter startup context. Preserve the original request through intentional blockers.
<a id="i8-2"></a>
- **I8.2** ([R8.2](../Specs/UPF-installer-readiness-release.md#r8-2) → [V8.2](UPF-installer-readiness-verification.md#v8-2)): Feed a read-only verified listing into the orientation renderer. Fail safely for tampered, foreign, absent, or stale records; honor existing consent and scope.
<a id="i8-3"></a>
- **I8.3** ([R8.3](../Specs/UPF-installer-readiness-release.md#r8-3) → [V8.3](UPF-installer-readiness-verification.md#v8-3)): Reuse existing claim expiry and completed receipts; manual “Bootstrap UPF” invokes the same listing and workflow. Optional reconciliation does not block normal work.

### Story UPF-11 · Native plugin setup and evidence

<a id="i11-1"></a>
- **I11.1** ([R11.1](../Specs/UPF-installer-readiness-release.md#r11-1) → [V11.1](UPF-installer-readiness-verification.md#v11-1)): Use the existing bootstrap pipeline and plugin contracts. Pass accepted config into native setup or stage and reconcile owned fields before activation. Register host settings only through the host adapter.
<a id="i11-2"></a>
- **I11.2** ([R11.2](../Specs/UPF-installer-readiness-release.md#r11-2) → [V11.2](UPF-installer-readiness-verification.md#v11-2)): Extend the existing reporting/verification result, preserving partial host results and naming the exact missing capability.
<a id="i11-3"></a>
- **I11.3** ([R11.3](../Specs/UPF-installer-readiness-release.md#r11-3) → [V11.3](UPF-installer-readiness-verification.md#v11-3)): Reuse ownership checks, host hook merge, existing handoffs and guarded writes; never overwrite user-owned config to make verification green.

### Story UPF-10 · Azure DevOps Boards

<a id="i10-1"></a>
- **I10.1** ([R10.1](../Specs/UPF-installer-readiness-release.md#r10-1) → [V10.1](UPF-installer-readiness-verification.md#v10-1)): Extend the existing tracker/installer contracts; inspect supported declarations read-only and reuse provider discovery where it fits. Do not use SCM detection as a tracker mapping.
<a id="i10-2"></a>
- **I10.2** ([R10.2](../Specs/UPF-installer-readiness-release.md#r10-2) → [V10.2](UPF-installer-readiness-verification.md#v10-2)): Use the existing provider and host adapter boundaries for auth and scope. Evaluate the pinned Azure adapter first. Verify identity using a synthetic connector test and then an approved non-production read.
<a id="i10-3"></a>
- **I10.3** ([R10.3](../Specs/UPF-installer-readiness-release.md#r10-3) → [V10.3](UPF-installer-readiness-verification.md#v10-3)): Keep unsupported actions and configuration needs in the existing typed recovery/reporting path. Leave native Azure Ready, Start writes and closeout unclaimed until separately verified.

# Start and release gates

**Before implementing each slice:** verify the existing shared checkout and confirm its requirements, file inventory and tests. The versioned batch requirements and implementation plan live on the existing release branch. Keep ticket IDs for scope and evidence; don’t open a second source branch, PR, or release for a slice.

**Shared verification and release:** Use the one designated fixture checkout, a clean `develop` baseline and an issue-numbered test branch. Preserve evidence; delete test branches only when safe. For each result record build SHA, distribution checksum, host/version, tracker type, fresh/upgrade/reinstall case, actual operation, read-back and what was not verified. Run focused tests during work; before delivery run the repository build, typecheck, full tests, payload verification and architecture checks. Smoke the actual packaged candidate using the user-facing installer; after merge, verify the published artifact separately. Do not call a check live when it ran only through a mock, an SDK client, or a file check.

**First implementation slice: UPF-7.** Verify the launcher from live startup guidance without the workaround. The remaining review decisions are the fresh journal subfolder and the authorized non-production Azure project. Confirm release version and exact candidate only after the whole branch qualifies; no tag has been cut.

## UPF-7 selected implementation inventory

Work inside the existing release branch. Use the existing deterministic materialized skill projection to adapt pinned MAKS command examples, not a modified upstream copy. Upgrade only a known byte-equivalent preceding projection. The inventory for this slice is `tooling-knowledge-command.ts`, `tooling-maks.ts`, `host-table.ts`, `tooling-host.ts`, `tooling-runtime.ts`, and `tooling-node.ts` under `packages/cli/src/`, with focused regression tests in `packages/cli/test/tooling-knowledge-command.test.mjs`. Acceptance evidence remains in the release verification document.


## Workflow corrections from the Aplicatudo replay

Keep these fixes on the same branch and qualification package. On the installed
candidate, the recorded design was approved at occurrence 24, plain `next`
returned the Agile handoff, and explicit `resume` returned `invalid-event`. The
existing journal recorded the chat but did not have the Discovery stage. An
unmodified generator then asked for a parent and the session left the UPF path.

| Requirement | Change | Release check |
| --- | --- | --- |
| Resume the approved design and keep the next action explicit | Treat unpaused resume as a read; use the same recorded stage to surface the native handoff. Call Continuity at verified step changes. | Stop after hardening and design approval. Recover each in a new chat with the same revision and allowed next action, without repeating work. |
| Draft with the same tracker and intended hierarchy | Send the same design to native Agile drafting, enrichment and verification. Only Tasks require parents. | Draft standalone Feature and Story, reject orphan Task and wrong parent types, and show exact publication preview without writes. |
| Continue the same Story | Read back published IDs, Ready evidence, then implementation/review/delivery evidence through existing operations. | Start only once with its approval; resume the same item without duplicate publication or Start. Missing evidence blocks at the current stage. |
| Keep Discovery readable | Attach a card only for the pending interactive decision, without placeholder or saved-summary cards. | Run a read, an actual choice and a stale/replayed reply; only the actual pending choice opens a card. |
| Use project context for layout | Read the theme and reusable components before rendering a mockup. | Use the project's tokens and breakpoints or clearly mark the result as a sketch. Richer visual tools are a future release. |
