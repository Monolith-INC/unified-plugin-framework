codex-workflows-artifact:v1 {"kind": "release_plan", "revision": "2", "title": "UPF 0.14.10 work order and upstream releases"}
# UPF 0.14.10 · Recommended backlog order and upstream releases

19 December 2026 · Planning only · Installation report (local historical report) · Audit (local historical report)

Begin with BUG-0002. Agree on which installer owns each hook, service, configuration and receipt. Have the owning plugins support the current behavior before UPF retires any writer. Keep the first draft open for the integration check. Sequence numbers express recommended priority. Provider contributions and final UPF verification can occur at different points. No work-item hierarchy or state changes are implied.

## Release order

UPF 0.14.10 already pins the latest published releases returned by GitHub for these five upstreams on 19 December. No pin-only upgrade to those versions fixes the trial. Wave 1 has four independent owner deliverables. The letters give a preferred order when tackling them one at a time. Start with Knowledge, Continuity and Workflows to avoid losing callbacks or tracker access. Agile can ship independently. MCRT is the Monolithic Code Review Toolkit.

### 1a · Monolithic Agent Knowledge Store

Current baseline [v0.4.1](https://github.com/Monolith-INC/monolithic-agent-knowledge-store/releases/tag/v0.4.1) · BUG-0002

Provide project-scoped callback installation and receipts, including the required Codex session-end behavior. The bundled install.sh sets include_stop=False. Prove the existing command set survives the change.

### 1b · Agent Continuity

Current baseline [v0.14.0](https://github.com/Monolith-INC/agent-continuity/releases/tag/v0.14.0) · BUG-0002 · BUG-0016

Provide project journal restore at startup and resume, plus version-checked save at Stop. The bundled hooks provide orientation and tool checks. Test the behavior now supplied by UPF’s bridge before removing it.

### 1c · Codex Workflows

Current baseline [v0.5.33](https://github.com/Monolith-INC/codex-workflows-plugin/releases/tag/v0.5.33) · BUG-0002 · BUG-0013 · BUG-0015

Make the owner installer preserve the selected project, existing tracker, local read and checkpoint connections, and gateway migration. Verify the released ZIP and its SHA-256. Keep the existing writer until separately qualified.

### 1d · Agile Backlog Toolkit

Current baseline [v0.13.0](https://github.com/theocarranza/agile-backlog-toolkit/releases/tag/v0.13.0) · BUG-0003 · BUG-0007 · BUG-0014

Ship the working Codex launcher and the research and provider contract together. Verify the pinned validator returns the original evidence. UPF owns the preview presentation. This release is independent of the hook changes.

### 2 · Monolithic Code Review Toolkit

Current baseline [v0.6.0](https://github.com/Monolith-INC/monolithic-code-review-toolkit/releases/tag/v0.6.0) · BUG-0002 · BUG-0005 · BUG-0006 · BUG-0009 · BUG-0010 · FEATURE-0004 · BUG-0012

Ship the owner-managed installer, accepted-plan setup, both companions, immutable execution, upgrade, quota and review recovery. Test against the owner interfaces from 1a–1c. Agile is outside the review runtime dependency chain.

### 3 · Unified Plugin Framework

Current baseline [v0.14.10](https://github.com/Monolith-INC/unified-plugin-framework/releases/tag/v0.14.10) · All integration fixes · BUG-0011

Adopt verified owner releases after BUG-0008. Replace only the overlapping UPF writers, wire the accepted plan and finish routing, presentation, Ready and recovery. Check the assembled candidate before publication and verify the exact published distribution afterward.

For Knowledge, Continuity and Workflows, first probe the current owner installer against the required contract. Release an owner update wherever the contract is missing. If an existing public operation proves equivalent, retain its verified pin. Do not add a release requirement just for a version change. No upstream change is currently established for BMAD Method 6.12.0, Superpowers 7.0.0 or PR Review Canvas 0.0.3. Retest their installed behavior.

## Work items in recommended order

### 01 · [BUG-0002](tracker-and-ticket-flow.md) · Define plugin ownership and migration

**Lead** — UPF + four owners

Start here. Agree on the active host registry, per-entry ownership, supported operations, receipts and rollback. Verify owner replacements before removing any UPF writer.

**Completion evidence** — Each owner can install, verify, upgrade and remove its own entries. The UPF cutover test belongs after the owner releases and safe upgrade work.

### 02 · BUG-0003 · Fix Agile startup on Codex

**Lead** — Agile

Independent of hook migration. Remove the literal Claude-only root from the Codex launch path.

**Completion evidence** — The delivered package exposes nine tools in a clean profile without a user override.

### 03 · BUG-0007 · Resolve drafting prerequisites during setup

**Lead** — Agile + UPF

Use the working launcher to test the full path. Declare the exact Context7 skill, connector, permitted fallback and local-provider behavior in the Agile release.

**Completion evidence** — UPF can determine readiness before design approval. Test both missing and present dependencies without asking for Azure settings.

### 04 · BUG-0009 · Keep the review distribution immutable

**Lead** — MCRT

Independent of Agile. Cover every Python entry point before evaluating installation integrity.

**Completion evidence** — No generated files after hooks, server imports, commands and tests. Genuine edits still stop verification.

### 05 · BUG-0010 · Make managed adapter upgrades reversible

**Lead** — MCRT

Use the ownership rules from 01 and clean execution from 04. Compare installed files with their previous receipt before staging replacements.

**Completion evidence** — A clean update, an edited file and an interrupted update all preserve unrelated hooks, settings and checkpoints.

### 06 · BUG-0006 · Discover both review companions

**Lead** — MCRT + UPF

Use 01 and 05 for the host registry and managed update. Have MCRT expose the supported components, dry runs, activation and verification through its setup adapter.

**Completion evidence** — The accepted plan includes the orchestrator and knowledge server. Neither can silently disappear. Codex receives the correct registration.

### 07 · BUG-0005 · Reuse the accepted setup decisions

**Lead** — MCRT + UPF

Use the inventory from 06 and provider identity from the selected Workflows and Knowledge owners. Provide a supported setup mode for an already accepted plan.

**Completion evidence** — One GitHub origin produces no second interview. Unknown permissions or ambiguous choices remain explicit. Check completion against all selected features.

### 08 · FEATURE-0004 · Support a configurable review limit

**Lead** — MCRT

Independent policy implementation. Use the managed upgrade path from 05 for delivery. Keep enforcement and both commands under one rule.

**Completion evidence** — Verify the 95% default, custom limits, used and remaining readings, malformed settings and preservation after upgrade.

### 09 · BUG-0012 · Resume the same review with fresh usage

**Lead** — MCRT + Codex host

Consume the policy from 08 and the real registered guard. Preserve paused runs across 05. Treat missing readings and exhausted credits separately.

**Completion evidence** — Resume the same head and run through the public adapter. Recheck before each worker. A held result produces no external posts.

### 10 · [BUG-0008](../BUG-0008.md) · Recover UPF upgrades and stale handoffs

**Lead** — UPF installer

Can be developed as soon as 01 defines the receipt contract. Finish before adopting changed plugin pins into an existing installation.

**Completion evidence** — Preserve genuine edits, recognize old generated content and reconcile interrupted receipts. Then integrate the owner releases and test 01, 03, 06 and 07 end to end.

### 11 · BUG-0013 · Identify the owner before creating work

**Lead** — UPF + Workflows

Use the installed capability inventory, upgrade path, quota setting and authoritative tracker identity. Reject a wrong destination before a write.

**Completion evidence** — Both supported and unsupported plugin requests leave the consumer backlog unchanged. Keep the existing qualified writer.

### 12 · BUG-0014 · Present one meaningful approval per effect

**Lead** — UPF Discovery + Agile

Use 11 to constrain the destination and the released Agile contract from 02–03 for exact validator evidence.

**Completion evidence** — A grounded choice and complete frozen preview replace generic navigation and duplicate confirmation. Preserve strict revision checks.

### 13 · BUG-0015 · Connect planning to Ready inputs

**Lead** — UPF + Workflows

Use the approved Story and read-back from 12 and the scoped gateway from 01. Check relative paths, requirements and technical specification revisions.

**Completion evidence** — Valid plans reach Ready preview. Incomplete inputs fail before delivery commitments. Ready and Start retain separate authorization.

### 14 · BUG-0016 · Restore the latest verified operation

**Lead** — UPF + Agent Continuity

Consume owner-managed journal callbacks, review receipts from 09, setup receipts from 10 and Story checkpoints from 11–13.

**Completion evidence** — Restart at each boundary. Preserve the original failure and recognize a later held result without re-entering Discovery or repeating a write.

### 15 · BUG-0011 · Qualify the integrated release

**Lead** — UPF release engineering

Run after 01–14. Define acceptance cases at the start. Run them on the assembled candidate, then repeat the user path with the published installer.

**Completion evidence** — Fresh install and upgrade each pass unassisted. Prove effective hooks, live reads, review resumption, a linked open PR in hold mode and a real Canvas walkthrough.

### 16 · BUG-0004 · Track the Desktop availability label

**Lead** — Codex Desktop + UPF diagnostics

Independent follow-up. Reproduce at any time with project-scoped and unscoped catalogs. No reason to delay an otherwise verified release for the label alone.

**Completion evidence** — Keep registrations project-local. If an actual project call fails, route that functional failure back to 15 and hold qualification.

## UPF integration and acceptance

1. Record each owner tag, source revision, host coverage and verified artifact before changing UPF. Rebuild Agile’s reviewed content and update its exact manifest version and commit. Recheck all affected bindings and lock entries. Verify the separate native Workflows ZIP and checksum. Update release checks for changed versions.
2. Confirm that setup activates each owner once in either installation order. Preserve local edits and the active review. Verify the current Codex journal and tracker operation before retiring each UPF bridge. Test both Codex and Claude wherever a shared installer changes.
3. Run focused adapter checks, verify payloads and test the assembled distribution with no overrides. Keep the recorded fixture intact until a supported baseline is available. After publication, replay the published installer and first request on the designated fixture before claiming acceptance.
4. The Desktop status issue remains independent while scoped operations pass. Actual loss of an operation blocks the affected workflow. Document the cause if the host cannot supply a fresh usage signal. Do not bypass the review gate or substitute manually pasted readings.

## Sources

- [UPF plugin lock](../../../io.github.monolith-inc.upf/onboarded.lock.json) and [native Workflows release pin](../../../packages/cli/src/native-codex-pin.ts)
- [Owner registration paths](../../../packages/cli/src/tooling-node.ts) and [fixture ownership evidence](task-0028-fixture-evidence.md)
- [Agile upgrade contract](../../../docs/workflows/project-tracking.md) and [MCRT upgrade contract](../../../docs/workflows/code-review.md)
- [Release assembly](../../../packages/cli/scripts/release-distribution.mjs) and [tracker qualification](../../../packages/cli/src/codex-workflow-publication.ts)


## BUG-0002 dependency update · 20 December 2026

| Recommended order | Owner and open issue | Affected baseline and required capability |
| --- | --- | --- |
| 1 | [Monolithic Agent Knowledge Store #2](https://github.com/Monolith-INC/monolithic-agent-knowledge-store/issues/2) | 0.4.1: selective, safe owner-managed hooks. |
| 2 | [Agent Continuity #6](https://github.com/Monolith-INC/agent-continuity/issues/6) | 0.14.0: automatic journal restoration and saving. |
| 3 | [Codex Workflows #62](https://github.com/Monolith-INC/codex-workflows-plugin/issues/62) | 0.5.33: owner-managed host MCP gateway. |
| 4 | [Monolithic Code Review Toolkit #12](https://github.com/Monolith-INC/monolithic-code-review-toolkit/issues/12) | 0.6.0: safe hook and receipt management and Codex knowledge registration. |

Upstream work may proceed in parallel. Fixed published artifacts are required; fixed versions are to be determined. Verify each artifact and its owner contract before pinning and adopting it through UPF adapters. Migrate only proven UPF-owned legacy entries, preserve trust, bindings and user edits, and retain UPF discovery and orientation. Before release, verify clean setup, repeated setup, upgrade, repair and removal on both Codex and Claude Code.
