# Code review workflow

Review work against its requirements and the project's recorded decisions, at three points in the lifecycle. The design follows [ADR-001](../adr/ADR-001-workflow-adapter-interface.md).

## Contract v1

What users and agents rely on. It changes only by a deliberate contract version bump.

| Operation | Framework skill | When |
| --- | --- | --- |
| `review-task` | `skills/review-task` | A small unit of work is complete, before committing or handing off |
| `review-story` | `skills/review-story` | A user story is finished: pre-flight before the pull request, post-flight once it is open |
| `review-feature` | `skills/review-feature` | A whole feature is complete |

The skills in `skills/` are templates: they hold the contract and name no plugin. The assembled skills also name the toolkit version pinned in `io.github.monolith-inc.upf/onboarded.lock.json`, so a user running a different version hears about it once; assembly fails if a mapped plugin has no pin. The contract type is `CodeReviewOperation` in `packages/workflows/src/code-review.ts`. When the plugin is packaged, the assembler fills each template from the adapter below; the assembled skills ship in the host bundles.

## Current adapter

`reviewToolkitAdapter` fulfils the contract with the [Monolithic Code Review Toolkit](https://github.com/Monolith-INC/monolithic-code-review-toolkit), declared in the framework manifest as `^0.6.0` and pinned at `0.6.0` in `io.github.monolith-inc.upf/onboarded.lock.json`:

| Operation | Toolkit skills |
| --- | --- |
| `review-task` | `review-task` |
| `review-story` | `review-story-preflight`, `review-story-postflight` |
| `review-feature` | `review-feature` |

### On-request walkthrough

After story postflight, the agent offers an interactive HTML walkthrough once for the same pull request. A project-local receipt preserves that decision across chats. If you accept, the agent verifies the pinned [PR Review Canvas](https://github.com/Monolith-INC/pr-review-canvas) assets and renders the review locally using evidence from the configured provider. Ordinary review setup requires only the review toolkit and shared project knowledge. Complete distributions include the companion for on-demand use. Comment posting still requires its own confirmation.

## Readiness and recovery

Each step is checked in order. A failing step never just stops the review: it carries a recovery action, which the skill takes before continuing.

| Step | Fails when | Recovery |
| --- | --- | --- |
| Declared | The framework manifest does not declare the plugin for `code-review`, or declares a range other than `x.y.z`, `^x.y.z` or `~x.y.z` | Ask the user to reinstall the framework, or fix the declared range; this is a packaging problem |
| Installed | The plugin is missing, or not enabled in the session | Ask the user, in one line, to install and enable it for this host; continue once it is |
| Installed: range | The installed version is outside the declared range | Ask the user to install a version inside it; adopting a newer one means widening the range first, then `upgrade-check` |
| Installed: pinned | The installed version or content checksum differs from the lock, the plugin is not pinned, or the contract or mapping changed since it was pinned (`adapter-check` only) | Same version, different content: reinstall the pinned release. Another version: install the pinned one, or check it with `upgrade-check` and commit the lock |
| Bound: skills | The installed version lacks a mapped skill, or the `review-setup` skill the store recovery relies on | Ask the user to install a version that provides it |
| Bound: project store | `project-knowledge.json` (or legacy `.project-knowledge.json`) has no `knowledgeRoot` | Run `setup-project-knowledge` with its defaults, then continue |
| Bound: shared store | `.monolithic-code-review/sources.json` does not set `knowledge.root` to the project store (the toolkit reads only its own setting) | Run `monolithic-code-review-toolkit:review-setup`, point it at the project store, then continue |

Problems no recovery action can fix hand over to the `repair-workflow` repair agent ([AGE-94](https://linear.app/agentical-monolithics/issue/AGE-94/repair-agent-for-severe-workflow-failures)).

From a checkout, check readiness with:

```sh
pnpm --filter @agent-plugins/cli exec agent-plugin adapter-check code-review \
  --framework . \
  --plugin-root <installed-toolkit>/plugins/monolithic-code-review-toolkit \
  --project <project>
```

It prints `{"ok":true,...}` and exits `0` when ready. Otherwise it prints the failing step, the reason and the recovery action, and exits `1`. Invalid arguments, an unknown workflow, or configuration it cannot read (a missing or broken manifest, a folder that is not a plugin, invalid JSON) print the problem and exit `2`. When `--framework` is omitted, the installed framework root is used; `--help` prints the usage.

For a source checkout, check the companion after acceptance with `agent-plugin adapter-check code-review --companion pr-review-canvas --framework . --plugin-root <pinned-pr-review-canvas>`. The command returns the verified source path on success. An installed complete release can use its bundled source without `--plugin-root`.

## Pinning and upgrading the review plugin

The lock pins each onboarded plugin's exact version and content checksum, together with the adapter, its contract version and a digest of the contract version and mapping. The compiler's source digest covers canonical plugin data including the manifest and each `SKILL.md`. The code-review adapter additionally pins the canvas assembly script, template, CSS, and renderer by file digest. To move to a new toolkit release, check out that release and run:

```sh
pnpm --filter @agent-plugins/cli exec agent-plugin upgrade-check code-review \
  --framework . \
  --plugin-root <candidate-toolkit>/plugins/monolithic-code-review-toolkit \
  --plugin-root <pinned-pr-review-canvas>
```

It runs the plugin side of readiness against the candidate: declared with a supported range, installed inside it, no new content under the version the lock already pins, and every mapped skill present. When all pass it writes the new pin and exits `0`; commit the updated lock. When one fails it prints the step, the reason and the recovery, leaves the lock unchanged, and exits `1`. Invalid arguments, unreadable plugins, two plugin roots for one plugin, or a lock it cannot write exit `2`. A release outside the declared range needs the range widened in the manifest first. A changed contract version or mapping also needs `upgrade-check`, because the lock records what it was checked against; a test fails until it is re-pinned.

## Replacing the review plugin

Write a new `CodeReviewAdapter` that maps each operation to the new plugin's skills and records where that plugin keeps its knowledge store, if anywhere, with the skill that sets it. Declare the plugin in the framework manifest, pin it with `upgrade-check`, run `pnpm payloads:build` to rebuild the host bundles, and run `adapter-check` against it. The templates, the contract and the skill names users invoke stay the same.
