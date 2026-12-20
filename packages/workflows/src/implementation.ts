import type { PluginSkillRef, WorkflowAdapter } from "./adapter.js";
import { IMPLEMENTATION_CONTENT } from "./implementation-content.js";

/** Approved scope to verified changes and an existing review handoff. */
export const IMPLEMENTATION_OPERATIONS = Object.freeze(["implement-work", "implement-verify"] as const);
export type ImplementationOperation = (typeof IMPLEMENTATION_OPERATIONS)[number];
export const IMPLEMENTATION_CONTRACT_VERSION = "1.0.0";
export type ImplementationAdapter = WorkflowAdapter<ImplementationOperation>;

export type ImplementationMode = "inline" | "managed";

/** Assemble exactly one request's execution instructions without altering upstream content. */
export const renderImplementationMode = (mode: ImplementationMode): string => {
  switch (mode) {
    case "inline": return ["The excerpts are bounded guidance, not authorization for native conductors, extra workspaces, ledgers or full tests after each task. Follow project requirements and use proportionate checks. On failure preserve completed work, find the cause and rerun the affected check. Resolve routine choices within scope; ask when a change exceeds it or requires the user.", ...IMPLEMENTATION_CONTENT
      .filter((view) => view.skill !== "*")
      .map((view) => `### ${view.heading}\n\nSource: ${view.plugin}, \`${view.path}\` (reviewed source ${view.sourceDigest}).\n\n${view.content}`)]
      .join("\n\n");
    case "managed": return [
      "Use agent-management for this approved implementation. The main session only briefs, supervises, resolves blockers, evaluates reports and consolidates evidence.",
      "Give each fresh implementer only its approved scope, relevant inputs and checks. Dispatch independent review against the original criteria without implementer conclusions. Do not send inline execution guidance to any agent.",
      "Preserve approvals, exclusive ownership and completed effects on interruption. Verify evidence before advancing the existing checkpoint; never silently change modes or perform delegated work in the manager.",
    ].join("\n\n");
  }
};

const ref = (skill: string): PluginSkillRef => Object.freeze({ plugin: "superpowers", skill });

/** Reviewed guidance; project policy owns execution, permissions, tracking and review. */
export const superpowersImplementationAdapter: ImplementationAdapter = Object.freeze({
  workflow: "implementation",
  contractVersion: IMPLEMENTATION_CONTRACT_VERSION,
  composition: "content-view",
  fulfil: Object.freeze({
    "implement-work": Object.freeze([ref("executing-plans"), ref("verification-before-completion"), ref("systematic-debugging")] as const),
    "implement-verify": Object.freeze([ref("verification-before-completion")] as const),
  }),
  catalog: Object.freeze([]),
  bareSkillPlugins: Object.freeze([]),
  knowledgeStores: Object.freeze([]),
  contentViews: IMPLEMENTATION_CONTENT,
});
