# Installer readiness release requirements

One source branch: `feature/UPF-6-claude-code-parity`. One integrated candidate, PR, and release. UPF-6 through UPF-11 are scope and evidence IDs, not branch boundaries. The version is chosen after the scope and evidence are verified; the earlier local `0.12.1-rc.1` package is not the combined release.

## Architecture and evidence

**Proposed architecture decision: shared setup, adapter-owned wiring.** UPF resolves the accepted project settings, ledger layout, selected tracker and pending handoffs once. The existing host adapters own host-specific paths, registration, hooks, and trust; plugin adapters own the supported native initialization and capability checks. Keep one project tracker and one knowledge store. Pass the accepted settings into native bootstrap when possible; otherwise stage generated settings, reconcile only the fields UPF owns, then activate through the host adapter. No second tracker, blanket native installer, new per-host settings source, symlink workaround, or modification of pinned vendor files. This applies the boundaries in ADR-001, ADR-006 and ADR-009; it doesn’t replace them.

**Order on the same branch: UPF-7 → UPF-9 → UPF-8 → UPF-11 → UPF-10, alongside the existing UPF-6 changes.** Give the first session a working knowledge command, resolve ledger defaults, resume bootstrap, prove each plugin, then add Azure Boards. Use focused commits as checkpoints; qualify the whole batch on one exact release candidate. UPF-6 is not a separate delivery gate before this work.

**Evidence behind the order.** In the original Aplicatudo checkout, the staged `query.py` matched the bundled copy; skill and hook guidance pointed elsewhere. A local launcher symlink restored the query, but is not a product fix. The v0.12.0 Desktop transcript showed accepted Review settings and no pending handoffs despite timed-out live work-item and PR reads. The separate UPF-6 candidate preserved the tracked Claude skills alias and verified the underlying Start path; live Claude model-driven delivery remained unverified. None of these results proves Azure Boards support.

## Story UPF-6 · Claude Code parity

As a Claude Code user, I can install UPF into a project that shares skills with Codex, and use the same approved ticket workflow without changing the project’s existing configuration.

<a id="r6-1"></a>
### R6.1

The installer must support the exact in-project `.claude/skills` → `../.agents/skills` alias without writing through it or accepting an escaping, chained, or otherwise unsupported link.

