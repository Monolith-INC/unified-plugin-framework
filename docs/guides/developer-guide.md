# UPF developer guide

> Developer-facing source-backed guide. Source baseline: `d844975a1c20ff6a6842a0c4159c0d4c84b799d3` (main after AGE-239).

## 1. Setup and working agreements

Use the primary repository checkout and Node.js >=22 and pnpm 10.14.0 as declared in the root package manifest. Follow `AGENTS.md`, including mandatory functional rules, one ticket at a time and the UPF local tracker. Ticket flow is owned by the installed Codex Workflows Plugin; the local developer runtime is `.upf-tools/codex-workflows-dev/current`. Use the existing UPF fixture and its branch guard for installation and end-to-end checks, never this source checkout.

### Developer workflow runtime

From the UPF source checkout, use Python 3.11 or later and run:

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm setup:developer-workflows
```

The setup command downloads the release pinned by UPF, verifies the archive
digest, and selects the verified runtime under `.upf-tools/codex-workflows-dev/current`.
For offline setup, pass the path to the pinned ZIP as the first argument to
`pnpm setup:developer-workflows`. The same digest check applies.

Wire the host from the installed runtime. Run this with `--target codex`
for Codex and with `--target claude` for Claude Code:

```sh
runtime="$PWD/.upf-tools/codex-workflows-dev/current"
python3 -I "$runtime/scripts/installer/bootstrap.py" \
  --dest "$PWD" --install-dir "$runtime" --target codex
```

On an existing checkout, back up `.codex/hooks.json` for Codex or
`.claude/settings.json` for Claude Code before running the wiring command.
The v0.5.29 installer replaces the target file. Merge its newly generated
Codex Workflows pre- and post-tool hooks into the backup, then put that merged
file back before restarting the host. Replace only the previous Codex Workflows
hooks and the retired UPF hooks that invoke `codex-workflow.py`,
`require-ticket-branch.sh`, or `after-merge.sh`. Preserve all other settings
and handlers, including the UPF single-checkout guard.

Run the wiring command without tracker options to keep the project's tracker
configuration and branch associations. If the local tracker connection points
to an older version of `scripts/integrations/run_local_tracker.py`, update that
path to the installed runtime and keep the other arguments.

If the checkout has no tracker configuration, add `--tracker local_tracker
--local-tracker-storage ignored --scm github` when wiring the first host. In
the generated `.codex-workflows/integrations.json`, set `tracker.root` and the
connection's `--root` argument to `.unified-plugin-framework` before creating
any work items. For new and existing configurations, confirm
`tracker.ticketFlow.enabled` is `true`. A new configuration can use
`{"enabled": true, "baseBranch": "main", "planPaths": ["docs/work-items"]}`
for `tracker.ticketFlow`. Preserve the existing plan paths when upgrading.
When UPF adopts a qualified Codex Workflows release with configurable one-ticket
enforcement, select **Block** in setup and confirm that the saved configuration
sets `tracker.ticketFlow.oneTicketMode` to `block`.
Install the single-checkout guard using the steps below, then trust the project
hooks and restart the host session so it loads the updated wiring.

UPF requires the full checks before pushing a dependency-lock change under
`io.github.monolith-inc.upf/` or to a `pnpm-*.yaml` file. CWP v0.5.29’s generic
hook does not require a local checked commit for changes limited to those paths.

### Recording a combined delivery

When a closed, unmerged ticket PR was incorporated into a different merged PR, review the source PR changes, all subsequent changes to those files, and the merged result before recording the delivery. A PR description or shared history alone does not establish that the intended changes survived. After fetching the relevant commits and `origin/main`, record the exact reviewed revisions:

```sh
python3 .upf-tools/codex-workflows-dev/current/scripts/ticket-flow/ticket-flow.py record-combined feature/KEY-description \
  --source-pr SOURCE_NUMBER --delivery-pr MERGED_NUMBER \
  --reviewed-source SOURCE_HEAD_SHA --reviewed-delivery DELIVERY_HEAD_SHA
```

The record is local to this checkout. The helper rechecks the source PR and branch tip, the merged PR, their ancestry, and the merge on `origin/main` when starting subsequent work. If a revision changes, review it again before recording a new association. Recording delivery does not verify acceptance or change tracker status.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm typecheck
pnpm test
pnpm payloads:verify
```

See [quality gates](../quality-gates.md) for the authoritative checks and [AS-IS architecture](../architecture/as-is.md) for package responsibilities. During implementation run focused checks; before pushing, follow the full verification and review rules in `AGENTS.md`. Do not commit generated vendor payloads or host-specific local config.

### Fixture testing

Use the existing fixture checkout for installation, upgrade, and end-to-end tests.
From the UPF source checkout, start from a clean fixture `develop`, passing the
real issue number and a short description:

```bash
bash scripts/dev-hooks/fixture-test.sh start feature/0123-feature-description
bash scripts/dev-hooks/fixture-test.sh run -- pwd
bash scripts/dev-hooks/fixture-test.sh finish
```

