import { fail, ok, type Result } from "@agent-plugins/project";

/** Native plugins own registration mutation; UPF plans only from verified observations. */
export type OwnerId = "knowledge" | "continuity" | "workflows" | "review";
export type OwnerOperation = "inspect" | "verify" | "install" | "adopt" | "repair" | "upgrade" | "remove";
type Capability = "native" | "readback" | "guarded-reinstall" | "unsupported";
export type OwnerCapabilities = Readonly<Record<OwnerOperation, Capability>>;

export const OWNER_CAPABILITIES: Readonly<Record<OwnerId, OwnerCapabilities>> = Object.freeze({
  knowledge: Object.freeze({ inspect: "readback", verify: "readback", install: "native", adopt: "unsupported", repair: "guarded-reinstall", upgrade: "unsupported", remove: "native" }),
  continuity: Object.freeze({ inspect: "native", verify: "readback", install: "native", adopt: "unsupported", repair: "native", upgrade: "native", remove: "native" }),
  workflows: Object.freeze({ inspect: "readback", verify: "native", install: "native", adopt: "native", repair: "native", upgrade: "unsupported", remove: "native" }),
  review: Object.freeze({ inspect: "readback", verify: "native", install: "native", adopt: "unsupported", repair: "native", upgrade: "unsupported", remove: "native" }),
});

export type OwnerState = "absent" | "verified" | "adoptable" | "repairable" | "upgradeable" | "conflict" | "unknown";
export interface OwnerObservation {
  /** Adapter evidence must establish ownership and the exact project/host scope. */
  readonly state: OwnerState;
  readonly evidence: string;
}

export type OwnerDecision =
  | { readonly status: "observe" | "unchanged"; readonly observation: OwnerObservation }
  | { readonly status: "invoke"; readonly operation: Exclude<OwnerOperation, "inspect">; readonly capability: Exclude<Capability, "unsupported"> }
  | { readonly status: "blocked"; readonly reason: "capability" | "authorization" | "conflict" | "recovery"; readonly recovery: string };

const blocked = (reason: Extract<OwnerDecision, { status: "blocked" }>["reason"], recovery: string): OwnerDecision =>
  ({ status: "blocked", reason, recovery });
const actionState: Readonly<Record<OwnerOperation, readonly OwnerState[]>> = {
  inspect: [], verify: [], install: ["absent"], adopt: ["adoptable"], repair: ["repairable"], upgrade: ["upgradeable"], remove: ["verified", "repairable", "upgradeable"],
};

/** Explicit authorization is required for a mutation; the plan itself performs no effects. */
export const planOwnerLifecycle = (capabilities: OwnerCapabilities, operation: OwnerOperation,
  observation: OwnerObservation, authorized: boolean): OwnerDecision => {
  const capability = capabilities[operation];
  switch (true) {
    case capability === "unsupported": return blocked("capability", "Use a qualified native owner operation; do not synthesize an unsupported lifecycle operation.");
    case !observation.evidence.trim(): return blocked("recovery", "Collect scoped owner evidence before deciding.");
    case operation === "inspect": return { status: "observe", observation };
    case observation.state === "conflict" || observation.state === "unknown": return blocked("conflict", "Preserve the existing registration and reconcile the owner evidence.");
    case operation === "verify": return { status: "invoke", operation, capability };
    case operation === "remove" && observation.state === "absent": return { status: "unchanged", observation };
    case ["install", "adopt", "repair", "upgrade"].includes(operation) && observation.state === "verified":
      return { status: "unchanged", observation };
    case !authorized: return blocked("authorization", "Obtain applicable project approval before owner mutation.");
    case !actionState[operation].includes(observation.state): return blocked("recovery", "Reconcile the current owner state before invoking this operation.");
    default: return { status: "invoke", operation, capability };
  }
};

type NativeAction<Context> = (context: Context) => Promise<Result<unknown>>;
export interface OwnerLifecycleAdapter<Context> {
  readonly id: OwnerId;
  readonly capabilities: OwnerCapabilities;
  readonly inspect: (context: Context) => Promise<Result<OwnerObservation>>;
  /** Invoke the qualified native installer, not a UPF replacement implementation. */
  readonly operations: Readonly<Partial<Record<Exclude<OwnerOperation, "inspect">, NativeAction<Context>>>>;
}

const unavailable = (id: OwnerId, operation: OwnerOperation): Result<never> =>
  fail("owner-capability-unavailable", `The ${id} owner operation ${operation} is not available.`, "Use the qualified owner adapter and preserve existing registrations.");

const verifyResult = (operation: OwnerOperation, observed: OwnerObservation): Result<OwnerObservation> =>
  observed.evidence.trim() && observed.state === (operation === "remove" ? "absent" : "verified")
    ? ok(observed)
    : fail("owner-verification-failed", "The owner operation did not establish its required final state.", "Preserve registrations and inspect the native owner receipt before retrying.");

/** Native owner output alone never establishes readiness. Re-observe the exact bound scope. */
export const runOwnerLifecycle = async <Context>(adapter: OwnerLifecycleAdapter<Context>, context: Context,
  operation: OwnerOperation, authorized: boolean): Promise<Result<OwnerObservation>> => {
  const observed = await adapter.inspect(context);
  if (!observed.ok) return observed;
  const decision = planOwnerLifecycle(adapter.capabilities, operation, observed.value, authorized);
  switch (decision.status) {
    case "observe": case "unchanged": return ok(decision.observation);
    case "blocked": return fail(`owner-lifecycle-${decision.reason}`, "The owner lifecycle operation is blocked.", decision.recovery);
    case "invoke": {
      const action = adapter.operations[decision.operation];
      if (action === undefined) return unavailable(adapter.id, decision.operation);
      const result = await action(context);
      if (!result.ok) return result;
      const confirmed = await adapter.inspect(context);
      return confirmed.ok ? verifyResult(decision.operation, confirmed.value) : confirmed;
    }
  }
};

/** Existing journal recovery needs only this narrow port; reuse it, never instantiate another migration engine. */
export type OwnerMigrationVerification = "absent" | "verified" | "conflict";
export interface OwnerMigrationPort {
  readonly id: string;
  readonly verify: () => Promise<Result<OwnerMigrationVerification>>;
  readonly install: () => Promise<Result<unknown>>;
}
