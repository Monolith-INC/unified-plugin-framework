# Verification and release record: UPF-19

**Status:** Draft procedure; all gates pending for this documentation revision. [Implementation Plan](../Implementation_Plans/UPF-19-host-azure-discovery.md) · [Acceptance Spec](UPF-19-acceptance-spec.md)

## 1. Source qualification and review

| Gate | Required evidence | Who checks | Hard stop |
| -- | -- | -- | -- |
| G0: Before implementation/resumption | Existing Story and branch; exact planning snapshot; accepted PRD, ADR requirements, design, spec, cases, and plan; assigned owner/reviewer | Product owner and implementer | No new implementation or approval inferred from draft or older code |
| G1: Before starting a slice | Plan slice, requirement and case links, affected files, expected result, and excluded behavior | Implementer | Missing link, new scope, stale approval, or unknown ownership |
| G2: Before PR merge | Full existing source checks plus one requirements postflight and one Thermos pass against the relevant exact head; each requirement has implementation and evidence or an identified release-only check | Requirements reviewer and maintainer | Missing acceptance, mismatched snapshot, failing checks, unresolved finding |
| G3: Before stable promotion or Story Done | Published prerelease candidate, exact live run below, redacted receipt, and explicit evidence disposition | Release owner | No standard-path pass for the exact tested payload |
| G4: Closeout | Same Story, final delivery evidence, appropriate status, reviewed release claim and retained proof | Maintainer | No verified readback of delivery/Story state |

Use [project quality gates](../../quality-gates.md) for commands and approvals. `pnpm specs:verify` checks host-spec evidence; it does not verify this requirement map or the live scenario. Reuse existing plan, PR template/review and release checkpoints. The plan requires this record; this draft does not claim a CI job already enforces it.

## 2. Qualification levels

1. **Adapter/source**: cover every scenario in the [Acceptance Spec](UPF-19-acceptance-spec.md#scenarios) using synthetic values where applicable. Check exact-match/no-match/ambiguous setup profiles, preview and re-run, stale or wrong reply, incomplete history, local approvals, and unaffected delivery. Use compiled package tests and separate type-check; record actual commands and outcome.
2. **Packaged integration**: verify content and host registration through existing release distribution checks. This can find a missing payload or hook, but cannot prove real Desktop routing or OAuth.
   Require the normal wizard to proceed without a sample ticket and record a project-scoped read. Cover word, sentence, Markdown path, and untracked draft through the existing no-ref entry at source level, and confirm delivery still rejects ineligible types.
3. **Live acceptance**: execute the named private scenario with the exact published artifact. A unit test, headless replay, alternate item, or installer probe cannot substitute.

## 3. Mandatory live procedure

1. Record source commit, prerelease tag, published installer and asset provenance, payload hash, host/connector versions, fixture commit/status, installed baseline, expected item/outcome, and relevant saved Discovery state. Use the owner's existing named consumer fixture; routine source tests use the repository’s designated source fixture where required. Preserve project-owned files; disposable generated install files need not be archived. Do not create a clone or worktree. An upgrade is a separate result.
2. Select the approved prerelease via the published `install.sh` and its normal interactive wizard (`UPF_VERSION` per the shipped script). Do not call `install.mjs` directly or inject a plan. Record that setup requested no sample item, verified a project-scoped read, and preserved project registration. Review hook trust only through the native host UI if prompted; do not modify trust directly.
3. In a fresh, normally trusted Codex Desktop chat for that fixture, paste the exact request in the private case card as the first project-work request. No skill name, numeric retry, terminal fallback, hand-edited launcher/configuration, manual card browsing, or injected tool response. If normal authentication is prompted, complete it in the system-default browser; the same read must continue.
4. Follow the trace: original link → automatic UPF routing → scoped item on the registered tool → required linked evidence through that binding → correct actual item-specific choice/resume. Record matching item, project and kind privately; verify no write or private connector from the chat. No fabricated attachment or live approval to exercise an alternate branch.
5. Prefer a non-latest GitHub prerelease on the proposed final version tag so the same release object and assets can be promoted after qualification. Keep the draft private until the normal release workflow attaches verified assets. Verify the published prerelease is installable by its explicit version and that the existing latest release was not changed. Promote it by metadata only after G3 passes; compare the published asset digests before and after promotion. If the service cannot preserve the assets in place, do not substitute an unverified rebuild.
6. Record PASS, FAIL, or BLOCKED, the first failing boundary, and the evidence locations. If the candidate or relevant payload changes, invalidate the affected approval and rerun. Promotion must serve the tested payload; if release packaging changes bytes, requalify the changed artifact before promotion.

## 4. Required receipt fields

```text
Story: UPF-19
Gate: G0 | G1 | G2 | G3 | G4
Reviewed document revision/digests and immutable code snapshot:
Requirement IDs checked; findings or dispositions:
Reviewer and timestamp:
G3 only: version/tag, installer and payload digests, host/fixture baseline,
         trust and sign-in outcome, sanitized ordered call trace,
         item/outcome match, no write/no extra connector, final verdict:
Evidence location (authorized reviewers only):
```

A checklist mark alone is not proof. The reviewer checks the linked documents and records artifact-level evidence. Any material change to scope, contract, or release payload reopens the affected gates. Keep exact private fixture details and raw proof out of public documents and PRs.

## 5. User documentation and rollout

Before promotion, check the current [user guide](../../guides/user-guide.md) against the observed setup, trust, browser, and retry behavior. Record clearly what is installed, configured, and verified in the live host. Watch for repeated host timeouts and unexpected config diffs in the controlled run; no new telemetry needed. On failure do not promote; record the first boundary and fix it in UPF. If rollback is needed after a rollout, use the previous supported version only for its verified behavior, remove/restore only UPF-owned config via the supported procedure, and protect project-owned settings. Verify any rollback before claiming recovery.

## 6. Scoped release-order decision

For the combined UPF-19 and UPF-20 stable release, the product owner
authorized stable publication before the owner-run UPF-19 Desktop
acceptance. This changes the order only for that corrected build. It does
not waive review, automated checks, release-asset verification, or UPF-20
terminal qualification. The failed v0.14.7 prerelease remains ineligible
for promotion.

Record the exact published build in the Desktop handoff. When preparing
the Codex test, choose **Allow** for the installer’s Codex question
controls so the installer registers the Desktop Discovery entry, and use
normal hook trust and browser sign-in if prompted. Keep Desktop acceptance
pending until the owner provides its result. Do not close UPF-19 as
verified before that result is recorded.
