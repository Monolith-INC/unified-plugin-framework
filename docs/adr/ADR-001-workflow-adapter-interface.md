# ADR-001: Typed Workflow Adapter Interface

| Field | Value |
| :--- | :--- |
| **Status** | `Accepted` |
| **Date** | `2026-11-15` |
| **Author(s)** | `@theocarranza` |
| **Deciders** | `@theocarranza` |
| **Related Issues / Specs** | [AGE-92](https://linear.app/agentical-monolithics/issue/AGE-92/code-review-workflow-adapter), [Workflow adapter architecture](../work-items/2026-11-15-workflow-adapter-architecture.md) |

> **Decision:** Every workflow's contract is a TypeScript type of its operations, and every adapter is a frozen object implementing the generic `WorkflowAdapter<Operation>` interface, so the compiler rejects an adapter that leaves any contract operation unfulfilled.

> [ADR-009](ADR-009-checkpointed-native-delivery.md) supersedes the transparent substitution assumption for checkpointed native delivery. The typed adapter boundary remains in force; native workflow ownership and replacement qualification are explicit.

## 1. Context

Unified Plugin Framework offers workflows (code review, Discovery, project tracking) built on outside plugins it onboards as dependencies. Each workflow keeps a stable contract with users and agents, and maps that contract onto whichever plugin currently does the work. Replacing a plugin must not change the contract.

The first adapter (code review over the Monolithic Code Review Toolkit) was drafted as skill files plus a loose JSON mapping. Nothing checked that the mapping covered the contract, and the contract existed only as prose.

The inherited toolkit already solves the same problem in the other direction. Host adapters implement the frozen `VendorAdapter` interface in `packages/compiler`; `VENDOR_IDS` is an `as const` list, `VendorId` is derived from it, and a `Record<VendorId, VendorAdapter>` registry makes a missing host a type error.

Plugins mostly offer skills, which the model runs, rather than functions the code calls. An adapter therefore maps operations to plugin skills; it does not wrap function calls.

## 2. Decision Drivers

- The contract must be explicit, versioned and stable when a plugin changes.
- An adapter that misses a contract operation must fail at compile time, not when a user runs it.
- Swapping a plugin must stay local: one adapter object and its manifest entry. No hand-written text anywhere else names the plugin.
- No failure may stop the work without a recovery path.
- Readiness and upgrade checks must be pure functions over an adapter, testable without a host.
- Follow the pattern the codebase already uses for host adapters.
- Functional discipline: immutable data, total mappings, no runtime registration.

## 3. Considered Options

1. **Typed interface with frozen implementations — chosen**
2. **JSON mapping file read at runtime**
3. **Contract in skill prose only**

## 4. Decision Outcome

Chosen option: **Typed interface with frozen implementations**, because the compiler enforces that every contract operation is fulfilled, the contract becomes a reviewable type, and it reuses the `VendorAdapter` pattern already in the codebase.

### The pattern

| Piece | What it is | Where it lives |
| --- | --- | --- |
| `WORKFLOW_NAMES` / `WorkflowName` | The workflows the framework offers, as an `as const` list and its derived type | `packages/core` (manifest validation needs the names) |
| `WorkflowAdapter<Operation>` | The generic interface every adapter implements, plus the pure readiness check. It records how an operation's skills combine (`one-of` or `lead-and-layers`), an optional-skill `catalog`, and the plugins whose skills carry no prefix (`bareSkillPlugins`) | `packages/workflows/src/adapter.ts` |
| `<WORKFLOW>_OPERATIONS` / `<Workflow>Operation` | The workflow's contract: an `as const` list of operation names, its derived type, and a contract version | `packages/workflows/src/<workflow>.ts` |
| `<plugin>Adapter` | A frozen object implementing the interface for one plugin | Next to its contract |
| `WORKFLOWS` | The active adapter for each workflow, typed `Record<WorkflowName, …>` | `packages/workflows/src/index.ts` |
| Contract skill templates | The plugin's own skills: contract text with `{{placeholders}}` and no plugin names | `plugins/unified-plugin-framework/skills/<operation>/SKILL.md` |
| Assembler | Renders each template from the adapter whose contract names it (`assembleSkills`, `assemblePluginSource`) | `packages/workflows/src/assemble.ts` |
| Release | Lists the shipped plugins and builds or verifies each host payload from a temporary assembled copy (`SHIPPED_PLUGINS`, `releasePayloads`, `withAssembledSource`) | `packages/workflows/src/release.ts` |

Each contract operation is a framework skill users and agents invoke. In the plugin's source it is a template: it holds the contract and the guidance, and placeholders where the adapter's details go. At release time the assembler copies the plugin into a staging directory and fills each template from its adapter: which plugin skills carry out the operation, when to use each, and how to recover from each readiness failure. The host payloads are compiled from that staging copy, so the assembled skills exist only in the committed, verified host bundles, never in the plugin source. Installation copies a verified bundle, after checking that its source digest matches a temporary assembled copy of the plugin being installed. This is the inherited toolkit's release-time model: compilation happens before release, never on the user's machine. Host adapters ship only plugin manifests, skills, hooks and MCP configuration, so the assembled skill is how the adapter reaches the agent at runtime.

### Example

The generic interface, in `packages/workflows/src/adapter.ts`:

```ts
export interface PluginSkillRef {
  readonly plugin: string;
  readonly skill: string;
  readonly use?: string; // when to choose it among several
}

export type NonEmpty<A> = readonly [A, ...A[]];

/** Where a plugin records its own knowledge store: a JSON file in the project and the key holding the path. */
export interface PluginKnowledgeStore {
  readonly plugin: string;
  readonly file: string;
  readonly key: NonEmpty<string>;
  readonly setup: string; // the plugin skill that sets it
}

export interface WorkflowAdapter<Operation extends string> {
  readonly workflow: WorkflowName;
  readonly contractVersion: string;
  readonly fulfil: Readonly<Record<Operation, NonEmpty<PluginSkillRef>>>;
  readonly knowledgeStores: readonly PluginKnowledgeStore[];
}
```

A contract and its implementation, in `packages/workflows/src/code-review.ts`:

```ts
export const CODE_REVIEW_OPERATIONS = Object.freeze(["review-task", "review-story", "review-feature"] as const);
export type CodeReviewOperation = (typeof CODE_REVIEW_OPERATIONS)[number];
export const CODE_REVIEW_CONTRACT_VERSION = "1.0.0";
export type CodeReviewAdapter = WorkflowAdapter<CodeReviewOperation>;

const TOOLKIT = "monolithic-code-review-toolkit";
const toolkit = (skill: string, use?: string): PluginSkillRef =>
  Object.freeze(use === undefined ? { plugin: TOOLKIT, skill } : { plugin: TOOLKIT, skill, use });

export const reviewToolkitAdapter: CodeReviewAdapter = Object.freeze({
  workflow: "code-review",
  contractVersion: CODE_REVIEW_CONTRACT_VERSION,
  fulfil: Object.freeze({
    "review-task": Object.freeze([toolkit("review-task")] as const),
    "review-story": Object.freeze([
      toolkit("review-story-preflight", "Before the pull request exists: reviews the story branch and reports findings only."),
      toolkit("review-story-postflight", "Once the pull request is open: reviews the remote diff and posts review comments; confirm before posting."),
    ] as const),
    "review-feature": Object.freeze([toolkit("review-feature")] as const),
  }),
  knowledgeStores: Object.freeze([
    Object.freeze({ plugin: TOOLKIT, file: ".monolithic-code-review/sources.json", key: ["knowledge", "root"] as const, setup: "review-setup" }),
  ]),
});
```

Each of these is a compile error: leaving out `"review-feature"`, adding an operation outside the contract, an empty list for an operation, a workflow name outside `WORKFLOW_NAMES`, and a `WORKFLOWS` registry that misses a workflow. `packages/workflows/test/contract.typecheck.ts` proves the first four.

### Rules

1. A contract changes only by a deliberate `contractVersion` bump. A plugin upgrade or replacement never changes it.
2. Contracts and workflow names are `as const` lists with derived types, so each is written once.
3. Adapters are frozen data. They hold no state and perform no I/O.
4. `fulfil` is total and non-empty over the contract, enforced by the type.
5. A plugin that keeps its own knowledge store declares where in `knowledgeStores`. Readiness requires every such store to equal the project's store.
6. Every plugin an adapter references is declared in the framework manifest's `onboardedPlugins` for that workflow. A declaration's `adapter` accepts the legacy workflow string or a nonempty list of distinct workflows sharing one plugin source/version. Names remain unique.
7. Readiness is a pure function over an adapter and observed facts. File and host reads happen at the command-line boundary, through injected effects.
8. Contract skills in the plugin source are templates and never name a plugin; a test enforces it. The assembler fills them from the adapter at release time, and the payloads are generated from the source at release time (AGE-104), so no shipped copy can drift from it.
9. Every readiness failure carries a recovery action: run a skill and continue, or ask the user for the one thing only they can do. No failure stops the work without a recovery path.
10. Share code between adapters only once two adapters exist and show what they have in common. Discovery's needs moved three fields into the shared shape: `composition`, `catalog` and `bareSkillPlugins`. Code review uses `one-of` for its review skills and an operation-scoped catalog entry for the on-request walkthrough. A catalog entry may list supporting files that become part of its lock binding. The mapping digest covers the whole adapter, so a new field can't be left out of it.
11. Every plugin an operation or the standard catalog uses is required for readiness. An on-request companion is verified against its pin only after acceptance. The full adapter mapping still covers both sets of dependencies.
12. When native conductors cross the project's responsibility boundary, `content-view` reuses reviewed public excerpts instead of invoking them. Its optional `contentViews` field carries contributing plugin/skill, source path, full source digest and selected content; optional `protocol` supplies workflow-specific instructions through `{{protocol}}`. The mapping digest covers these fields; binding additionally checks every consumed source file, including shared references and attribution. Uses include [project tracking](../workflows/project-tracking.md) and [implementation](../workflows/implementation.md). Provider actions remain behind project operations.
13. One dependency source may serve several workflows. Lock version 2 records its underlying source identity once and a separate contract/mapping/file-evidence binding per workflow. Legacy version 1 remains readable. Re-pinning unchanged source preserves other bindings; a new source/version must not inherit their approvals. Upgrade and readiness use the same canonical binding view, with an explicit recovery for a mapping that still needs checking.

### Consequences
- **Positive:** Missing, extra or empty operations and unknown workflow names are compile errors. The contract is a type that code review can read. Readiness and upgrade checks are unit-testable.
- **Negative / Trade-Offs:** A new workflow needs a TypeScript change and a template per operation, not just a data file. Swapping a plugin means a new adapter object, its manifest entry, a new pin from `upgrade-check`, and `pnpm payloads:build` to rebuild the host bundles; verification catches a forgotten rebuild or re-pin.
- **Follow-Up Actions:**
  - [x] [AGE-70](https://linear.app/agentical-monolithics/issue/AGE-70/pin-onboarded-plugin-versions-and-check-upgrades-against-adapter-tests): use the adapter readiness check as the upgrade gate. The plugin side of readiness, `checkPluginBinding`, gates `agent-plugin upgrade-check`, which pins each plugin in `onboarded.lock.json`. The assembler writes each pinned version into the assembled skills' readiness step.
  - [x] [AGE-94](https://linear.app/agentical-monolithics/issue/AGE-94/repair-agent-for-severe-workflow-failures): repair agent (`repair-workflow`) for failures that cannot recover automatically.
  - [ ] [AGE-95](https://linear.app/agentical-monolithics/issue/AGE-95/install-any-plugin-through-the-host-adapters-not-just-hello-world): package the framework plugin, with its generated skills, through the host adapters.
  - [x] [AGE-93](https://linear.app/agentical-monolithics/issue/AGE-93/discovery-workflow-adapter-superpowers-and-bmad-method): implement the Discovery contract with this pattern, then extract anything the two adapters share. See [the Discovery workflow](../workflows/discovery.md).

## 5. Pros and Cons of Options

### Typed interface with frozen implementations
- **Good:** Compile-time completeness; explicit, versioned contract; matches `VendorAdapter`; pure and testable.
- **Bad:** Changing an adapter needs a rebuild.

### JSON mapping file read at runtime
- **Good:** Adapters can change without a rebuild.
- **Bad:** Completeness is checked only at runtime, the contract has no type, and it duplicates validation the compiler gives for free.

### Contract in skill prose only
- **Good:** Nothing to build.
- **Bad:** Nothing can check it. Readiness and upgrade checks have no data to work from.

## 6. Links & References

- [Workflow adapter architecture](../work-items/2026-11-15-workflow-adapter-architecture.md)
- [Code review workflow](../workflows/code-review.md)
- `VENDOR_IDS`, `VendorAdapter` and its registry: `packages/compiler/src/index.ts`
- Host adapter implementation: `packages/adapter-claude/src/index.ts`
