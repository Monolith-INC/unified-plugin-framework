import { MANAGEMENT_POLICY, type ManagementEffort, type ManagementOperation, type ManagementRoleId, type ManagementRolePolicy, type ManagementTier } from "./management-policy.js";

/** Qualification is an adapter observation for this assignment, supported by representative evidence. */
export interface ManagementProfile {
  readonly id: string;
  readonly tier: ManagementTier;
  readonly available: boolean;
  readonly qualified: boolean;
  readonly efforts: readonly ManagementEffort[];
  readonly cost: number;
  readonly preference: number;
}

/** An adapter supplies observations; the resolver makes the policy decision without effects. */
export interface ManagementProfileAdapter {
  readonly profiles: readonly ManagementProfile[];
  readonly enforcedControls: readonly string[];
}

export interface ManagementAssignment {
  readonly role: ManagementRoleId;
  readonly effort: ManagementEffort;
  readonly trivial: boolean;
  readonly allowedTiers: readonly ManagementTier[];
  readonly maximumCost: number;
  readonly operations: readonly ManagementOperation[];
  readonly requiredEnforcedControls: readonly string[];
}

export type ManagementResolution =
  | { readonly status: "ready"; readonly binding: string; readonly tier: ManagementTier; readonly effort: ManagementEffort; readonly access: ManagementRolePolicy["access"]; readonly operations: readonly ManagementOperation[]; readonly enforcedControls: readonly string[]; readonly instructionOnly: readonly string[]; readonly rationale: string }
  | { readonly status: "unavailable"; readonly reason: "permission" | "effort" | "control" | "profile"; readonly recovery: string };

const TIER: Readonly<Record<ManagementTier, number>> = { fast: 0, balanced: 1, deep: 2 };
const EFFORT: Readonly<Record<ManagementEffort, number>> = { low: 0, medium: 1, high: 2 };
const unavailable = (reason: Extract<ManagementResolution, { status: "unavailable" }>["reason"], recovery: string): ManagementResolution => ({ status: "unavailable", reason, recovery });
const roleFor = (id: ManagementRoleId): ManagementRolePolicy => MANAGEMENT_POLICY.roles.find((role) => role.id === id) as ManagementRolePolicy;
const effortAllowed = (role: ManagementRolePolicy, assignment: ManagementAssignment): boolean =>
  EFFORT[assignment.effort] >= EFFORT[role.minimumEffort] || role.id === "upf-discovery" && assignment.trivial && assignment.effort === "low";
const eligible = (role: ManagementRolePolicy, assignment: ManagementAssignment) => (profile: ManagementProfile): boolean =>
  profile.available && profile.qualified && profile.efforts.includes(assignment.effort)
  && TIER[profile.tier] >= TIER[role.minimumTier] && TIER[profile.tier] <= TIER[role.maximumTier]
  && assignment.allowedTiers.includes(profile.tier) && Number.isFinite(profile.preference) && Number.isFinite(profile.cost) && profile.cost >= 0 && profile.cost <= assignment.maximumCost;
const compare = (a: ManagementProfile, b: ManagementProfile): number => a.cost - b.cost || a.preference - b.preference || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Intersect role, assignment and adapter observations without dispatching an agent. */
export const resolveManagementAssignment = (adapter: ManagementProfileAdapter, assignment: ManagementAssignment): ManagementResolution => {
  const role = roleFor(assignment.role);
  const profile = adapter.profiles.filter(eligible(role, assignment)).reduce<ManagementProfile | undefined>((best, candidate) => best === undefined || compare(candidate, best) < 0 ? candidate : best, undefined);
  switch (true) {
    case !assignment.operations.every((operation) => role.grants.includes(operation)):
      return unavailable("permission", "Reduce the requested operations to the role's permitted scope.");
    case !effortAllowed(role, assignment):
      return unavailable("effort", "Choose an effort within the role's bounds or change the assignment.");
    case !assignment.requiredEnforcedControls.every((control) => adapter.enforcedControls.includes(control)):
      return unavailable("control", "Use a host that enforces the required controls or change the explicit isolation requirement.");
    case profile === undefined:
      return unavailable("profile", "Configure an available qualified profile within the role, effort and budget limits, or explicitly change mode.");
    default:
      return { status: "ready", binding: profile.id, tier: profile.tier, effort: assignment.effort, access: role.access, operations: assignment.operations, enforcedControls: adapter.enforcedControls, instructionOnly: ["no-agent-management", ...(role.access === "read-only" ? ["read-only"] : [])].filter((control) => !adapter.enforcedControls.includes(control)), rationale: "Least costly qualified profile; project preference and stable ID break cost ties." };
  }
};
