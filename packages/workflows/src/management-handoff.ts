import { isNativeImplementationOperation } from "./implementation.js";
import { isNativeTrackingOperation } from "./project-tracking.js";
import { projectSkillName, type WorkflowAdapter } from "./adapter.js";

const ROUTING: Readonly<Record<string, string>> = Object.freeze({
  discovery: "Assign codebase tracing to upf-discovery and historical decisions to upf-knowledge. Assign authorized design recording to upf-implementer. The manager conducts user decisions through the existing storyboard; preserve the approved design revision and open questions.",
  "project-tracking": "Assign existing-item checks to upf-discovery and approved drafts or updates to upf-implementer. Use upf-reviewer for coverage only when needed. Reuse item IDs and parent links; read tracker state before retrying a write.",
  implementation: "Assign scoped implementation and checks to upf-implementer; use a fresh upf-reviewer for independent assessment against original criteria. Preserve the approved plan, file scope, change revision, test results and unresolved criteria.",
  "code-review": "Assign read-only discovery to upf-discovery and independent review to upf-reviewer. Honor the existing review sequence and quota; do not duplicate review passes. Hold findings and assign posting to an authorized writer only after explicit publication approval. Record reviewed revision, evidence, recommendations and posting receipt.",
  continuity: "Assign this operation to upf-knowledge. Verify project and journal identity; retain the verified checkpoint, journal reference and outstanding work. Use recovered decisions in fresh briefs.",
  knowledge: "Assign this operation to upf-knowledge. Verify project identity, store locator and revision before access. Preserve provenance and manual edits; report sources, affected records, versions, conflicts and publication status. Publication and deletion require their existing approvals.",
});

export type ManagedHandoff = { readonly ok: true; readonly guidance: string; readonly workerGuidance: Readonly<Record<string, string>> } | { readonly ok: false; readonly message: string };

const WORKER_GUIDANCE: Readonly<Record<string, string>> = Object.freeze({
  "upf-discovery": "Perform only the assigned read-only discovery within the bounded brief. Return sources, observations and gaps. Do not delegate or run a native conductor.",
  "upf-implementer": "Perform only the authorized bounded work and checks in the brief. Use the supplied approved scope and reviewed content; report changes, evidence and unresolved gaps. Do not delegate or run a native conductor.",
  "upf-reviewer": "Independently assess only the assigned scope against the original criteria. Return findings and evidence; do not publish, delegate or run a native conductor.",
  "upf-knowledge": "Perform only the assigned authorized knowledge or continuity operation. Preserve identity and provenance; return the observed receipt or recovery. Do not delegate or run a native conductor.",
});

/** Build a bounded managed handoff from the owning workflow's existing binding. */
export const managedHandoff = (operation: string, adapters: readonly WorkflowAdapter<string>[]): ManagedHandoff => {
  const matches = adapters.filter((adapter) => Object.hasOwn(adapter.fulfil, operation));
  const adapter = matches.length === 1 ? matches[0] : undefined;
  const refs = adapter?.fulfil[operation];
  const route = adapter === undefined ? undefined : ROUTING[adapter.workflow];
  return isNativeTrackingOperation(operation)
    ? { ok: false, message: "Run the original pinned Agile skill inline. Managed workers do not conduct the Agile workflow." }
    : isNativeImplementationOperation(operation)
    ? { ok: false, message: "Use native Codex Workflows Start and then the original pinned Superpowers execution skill for the selected mode." }
    : adapter === undefined || refs === undefined || route === undefined
    ? { ok: false, message: `No unique managed workflow binding for ${operation}.` }
    : { ok: true, guidance: [
      `Managed operation: ${operation}; workflow: ${adapter.workflow}.`,
      ...(adapter.composition === "one-of" ? [`Adapter binding candidates (verify the lock): ${refs.map((ref) => `${ref.plugin}/${ref.skill} (project skill ${projectSkillName(ref, new Set(Object.keys(adapter.fulfil)))})${ref.use === undefined ? "" : ` — ${ref.use}`}`).join("; ")}.`] : ["Use the owning workflow's reviewed content and entry contract; its source skills are not callable worker operations."]),
      "Check the existing workflow adapter's readiness and pinned binding before use. A child must never run an orchestrator that spawns or manages agents; if no bounded individual operation is supported, stop and report the limitation.",
      route,
      "Follow the operation's shared entry, readiness, approval, provider, checkpoint and recovery instructions in the main session. Complete each prerequisite before dispatching work that depends on it. In Discovery, retain the storyboard and user decisions in the main session; do not delegate brainstorming or Party Mode. For implementation, complete the protected Ready-to-Start preview, exact authorization and confirmed receipt or recovery before dispatching implementation. For tracking, preserve the approved Discovery receipt and draft-publication digest, provider and reconciliation protocol.",
      "Use agent-management to prepare and supervise bounded fresh assignments. Give each agent only workerGuidance for its role and its bounded brief, never this manager guidance. Preserve existing mode, approvals, ownership, checkpoint and completed effects. Resolve uncertain writes with their owning adapter before retrying; never create a duplicate. Verify results and checkpoint evidence with the owner, not solely from an agent report.",
    ].join("\n\n"), workerGuidance: WORKER_GUIDANCE };
};
