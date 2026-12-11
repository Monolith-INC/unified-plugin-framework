# Installer readiness release verification

**Status:** Draft test plan. No checks have been executed against the combined release. UPF-6’s earlier candidate remains separate evidence.

[Requirements](../Specs/UPF-installer-readiness-release.md) · [Implementation plan](UPF-installer-readiness-release.md) · [Proposed ADR](../../adr/ADR-010-adapter-owned-bootstrap-and-readiness.md)

## How to record proof

For each row record candidate commit, archive SHA-256 and install entry point, host/version, tracker and scope (use safe identifiers), starting setup state, observed results, evidence location and verdict. Use **Pass**, **Fail**, **Blocked**, or **Not run**. A mock, package check, or static config validation does not qualify live host/provider behavior. Where the check says both hosts, record separate results; do not aggregate a Claude failure into a Codex pass.

Run only in the designated fixture checkout on an issue-numbered test branch from clean `develop`. Separate fresh, existing and upgrade cases. Capture state and file fingerprints before and after recovery. Preserve evidence outside the fixture before returning to `develop`; delete a test branch only when safe. Never run the synthetic scenarios against the active Aplicatudo checkout.

## Story UPF-6 · Claude Code parity

<a id="v6-1"></a>
### V6.1 · [R6.1](../Specs/UPF-installer-readiness-release.md#r6-1)

Install with both hosts against the direct alias; confirm its target and unrelated settings are unchanged. Repeat with an escaping target; installation refuses it and target bytes remain unchanged.

**Combined candidate:** Not run.

<a id="v6-2"></a>
### V6.2 · [R6.2](../Specs/UPF-installer-readiness-release.md#r6-2)

From a fresh signed-in Claude session, observe installed skill provenance, host-approved UPF server connectivity, and Startup/Stop. In denied/untrusted mode no approval is fabricated.

**Combined candidate:** Not run.

<a id="v6-3"></a>
### V6.3 · [R6.3](../Specs/UPF-installer-readiness-release.md#r6-3)

With the exact candidate, read the same item and specs in Claude, compare tracker before preview/invalid approval, start once after valid approval, and recover/read back the same ID with no duplicate transition.

**Combined candidate:** Not run.

## Story UPF-7 · Installed knowledge launcher

<a id="v7-1"></a>
### V7.1 · [R7.1](../Specs/UPF-installer-readiness-release.md#r7-1)

In a fresh Codex-only and Claude-only fixture, follow the actual guidance from each surface. Both reach the same executable and return one sourced knowledge result.

**Combined candidate:** Not run.

<a id="v7-2"></a>
### V7.2 · [R7.2](../Specs/UPF-installer-readiness-release.md#r7-2)

Run the next ordinary gated action after a genuine query with no workaround present. Check precisely one active store and that a stray read before the query still follows normal gate behavior.

**Combined candidate:** Not run.

<a id="v7-3"></a>
### V7.3 · [R7.3](../Specs/UPF-installer-readiness-release.md#r7-3)

Test missing runtime, conflicting locator, and a valid standalone configuration. No fallback points to a nonexistent script; accepted settings and unrelated hooks remain unchanged on reinstall.

**Combined candidate:** Not run.

## Story UPF-9 · One AI Codex ledger

<a id="v9-1"></a>
### V9.1 · [R9.1](../Specs/UPF-installer-readiness-release.md#r9-1)

Fresh/no ledger, existing compatible ledger and valid custom paths produce the expected layouts. On cancel no folders are created. Hash authored files before and after upgrade to prove preservation.

**Combined candidate:** Not run.

<a id="v9-2"></a>
### V9.2 · [R9.2](../Specs/UPF-installer-readiness-release.md#r9-2)

Assert complete prompt sequences: fresh, saved defaults, custom advanced input, missing Python, Linear scope, cancel and non-interactive. No normal-path planning/docs/vault/knowledge or defaulted journal-location prompt.

