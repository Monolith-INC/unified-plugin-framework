# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Native Agile refinement integration

- Pin Agile Backlog Toolkit 0.16.3. Register its native Codex MCP review component and hand it the exact finalized BMad requirements; do not drive Agile's internal stages in UPF.
- Use the native CWP batch preview, keyed publication and verified read-back. Keep a single visible Markdown tracker board, with native planning and implementation owned by CWP.
- Preserve owner failure instructions and existing Story references on retry. Qualify the shipped artifact with multiple native Stories and repeated operational Task titles, in-place planning refinement and the native Ready preview.
- Route missing Story-scoped requirements to native BMad with the exact approved source and selected Story, then register and verify through CWP before resuming native implementation planning. Qualify multi-Story recovery through each native Ready preview without duplicating work or approvals.
- Present native CWP batch publication as one destination-bound review action, with exact readback and safe confirmed-incomplete recovery; no second approval for an unchanged batch.
- Pin Agent Continuity 0.15.2 and CWP 0.5.38. Let Continuity own its exact private receipt exclusion, configure the native BMad output lane from the accepted document root, and preserve explicit settings and prior documents.
- Return setup recovery to the exact authorized owner operation and route Start obstruction recovery back to CWP without weakening its guard or taking ownership of its transition.
- Strengthen qualification for canonical Story selection, native owner results, exact decision re-entry, explicit Knowledge dependency and preserved approved artifacts.
- Require the native Agile controller to reconcile recorded Task selection and verified Breakdown completion evidence before terminal success; recover the exact existing outputs without repeating unchanged approvals.

### 0.15.4 qualification fixes

- Route unpublished indexed drafts directly into Discovery rather than looking up a tracker item first. Preserve verified published references and fail closed on unresolved local draft candidates.
- Require finalized native BMad requirements before Agile for every Discovery mode, including Quick with no additional steps. Use the exact complete requirements source for a standalone Story.
- Hand reviewed Story and Task batches to native Codex Workflows publication and verify the actual Breakdown state. Require a complete native implementation plan and verified Ready/Start prerequisites.
- Retire UPF's implementation projection. Forward active Story execution to native CWP and local verification to the MCRT preflight entry without requiring a pull request.
- Pin the published CWP 0.5.36 archive by its verified SHA-256 and compare host-discovered skill names with the actual portable inventory.

### Discovery and planning

- Give Discovery direction calls an executable English event and explicit localized wording shape; return actionable retry guidance for malformed direction wording without changing recorded choices.
- Hand the selected Discovery mode to the native skill directly. A verified saved design opens revision-bound review and the existing requirements handoff without a separate brainstorming receipt or intermediate direction events. Preserve compatibility with old recorded sessions.
- Return the complete pending canvas display action in the MCP tool text and structured result; make orientation and intake explicitly require displaying it rather than printing a text menu.
- Start Discovery from a named tracker item or indexed draft. Preserve decisions across interruptions and reopen affected choices when evidence changes.
- Hand off drafting and review to Agile Backlog Toolkit. Verify published Stories before selecting which ones enter planning.

### Ticket workflow

- Use Codex Workflows for ticket safeguards, branch associations and verified delivery closeout, with recovery guidance when setup or tracker access is interrupted.
- Upgrade the bundled Codex Workflows runtime to 0.5.35, Agile Backlog Toolkit to 0.13.2 and Review Toolkit to 0.6.3; preserve existing host configuration during upgrades.
- When a UPF 0.14.8 Ready, Start, or delivery receipt lacks the newer workflow proposal, Discovery directs the user to reconcile the original evidence without recreating approval or inferring completion.

### Azure browser sign-in

- Use the pinned Microsoft Azure DevOps MCP for interactive sign-in, scoped reads, and approved Ready/Start updates. Remove the separate PAT requirement.

### Installer readiness

