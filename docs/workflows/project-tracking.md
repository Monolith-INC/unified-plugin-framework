# Project tracking workflow

Turn an approved design into enriched, validated work items, implementation plans and atomic tasks. Resume existing work, preserve accepted scope and publish through the project's configured adapter. The project owns language, tracker selection and artifact locations.

## Contract v1

| Entry or native Agile skill | Outcome |
| --- | --- |
| `track-from-design` | Hand an approved design to the original toolkit to draft work items for review |
| `enrich-work-item` | Fill gaps using the team's template and known source facts |
| `validate-artifact` | Check template, hierarchy and source/AC coverage; repair supported issues |
| `decompose-backlog` | Derive correctly parented features or deliverable stories |
| `track-split` | Split an oversized story while preserving its criteria and source |
| `generate-breakdown-work-items` | Produce an implementation plan and atomic, verifiable tasks |
| `track-amend` | Apply agreed corrections across affected items, plans and tasks |

After Discovery approval, Agile Backlog Toolkit generates raw drafts and specs. Show them for feedback, preserve the raw snapshot, enrich according to the native managed template, and validate only the enriched draft. The user reviews the final artifacts before authorizing tracker publication. Separately requested planning of an existing item can proceed through enrichment, validation, decomposition or splitting, and breakdown. Entry points can also run independently. A small deliverable can begin from one approved design; the workflow does not require a Vision Doc, PRD, UI specification and ADR for every change.

The four native Agile skills are loaded from the exact pinned staged dependency, not compiled as UPF skills. UPF provides context, continuation and the verified tracker transport; the Toolkit conducts its own work. Existing logical operation IDs remain only for binding and recovery compatibility. All entry points share a project context and receipt protocol. Read project settings and the relevant knowledge, item tree and artifacts; reuse accepted facts and completed sections; ask only about material gaps. Use the project's supplied template or an accepted example. Prepare a reviewable change set and a requirement-to-story-to-task coverage report under `artifactsPath`. Existing authorization is sufficient when it covers the proposed writes. Use `project-operations` for every tracker action. Read back the results and save their refs before reporting completion.

On resume, read saved refs and existing children/artifacts first. Resolve uncertain writes by search and read-back before retrying. A failed connection uses the adapter's recovery and retains the draft. Missing project setup invokes `project-bootstrap` through the existing operation boundary. Missing template information or unresolved validation decisions produce a draft with a concrete next question, not another setup process.

## Publish an approved draft

Use the checked proposal and the returned `project prepare-publication --input <review-request.json>` contract. Give each new draft ref its exact raw Markdown snapshot path under `.upf-tools/staging` and its native sizing/coverage evidence. For the native CWP board, the command forwards already validated final artifacts to the native CWP preview gateway and saves the proposal without tracker writes. CWP owns duplicate detection, approval digest, keyed writes and read-back. UPF records the native receipt; it does not interpret historical raw draft titles or invoke another Agile validator. It returns exact draft/spec paths and revisions, destination and preview digest; read those files for the review rather than reconstructing validator evidence. Apply the saved proposal with `project draft-publication --input <proposal.json> --approve-digest <digest>` only after the user approves that preview’s digest. Discovery next returns the exact apply command when it finds the matched saved approval. Do not edit the generated proposal or ask again. Follow the configured adapter’s handoff, if it
returns one; do not choose a different connector or create a substitute item.
Record returned IDs as soon as they are confirmed. If a create is uncertain,
reconcile it through the same adapter before retrying. Complete only after the
same adapter verifies the IDs, relationships and required artifacts.

Publication does not authorize Ready or Start. Use the separate approvals in
the [delivery checkpoints](../architecture/delivery-checkpoints.md#checkpoints-and-evidence).

## Current adapter and reuse boundary

`backlogTrackingAdapter` pins Agile Backlog Toolkit **0.13.0**, published commit `cc29da071fc0cac5277de9cc9ed0d7ed0cb10667`. Its `content-view` composition assembles reviewed public excerpts into the tracking skills. The approved-design entry delegates directly to the original pinned `generate-work-item` skill in `.upf-tools/plugins/agile-backlog-toolkit/source/skills/generate-work-item/SKILL.md`, with its native relative references. The former modified rendering is retired; exact historical bytes are recognized only to safely migrate installed copies. The existing-item planning operations use the reviewed excerpts. Original dependency files are unchanged. Report the installed package and version used; if it differs from the pin or its contract is unavailable, stop the affected handoff and report the discrepancy.

The source selections are in `scripts/build-tracking-content.mjs`; the committed snapshot is `packages/workflows/src/tracking-content.ts`. Each selection names its source file, contributing skill and full normalized file digest. The snapshot supplies sizing, requirement coverage, enrichment, split patterns, atomic-task and amendment guidance, including the upstream MIT license. The team's template and project language take precedence over upstream defaults. Apply a deterministic checker only when its actual input contract fits; report incompatible fixed-template checks separately rather than claiming they passed. The framework's source coverage, parent links and publication results remain required checks.

The templates contain no dependency or provider names. The direct `track-from-design` entry reopens the design through Discovery and follows the returned handoff only after Discovery verifies the current revision. Rendering supplies the shared protocol and excerpts for existing-item planning. Missing content or a missing protocol placeholder fails assembly with recovery instructions.

## Pinning and upgrading

The manifest declares the exact supported toolkit version. The existing plugin reader includes every consumed public source and the license in its checksum, including files outside skill folders. Pins also retain the underlying plugin identity and each reviewed public file digest. Expanding the reviewed file set does not pretend the release changed; changing any previously pinned source under the same version is still rejected. Removed selections retain their pinned source evidence for that release. `upgrade-check` rejects changed source digests until the content view is rebuilt and reviewed; merely re-pinning a new checksum cannot accept changed guidance.

From a built checkout, inspect or adopt the reviewed published toolkit:

```sh
pnpm agent-plugin upgrade-check project-tracking \
  --framework . \
  --plugin-root <published-toolkit-root>
pnpm agent-plugin adapter-check project-tracking \
  --framework . \
  --plugin-root <published-toolkit-root> --project <project-directory>
```

For an intentional upgrade, review the published release and update selections if necessary, then run `node scripts/build-tracking-content.mjs <published-toolkit-root>`. Missing or ambiguous boundaries and provider-specific instructions fail extraction without replacing the committed snapshot. Build the workflow package, run focused content/adapter checks, update the exact manifest version, re-pin with the command above, and run `pnpm payloads:verify`; the next release publishes the rebuilt payloads. Follow the normal review and approval process before publishing.
