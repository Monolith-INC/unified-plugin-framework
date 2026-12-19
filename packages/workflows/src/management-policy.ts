/** Portable management rules. Native bindings and controls are supplied by adapters. */
export type ManagementTier = "fast" | "balanced" | "deep";
export type ManagementEffort = "low" | "medium" | "high";
export type ManagementRoleId = "upf-discovery" | "upf-implementer" | "upf-reviewer" | "upf-knowledge";
export type ManagementOperation = string;
export type ManagementAccess = "read-only" | "read-write";

export interface ManagementRolePolicy {
  readonly id: ManagementRoleId;
  readonly role: string;
  readonly template: string;
  readonly modelTier: ManagementTier;
  readonly reasoningEffort: ManagementEffort;
  readonly access: ManagementAccess;
  readonly minimumTier: ManagementTier;
  readonly maximumTier: ManagementTier;
  readonly minimumEffort: ManagementEffort;
  readonly grants: readonly ManagementOperation[];
}

/** The single source for extension defaults, role bounds and operating rules. */
const policy: { readonly version: string; readonly rules: readonly string[]; readonly roles: readonly ManagementRolePolicy[] } = {
  version: "1.0.0",
  rules: [
    "The manager assigns and supervises delegated work; it does not perform delegated production work.",
    "Prefer balanced for implementation; otherwise select the least costly qualified binding within role limits and record tier, effort and rationale.",
    "Grant only required capabilities; knowledge has all available tools except agent management. Children cannot delegate.",
    "Use a fresh context per assignment; retain an unfinished context only for clarification or correction within unchanged scope and permissions.",
    "Provide an objective, inputs, permissions, exclusions, acceptance criteria, limits and reporting contract before dispatch.",
    "Reserve each mutable resource for one writer and serialize uncertain overlaps.",
    "Require reports with status, evidence, effects, checks, uncertainty and next action.",
    "Review independently against original requirements and evidence; withhold implementer conclusions until the first assessment.",
    "Report blockers without expanding scope or bypassing constraints; retry or escalate within budget.",
    "Apply the strictest concurrency, quota, time and retry limits; stop obsolete work and reconcile effects.",
    "Preserve scope-bound approvals and all implementation, deletion, publication and communication gates.",
    "Link decisions to evidence and revisions; record significant outcomes and unresolved issues without secrets or raw private transcripts.",
  ],
  roles: [
    { id: "upf-discovery", role: "Discovery", template: "./io.github.monolith-inc.agents/templates/upf-discovery.template.md", modelTier: "fast", reasoningEffort: "medium", access: "read-only", minimumTier: "fast", maximumTier: "fast", minimumEffort: "medium", grants: ["read"] },
    { id: "upf-implementer", role: "Implementer", template: "./io.github.monolith-inc.agents/templates/upf-implementer.template.md", modelTier: "balanced", reasoningEffort: "medium", access: "read-write", minimumTier: "fast", maximumTier: "balanced", minimumEffort: "low", grants: ["read", "write"] },
    { id: "upf-reviewer", role: "Reviewer", template: "./io.github.monolith-inc.agents/templates/upf-reviewer.template.md", modelTier: "deep", reasoningEffort: "medium", access: "read-only", minimumTier: "fast", maximumTier: "deep", minimumEffort: "medium", grants: ["read"] },
    { id: "upf-knowledge", role: "Knowledge", template: "./io.github.monolith-inc.agents/templates/upf-knowledge.template.md", modelTier: "deep", reasoningEffort: "medium", access: "read-write", minimumTier: "deep", maximumTier: "deep", minimumEffort: "medium", grants: ["read", "write", "knowledge"] },
  ],
};

export const MANAGEMENT_POLICY = Object.freeze({
  ...policy,
  rules: Object.freeze([...policy.rules]),
  roles: Object.freeze(policy.roles.map((role) => Object.freeze({ ...role, grants: Object.freeze([...role.grants]) }))),
});

export type ExtensionRole = Pick<ManagementRolePolicy, "id" | "role" | "template" | "modelTier" | "reasoningEffort" | "access">;
export const extensionRoleDefaults = (): readonly ExtensionRole[] => MANAGEMENT_POLICY.roles.map(
  ({ id, role, template, modelTier, reasoningEffort, access }) => ({ id, role, template, modelTier, reasoningEffort, access }),
);
