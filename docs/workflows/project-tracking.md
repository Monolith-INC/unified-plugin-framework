# Project tracking

The local Codex delivery journey uses the pinned Agile Backlog Toolkit (ABT) **0.16.2**, commit `de47bbb9fb886fe5971e76448688bc6cd978c176`, and native Codex Workflows (CWP).

```mermaid
flowchart LR
    D[Approved Discovery design] --> B[BMad named requirements]
    B --> A[ABT refine-backlog]
    A --> R[Native review component]
    R --> A
    A --> P[CWP batch publication]
    P --> W[CWP write-spec]
    W --> S[CWP readiness and Start]
```

## Ownership

- BMad owns named requirements and their stable IDs. UPF passes the exact approved artifact to ABT.
- ABT owns decomposition, draft and refined work items, validation, Task selection and initial implementation plans. The native `refine-backlog` MCP tool presents its own review component, interprets decisions, and resumes from artifact maturity. UPF does not request a second refinement review.
- CWP owns the local Markdown tracker and native batch publication. UPF passes the complete ABT tree and exact artifact bytes using stable request keys. CWP owns duplicate detection, approval digest, writes, and read-back. Native local ABT drafts stay outside the live tracker board.
- CWP owns implementation planning, readiness, Start and implementation. Refine the ABT plan at the same file path; preserve the original content. For a multi-Story source, BMad prepares scoped named requirements for each Story before native CWP planning verifies readiness.
- UPF owns only the delivery transition and returned references. It never interprets the native artifact content, validates the work-item template, or decides the Story's internal progress.

## Fresh local Codex handoff

After the accepted design, use the existing Discovery continuation. Complete `prepare-requirements` through the native BMad skill. The next handoff is `prepare-native-backlog`, with the exact native tool arguments. Invoke that tool and let the user use its native UI. On completion, call `next` for the same session.

The read-only native inspector checks the same source and staging scope. Do not regenerate if it reports incomplete or blocked: follow ABT recovery. Once complete, CWP previews the same batch; the single native publication approval binds its exact digest and destination. Call `next` again after that approval. A verified publication advances to implementation planning, not Ready. Select an existing Story if the tree contains several. When CWP reports missing `requirements`, UPF returns `prepare-scoped-requirements` with the pinned BMad skill, exact approved source revision, selected Story, and native CWP registration/read-back contract. Follow that owner and retry the same `next`; do not repeat Discovery, refinement or publication approval. Once the scoped artifact is registered, the next action is CWP `write-spec`. Its technical specification and same-file plan require the native review and read-back before CWP returns the Ready preview.

The project keeps a single visible tracker board; ABT's staging files are native artifacts, not a competing tracker. The installer registers the pinned native MCP server with the selected local project context. Historical recorded framework previews remain recoverable using their original exact transport. The native refinement staging is independent of tracker selection. Native CWP batch publication is qualified for the local Markdown board; if a selected provider does not support the batch, retain the approved native outputs and report that publication limitation. Never switch a remote tracker.

## Other existing entry points

| Operation | Native Agile role |
| --- | --- |
| `enrich-work-item` | Fill gaps in an existing item |
| `validate-artifact` | Check the native template |
| `decompose-backlog` | Derive correctly parented children |
| `split-story` | Split oversized Stories |
| `generate-breakdown-work-items` | Produce a plan and Tasks |
| `track-amend` | Apply agreed corrections |

Original dependency records remain authoritative. The reviewed content view is retained for existing independent operations and historical receipts. Neither is the fresh refinement driver.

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
