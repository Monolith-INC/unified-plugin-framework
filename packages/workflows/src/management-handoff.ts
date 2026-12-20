import { projectSkillName, type WorkflowAdapter } from "./adapter.js";

const ROUTING: Readonly<Record<string, string>> = Object.freeze({
  discovery: "Assign codebase tracing to upf-discovery and historical decisions to upf-knowledge. Assign authorized design recording to upf-implementer. The manager conducts user decisions through the existing storyboard; preserve the approved design revision and open questions.",
  "project-tracking": "Assign existing-item checks to upf-discovery and approved drafts or updates to upf-implementer. Use upf-reviewer for coverage only when needed. Reuse item IDs and parent links; read tracker state before retrying a write.",
  implementation: "Assign scoped implementation and checks to upf-implementer; use a fresh upf-reviewer for independent assessment against original criteria. Preserve the approved plan, file scope, change revision, test results and unresolved criteria.",
  "code-review": "Assign read-only discovery to upf-discovery and independent review to upf-reviewer. Honor the existing review sequence and quota; do not duplicate review passes. Hold findings and assign posting to an authorized writer only after explicit publication approval. Record reviewed revision, evidence, recommendations and posting receipt.",
  continuity: "Assign this operation to upf-knowledge. Verify project and journal identity; retain the verified checkpoint, journal reference and outstanding work. Use recovered decisions in fresh briefs.",
  knowledge: "Assign this operation to upf-knowledge. Verify project identity, store locator and revision before access. Preserve provenance and manual edits; report sources, affected records, versions, conflicts and publication status. Publication and deletion require their existing approvals.",
});

export type ManagedHandoff = { readonly ok: true; readonly guidance: string } | { readonly ok: false; readonly message: string };

/** Build a bounded managed handoff from the owning workflow's existing binding. */
export const managedHandoff = (operation: string, adapters: readonly WorkflowAdapter<string>[]): ManagedHandoff => {
  const matches = adapters.filter((adapter) => Object.hasOwn(adapter.fulfil, operation));
  const adapter = matches.length === 1 ? matches[0] : undefined;
  const refs = adapter?.fulfil[operation];
  const route = adapter === undefined ? undefined : ROUTING[adapter.workflow];
  return adapter === undefined || refs === undefined || route === undefined
    ? { ok: false, message: `No unique managed workflow binding for ${operation}.` }
    : { ok: true, guidance: [
      `Managed operation: ${operation}; workflow: ${adapter.workflow}.`,
      `Adapter binding candidates (verify the lock): ${refs.map((ref) => `${ref.plugin}/${ref.skill} (project skill ${projectSkillName(ref, new Set(Object.keys(adapter.fulfil)))})${ref.use === undefined ? "" : ` — ${ref.use}`}`).join("; ")}.`,
      "Check the existing workflow adapter's readiness and pinned binding before use. Invoke its supported individual operation through the adapter. A child must never run an orchestrator that spawns or manages agents; if no individual operation is supported, stop and report the limitation.",
      route,
      "Use agent-management to prepare and supervise bounded fresh assignments. The manager does not perform delegated production work. Preserve existing mode, approvals, ownership, checkpoint and completed effects. Resolve uncertain writes with their owning adapter before retrying; never create a duplicate. Verify results and checkpoint evidence with the owner, not solely from an agent report.",
    ].join("\n\n") };
};
