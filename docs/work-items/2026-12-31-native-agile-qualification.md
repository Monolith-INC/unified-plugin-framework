# Native Agile refinement integration — qualification record

**Date:** 2026-12-31. **Scope:** Codex, local Markdown tracker. Qualification candidate, not a published UPF release.

## Delivery contract

```text
Approved design
  → BMad finalized named requirements
  → ABT 0.16.0 native refinement and review
  → CWP exact approved batch publication
  → CWP implementation planning
  → CWP Ready preview (stop)
```

UPF holds the delivery position and passes owner-produced references. ABT owns internal refinement and presentation. CWP owns the tracker, lifecycle and implementation planning. Reviewed ABT source artifacts are staged separately from the one live Markdown board.

## Owner findings and corrections

| Finding | Owner and correction |
| --- | --- |
| Standard Task titles collided across different Stories | [CWP #66](https://github.com/Monolith-INC/codex-workflows-plugin/pull/66): scope duplicate title checks to the actual parent. |
| Completed native Breakdown rejected because its checked ACs were not a CWP DoD | [CWP #67](https://github.com/Monolith-INC/codex-workflows-plugin/pull/67): project exact checked current native criteria into the managed view; reject unchecked or historical evidence. |
| Reviewed native Tasks gained empty generic tracker sections | CWP #67: retain the pinned native Task template and actual content; do not introduce empty Result/Work/Verification sections. |
| Valid quoted native YAML roles failed readiness | CWP #67: reuse the strict YAML metadata parser, including duplicate-key rejection. |
| Fresh UPF used the legacy framework refinement sequence | UPF: pin ABT 0.16.0 and invoke its native review tool; preserve historical receipts only for recovery. |
| Native errors lost the specific failure message | UPF: preserve the native reason and recovery; no new draft or retry of an uncertain write. |

CWP main is `f5796c31564c93b78ab67d9e7ef574ccca70e6e1`, verified against both merged PRs and successful main CI. The release archive must be published and its exact digest recorded before the UPF integration can be released.

## Qualification

- Cloud Daybook fixture: exact 27-file Git blob export of develop; original Desktop checkout untouched.
- Packaged dev.5 on a clean generic qualification checkout: two entry points (one backlog Feature with two Stories, one inline standalone Story), 16 native work items, three verified Breakdown completions, no duplicate writes on replay, no empty generic Task sections, exact named requirements, technical specification, same-file plan refinement, native Ready preview, explicit decline without a repeated approval, exact explicitly authorized retry, and native MCP complete re-entry. No implementation or Ready/Start mutation.
- Cloud host MCP: the installed ABT review resource was advertised and read successfully. Actual native generative App Server execution stopped on a cloud runtime writable-state restriction. The artifact-boundary test uses synthetic worker documents and test-only decisions, then actual installed native inspection and CWP operations. The final human Desktop review remains required.
- UPF full development regression, repeated against the exact final source: 961 passed, 0 failed, 61 platform/opt-in cases skipped. Architecture policy, typecheck, and all host payload verification passed. CWP native candidate ZIP has 238 members matching the merged source tree byte for byte. The dev.5 packaged handoff gate and existing full artifact-only installer gate both passed. Dev.4’s handoff gate passed, but the existing distribution gate exposed interpreter caches in its local ABT source export; dev.5 fetched the exact upstream pin and contains no Python caches.
- Automated gate: `packages/cli/scripts/check-native-agile-handoff.mjs` is now required in the Linux distribution CI and release workflow. It exercises the actual shipped installer, ABT artifact inspection and native tool re-entry, CWP batch and planning gates, valid quoted roles, preserved managed views, and replay. It does not substitute model-generated UI or claim a live interactive run.

## Candidate identity

- ABT: 0.16.0, commit `4d15ce55a30ad258a77cec5874b33868367995bd`.
- Locally built CWP candidate 0.5.37 ZIP: `7f209aca868aad7d1d50488e3bd8f4acec975da126e2c5a4d5028c652e17fb4d`.
- UPF 0.15.5-dev.5 distribution: `9678e496e55362b438db426c4529e1fc5ada08c8841b7f53a1c63d8c56138e90`.

The local CWP candidate digest is deliberately not represented as the published asset digest. The GitHub connector can push verified branch commits and merge approved PRs, but does not expose tag creation. The cloud browser is not signed into GitHub. Authenticated tag publication remains the only external release prerequisite.

## Release gate

1. Publish CWP 0.5.37 from the verified green main commit.
2. Download and verify the published asset's exact SHA-256; replace the local candidate digest in the UPF native CWP pin.
3. Run the complete package gate against that published archive.
4. Review the exact build in Codex Desktop with the user, then use the ordinary release sequence. Do not report a published release before the tagged asset exists.

## Official dependency publication

- [CWP v0.5.37 release](https://github.com/Monolith-INC/codex-workflows-plugin/releases/tag/v0.5.37), [release CI](https://github.com/Monolith-INC/codex-workflows-plugin/actions/runs/52944525022), tagged commit `f5796c31564c93b78ab67d9e7ef574ccca70e6e1`.
- Official ZIP SHA-256: `5591da1ca8dc6b467b0ae8b2d1967b146eb89c55d10d0cf23ccf37bf1522a3d3`, verified against GitHub asset metadata and downloaded bytes. All 239 paths match the local tested ZIP; 238 members match byte for byte, with only `release-manifest.json` generation time differing.
- UPF pin now references the official release. The exact dev.6 distribution (`be7c16c2056a194fe8a82a90792c3c9163e047e6c3cd44e9e01d7e60b27ce2ed`) passed both packaged gates with the official archive digest verified inside the distribution. Build and typecheck passed. Source regression passed 957 tests with 65 skips; the four skipped native-owner opt-in checks were then run with the published CWP and ABT 0.16.0 and all passed (961 unique passes, zero failures, 61 remaining skips). Human Desktop review remains pending.

## Dev.6 live finding — BUG-0020 reconciliation

The 10:23 UTC Desktop trial reached saved Quick Discovery with no extra steps. Its model sent `event: {kind: 'ask', language: 'en', wording: 'How would you like to proceed with understanding the due dates request?'}`. The deployed runtime rejected the plain string with generic invalid-input and no retry. This exactly matches the prior local BUG-0020 diagnosis. The original desktop source checkout contained the already-developed but uncommitted BUG-0020 native handoff changes, which had not been reconciled into the cloud branch. The failure precedes ABT, CWP, or product implementation. The three existing journal revisions and the accepted canvas choices remained intact.

Reconciled the existing desktop changes into the integration branch without altering the original source checkout. The runtime returns a native Discovery briefing on resume; the native output design path opens exact review directly, without synthetic conversation/brainstorming receipts. Existing malformed English events return the exact retry event and preserve state. Additional selected BMad outputs and exact review/requirements approvals still gate the next owner handoff.

Qualification of dev.7: source regression 969 passed / zero failures / 61 skipped; TypeScript build and typecheck, architecture policy passed. The revised shipped MCP gate failed dev.6 on the exact malformed event (generic invalid-input, no reason), and passed dev.7 on both entry points through native design, ABT, CWP, and Ready preview. The independent artifact-only distribution gate also passed. A disposable dev.6-to-dev.7 standard installer upgrade preserved the selected Quick/no-extras record bytes and returned the native briefing on the same session. Official CWP pin and ABT 0.16.0 unchanged. Dev.7 SHA-256 `7850283049e8c8bb6cbb985160e2c006de6cf85512b9d32b93917de99a656392`. Final desktop review remains pending; no product changes or approval mutation.
