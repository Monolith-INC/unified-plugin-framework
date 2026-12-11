# Installer readiness release verification

**Status:** Release qualification in progress. The acceptance cases below define the required checks. The dated evidence sections record observed results, candidate scope, and blockers. Earlier UPF-6 evidence is not proof for the combined archive.

[Requirements](../Specs/UPF-installer-readiness-release.md) · [Implementation plan](UPF-installer-readiness-release.md) · [Proposed ADR](../../adr/ADR-010-adapter-owned-bootstrap-and-readiness.md)

## How to record proof

For each row record candidate commit, archive SHA-256 and install entry point, host/version, tracker and scope (use safe identifiers), starting setup state, observed results, evidence location and verdict. Use **Pass**, **Fail**, **Blocked**, or **Not run**. A mock, package check, or static config validation does not qualify live host/provider behavior. Where the check says both hosts, record separate results; do not aggregate a Claude failure into a Codex pass.

Run only in the designated fixture checkout on an issue-numbered test branch from clean `develop`. Separate fresh, existing and upgrade cases. Capture state and file fingerprints before and after recovery. Preserve evidence outside the fixture before returning to `develop`; delete a test branch only when safe. Never run the synthetic scenarios against the active Aplicatudo checkout.

## Story UPF-6 · Claude Code parity

<a id="v6-1"></a>
### V6.1 · [R6.1](../Specs/UPF-installer-readiness-release.md#r6-1)

Install with both hosts against the direct alias; confirm its target and unrelated settings are unchanged. Repeat with an escaping target; installation refuses it and target bytes remain unchanged.

**Evidence:** See candidate results and limits below.

<a id="v6-2"></a>
### V6.2 · [R6.2](../Specs/UPF-installer-readiness-release.md#r6-2)

From a fresh signed-in Claude session, observe installed skill provenance, host-approved UPF server connectivity, and Startup/Stop. In denied/untrusted mode no approval is fabricated.

**Evidence:** See candidate results and limits below.

<a id="v6-3"></a>
### V6.3 · [R6.3](../Specs/UPF-installer-readiness-release.md#r6-3)

With the exact candidate, read the same item and specs in Claude, compare tracker before preview/invalid approval, start once after valid approval, and recover/read back the same ID with no duplicate transition.

**Evidence:** See candidate results and limits below.

## Story UPF-7 · Installed knowledge launcher

<a id="v7-1"></a>
### V7.1 · [R7.1](../Specs/UPF-installer-readiness-release.md#r7-1)

In a fresh Codex-only and Claude-only fixture, follow the actual guidance from each surface. Both reach the same executable and return one sourced knowledge result.

**Evidence:** See candidate results and limits below.

<a id="v7-2"></a>
### V7.2 · [R7.2](../Specs/UPF-installer-readiness-release.md#r7-2)

Run the next ordinary gated action after a genuine query with no workaround present. Check precisely one active store and that a stray read before the query still follows normal gate behavior.

**Evidence:** See candidate results and limits below.

<a id="v7-3"></a>
### V7.3 · [R7.3](../Specs/UPF-installer-readiness-release.md#r7-3)

Test missing runtime, conflicting locator, and a valid standalone configuration. No fallback points to a nonexistent script; accepted settings and unrelated hooks remain unchanged on reinstall.

**Evidence:** See candidate results and limits below.

## Story UPF-9 · One AI Codex ledger

<a id="v9-1"></a>
### V9.1 · [R9.1](../Specs/UPF-installer-readiness-release.md#r9-1)

Fresh/no ledger, existing compatible ledger and valid custom paths produce the expected layouts. On cancel no folders are created. Hash authored files before and after upgrade to prove preservation.

**Evidence:** See candidate results and limits below.

<a id="v9-2"></a>
### V9.2 · [R9.2](../Specs/UPF-installer-readiness-release.md#r9-2)

Assert complete prompt sequences: fresh, saved defaults, custom advanced input, missing Python, Linear scope, cancel and non-interactive. No normal-path planning/docs/vault/knowledge or defaulted journal-location prompt.

**Evidence:** See candidate results and limits below.

<a id="v9-3"></a>
### V9.3 · [R9.3](../Specs/UPF-installer-readiness-release.md#r9-3)

Compare Codex-only, Claude-only and dual setups. Conflicting locators stop without creating another root. The accepted journal and tracker identity survive rerun with no unrelated writes.

**Evidence:** See candidate results and limits below.

## Story UPF-8 · First-session setup

<a id="v8-1"></a>
### V8.1 · [R8.1](../Specs/UPF-installer-readiness-release.md#r8-1)

In fresh real Codex and Claude sessions with pending setup, issue an ordinary request without saying Bootstrap. Verify required handoffs are completed before the same request proceeds. If sign-in is missing it remains pending and does not run early.

