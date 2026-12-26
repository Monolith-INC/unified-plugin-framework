---
name: track-from-design
description: Use for planning requests from an approved design or work item — turn it into enriched, validated work items, durable implementation plans under artifactsPath, and atomic tasks before implementation approval. Part of Project tracking contract v1.
---
{{generated}}

# Track from Design

Start from the approved design or an existing approved work item. If approval is missing, prepare the design and request approval through the appropriate discovery mode before publishing derived scope. Use the smallest useful artifact set; do not require a full document ladder for a small deliverable.

{{readiness}}

## Generate drafts from an approved design

Use Discovery to verify the current design before handing it to the toolkit. Call `upf_discovery_entry` with the project, `operation: "next"` and the design's saved session ID, without an event. Pass the host chat ID in `chat` when the startup orientation supplies it. If only a linked work-item reference is available, use `operation: "entry"` with that reference. For the installed CLI fallback, run `node .upf-tools/bin/agent-plugin question route <json>` from the project root and omit the `project` field. If you supply `project` to either entry point, use the absolute project root (for example, the output of `pwd -P`), not `.` or another relative path. If the session or linked reference is unknown, ask for it.

```sh
node .upf-tools/bin/agent-plugin question route '{"operation":"next","session":"<saved session ID>"}'
```

If `next` returns a `workflow` result, continue at its verified step instead of requesting design approval again. For `publication-approval`, show its exact preview and ask only for publication approval. For `apply-publication`, use the returned exact command and arguments: consent is already saved, so neither edit the proposal nor ask again. A published Story is not a completed refinement. While the returned stage is backlog refinement, hand control to the native Agile skill; while it is publication, follow only the returned publication action. Enter Codex Workflows implementation planning only after verified refinement publication. Otherwise, begin drafting only when the response contains a `prepare-work-item-preview` handoff for the requested design. If the user supplied a file, first read its current receipt with Discovery's `operation: "design"` and verify that its revision matches the handoff revision and its designPath matches the handoff title. Follow the returned handoff instruction with its verified content and revision. For a fresh approved-design handoff, follow the original pinned Agile skill as the conductor. Discuss the smallest adequate work-item tree with the user before drafting; preserve their decision. Read each native skill from the exact staged dependency path returned by the handoff. The framework preview procedure below is a tracker transport only; use it for the selected local tracker when the native skill has produced the files, or to resume an existing recorded preview. Do not substitute its drafting or refinement sequence for Agile. If the design changed, approval is pending, or the response has no matching handoff, follow Discovery's review or recovery in this chat and wait for fresh approval before generating drafts.

## Resume an existing framework preview

Treat the result as a raw generator draft. Apply the generator’s raw-draft checks here; use the canonical enriched body and its checks only in `enrich-work-item`. Preserve the structural headings required by the installed raw contract (for Agile Backlog Toolkit 0.13.0, `## Requisitos` and `## Critérios de Aceite`) even when the body prose is in another language. Do not translate these validation keys.

Identify the installed Toolkit package and version before drafting and use that version's actual skill and checker contracts. Show the complete raw draft and its spec for feedback before enrichment; once the user is happy, preserve its exact Markdown bytes in .upf-tools/staging and continue native enrichment. Show the complete refined artifact before publication, not only a summary. Keep native validation, sizing, hierarchy, and requirement coverage as separate evidence, with checker version, input and output. Map every parent requirement to the proposed Stories and identify scope without a parent anchor. Do not claim an unavailable or incompatible checker passed.

Before any publication, search the configured destination using its supported duplicate search, follow every cursor and inspect ambiguous matches. If the search is incomplete, missing or ambiguous, stop the affected write. Never infer that an unpublished local draft is a tracker item.

After separately approving and publishing the Feature, read it back with its body, revision, parent and artifacts. Only then use the installed decomposition skill. Show the proposed Story split, dependencies and coverage, and wait for an explicit approval of that exact split before drafting Stories. Show each complete refined Story and its separate sizing, validation and coverage evidence before requesting that Story's own publication approval. A Feature approval, split approval, or approval for another Story does not authorize its publication.

### Plan an unpublished hierarchy

Before handing local children to native drafting, save the proposed hierarchy as a local JSON file under the accepted artifacts folder. Use the `approval.session`, `approval.instance`, and `revision` from the verified handoff. Each item has a stable `ref` such as `draft:task-totals`, a `kind` (`epic`, `feature`, `story`, or `task`), a `title`, and a `parent` referring to the immediate draft parent. Use `null` for a root permitted by project policy; do not use it to bypass native prerequisites.