Replace `pwd` with the test command and save the evidence outside the fixture
before finishing. The helper runs the command at the fixture root, verifies
that the branch was started from the fixture's `develop`, and refuses to delete
a branch with unique commits or switch away from uncommitted changes. It never
pushes a branch. [Project rule](../../AGENTS.md#testing-in-the-fixture-project).

### Single-checkout guard

Keep the project in its original folder; select an in-place agent session, not
worktree mode. Install the guard into the primary checkout's Git hooks
directory so it stays available when you switch to an older branch:

```sh
install -m 0644 scripts/dev-hooks/single-checkout.py "$(git rev-parse --git-path hooks)/upf-single-checkout.py"
```

In Codex's project `.codex/hooks.json` and Claude Code's project
`.claude/settings.json`, append this entry inside `hooks.PreToolUse`. Keep all
existing handlers. Replace the example path with the absolute path to the
owner's primary checkout.

```json
{
  "hooks": [
    {
      "type": "command",
      "command": "python3 -B /path/to/primary/checkout/.git/hooks/upf-single-checkout.py"
    }
  ]
}
```

Trust the project hook in the host and start a fresh session. The guard rejects
direct checkout-creation commands and native create/restore calls that reach
the hook. It does not control desktop actions taken before a session starts,
other applications, or commands in an ordinary terminal. Keep new agent
sessions in the existing project folder.

## 2. Choose the correct boundary

| Change | Start here |
| --- | --- |
| Portable manifest/skills/MCP schema and diagnostics | `packages/core/src/index.ts` |
| Canonical model, hashes, bundle verification, adapter contract | `packages/compiler/src/index.ts` |
| Host-specific payload, registration, native question behavior | Relevant `packages/adapter-*` |
| Installer locking, journaling, rollback | `packages/installer/src/index.ts` |
| Typed workflow operations, adapter composition, readiness | `packages/workflows/src/` |
| Project settings and adapter-routed operations | `packages/project/src/` |
| CLI dispatch, acquisition, integration/runtime | `packages/cli/src/` |
| Shared test fixtures | `packages/testing/`, `fixtures/` |

Keep deterministic transformations pure. Return typed results; isolate effects in explicit boundaries and inject them for tests. Use immutable records and ADTs, exhaustive transitions, lawful aggregations and the project's documented functional style. Do not move provider-specific logic into portable contracts.

## 3. Add or change a workflow

1. Identify existing contract and approved requirement; prefer new provider mapping over changing a stable operation.
2. Define the `as const` operation list and derived type/version; implement a frozen `WorkflowAdapter<Operation>` with total, non-empty mappings.
3. Register the adapter in `packages/workflows/src/index.ts`; if adding a workflow, update workflow names in core and relevant manifest/registry checks.
4. Add/update the matching root `skills/<operation>/SKILL.md` template without hard-coded provider names. Use assembly placeholders and existing protocol. If using content-view, retain original source identity, digest, attribution and exact selected content.
5. Declare onboarded dependencies in `plugin.json`. Follow existing upgrade-check and source-binding process; do not invent lock checksums or inherit approval across source versions. Shared plugin sources have separate workflow bindings in lock v2.
6. Add focused contract typechecks, readiness/failure recovery, assembly and binding tests. Run relevant package build/test and existing payload verification. Generated payloads are release artifacts, not committed sources.
7. Document changes and evidence. Deliberate contract version changes require compatibility review; provider swaps alone must not silently alter the contract.

Reference: [ADR-001](../adr/ADR-001-workflow-adapter-interface.md), `packages/workflows/src/adapter.ts`, `assemble.ts`, `lock.ts`, `release.ts` under that package.

## 4. CLI and plugin development

The existing CLI is exposed as `pnpm agent-plugin` after build. Examples (placeholders need real paths):

```sh
pnpm agent-plugin validate .
pnpm agent-plugin inspect .
pnpm agent-plugin adapter-check discovery --framework . --project /path/to/test-project
pnpm agent-plugin install --source . --vendor claude --target /path/to/test-project
```

`adapter-check` needs observed installed/plugin-root facts to pass readiness; an empty test project is not expected to qualify automatically. `upgrade-check` checks candidate plugin roots against the adapter and writes pins; use only approved versions with explicit source evidence. `install --source` is a development-only compilation path. The distribution path acquires verified bundles and keeps installation transactional.

Project operation contract: `packages/project/src/model.ts`, routing through `service.ts`, `settings.ts` and `node.ts`. Avoid direct tracker provider writes from workflow templates. Use the configured project adapter and verify its read-back before reporting success. See [draft publication](../workflows/project-tracking.md#publish-an-approved-draft) for the shared contract. `project describe|status|skill-source|setup|request|bootstrap` are existing CLI families; inspect command-specific docs/source before invoking writes.

## 5. Interaction and persistence

`question-channel.ts` supplies existing question/response/capability contracts. `discovery-next.ts` supplies pure state transitions. `packages/cli/src/discovery-runtime.ts` scopes the host runtime to a project; `question-session.ts` implements versioned-by-filename immutable Discovery records. Add real host-shaped tests and actual live evidence for supported continuations. Do not invent native control support or bypass consent. See [TO-BE](../architecture/to-be.md) for approved evolution; its schema/enforcement proposals are not yet implemented.

## 6. Documentation and release

Current docs and ADRs are authoritative within their recorded scope. Use `docs/work-items/` for plans/specifications. Correct source facts, cite paths and label verification evidence. `pnpm architecture:verify` builds the workspace and checks the dependency policy and workflow contracts. `pnpm specs:verify` checks recorded host specification evidence. See the root `package.json` for the current check entry points.

The repository's release docs helper traverses README/CHANGELOG links and copies Markdown. Source-only guides/diagrams/JSON need explicit packaging treatment if exposed in public release docs. See [integration notes](../architecture/integration.md). Existing CI, release and provenance mechanisms remain in place.

## 7. Verification boundary

A manifest graph is not proof of actual import purity, a passing build is not a live host check, and a checksum is not proof of authenticated origin. Record what was actually run, source commit, version/platform and any deferred verification. See [verification strategy](../architecture/verification-strategy.md).