**Evidence:** See candidate results and limits below.

<a id="v8-2"></a>
### V8.2 · [R8.2](../Specs/UPF-installer-readiness-release.md#r8-2)

Compare project and handoff state before/after hook execution, including negative receipt cases. The hook emits only guidance; explicitly denied permissions remain denied.

**Evidence:** See candidate results and limits below.

<a id="v8-3"></a>
### V8.3 · [R8.3](../Specs/UPF-installer-readiness-release.md#r8-3)

Test ready, two concurrent sessions, interrupted lease, resume and hook unavailable. Exactly one completion per handoff, with the manual path reporting the same pending work.

**Evidence:** See candidate results and limits below.

## Story UPF-11 · Native plugin setup and evidence

<a id="v11-1"></a>
### V11.1 · [R11.1](../Specs/UPF-installer-readiness-release.md#r11-1)

For selected plugins, run the per-plugin checks below on the packaged fixture. Inspect before/after tracked and tool-managed paths: no shadow tracker, duplicate store, unrequested hook permission or vendor edit.

**Evidence:** See candidate results and limits below.

<a id="v11-2"></a>
### V11.2 · [R11.2](../Specs/UPF-installer-readiness-release.md#r11-2)

Force a Review connector timeout and a host sign-in failure; validate that configuration can still pass but the live capability remains not verified. A real authorized PR read promotes only that SCM capability.

**Evidence:** See candidate results and limits below.

<a id="v11-3"></a>
### V11.3 · [R11.3](../Specs/UPF-installer-readiness-release.md#r11-3)

Run fresh, upgrade, rerun and injected conflict/timeout cases. The conflicting settings remain unchanged, and recovery resolves only the affected capability without a duplicate write.

**Evidence:** See candidate results and limits below.

## Story UPF-10 · Azure DevOps Boards

<a id="v10-1"></a>
### V10.1 · [R10.1](../Specs/UPF-installer-readiness-release.md#r10-1)

Exercise explicit Azure, valid Local/Linear, credible Azure config, remote-only, CI-only and ambiguous evidence. Verify the displayed recommendation and that no default is silently switched.

**Evidence:** See candidate results and limits below.

<a id="v10-2"></a>
### V10.2 · [R10.2](../Specs/UPF-installer-readiness-release.md#r10-2)

Test bad scope, missing auth and successful read; record the exact project and same item ID with a read-only operation trace. No issue created, updated or transitioned.

**Evidence:** See candidate results and limits below.

<a id="v10-3"></a>
### V10.3 · [R10.3](../Specs/UPF-installer-readiness-release.md#r10-3)

Select an unsupported provider or call an unsupported operation; verify specific recovery, no Local store initialization, and no false success from a working Azure PR read.

**Evidence:** See candidate results and limits below.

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

## Claude sign-in retry and partial native Thermos review

**Reviewed head:** `c2aaa02`, against `origin/main`. **Installed fixture archive:** `0.13.0-qualification.2` from `2b596fa`, as identified above. The archive was built before the changes made in response to this review.

- **V6.2 partial:** After reauthentication, the actual signed-in Claude Code CLI completed model turns. Its fresh Claude-only installation connected the two selected project MCP servers. Its `SessionStart` hook emitted the verified setup guidance, and fixture-only Continuity checkpoint files were written. No new host permissions were granted. Connection and startup do not prove the same-ticket workflow.
- **V6.3 not verified:** An existing synthetic Ready Story was prepared in the fixture with named requirements, plan and tech spec. The live Claude MCP read hit the host's five-hour usage limit before the read; the tracker fingerprints matched before and after.
- **V8.1 failed on the earlier archive:** In a normal question about Daybook's purpose, Claude received the pending knowledge handoff but answered from source files first. The explicit `project-bootstrap` fallback invoked the installed skill and claimed the task, but the host usage limit prevented it from finishing. A passing model test must verify handoff completion before answering the same ordinary request; emitted guidance alone is not proof.
- **Thermos partial, not approved:** Both native passes launched. Maintainability completed and withheld approval; the correctness pass was interrupted by the host usage limit. The CLI reported reset at 02:30 Recife. Repeat both passes on the corrected head, and record their outcomes before pushing.

Changes made after this retry, with regression tests:

