import { basename, isAbsolute, relative, sep } from 'node:path';
import { recoveryFor } from '../dist/tooling-recovery.js';

const controlCharacters = /[\p{Cc}\p{Cf}]/gu;
const ansiSequences = /\u001b(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~]|\][^\u0007]*(?:\u0007|\u001b\\))/gu;
const clean = (value) => String(value ?? '').replace(ansiSequences, '').replace(controlCharacters, '').trim();
const HOST_LABELS = Object.freeze({ codex: 'Codex', claude: 'Claude Code' });
const LOGIN_COMMANDS = Object.freeze({ codex: 'codex login', claude: 'claude auth login' });
const STEP_LABELS = Object.freeze({
  settings: 'project settings', cli: 'UPF command', skills: 'installed skills', dependencies: 'plugin dependencies',
  'host-discovery': 'host configuration', tracker: 'issue tracker', review: 'code review',
  'knowledge-runtime': 'project knowledge runtime', 'knowledge-settings': 'project knowledge settings',
  'knowledge-content': 'project knowledge', 'knowledge-server': 'project knowledge server', continuity: 'session continuity',
});
const HOST_CHECKS = Object.freeze(['skills', 'dependencies', 'host-discovery']);
const labelHost = (host) => HOST_LABELS[host] ?? clean(host);
const labelStep = (step) => STEP_LABELS[step] ?? clean(step);
const ready = ({ status }) => status === 'ready';
const continuityPending = ({ step, failure }) => step === 'knowledge-server' && failure?.code === 'continuity-setup-needed';
const outcomeLabel = (step) => labelStep(continuityPending(step) ? 'continuity' : step.step);
const unique = (values) => [...new Set(values)];
const lineFor = (label, values) => values.length === 0 ? [] : [`${label}: ${values.join(', ')}`];
const summaryClass = (step) => step.failure?.class ?? 'stop';
const terminalFailure = (step) => ['stop', 'preserve'].includes(summaryClass(step));
const openSteps = (value) => {
  const scoped = [
    ...(value.project?.steps ?? []),
    ...(value.hosts ?? []).flatMap(({ host, tooling }) => (tooling?.steps ?? []).map((step) => ({ ...step, host }))),
  ];
  return (scoped.length > 0 ? scoped : value.tooling?.steps ?? []).filter((step) => !ready(step));
};
const exitFor = (steps, strict) => steps.some(terminalFailure) ? 1
  : steps.some((step) => ['hand-off', 'user-action'].includes(summaryClass(step))) ? (strict ? 1 : 2) : 0;
const isSavedHandoff = (value, step) => {
  const code = step.failure?.code;
  const { action } = recoveryFor(step.step, code);
  const task = action.kind === 'hand-off' ? action.task : action.kind === 'acquire-knowledge'
    || (step.step === 'knowledge-server' && code === 'tooling-missing') ? 'knowledge-discovery' : null;
  return summaryClass(step) === 'hand-off' && Boolean(value.pendingTasks) && (value.handoffs ?? []).includes(task);
};
const hostChecksPassed = ({ status, tooling }) => status === 'ready'
  || HOST_CHECKS.every((check) => tooling?.steps?.some((step) => step.step === check && ready(step)));
const hostLines = (value) => [
  ...lineFor('Installation checks passed', (value.hosts ?? []).filter(hostChecksPassed).map(({ host }) => labelHost(host))),
  ...lineFor('Installation checks incomplete', (value.hosts ?? []).filter((run) =>
    !hostChecksPassed(run) && run.tooling?.steps?.some((step) => !ready(step))).map(({ host }) => labelHost(host))),
  ...lineFor('Host installation not fully checked', (value.hosts ?? [{ host: value.host }]).filter((run) =>
    run.host && !hostChecksPassed(run) && !run.tooling?.steps?.some((step) => !ready(step))).map(({ host }) => labelHost(host))),
];
const projectChecks = (value) => {
  const checks = value.project?.steps ?? [];
  const knowledgeReady = checks.some((step) => step.step === 'knowledge-content' && ready(step))
    && (value.hosts ?? []).some(({ tooling }) => tooling?.steps?.some((step) => step.step === 'knowledge-server' && (ready(step) || continuityPending(step))));
  return [...checks.filter((step) => step.step === 'tracker' && ready(step)).map(({ step }) => labelStep(step)),
    ...(knowledgeReady ? ['project knowledge'] : [])];
};
const preservedPath = ({ step, failure }) => {
  switch (true) {
    case failure?.code === 'invalid-codex-config': return '.codex/config.toml';
    case step === 'cli' && ['unmanaged-file', 'modified-file'].includes(failure?.code): return '.upf-tools/bin/agent-plugin';
    default: return null;
  }
};
const detailsFor = (step, handoffFailed) => {
  const failure = step.failure ?? {};
  const subject = step.host === undefined ? outcomeLabel(step) : `${labelHost(step.host)}: ${outcomeLabel(step)}`;
  const path = preservedPath(step);
  const description = [clean(failure.message), ...(path === null ? [] : [`Kept ${path} unchanged.`])].filter(Boolean).join(' ');
  const command = failure.code === 'host-sign-in-needed' ? LOGIN_COMMANDS[step.host] : undefined;
  const recovery = handoffFailed && summaryClass(step) === 'hand-off' ? ''
    : command === undefined ? clean(failure.recovery) : `Run ${command}, then rerun the installer.`;
  return { issue: description ? `${subject}: ${description}` : subject, recovery };
};
const displayLog = (log, project) => {
  const local = project === undefined || !isAbsolute(log) ? null : relative(project, log);
  return clean(local && !isAbsolute(local) && local !== '..' && !local.startsWith(`..${sep}`) ? local : log);
};
const diagnosticLines = (value, log, project) => [
  ...(value.hostCliPaths ?? []).map(({ host, path }) => `${labelHost(host)} private CLI: ${clean(path)}. Add its directory to PATH to run it by name.`),
  ...lineFor('Backups saved', (value.backups ?? []).map(clean)),
  ...(log === undefined ? [] : [log === null ? 'Setup log could not be saved.' : `Troubleshooting log: ${displayLog(log, project)}`]),
];
const initialAction = (value, passedHosts) => (value.workflows ?? []).includes('discovery')
  ? `Open ${passedHosts} in this project and ask it to help shape an idea.`
  : `Open ${passedHosts} in this project and try a workflow you enabled.`;
