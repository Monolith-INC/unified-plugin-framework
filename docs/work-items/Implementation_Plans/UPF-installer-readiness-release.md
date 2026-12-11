# Installer readiness release implementation plan

One source branch: `feature/UPF-6-claude-code-parity`. One integrated candidate, PR, and release. UPF-6 through UPF-11 are scope and evidence IDs, not branch boundaries. The version is chosen after the scope and evidence are verified; the earlier local `0.12.1-rc.1` package is not the combined release.

[Release requirements](../Specs/UPF-installer-readiness-release.md) · [UPF-6 candidate evidence](UPF-6-claude-code-parity.md)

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

# Start and release gates

**Before implementing each slice:** verify the existing shared checkout and confirm its requirements, file inventory and tests. The versioned batch requirements and implementation plan live on the existing release branch. Keep ticket IDs for scope and evidence; don’t open a second source branch, PR, or release for a slice.

**Shared verification and release:** Use the one designated fixture checkout, a clean `develop` baseline and an issue-numbered test branch. Preserve evidence; delete test branches only when safe. For each result record build SHA, distribution checksum, host/version, tracker type, fresh/upgrade/reinstall case, actual operation, read-back and what was not verified. Run focused tests during work; before delivery run the repository build, typecheck, full tests, payload verification and architecture checks. Smoke the actual packaged candidate using the user-facing installer; after merge, verify the published artifact separately. Do not call a check live when it ran only through a mock, an SDK client, or a file check.

**First implementation slice: UPF-7.** Verify the launcher from live startup guidance without the workaround. The remaining review decisions are the fresh journal subfolder and the authorized non-production Azure project. Confirm release version and exact candidate only after the whole branch qualifies; no tag has been cut.