| Finding | Change | Still needed |
| --- | --- | --- |
| Host wiring was scattered; several paths merged the same hook registry independently | The host table now owns each hook file, registry preflight, Continuity arguments and native MCP registration. All three hook publishers share a guarded, position-preserving merge. Existing permissions and unrelated groups are retained. Duplicate owned groups and malformed event arrays are not overwritten. | Reinstall the corrected archive against both hosts and rerun the exact live lifecycle. |
| First-request guidance let Claude treat the verified setup step as optional for a read-only project question | Startup and the prompt-time fallback now instruct the session to invoke the installed bootstrap before answering a question about the project, restrict it to verified and previously authorized work, and preserve the original request on a real blocker. The hook remains read-only. | Repeat an ordinary first request with no bootstrap keyword in fresh real Codex and Claude sessions. |
| The knowledge projection re-read the staged Markdown during migration | Reuse the previous Markdown already loaded by the projection and retain both the exact old-byte compare and the full-tree ownership check. The shared launcher contract is not an artificial host-specific override. | Verify the unchanged-projection upgrade and preservation of a locally edited copy on the corrected package. |
| Plugin reporting lacked producer coverage | Extracted the typed status computation and added Claude-only and remote-tracker coverage. It does not elevate installation/configuration evidence into live verification. | Native plugin live checks retain their original acceptance gates. |
| Azure probe could pass an item that runtime mapping rejected; HTTP port lacked policy tests | Setup now verifies the mapped item, not only its identity. Synthetic tests verify a scoped GET, no redirects, credential/scope handling, status mapping, non-JSON and connection failures without emitting provider content. | Review the remaining Azure setup-input/validation and pinned-provider reuse concerns. An approved live non-production item and local read credential are still required. |

Remaining maintainability triage includes the Azure setup probe lifecycle and wizard structure, cross-language handoff vocabulary, and whether the previous-projection migration needs a separate lifecycle. Keep the existing hook entry point filenames compatible with installed registrations. No findings from the interrupted correctness pass were assumed. The fixture evidence was retained outside the checkout; the designated fixture returned to clean `develop` and the temporary test branch was deleted. No push, merge, or release was attempted.

**Azure pin evaluation (I10.2):** The shipped Agile Backlog Toolkit 0.12.1 provides `AzureCapacityClient.get_work_items(ids)` under `orchestrator_core/providers/azure_devops/client.py`. It is a batch, expanded-field capacity fallback. It reads any of three PAT variables, accepts a base URL and uses the default `urllib` redirect behavior. The toolkit's normal work-item workflow instead receives data from MCP or curl. No pinned entry point offers the exact project membership check, restricted field list, and redirect policy of the UPF single-item read. Keep the current restricted reader behind UPF's project tracker adapter for this candidate, without invoking a second tracker or editing the pin. Revisit reuse when the pin has a compatible scoped method or an existing approved Azure Boards MCP binding is selected.

**Corrected package:** Runtime commit `c6aa0ba`, candidate `0.13.0-qualification.3`, SHA-256 `17e76d34bbac069ea3edf3e935c4b1a79e4bedd670da88a58a85693d293de434`. Build, typecheck, full tests (CLI 337 passed and 8 platform skips), payload verification, and architecture checks passed. The checksum-verified distribution passed installation checks for Codex and Claude Code and correctly reported project knowledge still pending. A reinstall preserved both host hook registries, the unrelated Claude hook and its denied permission, the project MCP file, and the direct skills alias. The packaged prompt hook emitted the revised guidance from the verified pending record. This is not a successful model-driven first request or a full review. The fixture was returned to clean `develop`.

## Delivery scope after the sign-in retry

Live, model-driven Claude setup is deferred at the owner's direction. Leave V6.2, V6.3 and the Claude part of V8.1 open; do not report them as qualified or hold the other implementation work for them. The native Thermos correctness pass and the authorized Azure Boards live read are separate remaining checks. The next Thermos retry is for review, not live fixture setup.

The Azure verification item now lives in the accepted installer's `trackerRef`. It is not a prerequisite for ordinary Azure runtime reads and is not written into new tracker settings. The wizard reuses a saved reference only for the same Azure organization and project. Earlier qualification plans were read compatibly by this candidate; regular runtime settings contain the Azure scope and mapping only. The adapter and wizard share the same scope/ID validation. The project MCP hint remains advisory, does not inspect a Git remote or CI data as evidence, and does not select Azure if a valid provider is already saved.

The installer now resolves the ledger layout before effectful path validation. The verified handoff reader supplies the required setup labels from the same trusted definition as the task kinds; the hook no longer maintains a second copy of that vocabulary. Optional reconciliation remains excluded, and the hook continues to give guidance without performing a setup action.

**Continuation candidate:** Runtime commit `0b7ce0b`; local archive `0.13.0-qualification.4`, SHA-256 `b2458595f3cc6fc0c11189f107150fb581059ae65ead8b35ca967b8d8846b9c5`. Full build, typecheck, tests (CLI 338 passed and 8 platform skips), payload verification, and architecture checks passed.