- Recover interrupted upgrades from verified skill backups and matching task records. Upgrade untouched generated skills when safe, preserve local edits, and keep completed setup tasks from running again. See [BUG-0008](https://github.com/Monolith-INC/unified-plugin-framework/blob/main/docs/work-items/BUG-0008.md).
- Check skill ownership and all supporting files against verified previous renderings. Preserve local changes when the retained dependency no longer matches its release inventory.
- Report the active setup step, elapsed time and periodic status updates. Repeated host steps show a rough estimate based on a completed run; other steps report that an estimate is unavailable. Retry, sign-in and user-action messages stay separate from the JSON result.

- Install Claude Code’s project skills and workflow wiring without replacing a direct, safe `.claude/skills` alias. Preserve unrelated hooks and host permissions on reinstall.
- Default new projects to one `AI_Codex/` ledger. Keep existing valid paths and make headless knowledge discovery a separate opt-in.
- Use the installed knowledge launcher and surface verified remaining bootstrap tasks at startup and before project requests while verified setup remains pending. Live first-request completion on Claude Code is not yet qualified. Installer results distinguish installed files, saved configuration, and live verification.
- Offer Azure Boards as a tracker. Setup and previews use scoped reads. The same Ready and native Start checkpoints can advance an existing Azure Story after separate approvals, without creating a local copy. Without an explicit Ready state mapping, UPF records approval on the current Backlog state instead of writing an Azure state the project may not have. Approved Azure draft publication can hand off to the project's existing connector and verify the returned IDs and exact specs. Closeout checks the applied review and actual Git delivery before closing the same Azure Story. Arbitrary tracker writes remain unsupported.

### Workflow fixes

- Resume the approved Discovery revision into native Agile drafting, and use the existing Agent Continuity journal to recover the last verified step. Publication and implementation still require separate approval.
- Allow standalone Features and User Stories. Tasks still require a correctly typed parent.
- Open the Codex Discovery card only for an actual pending choice. Use project theme, components and breakpoints before creating visual mockups.

### UPF-5 checkpointed delivery

- Resume the exact approved Discovery revision and hand it directly to native Agile drafting. Standalone Features and User Stories are valid; Tasks require a Story parent.
- On Linux/Codex, auto-install the pinned stock Codex Workflows runtime for projects using tracking and implementation. Codex Workflows owns the native Markdown tracker, implementation planning, and lifecycle operations. Existing approved local work can be migrated with verified owner evidence; UPF supplies references and records only delivery boundaries.
- Preview and approve the exact local publication batch, read back real parents and specifications, reject stale or conflicting evidence, and recover a lost create or Start response without duplicating work.
- Verify the same Story and its requirements, file inventory, review and actual local delivery before closing it. GitHub squash delivery is not inferred from local commit ancestry.
- Fetch the current delivery state without mutating it using `fetch-state`. `next-state` records one verified boundary with a durable receipt, or returns an actionable failure; repeat requests do not recreate work. A receipt applies only to its exact recorded state.

### Added

- Ship the on-demand `continuity-reconcile` skill in Codex, Claude Code and Cursor inventories, with a no-write preview, separate approval and receipt-based apply guidance.

### Fixed

- Review setup accepts PR and tracker capabilities explicitly marked unsupported, allowing the installer handoff to finish without inventing provider bindings.

- Replaced host-CLI plugin installation (`codex plugin add`, `codex app-server`, `claude plugin marketplace add`, `claude plugin install`) with deterministic, spec-driven project-local materialization (`.agents/skills`, `.codex/hooks.json`, `.claude/skills`, `.claude/settings.local.json`) recorded in `.agent-plugins/host-specs.json` so installs succeed offline, without LLM quota, without global `~/.codex` / `~/.claude` mutation, and without host CLIs on `PATH`; added `pnpm specs:verify` (PR CI) and `pnpm specs:check-upstream` (scheduled drift check).
- Enforced Agent Plugins v1.0.0 manifest-first rejection in `loadPluginRoot`, pre-assembled release distribution `skills/` with stamped `plugin.json` version so `.upf-tools/distributions/<version>/` has zero raw `{{...}}` templates, and standardized project-local skill naming to collision-free kebab-case identifiers.
- Interactive setup checklists toggle `All` with `Space` and no longer prompt to install host CLIs.
- Command and headless discovery failures preserve bounded stderr diagnostics instead of hiding the root cause.
- Knowledge setup creates configured `docsRoot`/`vaultRoot` directories, installs the cross-platform `.upf-tools/bin/maks` launcher, references it in `QUERY_GUIDE.md`, and wires MAKS lifecycle hooks into `.codex/hooks.json` (Codex) and `.claude/settings.local.json` (Claude Code).
- Discovery exposes BMad's 5 agent persona skills (`bmad-agent-analyst`, `bmad-agent-architect`, `bmad-agent-dev`, `bmad-agent-pm`, `bmad-agent-ux-designer`) alongside `bmad`, `bmod-core-tools`, and `bmod-method`.
- Discovery installs BMad's `bmad`, `bmod-core-tools`, and `bmod-method` support skills, initializes the project `_bmad/` runtime (`resolve_customization.py`, `resolve_config.py`, `config.toml`) during dependency setup, checks `_bmad/` readiness, and prohibits silently downgrading blocked skills to shallow ad-hoc searches.
- Codex `host-discovery` verifies UPF-owned marketplace plugins (`<plugin>@upf-project`) and repo-scoped bare skills without false-positive `active-skill-drift` failures from unrelated global skills, and names exact drifting skills and paths when real drift occurs.
- Headless knowledge discovery uses subcommand-first `query.py` invocations (`catalog --project ... --root ...`, `curate --project ... --root ...`) and accepts host CLIs at or above the minimum pinned semver version.
- `configureKnowledge` preserves `documentMode`, `docsRoot`, and `vaultRoot` while scaffolding missing `manifest.md`, `QUERY_GUIDE.md`, and `glossary.md`; discovery readiness and `knowledge-discover` / `project-bootstrap` no longer overwrite `project-knowledge.json` with `query.py setup` and enforce thorough five-tier curation standards.
- The one-command installer requests GitHub release metadata as JSON, fixing the HTTP 415 failure when resolving the latest release (AGE-109).

### Changed

- Claude Code payloads now pass Claude Code's own validator with no warnings. Portable plugin manifests may declare an `author` and a `license`, which the Claude payload carries; the payload no longer names component folders Claude Code finds by default; and each project's marketplace has a description. `pnpm payloads:verify` runs `claude plugin validate --strict` on every Claude payload, so it needs the Claude Code CLI; CI pins 2.1.318. The framework still installs bundles from earlier releases. A framework CLI from before this change reports new bundles as having unknown manifest fields, so install a new release with its own CLI (AGE-133).

- The complete installer can set up Codex and Claude Code in one run. The wizard uses arrow keys, Space, All, `a`, and Enter, with numbered prompts as a fallback. It asks for consent before adding private Python or running headless discovery and shows a setup summary before applying changes. The report separates shared and per-host results and lists verified hand-offs for `project-bootstrap`. Exit codes are `0` for completed checks, `2` for pending hand-offs or user action, and `1` for a stop or preserved conflict. Pass `--strict` to treat `2` as a failure in CI. AGE-116 · [CI example](docs/vendor-payload-installation.md#automation-and-local-files)

- Installation now offers a one-command shell launcher and terminal wizard that collects missing choices, reuses saved settings, confirms the proposed changes and builds its setup plan internally. Explicit plan-file input remains available for automation; all setup uses the existing bootstrap. Release assets include `install.sh` and its checksum. Empty local trackers can be verified without creating a test item. New Linear selections resolve names through the existing connector (AGE-108).

- Complete release distributions now include the working CLI with production Node dependencies, all five pinned dependency repositories and licenses, canonical plugin sources/lock and the knowledge runtime. `install.mjs` installs a verified archive and invokes existing bootstrap from it (AGE-107). Installed distributions resolve dependencies locally and fail on missing/modified bundled content without fetching plugin repositories. Development checkouts retain their existing fetch capability.

- Host payloads are no longer committed. The repository keeps one copy of each plugin, its source under `plugins/`; `packages/adapter-*/payloads/` is git-ignored build output (AGE-104).
- Pushing a `v*` tag runs `.github/workflows/release.yml`, which builds every shipped plugin for Claude, Cursor and Codex and attaches `<plugin>-<host>.bundle.json.gz` assets plus `SHA256SUMS` to the GitHub release; tags with a suffix such as `-rc.1` publish pre-releases.
- `agent-plugin install <plugin> --version <version> --vendor <host> --target <dir>` downloads the release asset over HTTPS (with a timeout), checks it against `SHA256SUMS` and every digest inside it, then installs it. `install --source <plugin-directory>` builds the payload from a source directory for development. Each release asset carries a build provenance attestation.
- The release workflow publishes only tags shaped like `v0.2.0` or `v0.2.0-rc.1` that are on `main` and pass the full CI suite; it can be run by hand to publish an existing tag again.
- `pnpm payloads:verify` now generates the payloads and checks the build is deterministic and valid instead of comparing against committed copies; `pnpm release:assets` packs and round-trips the release assets. CI runs both on every pull request. The `cli.payload.missing` and `cli.payload.drift` install errors are gone, and payload digests are no longer pinned in the documentation.

### Breaking

- `install <plugin-directory> --vendor --target` is now `install --source <plugin-directory> --vendor --target`; a plugin name without `--version` fails with `cli.arguments.mode`.
- `runInstallCommand` always returns `Promise<number>`, and `InstallCommandRuntime.resolve` takes one `BundleSource` (`{ kind: "release", plugin, version, vendor }` or `{ kind: "source", root, vendor }`) and returns a promise.
- `resolveShippedBundle` is replaced by `resolveSourceBundle` in `packages/cli/src/bundle-source.ts`.
- The adapter packages no longer export `claudeShippedBundle`, `codexShippedBundle`, `cursorShippedBundle` or the `*_SHIPPED_HELLO_WORLD` constants, and no longer publish `payloads/`.

### Added

- `pnpm architecture:verify` verifies workspace dependency policy, detects cycles and prohibited imports and effects, and reuses the existing workflow contract and law checks. GitHub requires **Architecture fitness** on protected main and runs the same checks before release publication (AGE-249).

- `@agent-plugins/compiler/railway`: `andThen`, `andThenAsync`, `failureOf`, `fromDiagnostics`, `sequenceResults`, the `resultListMonoid` and `isRecord`.
- `buildVendorBundle` in `@agent-plugins/workflows` builds one host's bundle from a source directory in memory and reports a missing directory as `release.source.unreadable`.

## M4 Vendor Payload Compiler & Transactional Installer

### Added

- Deterministic `@agent-plugins/compiler` contracts for canonical plugins, vendor bundles, file digests, install plans, installed records, journals, and result envelopes
- Claude, Cursor, and Codex adapter packages with schema evidence, shared conformance coverage, and verified adapter-owned `hello-world@1.0.0` payloads
- `@agent-plugins/installer` transactional install engine with target locks, same-filesystem staging, durable journals, exact rollback, installed-record verification, stale owned-file cleanup, and unchanged reinstall detection
- `agent-plugin install <plugin> --vendor <claude|cursor|codex> --target <directory>` as the single shipped-payload install command
- CI and local release evidence for payload drift, bundle conformance, installer rollback, permission failure, lifecycle coverage for all three vendors, documentation command verification, package contents, and provenance placement
- M4 documentation covering canonical authoring, adapter conformance, installation, rollback/recovery, compatibility policy, payload digests, and release notes

## [0.1.0] - 2026-08-09

Initial M1 portable-core release of the Agent Plugins Toolkit.

### Added

- Monorepo packages `@agent-plugins/core`, `@agent-plugins/cli`, and `@agent-plugins/testing`
- `loadPluginRoot` / `inspectPlugin` / `inspectManifest` with structured diagnostics
- v1 portable manifest validation: required fields, npm-style names, `schemaVersion`, closed-field rejection, opaque `extensions`
- Immediate-child Skill discovery with deterministic ordering and missing-`SKILL.md` diagnostics
- MCP `mcp.json` parsing for `stdio`, `streamable-http`, `sse`, and `config-path` transports
- Explicit `${PLUGIN_ROOT}` / `${PLUGIN_DATA}` placeholder reporting on inspected MCP servers
- CLI commands `agent-plugin validate` and `agent-plugin inspect` (path argument or cwd default)
- Reference plugin `plugins/hello-world` and validate/inspect fixtures under `fixtures/`

### Safety

- Validation and inspection stay filesystem/JSON-only: no plugin script execution, no MCP process spawn, no remote connections
