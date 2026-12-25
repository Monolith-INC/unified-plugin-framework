import { bootstrapTooling, ok, TOOLING_STEPS, type Failure, type Result, type Task, type ToolingIO, type ToolingOutcome, type ToolingReport, type ToolingStep } from "@agent-plugins/project";
import type { AcceptedPlan } from "./tooling-input.js";
import type { HostName } from "./host-names.js";
import { recoveryFor, type RecoveryAction, type TaskKind } from "./tooling-recovery.js";

export const HOST_STEPS: readonly ToolingStep[] = Object.freeze(["skills", "dependencies", "knowledge-server", "host-discovery"]);
type Readiness = ToolingReport["status"];
export const allReady = Object.freeze({
  empty: "ready" as Readiness,
  concat: (left: Readiness, right: Readiness): Readiness => left === "ready" && right === "ready" ? "ready" : "action-required",
});
export const summarizeSteps = (steps: readonly ToolingOutcome[]): ToolingReport => ({
  status: steps.reduce((status, step) => allReady.concat(status, step.status), allReady.empty),
  steps,
});

export interface HostRun {
  readonly host: HostName;
  readonly tooling: ToolingReport;
}
export interface BootstrapEvent {
  readonly host?: HostName;
  readonly step: ToolingStep;
  readonly code: string;
  readonly action: RecoveryAction["kind"];
  readonly attempt: number;
}
export const recoveryEvents = Object.freeze({
  empty: Object.freeze([] as readonly BootstrapEvent[]),
  concat: (left: readonly BootstrapEvent[], right: readonly BootstrapEvent[]): readonly BootstrapEvent[] => Object.freeze([...left, ...right]),
});
export interface HostSetup {
  readonly project: ToolingReport;
  readonly hosts: readonly HostRun[];
  readonly events: readonly BootstrapEvent[];
}
type ProjectPhase = { readonly report: ToolingReport; readonly events: readonly BootstrapEvent[] };
type StepResult = { readonly step: ToolingOutcome; readonly events: readonly BootstrapEvent[] };

export interface BootstrapObserver {
  readonly run: (host: HostName | undefined, step: ToolingStep, task: Task<StepResult>) => Promise<Result<StepResult>>;
  readonly retry: (event: BootstrapEvent) => unknown;
}
const unobserved: BootstrapObserver = {
  run: (_host, _step, task) => task(),
  retry: () => undefined,
};

const RETRYABLE: ReadonlySet<RecoveryAction["kind"]> = new Set(["retry", "retry-with-longer-limit", "take-over-stale-lock", "clean-and-redo"]);
/** A retry after a timeout gets this many times the usual limit; every other run keeps the usual one. */
export const LONGER_LIMIT = 2;
const patienceFor = (action: RecoveryAction["kind"]): number => action === "retry-with-longer-limit" ? LONGER_LIMIT : 1;

/** The step's interpreter at a time-limit multiple: 1 normally, `LONGER_LIMIT` when retrying a timeout. */
export type PatientIO = (patience: number) => ToolingIO;
type RetryState = { readonly code: string; readonly remaining: number; readonly attempt: number; readonly patience: number };
const recoveryStep = (io: PatientIO, apply: boolean, step: ToolingStep, observer: BootstrapObserver, host?: HostName, state?: RetryState): Task<StepResult> => async () => {
  const tooling = io(state?.patience ?? 1);
  const prepared = apply && step === 'tracker' && tooling.prepare !== undefined ? await tooling.prepare(step)() : undefined;
  if (prepared !== undefined && !prepared.ok) return ok({step:{step,status:'action-required',failure:prepared.error},events:recoveryEvents.empty});
  const run = await bootstrapTooling(tooling, apply, [step])();
  const observed = run.ok ? run.value.steps[0] : undefined;
  const outcome: ToolingOutcome = observed ?? { step, status: "action-required",
    failure: run.ok ? { code: "tooling-missing", message: "No observation was recorded.", recovery: "Repeat setup for this step." } : run.error };
  return outcome.status === "ready" || !apply ? ok({ step: outcome, events: recoveryEvents.empty })
    : recoverOutcome(io, outcome, observer, host, state);
};

