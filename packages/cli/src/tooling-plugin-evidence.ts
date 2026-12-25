import type { ToolingOutcome, ToolingStep } from "@agent-plugins/project";
import type { HostName } from "./host-names.js";
import type { HostSetup } from "./tooling-bootstrap.js";
import { pluginNames } from "./tooling-host.js";
import { forHost, type AcceptedPlan } from "./tooling-input.js";
import { requestsNativeWorkflows, needsNativeCodex } from "./tooling-native-codex.js";

type Verification = "verified" | "not-verified";
type PluginCheck = {
  readonly plugin: string;
  readonly installed: Verification;
  readonly configured: Verification | "not-supported";
  readonly live: "not-verified";
  readonly reason?: string;
};
type HostChecks = { readonly host: HostName; readonly plugins: readonly PluginCheck[] };

const native = "codex-workflows-plugin";
const configSteps: Readonly<Record<string, readonly ToolingStep[]>> = {
  "agent-continuity": ["knowledge-server"],
  "agile-backlog-toolkit": ["tracker"],
  "monolithic-agent-knowledge-store": ["knowledge-runtime", "knowledge-settings", "knowledge-content", "knowledge-server"],
  "monolithic-code-review-toolkit": ["review"],
  [native]: ["knowledge-server", "tracker"],
};

export const pluginEvidence = (plugin: string, steps: readonly ToolingOutcome[], nativeTracker: boolean): PluginCheck => {
  if (plugin === native && !nativeTracker) return { plugin, installed: "not-verified", configured: "not-supported", live: "not-verified",
    reason: "Owner-managed Workflows service registration is verified only for the local UPF binding; other trackers and non-Linux hosts are not qualified by this step." };
  const pass = (step: ToolingStep) => steps.some((check) => check.step === step && check.status === "ready");
  return {
    plugin,
    installed: pass("dependencies") && (plugin !== native || pass("knowledge-server")) ? "verified" : "not-verified",
    configured: pass("dependencies") && pass("host-discovery") && (configSteps[plugin] ?? []).every(pass) ? "verified" : "not-verified",
    live: "not-verified",
  };
};

export const pluginChecks = (plan: AcceptedPlan, setup: HostSetup, nativeTracker: boolean): readonly HostChecks[] =>
  setup.hosts.map(({ host, tooling }) => {
    const input = forHost(plan, host);
    const plugins = [...pluginNames(input), ...(requestsNativeWorkflows(input) ? [native] : [])];
    const steps = [...setup.project.steps, ...tooling.steps];
    return { host, plugins: plugins.map((plugin) => pluginEvidence(plugin, steps, nativeTracker && needsNativeCodex(input))) };
  });
