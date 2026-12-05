# TO-BE architecture

> Approved target direction; proposed detailed design, not delivered implementation. Consultation baseline: `502b4c2d5b58c781f119bcae0cfb678155900c1f` (`upf-source.zip`).

## 1. Design scope

Preserve the ten current packages, local-first deployment and contract-driven agent execution. Add deterministic governance at development/release time, and strengthen the existing host-neutral decision seam and durable Discovery mechanism. No new mandatory infrastructure or production dependency. Keep vendor-specific effects in adapters; keep pure decisions in the existing contract/application modules. See `diagrams/target-governance.puml` and `decision-continuation.puml`.

## 2. Architecture fitness

The policy, scripts, algorithms and enforcement model are described in [invariants.md](invariants.md). Add root `architecture:verify` and `architecture:generate` commands, plus a CI check on the existing pipeline. The generation command alone writes generated outputs. The verification command builds them in memory or a temporary directory and compares canonical bytes without modifying the checkout. Merge protection is a repository administration step; changing workflow YAML alone does not guarantee enforcement.

## 3. Target guarantees for the existing question response seam

Use existing `DecisionContext`, `QuestionResponse`, `QuestionAnswer`, `NativeQuestionPort`, `chooseQuestionChannel`, `normalizeQuestionAnswer` and Discovery transition logic. Do not introduce a parallel generic workflow engine or require a new package. Start with `packages/workflows/src/question-channel.ts`, `packages/workflows/src/discovery-next.ts`, `packages/adapter-codex/src/question-host.ts`, `packages/adapter-codex/src/discovery-host.ts` and `packages/cli/src/discovery-runtime.ts`.

### Required behavior

| Event | Required target |
| --- | --- |
| Matching valid stable keys / custom | Normalize once, preserve exact custom content, advance only matching continuation |
| Duplicate or stale instance | Ignore; do not repeat effects |
| Unknown or ambiguous option | Reject; ask for the unresolved input safely |
| Dismissal | No consent; retain or pause according to contract |
| Host failure / timeout / interruption | Preserve current decision and offer equivalent fallback |
| No capable channel or reply | `needs-input`; no inferred consent |
| Changed design or approval material | Invalidate prior consent, present current revision and obtain fresh authorization |

### Transition algorithm

1. Load current project-scoped state. Verify state schema, pending decision identity and recorded design revision where applicable.
2. Prepare a channel using the existing capability contract. Prefer native only if it carries the complete required answer; otherwise canvas/text/needs-input according to existing selection rules.
3. Host adapter translates an actual vendor-shaped event into the existing neutral `QuestionResponse`, retaining the instance and stable option keys. No manual translation in a qualified native path. Literal custom answer remains data, not instructions or a consent signal.
4. Normalize against the exact pending context. Ignore mismatched instances and duplicate submissions. Invalid/dismissed/unavailable responses produce typed recovery or pause without triggering protected effects.
5. Reduce pure state and persist the accepted transition with an expected record version. A losing concurrent writer reads the current state and returns recovery.
6. Execute protected effect only after its exact authorization and durable operation claim have been confirmed. Check the current material revision again. Record the provider's result and verify the outcome. A failed/ambiguous remote write must be reconciled before retry.
7. Return the next guidance or recovery without inventing a result. Reconnect to the same project/session rather than creating a new approval.

The existing reducer is the authority for valid node/phase transitions; this sequence is an integration design, not new public CLI syntax. AGE-196 delivered and verified the Codex terminal path. For other surfaces, verify host documentation and a live response before advertising the capability.

## 4. Durable workflow continuation

### Extend existing storage (not a second store)

AS-IS Discovery records in `.upf-tools/discovery-sessions/<sha256(session)>/<12-digit version>.json` are immutable. Keep that layout and existing `SessionRecord` decoder semantics. Introduce an explicitly versioned, backward-compatible envelope where necessary:

```ts
// Proposed internal wire shape, not existing exported types.
type EffectReceipt =
  | Readonly<{ phase: "claimed"; operationKey: string; materialDigest: string }>
  | Readonly<{ phase: "completed"; operationKey: string; materialDigest: string; resultRef: string }>
  | Readonly<{ phase: "uncertain"; operationKey: string; materialDigest: string; recoveryRef: string }>;

type DurableRecordV1 = Readonly<{
  schemaVersion: 1;
  state: DiscoveryState;
  design?: Readonly<{ designPath: string; revision: string; material: string }>;
  entry?: DiscoveryEntry;
  effects?: readonly EffectReceipt[];
}>;
```

`DiscoveryState` and `DiscoveryEntry` refer to the existing types. The versioned record is a proposal; use only for durable workflows and adapt it to the actual decoder rather than rename current public types. Treat legacy unversioned records as the legacy format and write a versioned successor only after compatible migration. Older readers must not silently overwrite newer state; gate upgrade/downgrade or add explicit rejection before introducing incompatible fields.