```json
{
  "session": "<saved session ID>",
  "chat": "<host chat ID if available; otherwise omit>",
  "instance": "<saved approval instance>",
  "revision": "sha256:<approved design revision>",
  "items": [
    {"ref":"draft:daybook","kind":"epic","title":"Improve visibility of Daybook task activity","parent":null},
    {"ref":"draft:task-totals","kind":"feature","title":"Show active and completed Daybook task totals","parent":"draft:daybook"}
  ]
}
```

Run `node .upf-tools/bin/agent-plugin project draft-tree --input <proposal.json>` from the project root. Continue only on `value.kind: "draft-tree-checked"`. This checks draft references and kinds against the current approval and records the checked proposal path and digest in the existing Discovery session. When native drafts and specs exist, include their exact project-relative paths in `files`, keyed by draft ref (see the publication shape below), and check the same proposal again. Discovery `next` returns the saved proposal, missing references or the native continuation, not a second draft-generation request. This does not check native document rules, approve publication, or turn a provisional reference into a tracker ID.

For a user-approved **local draft only**, UPF provides the original generator's Phase 0/1 parent context. Match the checked parent to one existing local Markdown draft under the accepted artifacts folder: verify its exact title and work-item kind and ensure it has no published provider ID. Read the draft’s body, links and acceptance criteria for the native generator, and explicitly label its typed reference as provisional. If the artifact cannot be identified uniquely or disagrees with the checked parent, stop. Use the existing generator’s spec blueprint, raw draft body and native checks; the only substitution is reading the checked local parent instead of looking it up at a provider. A date or other native-approved non-provider filename prefix is not a provider ID. Keep the draft reference, parent artifact link and approved design revision in the spec as provenance, not in `provider_id` or `parent_id`.

If a hard native check still requires a provider ID, report the blocker and keep the proposal unpublished. At separate, authorized publication, use real IDs and check the hierarchy again. Do not send a draft reference to provider lookups or publish a placeholder to proceed.

### Publish the approved draft

Stop here for user review. Before previewing UPF publication, follow native `enrich-work-item` and read the `validate-artifact` contract. The preparation command runs the native validator on the enriched draft; do not run a separate validation merely to collect stdout. Use the pinned validator’s numeric local draft prefix when required. It identifies the draft sequence only. Include a `files` object in the proposal keyed by each draft ref, with project-relative `draft` and `spec` Markdown paths. Run the returned `project prepare-publication --input <review-request.json>` to capture real native validation and produce the saved publication proposal and preview without tracker writes. Use its exact proposal path for subsequent apply or recovery. Show the full proposal, exact body and spec revisions, parent and destination for separate publication approval. Apply the authorized preview with `project draft-publication --input <saved proposal> --approve-digest <preview approvalDigest>` only after the separate publication approval. The keyed create path is qualified for UPF's local tracker only. It creates parents first and independently reads back each real parent and its spec. Preserve the same session and draft refs during recovery and resolve conflicts on those refs. Publication leaves the items in Backlog.

For each new draft ref supply `review[ref].rawDraft` (its preserved project-relative Markdown snapshot under .upf-tools/staging) and `review[ref].evidence` (native Story sizing and coverage, plus any dependencies). The preparation command captures the pinned native validator version, exact refined-body digest and unmodified stdout. Keep existing reviewed entries unchanged; never reconstruct or edit the generated validator evidence. For a Story with a parent, provide `split.material` and `split.approvalInstance` from the recorded decision that showed the exact split, Story title and canonical Feature ID. For Discovery, submit the verified Feature and earlier Stories unchanged plus one new Story. A revised split must preserve published Story references and titles. The separate Epic and Feature hierarchy example supports one approved parent and child together. It cannot include Stories. After showing a publication preview, record a separate confirmation that includes its exact digest, and use Discovery next for the matched `apply-publication` command; the framework verifies the saved decision for the exact digest. An unsupported duplicate search blocks publication.

Use the current Discovery session at completion for both confirmations. Send an `ask-choice` event with `scope` set to `delegated`, a `confirm` question and a safe default of decline. For the split, serialize the canonical parent and proposed titles as JSON, for example `{"featureId":"<verified ID>","stories":[{"ref":"draft:dates","title":"Add due dates"}]}`. Keep those exact bytes as `split.material`. Set the explanation to `Approve Story split:` followed by a newline and the material. For publication use the returned `approvalEvent`, whose explanation is `Approve publication:` followed by a newline and the preview digest. Show the full human-readable review before each confirmation. Use the returned decision instance only for its own purpose.

