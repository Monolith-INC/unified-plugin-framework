import { trackerSignInNeeded } from "@agent-plugins/project";
import type { ToolingOutcome, ToolingStep } from "@agent-plugins/project";
import type { BootstrapEvent, BootstrapObserver } from "./tooling-bootstrap.js";
import type { HostName } from "./host-names.js";
import { recoveryFor } from "./tooling-recovery.js";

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
export const setupProgress = (write: (value: string) => void, headlessDiscovery: boolean, clock: Clock = monotonicClock) => {
  const totalSince = clock.now();
  const observed = new Map<ToolingStep, Observation>();
  const writeLine = (label: string, status: string): true => {
    write(`${label} — ${status} · total elapsed ${elapsed(clock.now() - totalSince)}
`);
    return true;
  };
  const track = async <T>(label: string, task: () => Promise<T>, outcome: (value: T, elapsedMs: number) => string, details: StageDetails = {}): Promise<T> => {
    const started = clock.now();
    const announce = (status: string) => writeLine(label, `${status} · step elapsed ${elapsed(clock.now() - started)}`);
    const progress = (status: string) => announce(`${status} · ${roughEstimate(clock.now() - started, details.previous)}${addHint(details.hint)}`);
    progress("running");
    const cancel = clock.heartbeat(() => progress("still running"));
    try {
      const result = await task();
      announce(outcome(result, clock.now() - started));
      return result;
    } catch (error) {
      announce("stopped unexpectedly");
      throw error;
    } finally {
      cancel();
    }
  };
  const observer: BootstrapObserver = {
    run: (host, step, task) => {
      const prior = observed.get(step);
      const details = { ...(step === "tracker" ? { hint: "if a browser sign-in opens, complete it there" } : {}),
        ...(prior !== undefined && prior.host !== host ? { previous: prior } : {}) };
      return track(stageLabel(host, step), task, (result, durationMs) => {
        // Timings are ephemeral UI observations. Do not reuse retries or failures as estimates.
        if (host !== undefined && result.ok && result.value.step.status === "ready" && result.value.events.length === 0)
          observed.set(step, { host, durationMs });
        return completion(result.ok ? result.value.step : { step, status: "action-required", failure: result.error }, headlessDiscovery);
      }, details);
    },
    retry: (event) => writeLine(stageLabel(event.host, event.step), retryLabel(event)),
  };
  return { track, observer };
};