[Implementation step I6.1](../Implementation_Plans/UPF-installer-readiness-release.md#i6-1) · [Acceptance check V6.1](../Implementation_Plans/UPF-installer-readiness-verification.md#v6-1)

<a id="r6-2"></a>
### R6.2

Claude must discover the packaged skills and named project servers without enabling unrelated servers or bypassing normal host trust.

[Implementation step I6.2](../Implementation_Plans/UPF-installer-readiness-release.md#i6-2) · [Acceptance check V6.2](../Implementation_Plans/UPF-installer-readiness-verification.md#v6-2)

<a id="r6-3"></a>
### R6.3

After explicit approval, Claude’s delivery path must advance the same Ready item and recover without issuing a second transition.

[Implementation step I6.3](../Implementation_Plans/UPF-installer-readiness-release.md#i6-3) · [Acceptance check V6.3](../Implementation_Plans/UPF-installer-readiness-verification.md#v6-3)

## Story UPF-7 · Installed knowledge launcher

As a new UPF user, I can follow the skill or hook’s first-query guidance without knowing where the bundled Python script lives.

<a id="r7-1"></a>
### R7.1

The installed skill and hook must both direct the agent to the same working project launcher, resolved through the host adapter.

[Implementation step I7.1](../Implementation_Plans/UPF-installer-readiness-release.md#i7-1) · [Acceptance check V7.1](../Implementation_Plans/UPF-installer-readiness-verification.md#v7-1)

<a id="r7-2"></a>
### R7.2

The launcher must use the accepted knowledge root with no compatibility symlink, duplicate launcher, or second store.

[Implementation step I7.2](../Implementation_Plans/UPF-installer-readiness-release.md#i7-2) · [Acceptance check V7.2](../Implementation_Plans/UPF-installer-readiness-verification.md#v7-2)

<a id="r7-3"></a>
### R7.3

Missing or conflicting paths must identify the specific recovery and preserve existing working standalone/reinstall setups.

[Implementation step I7.3](../Implementation_Plans/UPF-installer-readiness-release.md#i7-3) · [Acceptance check V7.3](../Implementation_Plans/UPF-installer-readiness-verification.md#v7-3)

## Story UPF-9 · One AI Codex ledger

As a project owner, I can accept one predictable documentation layout during install without re-entering several folder choices.

<a id="r9-1"></a>
### R9.1

Valid saved or explicit paths take precedence; otherwise reuse a compatible `AI_Codex/` or create only missing pieces after the final install approval.

[Implementation step I9.1](../Implementation_Plans/UPF-installer-readiness-release.md#i9-1) · [Acceptance check V9.1](../Implementation_Plans/UPF-installer-readiness-verification.md#v9-1)

<a id="r9-2"></a>
### R9.2

The standard wizard must show the resolved layout in one preview with no per-folder questions. Installer consent and advanced overrides remain available.

[Implementation step I9.2](../Implementation_Plans/UPF-installer-readiness-release.md#i9-2) · [Acceptance check V9.2](../Implementation_Plans/UPF-installer-readiness-verification.md#v9-2)

<a id="r9-3"></a>
### R9.3

One accepted ledger layout must be identical across hosts; it must not relocate source docs, create a second store or tracker, or migrate existing journals.

[Implementation step I9.3](../Implementation_Plans/UPF-installer-readiness-release.md#i9-3) · [Acceptance check V9.3](../Implementation_Plans/UPF-installer-readiness-verification.md#v9-3)

## Story UPF-8 · First-session setup

As a new user, I can make my first normal UPF request and have the session finish already-authorized setup before continuing that same request.

<a id="r8-1"></a>
### R8.1

On the first relevant request, the session must discover verified required setup handoffs, finish previously authorized steps, then resume the same request only when prerequisites verify.

[Implementation step I8.1](../Implementation_Plans/UPF-installer-readiness-release.md#i8-1) · [Acceptance check V8.1](../Implementation_Plans/UPF-installer-readiness-verification.md#v8-1)

<a id="r8-2"></a>
### R8.2

Startup must be read-only: no claim, setup, hook trust change or authorization from an unverified receipt.

[Implementation step I8.2](../Implementation_Plans/UPF-installer-readiness-release.md#i8-2) · [Acceptance check V8.2](../Implementation_Plans/UPF-installer-readiness-verification.md#v8-2)

<a id="r8-3"></a>
### R8.3

Ready projects must stay quiet; restart and concurrent sessions must not repeat verified handoffs. The manual entry must recover if hooks don’t run.

[Implementation step I8.3](../Implementation_Plans/UPF-installer-readiness-release.md#i8-3) · [Acceptance check V8.3](../Implementation_Plans/UPF-installer-readiness-verification.md#v8-3)

## Story UPF-11 · Native plugin setup and evidence

As a project owner, I can see which selected plugins actually work and recover incomplete setup without disturbing the rest.

<a id="r11-1"></a>
### R11.1

All selected dependencies must perform the supported native initialization needed by their selected capabilities. They must reuse UPF’s tracker, locator and accepted paths.

[Implementation step I11.1](../Implementation_Plans/UPF-installer-readiness-release.md#i11-1) · [Acceptance check V11.1](../Implementation_Plans/UPF-installer-readiness-verification.md#v11-1)

<a id="r11-2"></a>
### R11.2

The receipt must distinguish installed, configured and live-verified per plugin, host and capability. Timeout or unavailable credentials must never become a live pass.

[Implementation step I11.2](../Implementation_Plans/UPF-installer-readiness-release.md#i11-2) · [Acceptance check V11.2](../Implementation_Plans/UPF-installer-readiness-verification.md#v11-2)

<a id="r11-3"></a>
### R11.3

Re-entry after a configuration conflict or partial failure must preserve already verified setup, surface the blocker and resume idempotently.

[Implementation step I11.3](../Implementation_Plans/UPF-installer-readiness-release.md#i11-3) · [Acceptance check V11.3](../Implementation_Plans/UPF-installer-readiness-verification.md#v11-3)

## Story UPF-10 · Azure DevOps Boards

As a project owner who uses Azure Boards, I can select that tracker or recognize a justified suggestion, and verify the same real work item without a copy.

<a id="r10-1"></a>
### R10.1

Azure must be selectable alongside Local and Linear. Detection must preserve a valid explicit tracker and explain its evidence without treating an Azure Git remote or CI file as proof.

[Implementation step I10.1](../Implementation_Plans/UPF-installer-readiness-release.md#i10-1) · [Acceptance check V10.1](../Implementation_Plans/UPF-installer-readiness-verification.md#v10-1)

<a id="r10-2"></a>
### R10.2

Azure setup must verify the selected organization/project and read an existing authorized issue without mutating provider state or exposing credentials.

[Implementation step I10.2](../Implementation_Plans/UPF-installer-readiness-release.md#i10-2) · [Acceptance check V10.2](../Implementation_Plans/UPF-installer-readiness-verification.md#v10-2)

<a id="r10-3"></a>
### R10.3

Unsupported provider or operation must be explicit. A separate setup path may be offered, but Local cannot silently replace the selected tracker and Azure PR SCM is not Azure Boards.

[Implementation step I10.3](../Implementation_Plans/UPF-installer-readiness-release.md#i10-3) · [Acceptance check V10.3](../Implementation_Plans/UPF-installer-readiness-verification.md#v10-3)

## Release acceptance

All listed requirements must have evidence for the exact candidate and tested host. Distinguish package/registration verification from actual live host operation. Record blocked capabilities, preserve the one-tracker and approval contracts, and verify published artifacts after release. Do not call the prior v0.12.0 or Claude candidate proof of this branch.