If Ready needs a format-compatible requirement-ID view, use `question requirements` with the project-relative canonical file and its explicit complete ID list. Review the returned content and source revision before separately approving any publication. This read-only projection changes leading IDs only; it does not publish or alter the canonical source.

If the session already contains a legacy `publication-native-handoff`, verify its existing receipt using the configured provider. New remote publication is unavailable without a supported duplicate search. Never switch destinations to work around that limit. Save the returned IDs as each item is verified. If a write outcome is unclear, reconcile the existing record before continuing; never repeat an uncertain create. Submit the verified IDs with `project publication-receipt --input <same-proposal.json> --receipt <receipt.json>`. Do not continue to Ready from a partial or rejected receipt. Use the same configured tracker, and never invoke unrelated project skills to bypass the flow.

For a local `reconcile-publication` response, retry only the original saved proposal with the same digest and confirmation. The writer checks the existing request key and repairs an incomplete attachment. On any mismatch, stop and show the conflicting item.

### Hand off Ready to Codex Workflows

After initial Story publication, use UPF `next` with the same session and follow the returned backlog refinement state. Only after the native work-item set is complete and published should Codex Workflows handle the returned implementation-planning or Ready step. For `plan-implementation`, load the returned pinned native `write-spec` skill, use the existing plan and linked Story inputs, and submit the full candidate through the returned `implementation-plan-review` event. Do not overwrite the existing plan or publish through the native tracker. Follow the saved `persist-implementation-plan` action without asking again; UPF verifies the canonical revision and tracker artifact before returning readiness. For `story-readiness`, link the accepted `requirements`, `implementation-plan` and `tech-spec` revisions to that Story. List each stable requirement ID followed by a colon in the requirements document and map every ID to its published child Task. Include the exact Story ID, its agreed canonical branch key, the named artifact revisions and the project-relative file inventory in the Ready request. Preview with `project story-readiness --input <ready.json>` so Codex Workflows can determine Ready eligibility. Present the exact preview for Ready approval if it is still needed. If a supplied alias resolves to a different ID, use the canonical `id` shown in the preview in the input when applying or recovering that approval. Apply the authorized preview with its `--approve-digest` and confirm the Ready receipt for that same Story. Start requires separate implementation authorization through `implement-work`.

**Backlog refinement state.** Delegate the selected Story to the pinned native Agile breakdown skill with filesystem destination. Discovery remains complete. Native Agile owns its plan draft, task decomposition, selection and final Task artifacts. Use `refinement-task-selection` only to show and preserve its native several-choice selection; recover the existing selection rather than asking again. Follow the original skill through filesystem persistence and return `refinement-complete` with the existing Story and selected option keys mapped to ready-to-publish Task Markdown paths. **Do not ask Agile to publish or return tracker IDs.** The native artifact set completes refinement. UPF separately returns a publication preview and exact approval; once approved, follow the returned `refinement-publish` event. Do not call another tracker writer, invent request keys, edit approved artifacts, or redraft the Story. Only UPF's verified publication receipt hands the existing Story, Tasks and plan to implementation planning. Ready and Start retain their existing native gates.

Continue with the existing-item planning workflow below only when the user separately requests that work.

## Plan an existing work item

{{protocol}}

{{delegate}}

Size the approved scope: several capabilities suggest an epic, one capability a feature, and one independently deliverable change a user story. Confirm material sizing assumptions with the user and use the project's hierarchy and agreed delivery ceiling. Reuse existing matching work rather than creating another root.

Hand the agreed item and source requirements to the original native generator; do not write an alternative framework draft. Follow the original pinned `enrich-work-item` and `validate-artifact` skills. For an epic or feature use `decompose-backlog` and apply those steps to its children. For an oversized story use `track-split`; for an implementable story use `generate-breakdown-work-items`. Continue until each leaf story has a validated plan and atomic tasks. Reuse the same context and authorization across these steps.

Present the complete tree, coverage report and saved plan files (with their exact paths and status) before publication through the shared protocol. Never ask for implementation approval when a plan exists only as a chat outline; if writing a plan file needs approval, request that write approval explicitly first. Finish with the saved artifact paths, verified item refs, any remaining user decisions and the first implementable task.
