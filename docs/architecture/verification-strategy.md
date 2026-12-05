# Verification strategy and gathering results

> Approved evaluation approach; proposed measurable release criteria. Consultation baseline: `502b4c2d5b58c781f119bcae0cfb678155900c1f` (`upf-source.zip`).

## 1. Current evidence vs release targets

The consultation used static source evidence. See the [integration checks](integration.md) for the post-AGE-239 review and [current state](as-is.md) for recorded host evidence. The criteria below define the proposed architecture verification gates.

| Measure | Release target | Evidence |
| --- | --- | --- |
| Declared and resolved internal dependency cycles | 0 | FIT-001 report with production/dev graphs |
| Unauthorized dependency or forbidden import | 0 new, no expired exceptions | FIT-002/003 and reviewed exception register |
| Mechanically testable invariant coverage | 100% of approved mechanical rules | Rule-to-test matrix, negative fixtures |
| Unmapped/empty workflow fulfillment | 0 | Compile-time and registry/assembly checks |
| Unapproved changes to contract version or source binding | 0 | Contract compatibility and digest checks |
| Unauthorized upstream modifications | 0 | Source/lock evidence |
| Generated drift | 0 | Canonical regeneration byte diff |
| Documented packages and workflow contracts | 100% | Inventory versus authoritative registries |
| Broken internal documentation file references | 0 | Link checks, including release-doc closure |
| Advertised capabilities without valid evidence | 0 | Qualification matrix and scope review |
| Required native answer scenarios passing | 100% | Host-shaped fixtures and live logs |
| Duplicate or unauthorized protected effects in required scenarios | 0 | Effect counters/read-back and failure injection |
| Required durable recovery and installer rollback scenarios passing | 100% | Fault and concurrency tests |
| Required reproducibility checks passing | 100% | Two independent normalized builds, bundle/asset digests |

Zero observed failures in a bounded suite does not mean no production failures are possible. Manual architectural review remains required for semantics that static checks cannot establish.

## 2. Existing commands and pipeline

Run the repository's documented full suite when code changes warrant it:

```bash
pnpm install --frozen-lockfile
pnpm typecheck
pnpm build
pnpm test
pnpm agent-plugin validate .
pnpm specs:verify
pnpm payloads:verify
pnpm release:assets
```

Node.js >=22, pnpm 10.14.0, Python 3.12 for setup tests, and the pinned Claude validator (CI uses 2.1.318). The current CI quality matrix covers Ubuntu, macOS (unless explicitly skipped by caller) and Windows. It also runs dev-hook tests and a Linux distribution job (`pnpm release:distribution`; `node packages/cli/scripts/check-distribution.mjs`). Use the authoritative `.github/workflows/ci.yml` and `docs/quality-gates.md` rather than treating these excerpts as replacements. The proposed `pnpm architecture:verify` is not available in the source baseline.

## 3. Scenario and evidence matrix

| Scenario ID | Input / setup | Required outcome |
| --- | --- | --- |
| V-01 | Known forbidden dependency, relative cross-boundary import, cycle | Fails with correct rule ID and path |
| V-02 | Remove/empty a workflow fulfillment, stale binding | Type/contract/binding verification fails |
| V-03 | Actual native host selection | Stable key and exact instance automatically reach production continuation; live proof |
| V-04 | Custom answer containing punctuation/Unicode | Literal content preserved; never interpreted as authorization |
| V-05 | Duplicate/stale/ambiguous/dismissed answer | No protected effect; appropriate ignore/recovery |
| V-06 | No native capability; no reply channel | Safe equivalent fallback or needs-input |
| V-07 | Saved approval material changes | Old authorization invalid; fresh explicit approval needed |
| V-08 | Two writers publish same next record | Only one succeeds; losing writer reloads/reports recovery |
| V-09 | Corrupt head, unsupported schema, symlink escape, missing permission | Explicit recovery; no silent rollback to stale approval |
| V-10 | Crash after claim, before/after remote effect | Reconcile by provider key/read-back or stop uncertain; never blind replay |
| V-11 | Interrupt transactional installation | Verified rollback/preserved conflicting state; actionable diagnostics |
| V-12 | Two clean payload builds | Same canonical inputs yield equal normalized digests |
| V-13 | Edit source fact or generated output only | Drift check fails until regenerate |
| V-14 | Claim verified capability without evidence, wrong host/platform/version | Release claim validation fails |
| V-15 | Source-only document linked into release closure | Distribution validation catches missing target; deliberate packaging change required |

Use `packages/workflows/test/question-channel.test.mjs`, `packages/adapter-codex/test/question-host.test.mjs`, `packages/workflows/test/contract.typecheck.ts` and existing installer/distribution tests as starting points. New scenarios are proposed and not claimed covered. Test actual effect boundary behavior, not just normalization. Record source commit, OS/architecture, host/tool versions, exact scenario inputs (redacted where needed), command, outcome and evidence artifact reference.

## 4. Proposed release report

```json
{
  "schemaVersion": "1.0",
  "releaseVersion": "<candidate-version>",
  "sourceCommit": "<full-commit-sha>",
  "architecture": {
    "dependencyCycles": 0,
    "newPolicyViolations": 0,
    "invariantsPassed": true
  },
  "documentation": {"driftDetected": false},
  "qualification": {
    "requiredChecksPassed": false,
    "evidenceRefs": []
  }
}
```

Illustrative shape only; the empty evidence array and false qualification status are deliberately **not** a qualified result. A generator must derive fields from actual check results, reject missing required evidence and never default to pass. Include the applicable policy/schema version and capability set when finalizing the report. No release version is asserted for the uploaded checkout beyond the manifest snapshot.

## 5. Post-release evaluation

No mandatory telemetry. Use local diagnostic reports, redacted reproducible issues, test regressions, versioned qualification records, installation/recovery diagnostics and explicit feedback. Record incidents against the corresponding invariant and scenario ID; reproduce, correct, add a regression test and requalify affected capabilities. Review architectural changes and evidence before significant releases. Data collection stays explicit and local-first; protect secrets and sensitive answers, and let users choose what to share.

## 6. Acceptance

MVP target is achieved when required CI is active on protected main, native continuation and durable recovery are demonstrated for the advertised scope, generated architecture facts are committed and checked, existing release gates pass, user/developer/agent docs are usable and capability claims are qualified. Missing evidence blocks qualification of the affected claim or required release gate; unsupported hosts may be honestly excluded. Use actual check results, not this proposed report, to sign off.