**Combined candidate:** Not run.

<a id="v9-3"></a>
### V9.3 · [R9.3](../Specs/UPF-installer-readiness-release.md#r9-3)

Compare Codex-only, Claude-only and dual setups. Conflicting locators stop without creating another root. The accepted journal and tracker identity survive rerun with no unrelated writes.

**Combined candidate:** Not run.

## Story UPF-8 · First-session setup

<a id="v8-1"></a>
### V8.1 · [R8.1](../Specs/UPF-installer-readiness-release.md#r8-1)

In fresh real Codex and Claude sessions with pending setup, issue an ordinary request without saying Bootstrap. Verify required handoffs are completed before the same request proceeds. If sign-in is missing it remains pending and does not run early.

**Combined candidate:** Not run.

<a id="v8-2"></a>
### V8.2 · [R8.2](../Specs/UPF-installer-readiness-release.md#r8-2)

Compare project and handoff state before/after hook execution, including negative receipt cases. The hook emits only guidance; explicitly denied permissions remain denied.

**Combined candidate:** Not run.

<a id="v8-3"></a>
### V8.3 · [R8.3](../Specs/UPF-installer-readiness-release.md#r8-3)

Test ready, two concurrent sessions, interrupted lease, resume and hook unavailable. Exactly one completion per handoff, with the manual path reporting the same pending work.

**Combined candidate:** Not run.

## Story UPF-11 · Native plugin setup and evidence

<a id="v11-1"></a>
### V11.1 · [R11.1](../Specs/UPF-installer-readiness-release.md#r11-1)

For selected plugins, run the per-plugin checks below on the packaged fixture. Inspect before/after tracked and tool-managed paths: no shadow tracker, duplicate store, unrequested hook permission or vendor edit.

**Combined candidate:** Not run.

<a id="v11-2"></a>
### V11.2 · [R11.2](../Specs/UPF-installer-readiness-release.md#r11-2)

Force a Review connector timeout and a host sign-in failure; validate that configuration can still pass but the live capability remains not verified. A real authorized PR read promotes only that SCM capability.

**Combined candidate:** Not run.

<a id="v11-3"></a>
### V11.3 · [R11.3](../Specs/UPF-installer-readiness-release.md#r11-3)

Run fresh, upgrade, rerun and injected conflict/timeout cases. The conflicting settings remain unchanged, and recovery resolves only the affected capability without a duplicate write.

**Combined candidate:** Not run.

## Story UPF-10 · Azure DevOps Boards

<a id="v10-1"></a>
### V10.1 · [R10.1](../Specs/UPF-installer-readiness-release.md#r10-1)

Exercise explicit Azure, valid Local/Linear, credible Azure config, remote-only, CI-only and ambiguous evidence. Verify the displayed recommendation and that no default is silently switched.

**Combined candidate:** Not run.

<a id="v10-2"></a>
### V10.2 · [R10.2](../Specs/UPF-installer-readiness-release.md#r10-2)

Test bad scope, missing auth and successful read; record the exact project and same item ID with a read-only operation trace. No issue created, updated or transitioned.

**Combined candidate:** Not run.

<a id="v10-3"></a>
### V10.3 · [R10.3](../Specs/UPF-installer-readiness-release.md#r10-3)

Select an unsupported provider or call an unsupported operation; verify specific recovery, no Local store initialization, and no false success from a working Azure PR read.

**Combined candidate:** Not run.

## Integration and release sign-off

| Gate | Evidence required | Status |
| --- | --- | --- |
| Source checks | Exact head passes build, typecheck, tests, payload and architecture checks, plus applicable hook and delivery checks | Not run |
| Packaged candidate | Same archive qualifies fresh Codex-only, fresh Claude-only, dual-host, upgrade, reinstall and partial retry; no hand-edited fixture config counted as a pass | Not run |
| Live provider | Real authorized non-production Azure Boards scoped read, distinct from Azure PR review; negative paths show no provider writes | Not run |
| Delivery | Record reviewed head and required CI/test-merge evidence; release from verified merged SHA; verify immutable tag, signed artifacts, checksums and public installer separately | Not run |