- **Codex package:** Installation passed. The verified guidance exposed only the pending knowledge task, excluded optional reconciliation, and left the pending task file unchanged. A real signed-in, isolated Codex session answered from the fixture with project configuration disabled by the host's normal trust policy; setup stayed pending. That is a valid untrusted-host observation, not a successful trusted first-request handoff.
- **Azure package negative case:** The installer stopped at the expected missing read credential, preserved the selected Azure scope, left the probe out of tracker settings, and did not create a Local tracker. There was no live Azure work-item read. The authorized non-production probe is still outstanding.
- The package predates the final release-note edits; it is not the published release archive. Both temporary test branches were archived and removed, and the fixture is back on clean `develop`. No push, merge or version tag was attempted.

## Native Thermos review on `2b7f967`

Both native passes completed on the same GitHub branch commit. Correctness found no blocking defect; maintainability withheld approval. The actionable findings were addressed on the same branch:

- Azure verification now uses the ordinary scoped item read only. The never-released probe fallback was removed, and missing verification IDs and unmapped project labels have distinct recovery guidance.
- Host adapters own skill path resolution and server registration. MAKS now reads and writes project hooks through the same guarded planner as UPF lifecycle hooks. Dependency materialization accepts a typed skill projection instead of selecting behavior by plugin name.
- A complete, ready setup replaces a previously verified stale handoff with an empty task list. Unverified task data stays untouched and is not injected into the agent session. Repeated guidance for genuinely pending tasks is intentional: prompt-time guidance backs up SessionStart but does not claim tasks or bypass permissions.
- The installer names the Claude files it may change before confirmation. The release notes distinguish installed hooks from live, model-driven behavior.

These fixes require a repeat review of the new commit. They do not close the approved live Azure scoped-read gate or qualify deferred live Claude setup.

### Follow-up on `420e58b`

The first correction passed the full Linux suite and a checksum-verified dual-host packaged install and reinstall. Both hosts passed installation checks; project knowledge and review remained first-session handoffs. The existing direct Claude skills alias, user-owned Stop hook and denial setting survived, and both hook files were byte-identical on reinstall. No live model session was run.

Thermos then found a stale host-spec verifier call and a hook conflict reported as missing during inspection. The follow-up updates the verifier and artifact checker to the live adapter contracts, propagates hook conflicts in inspection before writing, and makes an unsuccessful attempt to retire a verified handoff visible. Live Azure and deferred model-driven Claude evidence are unchanged.

### Codex Thermos recheck on `3c7af8f`

The two installed native reviewers reached READY in Codex, but the harness refused assignments because the checkout had no bound work session. Both Thermos rubrics then ran in independent read-only Codex sessions on the verified diff. Both withheld approval on two cases: a competing hook registry could be masked before host registration, and the installer receipt could discard a typed failure retiring a stale handoff.

Codex registration now checks the registry before reading or writing the spec receipt or applying question settings. Installer confirmation shows the specific conflict. The handoff storage failure is returned as a structured failure, logged, and prevents automatic resume. Linux testing does not qualify either the Windows receipt path or a live host session.

## Storyboard recovery evidence

The checks below used the existing UPF fixture, a temporary branch from
`develop`, and synthetic work items. The fixture returned to clean `develop`
after preserving the evidence. No real project or remote tracker was changed.

- The checksum-verified `0.13.0-qualification.9` archive
  (`018453f2b39a23aaa95a8b06b565a8523cbc0e17865e3b1695c30f3f6c826060`)
  passed Codex install checks. Knowledge and Review remained explicit setup
  handoffs in this targeted run.
- Native Agent Continuity restored the pending design review, exact approved
  revision and Agile handoff in new chats. The installed native Agile validator
  accepted a synthetic standalone Story (13 passed, zero failed, one expected
  warning before a provider ID was present). A fresh chat recovered the exact
  approval preview. After local publication and Ready verification, it returned
  native `start-ticket` for the same ID with its separate approval requirement.
  Those resume calls did not modify the tracker.
- The source regression simulates interruption between tracker publication and
  the final Discovery receipt, using an older journal snapshot. Recovery
  verifies the original keyed records and specification attachments without
  another tracker write. It reports exact IDs for closed publication, rejects
  arbitrary Story IDs, and does not reopen publication for an edited draft.
- The packaged fixture exercised the installed runtime through the Start
  approval boundary; it did not perform a live Claude session, authenticate
  the native Azure installer, or deploy the synthetic Story.
- The follow-up `0.13.0-qualification.10` package
  (`0a3cd10374b6c76efa44bceade20ba8e1473ed61e132460dc36d0933ae81ab27`)
  included native Codex Workflows. No tracker bytes changed during the Start
  preview or after a wrong digest. Approval started the same Story in the
  fixture branch; the next fresh chat verified the Start receipt and directed
  the user to implementation without starting the Story a second time.