### Keys and constraints

- Session directory key: SHA-256 of the existing session identity, beneath a real project root.
- Sequence key: nonnegative, 12-digit version filename; strictly increasing, immutable, exclusive publish. Internal initial sentinel `-1` remains in-memory only.
- Pending decision identity: existing `instance`, including session/occurrence/revision/material digest, never presentation index alone.
- Protected effect operation key: canonical digest of project/session, decision instance, stable operation identifier, target identity and approved material digest. Store only the minimal information needed to reconcile; never include raw credential values. Derive deterministically, not from a random retry ID.
- Every completed receipt refers to an actual verified provider result. `claimed` and `uncertain` are not evidence of completion. Bind receipts to the approved material and scope. Do not reuse an approval after revision changes.

### Concurrency and crash recovery

Reuse the compare-head/exclusive temporary write/hard-link publication pattern in `question-session.ts`; test real target filesystem behavior. Claim the operation in an immutable successor *before* effect execution. A concurrent process cannot claim it twice if it observes and validates the same expected sequence. After a crash between claim and external result, the system cannot infer whether the effect happened. Prefer provider idempotency keys or a deterministic lookup and read-back. If there is no way to reconcile, mark uncertain, stop automatic execution and require human recovery; do not promise exactly-once remote execution. A normal duplicate answer does not replay an effect. Local record atomicity alone cannot guarantee remote at-most-once delivery.

On corrupted head, unreadable directory, unknown schema, symlink escape or incomplete publication, fail closed with a recovery path. Never silently roll back consent to an older version. Check file types and confinement at the edge. Use restricted permissions on new records and test platform-specific ACLs; avoid exposing literal answers in diagnostic reports. Retention/cleanup must be explicit, not delete active or ambiguous receipts; define policy with project owner before enabling deletion. Existing record confidentiality must not be assumed simply from hashing the session ID. For ordinary interactions keep transient data session-scoped.

## 5. Docs-as-Code

Authoritative data:
- package manifests -> package inventory and dependency diagram;
- plugin manifest and lock -> exact declared/resolved plugin catalog;
- active typed workflow registry and operation lists -> versioned operations/composition catalog;
- approved policy -> invariant IDs/allowed edges;
- capability evidence records -> qualification matrix.

Generate Markdown, standalone PlantUML and a JSON schema-versioned inventory under `docs/architecture/generated/`, sorted consistently by key/path. Preserve hand-authored ADRs, rationale, guides and existing specs. Canonical UTF-8, LF and trailing newline; compare bytes. Exclude timestamps, absolute local paths, secrets and self-referential source commit IDs from live committed generation. Associate release reports separately with the actual source commit. This delivery's `baseline-inventory.*` is an immutable historical snapshot (not the future continuously regenerated artifact).

Implement using existing TypeScript/Node tooling. Prefer importing compiled pure adapter registries to string-parsing source; ensure the generator is deterministic and fails for missing/extra operations or skill files. Keep source references and schema version. Root script `pnpm architecture:generate` updates committed outputs; `pnpm architecture:verify` rejects drift. Preserve vendor payloads as uncommitted build output.

`packages/cli/scripts/release-documentation.mjs` follows local Markdown links from README/CHANGELOG and copies Markdown. Non-Markdown targets must already ship separately. Keep source-only navigation out of release closure unless packaging is deliberately updated and tested. See [integration notes](integration.md).

## 6. Host qualification

Proposed record (no new service):

```ts
type CapabilityEvidence = Readonly<{
  schemaVersion: 1;
  host: "claude" | "codex" | "cursor";
  hostVersion: string;
  platform: string;
  capability: string;
  status: "verified" | "unsupported" | "unverified";
  evidenceRefs: readonly string[];
}>;
```

Store version/platform-specific records under a proposed `docs/architecture/qualification/` directory. The key is `(host, hostVersion, platform, capability)`; unique records, validated status and evidence paths. Capabilities include payload, install, skill-discovery, native-single, native-several, custom-answer, consent, continuation, recovery. For `verified`, require a nonempty evidence list including reproducible result, source commit, relevant host/tool versions and scenario ID; do not infer one capability from another. `unsupported` requires documented reason; `unverified` must not be advertised as supported. Evidence must be refreshed when relevant source, host version or platform changes. Use actual live-host checks for native round trips and release-scope claims; static and fixture checks remain separately labeled.

## 7. Implementation guardrails

Keep existing package boundaries unless a reviewed ADR demonstrates a need to extract shared types. Reuse existing locks, assembly, project service, installer, native response seam, CI and recovery guidance. New schema and policy shapes above are engineering proposals within the approved direction, not source-verified existing types or completed code.

References: [ADR-001](../adr/ADR-001-workflow-adapter-interface.md), [invariants](invariants.md), [roadmap](implementation-roadmap.md), [verification](verification-strategy.md).