If a live environment is unavailable, record the exact blocker and affected requirements. Do not mark that slice, host or provider verified. Select a new release version only when the scope and release decision are clear; the earlier local candidate is not a published release.

## UPF-7 slice evidence

Source `9ad8684`; local fixture package `0.12.1-upf7.local`, archive SHA-256 `26c49ae3e9f2ecc55332e0f7f78ebfd87b018c21621ef421b171b2609fa18de7`. This is not combined release evidence.

- **V7.1 partial:** A fresh dual-host installer verified both hosts after the normal source-backed knowledge handoff. Both installed skill copies point to the same UPF launcher and the pinned source was not changed. Real Codex CLI 0.175.0 opened the installed skill and ran `find`, returning the sourced `identity/purpose` result. The packaged native hook emitted the same command; live hook display was not established. Claude Code 2.1.332 rejected the signed-in subscription before a model turn, so a live Claude query could not be verified.
- **V7.2 packaged pass:** There was no legacy launcher alias. The installed gate blocked before the real query, suggested the same project command, then allowed the next read with `observed_query`. No extra store was created.
- **V7.3 partial:** Focused tests verified upgrade of the unchanged previous skill projection and preservation of a local edit; a packaged reinstall preserved both skill copies and hook-file fingerprints. The full source suite, TypeScript, strict host payload and architecture checks passed. A live standalone-host upgrade remains unqualified.

The fixture returned to clean `develop`; the temporary test branch was deleted after archiving evidence. No branch was pushed and no release was tagged.

## Integrated candidate qualification

**Candidate:** source `2b596fa`, local archive `0.13.0-qualification.2`, SHA-256 `61a92f6136e27e9728351e85ca553e9dcc6ee6a0534b67163db82bc53728fa8d`. The earlier local `0.13.0-qualification.local` fixture is separate evidence, not the published artifact.

| Check | Observed result | Verdict |
| --- | --- | --- |
| Source build, typecheck, full tests, strict host payloads, architecture | Passed on the exact runtime candidate; CLI suite 333 passed, 8 platform-dependent skips | Pass |
| Fresh interactive packaged wizard | Previous fixture candidate selected both installed hosts; final preview offered the shared AI_Codex layout without separate folder questions, defaulted the Continuity journal, and asked separately for headless discovery consent. Both hosts passed installation checks. | Pass on earlier integrated candidate |
| Upgrade and preserved settings | Exact candidate upgraded prior fixture, reached setup-ready on both hosts; recorded fingerprints for the knowledge unit, project locator and project settings matched. Ready prompt emitted no setup guidance. | Pass |
| First real Codex request with pending knowledge | On the earlier integrated candidate, the startup renderer identified the verified task. Codex reached project-bootstrap, curated sourced units, and finished the required handoff during the ordinary request. The bounded model run timed out before its final answer. The exact candidate’s prompt-time receipt handling passed focused tests; the same live request was not replayed against its exact bits. | Partial |
| Plugin and host readiness | Installed and configured checks are shown separately. A real Claude model turn, full native Review access, and exhaustive per-plugin live checks remain unqualified. | Blocked/incomplete |
| Azure Boards | Provider selection, scope, same ID, and rejected writes were tested through synthetic reads. The machine has no Azure PAT in the connector environment and no approved non-production item was supplied. | Live probe blocked |
| Thermos review | The native Thermos plugin loaded; Claude rejected the signed-in subscription before the review could run. A local correctness and maintainability pass fixed provider-settings carryover, added a real knowledge catalog read, reported unsupported bindings, and added prompt-time fallback for verified handoffs. This is not a completed Thermos review. | Blocked |

The fixture returned to clean `develop`. No push, merge, or release tag: the requested review and live checks must pass before delivery.
