import { trackerSignInNeeded } from "@agent-plugins/project";
import type { ToolingOutcome, ToolingStep } from "@agent-plugins/project";
import type { BootstrapEvent, BootstrapObserver } from "./tooling-bootstrap.js";
import type { HostName } from "./host-names.js";
import { recoveryFor } from "./tooling-recovery.js";

export type ProgressStage = { readonly group: string; readonly key: string; readonly label: string };
export type InstallerProgressEvent = ProgressStage & {
  readonly state: "Running" | "Ready" | "Deferred" | "Action needed" | "Retrying" | "Stopped";
  readonly elapsed: number;
  readonly action?: string;
};
type Clock = {
  readonly now: () => number;
  readonly heartbeat: (tick: () => unknown) => () => void;
};

const monotonicClock: Clock = {
  now: () => performance.now(),
  heartbeat: (tick) => {
    const timer = setInterval(tick, 5_000);
    return () => clearInterval(timer);
  },
};

const elapsed = (ms: number): string => {
  const seconds = Math.max(0, Math.floor(ms / 1_000));
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
};

const stageLabel = (host: string | undefined, step: string): string => `[${host ?? "project"}] ${step}`;

const retryLabel = ({ action, attempt }: BootstrapEvent): string => {
  switch (action) {
    case "retry-with-longer-limit": return `retrying attempt ${attempt + 1} with a longer time limit`;
    case "take-over-stale-lock": return `retrying attempt ${attempt + 1} after checking the setup lock`;
    case "clean-and-redo": return `retrying attempt ${attempt + 1} after cleaning up the interrupted step`;
    default: return `retrying attempt ${attempt + 1}`;
  }
};

const completion = (outcome: ToolingOutcome, headlessDiscovery: boolean): string => {
  if (outcome.status === "ready") return "ready";
  const policy = recoveryFor(outcome.step, outcome.failure.code);
  if (headlessDiscovery && policy.action.kind === "acquire-knowledge") return "deferred to project knowledge discovery";
  // Keep the first-session instruction in the final report rather than printing it twice.
  if (policy.onFailure.class === "hand-off") return "action needed · see the final setup summary";
  const status = trackerSignInNeeded(outcome.failure.code) || outcome.failure.code === "host-sign-in-needed"
    ? "sign-in required" : policy.onFailure.class === "stop" || policy.onFailure.class === "preserve"
      ? "not ready" : "action needed";
  return `${status} · ${policy.onFailure.instruction}`;
};

type Observation = { readonly host: HostName; readonly durationMs: number };
type StageDetails = { readonly hint?: string; readonly previous?: Observation };
const addHint = (hint?: string): string => hint === undefined ? "" : ` · ${hint}`;
const roughEstimate = (spent: number, previous?: Observation): string => {
  if (previous === undefined) return "ETA unavailable";
  const budget = Math.max(5_000, Math.ceil(previous.durationMs / 5_000) * 5_000);
  const remaining = budget - spent;
  return remaining <= 0 ? `past the rough estimate from ${previous.host}`
    : `about ${elapsed(Math.ceil(remaining / 5_000) * 5_000)} remaining, based on ${previous.host}`;
};

/** Human-only reporting at the CLI boundary. Each timer belongs to its step and is cleared on success or failure. */
export const setupProgress = (write: (value: string) => void, headlessDiscovery: boolean, clock: Clock = monotonicClock,
  emit?: (event: InstallerProgressEvent) => void) => {
  const totalSince = clock.now();
  const observed = new Map<ToolingStep, Observation>();
  const retryStarts = new Map<string, number>();
  const writeLine = (label: string, status: string): true => {
    write(`${label} — ${status} · total elapsed ${elapsed(clock.now() - totalSince)}
`);
    return true;
  };
  const publish = (stage: ProgressStage, state: InstallerProgressEvent["state"], elapsedMs = 0, action?: string): void => {
    emit?.({ ...stage, state, elapsed: Math.max(0, Math.floor(elapsedMs / 1000)), ...(action === undefined ? {} : { action }) });
  };
  const track = async <T>(input: ProgressStage | string, task: () => Promise<T>, outcome: (value: T, elapsedMs: number) => string, details: StageDetails = {}): Promise<T> => {
    const started = clock.now();
    const [group = "[setup]", ...words] = typeof input === "string" ? input.split(" ") : [];
    const stage = typeof input === "string" ? {group:group.slice(1,-1), key:words.join(" "), label:words.join(" ")} : input;
    const key = `${stage.group}/${stage.key}`;
    const attemptElapsed = () => clock.now() - (retryStarts.get(key) ?? started);
    const label = typeof input === "string" ? input : stageLabel(stage.group, stage.label);
    const announce = (status: string) => writeLine(label, `${status} · step elapsed ${elapsed(clock.now() - started)}`);
    const progress = (status: string) => emit === undefined
      ? announce(`${status} · ${roughEstimate(clock.now() - started, details.previous)}${addHint(details.hint)}`)
      : publish(stage, "Running", attemptElapsed());
    progress("running");
    const cancel = clock.heartbeat(() => progress("still running"));
    try {
      const result = await task();
      const status = outcome(result, clock.now() - started);
      if (emit === undefined) announce(status);
      else publish(stage, status.startsWith("ready") || status === "finished" ? "Ready"
        : status.startsWith("deferred") || status.includes("follow-up") || status.includes("see the final setup summary") ? "Deferred"
        : status.startsWith("not ready") || status.startsWith("stopped") ? "Stopped" : "Action needed",0,status.startsWith("sign-in required") ? status.replace(/^sign-in required · /u,"") : undefined);
      return result;
    } catch (error) {
      if (emit === undefined) announce("stopped unexpectedly");
      else publish(stage, "Stopped");
      throw error;
    } finally {
      cancel();
      retryStarts.delete(key);
    }
  };
  const observer: BootstrapObserver = {
    run: (host, step, task) => {
      const prior = observed.get(step);
      const details = { ...(step === "tracker" ? { hint: "if a browser sign-in opens, complete it there" } : {}),
        ...(prior !== undefined && prior.host !== host ? { previous: prior } : {}) };
      return track({group:host ?? "project",key:step,label:step}, task, (result, durationMs) => {
        // Timings are ephemeral UI observations. Do not reuse retries or failures as estimates.
        if (host !== undefined && result.ok && result.value.step.status === "ready" && result.value.events.length === 0)
          observed.set(step, { host, durationMs });
        return completion(result.ok ? result.value.step : { step, status: "action-required", failure: result.error }, headlessDiscovery);
      }, details);
    },
    retry: (event) => {
      if (emit === undefined) return writeLine(stageLabel(event.host, event.step), retryLabel(event));
      const group = event.host ?? "project";
      retryStarts.set(`${group}/${event.step}`,clock.now());
      return publish({group,key:event.step,label:event.step},"Retrying",0,retryLabel(event));
    },
  };
  return { track, observer };
};
