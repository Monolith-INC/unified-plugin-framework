codex-workflows-artifact:v1 {"kind": "migration_plan", "revision": "1", "title": "Plugin registration migration plan"}
# BUG-0002 · Plugin registration migration plan

**Scope** — UPF 0.14.10 installations and fresh projects on Codex and Claude Code. This is a plan for verification. No migration results are claimed.

**Prerequisite for existing installations** — Complete and verify [BUG-0008](../BUG-0008.md) before applying changed pins or migrating existing registrations. Prove that upgrades distinguish unchanged generated files from user edits and recover interrupted setup receipts. Planning, owner contract checks and fresh installation qualification can proceed independently.

## Ownership and baseline

UPF reads project choices, verifies release assets, invokes the selected owner installers, checks results and records migration progress. It keeps its own discovery server and orientation hooks. Each plugin defines, installs, verifies, upgrades, repairs and removes its own registrations. Apply the same delegation on setup, bootstrap, upgrade and repair so an older UPF writer cannot recreate retired entries.

The inspected fixture has ten Codex hooks in `.codex/hooks.json` and four MCP servers in `.codex/config.toml`. Two orientation hooks and `upf_discovery` stay with UPF. Knowledge has four hooks, Continuity two and Review two. Workflows supplies two services and Review supplies one. Claude has `mcrt-knowledge` in `.mcp.json` and no project `.claude/settings.json`. Counts describe the baseline. Measure actual execution separately.

## Common handoff and recovery

1. Inventory each host and layer, including active hook format, event, matcher, handler position, command, arguments, runtime, MCP settings, owner receipts and project choices. Record working service responses. Preserve user edits, trust, tracker and SCM bindings, journals, knowledge, unrelated handlers and services.
2. Compare the previous receipt and historical generated definition with live content and the incoming owner definition. A name or launcher hash alone cannot prove ownership. Verify owner-managed entries in place. Install absent selections. Adopt exact eligible matches only through a supported owner operation. Replace only proven UPF entries. Preserve and report ambiguous, modified or invalid entries with a specific recovery path.
3. Verify release checksums and the installer contract before changing pins. Back up affected configuration and receipts outside the fixture. Record project, host, versions, original fingerprints, expected replacements, backup location, operation and status. Retain the working runtime through verification.
4. Process one owner at a time in the order below. Check for concurrent edits before each change. Coordinate shared configuration writes and prevent live overlap during replacement. Verify the owner result and functional behavior before retiring the corresponding UPF writer. Keep owner receipts authoritative.
5. On failure, stop the affected handoff. Restore the last working configuration and receipts automatically when fingerprints show no intervening edits. Otherwise preserve both versions and report the conflict and recovery location. Resume interrupted work from recorded state after checking live entries. Never replay a completed registration blindly. A missing owner capability blocks that handoff and goes back to the owner.

## 1. Monolithic Agent Knowledge Store · 0.4.1 → [0.4.2](https://github.com/Monolith-INC/monolithic-agent-knowledge-store/blob/v0.4.2/README.md)

Replace UPF hook generation in `packages/cli/src/tooling-runtime.ts`. Check the existing absolute project launcher is executable. For each selected host run the owner installer with `bash scripts/install.sh --dest "$PROJECT" --target "$HOST" --hooks-only --launcher "$PROJECT/.upf-tools/bin/maks"`. Reconcile recognized entries only after confirming provenance.

| Event | Command | Observable result |
| --- | --- | --- |
| SessionStart | maks orient | Knowledge orientation loads |
| UserPromptSubmit | maks inject | Relevant project knowledge is supplied |
| PreToolUse | maks gate | Matching tools trigger the knowledge check |
| Stop | maks session-end | Curation reminder runs |

Exercise each eligible event once and check matcher scope, shared handler order and invocation count. Repeat setup. Use the same launcher and hooks-only options with `--uninstall`, then reinstall. Confirm knowledge content survives.

## 2. Agent Continuity · 0.14.0 → [0.15.0](https://github.com/Monolith-INC/agent-continuity/blob/v0.15.0/README.md)

