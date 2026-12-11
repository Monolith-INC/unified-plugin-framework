# Installer readiness release requirements

One source branch: `feature/UPF-6-claude-code-parity`. One integrated candidate, PR, and release. UPF-6 through UPF-11 are scope and evidence IDs, not branch boundaries. The version is chosen after the scope and evidence are verified; the earlier local `0.12.1-rc.1` package is not the combined release.

## Architecture and evidence

**Proposed architecture decision: shared setup, adapter-owned wiring.** UPF resolves the accepted project settings, ledger layout, selected tracker and pending handoffs once. The existing host adapters own host-specific paths, registration, hooks, and trust; plugin adapters own the supported native initialization and capability checks. Keep one project tracker and one knowledge store. Pass the accepted settings into native bootstrap when possible; otherwise stage generated settings, reconcile only the fields UPF owns, then activate through the host adapter. No second tracker, blanket native installer, new per-host settings source, symlink workaround, or modification of pinned vendor files. This applies the boundaries in ADR-001, ADR-006 and ADR-009; it doesn’t replace them.

**Order on the same branch: UPF-7 → UPF-9 → UPF-8 → UPF-11 → UPF-10, alongside the existing UPF-6 changes.** Give the first session a working knowledge command, resolve ledger defaults, resume bootstrap, prove each plugin, then add Azure Boards. Use focused commits as checkpoints; qualify the whole batch on one exact release candidate. UPF-6 is not a separate delivery gate before this work.

**Evidence behind the order.** In the original Aplicatudo checkout, the staged `query.py` matched the bundled copy; skill and hook guidance pointed elsewhere. A local launcher symlink restored the query, but is not a product fix. The v0.12.0 Desktop transcript showed accepted Review settings and no pending handoffs despite timed-out live work-item and PR reads. The separate UPF-6 candidate preserved the tracked Claude skills alias and verified the underlying Start path; live Claude model-driven delivery remained unverified. None of these results proves Azure Boards support.

## UPF-6 · Keep the Claude Code parity changes

Preserve the tracked `.claude/skills` alias to the in-project `.agents/skills` directory without following arbitrary links. Retain shared native Start, normal host trust and wiring. Requalify both hosts on the final package; the earlier Claude model session stopped at subscription authentication.

## UPF-7 · Resolve the installed knowledge launcher

**Requirements.** R7.1: A fresh Codex or Claude session gets a working first-query command in the installed skill and hook recovery message. R7.2: The command resolves to the verified project launcher and accepted knowledge root; no guessed path, extra launcher, store, or compatibility symlink. R7.3: Standalone knowledge installs and existing valid project configuration still work. A missing or conflicting runtime yields a specific recovery message and doesn’t weaken the gate.

## UPF-9 · Default documentation to one AI Codex ledger

**Requirements.** R9.1: Preserve valid saved/explicit paths. Otherwise reuse a compatible `AI_Codex/` or create a minimal one after the user accepts the install preview. R9.2: Show one resolved layout for planning and developer documents, `AI_Codex/Project_Knowledge`, and the Continuity journal. No individual folder questions on the ordinary path. R9.3: Never relocate valid existing paths, rename a vault, move app docs, or create a second tracker/store. Tracker records, credentials, caches, and tool settings stay with their existing owners.

## UPF-8 · Resume bootstrap on the first session

**Requirements.** R8.1: Before routing the first relevant request, the session can identify verified required setup handoffs. It completes previously authorized steps and resumes the original request once prerequisites pass. R8.2: Startup is read-only; it neither claims work nor executes setup. It asks only for real missing choices, sign-in, trust or consent. R8.3: Ready sessions stay quiet; completed tasks don’t repeat. An unavailable hook has the same manual recovery: “Bootstrap UPF.”

## UPF-11 · Bootstrap and verify every selected plugin

**Requirements.** R11.1: Every selected workflow’s dependencies complete their supported initialization before their capabilities are offered as ready. R11.2: Report installed, configured and live-verified separately by plugin, host and capability. A timeout, missing sign-in or provider conflict does not pass the live check. R11.3: Retrying a partial setup preserves already-verified work, existing hooks, one tracker, one store, and unchanged approval boundaries.

**Required native checks:** Agile Backlog Toolkit reads the effective planning path and validates an unpublished draft. Knowledge Store verifies locator, lineage, nonempty catalog and one real query. Codex Workflows reads the same ticket ID and named specs without a persistent write grant. Agent Continuity restores and records one real completed checkpoint without duplicating it on resume. Review Toolkit reads actual requirements and, for a remote SCM route, an approved non-production PR; a valid config alone is insufficient. BMad, Superpowers and the review walkthrough companion where selected use their supported setup/activation and a relevant entry-point check. Do not invent extra settings for a dependency that only needs activation.

## UPF-10 · Offer Azure DevOps Boards

**Requirements.** R10.1: Offer Azure explicitly alongside Local and Linear. Reuse valid accepted settings. A read-only inspection of known project integration declarations can suggest Azure with evidence, but neither a Git remote nor a CI file proves the tracker. R10.2: Confirm provider scope and use normal sign-in/credentials without secrets in the plan or chat. Verify one existing authorized item ID without tracker mutation. R10.3: Keep one tracker; an ambiguous or unsupported provider has an honest, separate setup path when supported, never silent fallback to Local. Azure PR review is a separate SCM capability.

## Release acceptance

All listed requirements must have evidence for the exact candidate and tested host. Distinguish package/registration verification from actual live host operation. Record blocked capabilities, preserve the one-tracker and approval contracts, and verify published artifacts after release. Do not call the prior v0.12.0 or Claude candidate proof of this branch.