const nextSession = (passedHosts) => `Open a new ${passedHosts || 'agent'} session in this project and say: “Use the project-bootstrap skill to finish setup.”`;
const titleFor = (value, steps, bootstrapFailed, version) => {
  const release = version ? `UPF ${clean(version)}` : 'UPF';
  switch (true) {
    case bootstrapFailed || steps.some(terminalFailure): return `${release}: setup stopped`;
    case steps.length > 0 || value.status === 'action-required': return `${release} installed · setup needed`;
    case value.status === 'ready': return `${release}: setup checks passed`;
    default: return `${release}: selected checks passed`;
  }
};
const finishValue = (value, { strict, version, project, log, bootstrapFailed }) => {
  const steps = openSteps(value);
  const deferred = steps.filter((step) => !bootstrapFailed && isSavedHandoff(value, step));
  const blockers = steps.filter((step) => !deferred.includes(step)).map((step) => detailsFor(step, bootstrapFailed && !value.pendingTasks));
  const passedHosts = (value.hosts ?? []).filter(hostChecksPassed).map(({ host }) => labelHost(host)).join(' or ');
  const actions = unique([
    ...blockers.map(({ recovery }) => recovery).filter(Boolean),
    ...(deferred.length === 0 && !value.optionalHandoff ? [] : [nextSession(passedHosts)]),
    ...(bootstrapFailed && steps.every((step) => !terminalFailure(step)) && value.next ? [clean(value.next)] : []),
    ...(steps.length === 0 && !bootstrapFailed && !value.optionalHandoff && value.status === 'ready' ? [initialAction(value, passedHosts || 'your agent')] : []),
  ]);
  return {
    message: [
      titleFor(value, steps, bootstrapFailed, version),
      ...(project === undefined ? [] : [`Project: ${clean(basename(project))}`]),
      ...hostLines(value),
      ...lineFor('Verified for this project', projectChecks(value)),
      ...((value.project?.steps ?? []).some(step=>step.step === 'review' && ready(step))
        ? ['Review settings checked; live requirements and pull-request access not verified.'] : []),
      ...(value.pluginChecks ?? []).flatMap(({host,plugins}) => plugins.map(({plugin,installed,configured,live,reason}) =>
        `${labelHost(host)} · ${clean(plugin)}: installed ${clean(installed)}, configured ${clean(configured)}, live ${clean(live)}.${reason ? " " + clean(reason) : ""}`)),
      ...lineFor('Needs setup in your next session', unique(deferred.map(outcomeLabel))),
      ...blockers.map(({ issue }) => `Needs attention: ${issue}`),
      ...diagnosticLines(value, log, project),
      ...actions.map((action) => `Next: ${action}`),
    ].join('\n'),
    exitCode: exitFor(steps, strict),
  };
};
const finishFailure = (failure, { strict, log }) => {
  const pendingUserAction = failure.class === 'hand-off' || failure.class === 'user-action';
  return {
    message: [clean(failure.message) || 'Setup could not complete.', ...diagnosticLines({}, log), ...lineFor('Next', [clean(failure.recovery)].filter(Boolean))].join('\n'),
    exitCode: pendingUserAction && !strict ? 2 : 1,
  };
};

/** Render a setup receipt from the bootstrap result, without changing its exit policy. */
export const finishInstall = (stdout, options = {}) => {
  const parsed = (() => { try { return JSON.parse(stdout); } catch { return null; } })();
  return parsed?.ok === true && parsed.value !== null && typeof parsed.value === 'object'
    ? finishValue(parsed.value, options)
    : parsed?.ok === false && parsed.error !== null && typeof parsed.error === 'object'
      ? finishFailure(parsed.error, options)
      : { message: ['Setup stopped because the installer returned an unreadable result.', ...diagnosticLines({}, options.log)].join('\n'), exitCode: 1 };
};