The owner refuses the legacy `codex-continuity.py` bridge in `packages/cli/src/tooling-continuity.ts`. Verify the selected journal root and back up both lifecycle entries. Suspend event delivery during cutover. Retire only the proven bridge registrations for SessionStart and Stop. Run `python3 scripts/project-hooks.py install --project "$PROJECT" --host "$HOST" --root AI_Codex/Agent_Sessions` with the actual project-relative journal root. Run `inspect`. Restore the previous pair on safe rollback. Never run both lifecycle implementations together.

Start and resume the same chat, confirm one journal chain and restored progress. Exercise Stop with complete progress and valid host identity, then missing identity and incomplete progress. Expect one eligible checkpoint and safe skips otherwise. Exercise owner repair, upgrade, remove and reinstall. Preserve journals and separate UPF orientation.

## 3. Codex Workflows · 0.5.33 → [0.5.34](https://github.com/Monolith-INC/codex-workflows-plugin/blob/v0.5.34/README.md)

Replace the server definitions and custom gateway supplied through `packages/cli/src/tooling-native-codex.ts`. Retain the verified runtime at a stable project path. Capture the selected project, tracker, SCM, service definitions and baseline read results. Evaluate each server separately. Use `adopt` only for exact eligible runtime matches. The fixture's custom `upf-gateway.py` needs controlled replacement. Back up and retire only proven incompatible UPF entries before owner installation. Preserve external configuration edits.

From the retained runtime use `python3 -m scripts.installer.mcp install --dest "$PROJECT" --host "$HOST" --server agentic-orchestrator --server workflow-integrations` for both missing selections, adjusting the server list to the actual selection. Use owner verify, repair and uninstall operations.

Restart the host. Confirm both services initialize, tools are discoverable and the same known item, children, project, tracker and repository resolve. Save and recover a controlled fixture checkpoint. Verify execution no longer depends on the UPF gateway. Block cutover if any required operation or binding is lost.

## 4. Monolithic Code Review Toolkit · 0.6.0 → [0.6.1](https://github.com/Monolith-INC/monolithic-code-review-toolkit/blob/v0.6.1/README.md)

Inspect adapter receipts, runtime paths, provider choices, knowledge root and held review. Use the project-scoped owner installer in `adapters/codex/install_codex_adapter.py` or `adapters/claude/install_claude_adapter.py`. Use `adapters/knowledge/install_knowledge_adapter.py` with the selected host. Verify existing owner registrations before upgrade. The fixture has knowledge entries on both hosts. Reconcile the owner's single project registration requirement through supported operations before switching hosts. Preserve uncertain entries and surface any unsupported coexistence.

Confirm the intended review agents load and the approval guard blocks an unapproved posting attempt in isolation without sending a comment. Query the knowledge catalog and confirm the expected root. Verify held review progress remains resumable. Exercise owner verification, repair, uninstall and reinstall. Preserve unrelated handlers and host-managed trust. Check for one active hook format per layer and no competing-registry warning.

## Integrated qualification and release evidence

Use the designated existing fixture and the repository fixture-test helper. Preserve unfinished fixture work and the held review. Begin qualification only from clean develop. Save evidence outside the fixture. Run each scenario on Codex and Claude Code with the selected capabilities.

| Scenario | Required evidence |
| --- | --- |
| Fresh setup and repeated bootstrap | Owner registrations appear once, no configuration drift or restored legacy writers |
| Upgrade from 0.14.10 and both installation orders | Same selected capabilities, existing owner registrations respected, no competing registries |
| Missing entry and repair | Owner restores only the missing selection |
| Edited, ambiguous or malformed configuration | Changes survive, disputed entries stay intact, recovery is actionable |
| Interruption before and after receipt writes | Restore or resume safely, completed work remains complete, no duplicates |
| Owner removal and reinstall | Only owned entries affected, unrelated settings and project data preserved, behavior restored |
| Host restart and trust withheld | Separate installation status from execution readiness, preserve trust and report required manual action |
| Trusted live execution | Record eligible event counts, functional MCP responses, warning status and host behavior |

Retain before-and-after inventories, configuration differences, owner receipts and verification output, event counts, query results, recovery records and host observations. Qualify the assembled UPF distribution and repeat the checks against the published distribution when released. Close BUG-0002 only after both hosts pass and overlapping UPF writers are retired.