const recoverOutcome = async (io: PatientIO, outcome: Extract<ToolingOutcome, { status: "action-required" }>,
  observer: BootstrapObserver, host?: HostName, state?: RetryState): Promise<Result<StepResult>> => {
  const { step, failure } = outcome;
  const policy = recoveryFor(step, failure.code);
  const remaining = state === undefined ? policy.attempts : state.code === failure.code ? state.remaining : 0;
  const attempt = (state?.attempt ?? 0) + 1;
  const action = remaining > 0 && RETRYABLE.has(policy.action.kind) ? policy.action.kind : "none";
  const event: BootstrapEvent = { ...(host === undefined ? {} : { host }), step, code: failure.code, action, attempt };
  const next: StepResult = { step: { ...outcome, failure: withRecovery(failure, policy.onFailure.instruction) }, events: [event] };
  if (action === "none") return ok(next);
  observer.retry(event);
  const retried = await recoveryStep(io, true, step, observer, host, { code: failure.code, remaining: remaining - 1, attempt, patience: patienceFor(action) })();
  return retried.ok ? ok({ ...retried.value, events: recoveryEvents.concat([event], retried.value.events) }) : retried;
};

const withRecovery = (failure: Failure, instruction: string): Failure =>
  ["tooling-missing", "skill-backup-conflict", "modified-file", "active-skill-drift", "owner-registration-pending"].includes(failure.code) ? failure : { ...failure, recovery: instruction };

const runPhase = (io: PatientIO, apply: boolean, steps: readonly ToolingStep[], host?: HostName,
  observer: BootstrapObserver = unobserved, select?: (step:ToolingStep)=>PatientIO): Promise<ProjectPhase> =>
  steps.reduce<Promise<ProjectPhase>>((pending, step) => pending.then(async (phase) => {
    const result = await observer.run(host, step, recoveryStep(select?.(step) ?? io, apply, step, observer, host));
    return result.ok
      ? { report: summarizeSteps([...phase.report.steps, result.value.step]), events: recoveryEvents.concat(phase.events, result.value.events) }
      : { ...phase, report: summarizeSteps([...phase.report.steps, { step, status: "action-required", failure: result.error }]) };
  }), Promise.resolve({ report: summarizeSteps([]), events: recoveryEvents.empty }));

const selectedSteps = (plan: AcceptedPlan, host: HostName): readonly ToolingStep[] =>
  HOST_STEPS.filter((step) => plan.steps.includes(step) || (host !== plan.hosts[0] && step === "host-discovery" && plan.steps.includes("dependencies")));

/** Describe one install without effects. Running the task sequences project work and each selected host. */
export const bootstrapHosts = (ioFor: (host: HostName, patience?: number) => ToolingIO, apply: boolean, plan: AcceptedPlan,
  observer?: BootstrapObserver): Task<HostSetup> => async () => {
  const patient = (host: HostName): PatientIO => (patience) => ioFor(host, patience);
  // Local review binds to the shared native read server only after a selected host provisions it.
  const reviewHost=plan.steps.includes("review")
    && plan.steps.includes("knowledge-server") && plan.workflows.includes("project-tracking")
    && plan.workflows.includes("implementation") ? (plan.hosts.includes("codex") ? "codex" : plan.hosts[0]) : undefined;
  const projectSteps=TOOLING_STEPS.filter((step)=>plan.steps.includes(step) && !HOST_STEPS.includes(step)
    && !(reviewHost!==undefined && step==="review"));
  const project=await runPhase(patient(plan.hosts[0]),apply,projectSteps,undefined,observer,
    (step)=>step==='tracker'&&plan.hosts.includes('codex')&&plan.workflows?.includes('discovery')&&plan.consent?.codexQuestions===true
      ? patient('codex') : patient(plan.hosts[0]));
  const setup=await plan.hosts.reduce<Promise<HostSetup>>((pending,host)=>pending.then(async(current)=>{
    const phase=await runPhase(patient(host),apply,selectedSteps(plan,host),host,observer);
    return {...current,hosts:[...current.hosts,{host,tooling:phase.report}],events:recoveryEvents.concat(current.events,phase.events)};
  }),Promise.resolve({project:project.report,hosts:[],events:project.events}));
  if (reviewHost===undefined) return ok(setup);
  const review=await runPhase(patient(reviewHost),apply,["review"],undefined,observer);
  return ok({...setup,project:summarizeSteps([...setup.project.steps,...review.report.steps]),
    events:recoveryEvents.concat(setup.events,review.events)});
};

export const pendingTasks = (report: ToolingReport): readonly TaskKind[] =>
  [...new Set(report.steps.flatMap((step): readonly TaskKind[] => {
    if (step.status === "ready") return [];
    const { action } = recoveryFor(step.step, step.failure.code);
    switch (action.kind) {
      case "hand-off": return [action.task];
      case "acquire-knowledge": return ["knowledge-discovery"];
      // Headless discovery stopped on sign-in: the person signs in, and the knowledge still needs collecting.
      default: return step.failure.code === "host-sign-in-needed" ? ["host-sign-in", "knowledge-discovery"] : [];
    }
  }))];
