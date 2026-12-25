# BUG-0018 — Native Agile generator handoff

## Change record

- Baseline: UPF v0.15.2, merge `48be1d57d95ae508a827c05c3c7048c2c42fc9ff`.
- Live failure: the approved design routed through a modified project skill and the global Agile Toolkit 0.12.1 orchestrator despite a project 0.13.0 pin. The user had to diagnose the tool destination and retry. The resulting Feature was created only through the UPF-controlled flow. See local observation report `AI_Codex/Agent_Reports/2026-12-25-UPF-v0.15.2-live-discovery-observation.md`, LD-11, LD-14–20.
- Owner: UPF. Approved 25 December 2026, first isolated local fix. Retire active generator projection; direct the agent to the original staged dependency skill using the pinned source root. Preserve existing modified skills through the ownership-aware installer. Keep historical renderings only to recognize and archive genuine prior generated copies, never to generate new active skills.
- Expected: after design approval, agent loads native `agile-backlog-toolkit/source/skills/generate-work-item/SKILL.md` under `.upf-tools/plugins/` and follows that skill; no global instruction-only MCP substitute. The exact design approval and configured tracker remain intact. If native prerequisites or the local adapter are incompatible, report the narrow blocker; do not override the native workflow.
- Scope: no global/toolkit configuration changes, no reimplementation of the Agile workflow, no repair of other delivery stages, no remote push/release. Separate BUG-0003 and BUG-0007 remain open.

## Verifications

- [x] Fresh materialization copies native skill unchanged.
- [x] Same-version obsolete projection is archived and replaced only when full-tree ownership matches; edited copies are preserved.
- [x] Discovery approval carries the original skill path, revision, and native-first instructions.
- [ ] Build checksum-verified unique local candidate.
- [ ] Théo runs the normal installer and live fixture test; record result (not yet qualified).

Focused source verification: workflows and CLI builds passed; 21 source tests plus the live adapter canvas approval regression passed (22/22). Historical renderings are used solely for comparison/archive by the existing upgrade machinery. Full live acceptance remains pending.
