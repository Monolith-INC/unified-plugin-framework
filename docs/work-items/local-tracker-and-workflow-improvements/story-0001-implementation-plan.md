---
type: implementation-plan
feature: FEATURE-0001
story: STORY-0001
skill: generate-breakdown-work-items
language: en
destination: filesystem
status: draft
created: 2026-12-13
---

# STORY-0001 implementation plan

## Outcome

Keep [Manage work from the Markdown board](0001-manage-work-from-the-markdown-board.md) as one story. Deliver the Markdown board, adoption of existing work, and two-way synchronization as three checkpoints. This plan applies the technical specification and implementation plan attached to `FEATURE-0001` and the completion decision attached to `STORY-0001`.

## What the current vault and toolkit support

| What I checked | What it means for implementation |
| --- | --- |
| `AI_Codex/Tickets` has distinct `Backlog`, `Ready`, `Active`, `Done`, and `Canceled` directories. The 26 Markdown notes examined were in `Backlog` and `Ready`, and none had a `status` field. Lowercase directories such as `backlog` and `in_progress` hold separate legacy JSON records. `AI_Codex/` is ignored by Git in this checkout. | Use the existing capitalized folders for UPF's local board. Use the folder as the status authority and handle the lowercase JSON through import. Detect lane path collisions when applying setup on a filesystem that treats case variants as the same path. |
| Existing Markdown uses toolkit fields such as `type`, `work_item_type`, `provider`, `provider_id`, `parent_id`, and `language`. Some notes use a title heading or legacy `key`. Legacy JSON uses `id`, `key`, `parentId`, `state`, `createdAt`, and `updatedAt`. | Use Agile Backlog Toolkit's selected template and map these observed fields during import. Preserve legacy references when issuing a new local ID so link repair can locate the corresponding record. |
| Installed Agile Backlog Toolkit `0.12.1` has no Definition of Done section in its shipped Story, Feature, or Epic templates. The English Story draft with a `## Definition of Done` section added on a scratch copy passed all 15 applicable checks. A second scratch copy using `user-story-0001-…` with a `status` field failed the validator's filename and frontmatter checks. | Keep the existing validation contract for draft files. Add a validation path for managed board files using the toolkit's selected templates, type-and-ID filenames, and lane-derived metadata. Add the Definition of Done section to the managed User Story, Feature, and Epic templates. Verify each template when implementing the change. |
| Existing vault notes have relative Markdown links in both directions and use Obsidian vault-relative links such as `[[Specs/UPF-1-superpowers-handoff-spec]]`. The incoming UPF-19 acceptance-spec link and the ticket's outgoing plan link resolved to existing files. One sampled outgoing architecture link was already broken. | Recompute paths for recognized relative Markdown links and uniquely resolved vault links when a managed ticket moves or changes filename. Preserve labels, aliases, and anchors. Report unresolved or ambiguous references and leave them available for repair. Restrict rewrites to documents in the configured local vault that resolve to the affected path. |

The link check used existing notes and a hypothetical destination path. The tests for actual rename, move, and recovery behavior belong to the board implementation.

## Checkpoint 1 · Run the Markdown board

**Acceptance criteria 1–3.**

1. **Detect and use the board.** Suggest `AI_Codex/Tickets` and the five existing lanes at setup. Confirm the selection, report conflicting ignore or folder settings, and use UPF's approved local-only policy. `Ready` indicates preparation. Implementation approval is a separate step. Preserve the cancellation reason or replacement link when known.
2. **Write records through the selected toolkit templates.** Use `type: ticket`, `work_item_type`, the title, `language`, and a `parent_id` when applicable. Map the current tracker to `provider: local` and its new local ID to the template's `provider_id` or equivalent. Retain the original provider, scope, and identifier separately. Map dates to the selected template, preserving the original creation time and recording the import or update through the template's update metadata. Use the containing lane to determine status and reconcile any status field in the managed-file format from that lane. Offer setup help if Agile Backlog Toolkit is unavailable. On a template change, map or add required fields, reshape existing tickets, and preserve useful unmatched information in linked supporting documents.
3. **Allocate a durable local identity.** Keep one last-issued sequence at the tracker root across work-item types. Display at least four digits. After `9999`, issue `10000`, retain existing IDs and filenames, and compare IDs numerically. Create and reserve IDs safely under concurrency. If disconnected copies issue the same ID, preserve both records and guide reassignment with link repair. An issued ID is never reused.
4. **Reconcile file and lane changes.** A title edit renames the descriptive part of the filename while keeping the ID. On the next tracker action, reconcile a manual lane move and repair recognized links. Use existing UPF-19 relative links and the vault's observed wiki-link format as test samples. Test duplicate note names, path collisions, stale links, and interrupted repair. A manual move to `Done` stays visible while the tracker checks the item's Definition of Done and reports missing evidence.

**Verify in the fixture.** Create tickets concurrently, test `9999` to `10000`, recover a duplicate ID without losing either ticket, move and rename a linked ticket, reshape a template without losing source data, and demonstrate a manual move to Done with missing evidence.

## Checkpoint 2 · Import existing work

**Acceptance criteria 4–5.**

1. **Preview and adopt selected work.** Use the configured tracker adapter for source reads. Preview Markdown, legacy JSON, and configured provider items. Propose Backlog for a statusless draft outside the lanes. Use the Azure timeout draft and report as a preview case. Show changes before merging an existing source match, using provider, scope, and source ID to identify it. A manually imported item without a stable source ID receives a new local ID. Preserve original dates and source identity. Map an unverified Azure Resolved bug to Active and retain the source status.
2. **Preserve relationships and attachments.** Show a Task's Story or Bug parent and sibling tasks during selection. Offer recovery when its parent is unresolved. Copy and link accessible attachments and preserve their source references. Continue with valid selections when another item cannot be imported and record the unresolved item for recovery.

**Verify in the fixture.** Preview each source type and an existing source match. Import a mixed batch with a Story or Bug, tasks, an accessible attachment, and an unresolved item. Verify the retained source metadata, the parent links, and the state of an unverified resolved bug. Confirm live provider read and attachment capabilities before enabling the corresponding import paths.

## Checkpoint 3 · Keep linked work current

**Acceptance criteria 6–7.**

1. **Synchronize supported changes during tracker work.** Link external imports for two-way sync by default. Verify configured provider trigger points, field and state mappings, and available revision information. Preserve unsupported local fields. Queue offline edits and show pending work and conflicts on the ticket. Preserve the local ticket when its source is missing and distinguish confirmed deletion from missing access or connection failure.
2. **Reconcile new tasks, formatting, and completion.** Adopt new source tasks under the linked parent when they have stable IDs. Retain details for recovery when automatic discovery finds a task without one. Mirror supported formatting and give one batch review before bulk external template updates. Apply or propagate Done once the item's own Definition of Done is verified. Keep unverified incoming completion pending. `FEATURE-0002` covers the broader evidence and verification mechanics.

**Verify in the fixture.** Demonstrate edits in both directions, a queued edit retried without duplication, a competing edit, a missing source, and tasks with and without stable IDs. Verify that unsupported local information survives and bulk formatting gets one review. Exercise both a verified Done transition and a pending one. Record any provider operations that could not be verified.

## Review and recovery

Evaluate each checkpoint locally in the existing fixture before carrying proven changes into the owned plugin repositories. Retain original records and pre-migration copies during adoption or reshaping. If a run stops partway, report which items changed and retain pending work for reconciliation. Suspend external writes when sync verification fails. Review the delivered behavior against all seven acceptance criteria and the Story's Definition of Done before marking it complete.
