# Tooling bootstrap

One accepted setup plan coordinates the existing project service, transactional payload installer, knowledge runtime and host configuration. Invoke it explicitly, or when a required capability is missing. Ordinary skills use working adapters directly; bootstrap adds no periodic session scan or repeated setup interview.

Bootstrap sets up Codex, Claude Code, or both, chosen by the plan's `hosts` list. Existing plans with a single `host` still work. Bootstrap runs shared setup once and checks each selected host separately. Each host installs its own build of the framework plugins and uses the same pinned dependency sources. The host table and adapter packages define the configuration and discovery details.

| Host | Project-local skills | Hook registry | Configuration used for selected features |
| --- | --- | --- | --- |
| Codex | `.agents/skills/` | One active project hook registry: `.codex/hooks.json` or inline hooks in `.codex/config.toml` | `.codex/config.toml` for project MCP servers and the optional question setting |
| Claude Code | `.claude/skills/` | `.claude/settings.local.json` for UPF orientation and MAKS/Continuity; native Review Toolkit uses `.claude/settings.json` | `.mcp.json` for named project MCP servers |

Bootstrap writes the selected host's specification receipt to `.agent-plugins/host-specs.json`. It installs skills directly into the project, so this step works without a host CLI or marketplace registration. A direct Claude skills link to the project's `.agents/skills` is preserved when the link passes the path checks. Project knowledge uses the standalone Monolithic Agent Knowledge Store with Python 3.12+ standard library scripts.

Artifact tests exercise the distribution, both framework payloads for every setup host, and dependency staging on Linux; a real-project host trial remains a separate release gate. Platform qualification and any deferred checks are recorded per release. Use the complete release distribution for installation; a development source checkout remains supported. A bare host payload alone does not supply the CLI or dependency plugins.

## Interactive installation

The release's `install.sh` launcher starts a terminal wizard that creates the plan internally. Use arrows to move, Space to check a row, and Enter to confirm. **All** selects every row, and **a** toggles all. On terminals without raw input, enter the listed numbers. Review the summary and choose **Install** to apply it. [Installation guide](../vendor-payload-installation.md#complete-framework-installation)

## Prepare and accept one plan (automation or agent-driven setup)

Run `project describe` to reuse project choices. Collect missing tracker, language, and document choices through `project-bootstrap`. Confirm the selected hosts, dependency sources and document paths before applying the plan. For a new project, the interactive wizard defaults to a shared `AI_Codex/` ledger. With no saved paths, it uses that root for documents and artifacts, `AI_Codex/Project_Knowledge` for knowledge, and `AI_Codex/Agent_Sessions` when Continuity is selected. It reuses valid saved paths.

## Dependency plugins come with the release

The complete distribution contains all pinned upstream repositories under `dependencies/<plugin>@<version>`, unchanged, including licenses, runtime adapters and references outside nested plugin folders. `distribution.json` records file and link digests; the framework manifest declares each source and `onboarded.lock.json` pins the workflow bindings. Bootstrap verifies included content and stages selected plugins locally. Missing or modified distribution content fails with `distribution-incomplete`; there is no plugin download fallback.

Only a development workspace may fetch dependencies: the release builder and development bootstrap use the source declarations and existing lock checks. The following fetch/cache details apply to that development path.

A source has the form `github:<owner>/<repo>[/<folder>][#<ref>]`. The pinned version maps to the git ref `v<version>`, unless the declaration names another ref, such as a commit whose content the lock pins. `<folder>` is the plugin's folder inside the repository; without it the plugin is the repository root. The declarations in `plugin.json` and the pins in `io.github.monolith-inc.upf/onboarded.lock.json` are the only record of what is fetched.

Each source is fetched as a shallow git checkout into a private directory and checked against the lock for every selected workflow it serves. Only a matching tree is kept, as `.upf-tools/sources/<plugin>@<version>`; later runs reuse it while it still matches, and fetch it again otherwise. A tree that differs from its pin fails with `dependency-fetch-mismatch`: the copy is discarded and nothing is staged. A failed fetch reports `dependency-fetch`. Until the sources are fetched, the `dependencies` capability reports as missing rather than misconfigured.

To use a local copy instead, give its root in `pluginRoots`, with the same `[plugin[@version]=]directory` syntax as `adapter-check`. An explicit root replaces fetching for that plugin and passes the same lock check.

Example structure (replace the illustrative choices with accepted project choices):

```json
{
  "hosts": ["codex", "claude"],
  "python": "python3.12",
  "workflows": ["project-tracking"],
  "pluginRoots": [],
  "consent": {
    "privatePython": false,
    "installHostClis": false,
    "headlessDiscovery": false,
    "codexQuestions": false
  },
  "knowledge": {
    "knowledgeRoot": "Project_Knowledge",
    "documentMode": "shared",
    "docsRoot": "docs",
    "vaultRoot": "docs"
  }
}
```

Optional `answers` contains accepted project setup answers, using the existing project settings shape. No tracker is selected by this example. The installer verifies Azure Boards access with a read-only project query and does not require a sample ticket. Legacy plans with a `trackerRef` still parse; Azure project verification does not use it. Optional `steps` limits an explicit repair to named capabilities; omit it for the complete plan. The capability names are `settings`, `cli`, `skills`, `dependencies`, `knowledge-runtime`, `knowledge-settings`, `knowledge-content`, `knowledge-server`, `review`, `host-discovery`, `tracker`.

All consent flags default to `false`. Set `privatePython` to `true` only to let the release launcher download a pinned private runtime when it cannot find Python 3.12+. Set `headlessDiscovery` to `true` only to allow a model run that reads the project and writes to the accepted knowledge store. Setup checks the installed skills and knowledge runtime before attempting discovery. `installHostClis` remains accepted for plan compatibility. Project skill installation works without the host CLI. A headless knowledge run still needs an eligible host executable.

Set `codexQuestions` to `true` only to opt in to the Codex project question feature. Setup preserves an existing explicit value, including `false`, and does not change project trust. If the TOML cannot be edited safely, setup leaves it unchanged and reports a recovery. Codex may ignore project configuration in an untrusted project; the flag alone does not establish that a running session offers a question control.

When the release installer has neither an accepted input plan nor an interactive terminal, it returns a `needs-input` result with the pending setup decision and continuation arguments. It performs no download or project write. Resume in a terminal or supply an accepted plan with `--input`.

```sh
pnpm agent-plugin project bootstrap --input plan.json --project <target-project>
# After the user accepts the reported plan:
pnpm agent-plugin project bootstrap --input plan.json --apply --project <target-project>
```

Use `--resume request.json` for a saved neutral project request. Resume runs once in that invocation only when every selected capability has verification evidence. An incomplete report preserves the request and identifies its remaining recovery. After an uncertain work-item write, resolve its outcome before running the saved request again.

The bootstrap apply command and release launcher use `0` for completed selected checks, `2` for pending hand-offs or user actions, and `1` for a stop or preserved conflict. The release launcher accepts `--strict` to convert `2` to `1`. [CI example](../vendor-payload-installation.md#automation-and-local-files)

When the installer reports a hand-off, say **Use the project-bootstrap skill to finish setup** in a new agent session. The CLI verifies `.upf-tools/pending-tasks.json` against an installer receipt outside the checkout, under `$XDG_STATE_HOME/unified-plugin-framework/handoffs` or `~/.local/state/unified-plugin-framework/handoffs`. Use the same operating-system account and state location. The skill claims a task before working and records completion after verification.

## What setup owns

Project settings remain in `.unified-plugin-framework.json`; knowledge/document settings remain in `project-knowledge.json` (with legacy `.project-knowledge.json` read compatibility). CLI and staged host distributions live in `.upf-tools/`. Keep these machine-local paths out of commits according to the consuming project's policy.

The CLI wrapper uses the existing built framework entry point. Shipped framework payloads use the existing transactional installer. Bundled, fetched and explicit dependency source trees are staged under `.upf-tools/plugins/<name>/source` and checked against exact pins. Bootstrap copies the required skills to the selected host's skill directory. It can rename or adapt an installed skill for the project while preserving the staged source. Conflicting unmanaged files, host configuration and existing review settings remain protected.

UPF owns its discovery service and orientation only. Each onboarded plugin owns its hook or MCP registration, configuration, verification, repair and removal. Bootstrap calls the pinned native owner installers: MAKS hooks-only with the absolute project launcher, Agent Continuity project hooks with the accepted journal root, Codex Workflows native MCP services for the qualified local tracker, and Review Toolkit native review and single knowledge registration. Unqualified Workflows provider bindings require action rather than creating a substitute gateway. Repeated setup does not duplicate owner registrations.

On upgrade, use `registration-preview` to inspect exactly which legacy entries qualify for retirement. An operator must approve the exact owner and registry fingerprints before changing them. Complete one scoped owner retirement per shared host registry and recompute the next preview from the verified result. Unknown, conflicting or edited registrations stay intact; the private recovery journal preserves exact backups and resumes or restores only known-safe state. Do not create a second active Codex hook registry to accommodate an owner.

From the project root, use `node .upf-tools/bin/maks` for project knowledge commands. The launcher runs the staged standalone knowledge store with Python 3.12+ and keeps bytecode out of installed sources. In a Codex read-only worker without writable scratch space, MAKS returns successful retrieval with deferred query observation. Its native PostToolUse hook records that verified retrieval for the same session. The query-first gate remains enforced; UPF only invokes and verifies the native owner. If knowledge discovery remains pending, the bootstrap skill uses `knowledge-discover` to derive source-backed units. Configure missing review provider bindings through the native review-setup skill using saved project choices, then connect the single review knowledge registration to the same root. For Codex review, the Review Toolkit owns the seven-day quota threshold choice. Setup hands off to the native skill when the threshold is missing; a valid existing project choice is retained. UPF supplies no default and does not install a second guard or knowledge service.

Bootstrap publishes staged dependency directories only after their private copies are complete. The `host-discovery` check scans project-local skill files, validates their metadata and compares their content with the compiled framework bundle and staged dependencies. The setup report lists installed, configured and live evidence separately. Open a fresh session to verify live skill loading and complete any host trust or MCP approval shown in the report.

The selected tracker adapter must complete a scoped read. Supply an existing reference when the adapter requires one. Follow its reported sign-in, capability, and recovery instructions.

Each successful step is retained. Re-entry observes working capabilities and configures only missing ones. Reports distinguish ready capabilities from user action, connection failures, unavailable executables and unsupported hosts. A connection failure preserves settings and never restarts the tracker interview.

### Verify existing work and native Start

Verify the configured adapter’s scoped read and use the same Story and child
Tasks throughout the workflow. Respect the configured state mapping, accepted
requirements and branch policy. Ready and Start need separate approvals.
If a reply is lost, recover from the same item and checkpoint. Verification of
a read does not establish publication, transition, review or closeout support.
