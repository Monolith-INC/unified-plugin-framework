import { NATIVE_AGILE_HANDOFF } from "./tracking-protocol.js";
import { isNativeImplementationOperation } from "./implementation.js";
import { isNativeTrackingOperation } from "./project-tracking.js";
import {
  PROJECT_KNOWLEDGE_DISCOVER,
  PROJECT_KNOWLEDGE_SETUP,
  projectSkillName,
  type CatalogSkillRef,
  type NonEmpty,
  type PluginKnowledgeStore,
  type PluginSkillRef,
  type WorkflowAdapter,
} from "./adapter.js";
import { discoveryLayerKey } from "./discovery.js";
import { LOCK_FILE, pinFor, type OnboardedLock, type PluginPin } from "./lock.js";
import { PRESENTATION_BLUEPRINTS, SHARED_INTERACTION_SECTION, groupOptions } from "./questions.js";

/** A rendered skill file, or why it could not be rendered. */
export type Rendered = { readonly ok: true; readonly text: string } | { readonly ok: false; readonly message: string };

const PLACEHOLDER = /\{\{([a-z]+)\}\}/g;

type Qualify = (ref: PluginSkillRef) => string;

/** How the agent invokes a materialized project-local skill: exact kebab-case name, disambiguated on contract collision. */
const qualifiedBy = (adapter: WorkflowAdapter<string>): Qualify => {
  const operations = new Set<string>(Object.keys(adapter.fulfil));
  return (ref) => `\`${projectSkillName(ref, operations)}\``;
};

/** "a", "a and b", "a, b and c". */
const andList = (items: readonly string[]): string =>
  items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1] ?? ""}`;

const uniquePlugins = (refs: readonly PluginSkillRef[]): readonly string[] => [...new Set(refs.map(({ plugin }) => plugin))];

const listed = (qualify: Qualify, refs: readonly PluginSkillRef[]): readonly string[] =>
  refs.map((ref) => `- ${qualify(ref)}${ref.use === undefined ? "" : ` — ${ref.use}`}`);

const oneOf = (qualify: Qualify, served: NonEmpty<PluginSkillRef>): string => {
  const [only, ...others] = served;
  return others.length === 0 && only.use === undefined
    ? `Use ${qualify(only)}, passing along the user's request and any flags.`
    : ["Hand the work to the skill that fits:", "", ...listed(qualify, served)].join("\n");
};

const DISCOVERY_FACILITATION_RULES: readonly string[] = Object.freeze([
  "",
  "### Session framing and facilitation",
  "",
  "- **Identify the active skill:** from the project root run `node .upf-tools/bin/agent-plugin project skill-source <codex|claude> <absolute SKILL.md path the host opened>` on those hosts. Use a verified project copy and retain the selected and expected paths and versions as internal diagnostics. Surface setup recovery only if it prevents the user's work from continuing.",
  "- **Frame the workflow first:** before asking any question, briefly state the active discovery mode, the stages this session will follow, and the written design artifact it will produce.",
  "- **Ground before asking:** read the user's starting idea file and the shared project knowledge store first, then summarize what is already known and what decisions remain open in 2–4 concise bullets before offering optional skills or launching research.",
  "- **One focused question at a time:** ask one concrete question per turn and never bundle multiple broad questions. When clear answers exist, send their options and **Other** through the Discovery adapter.",
  "- **Never silently downgrade a selected skill:** if a required layer or user-selected optional skill cannot activate because its project runtime or prerequisites are missing, run its recovery step or hand over to `repair-workflow` — never silently substitute an ad-hoc web search or shallow summary.",
  "- **Resume the selected work:** use the saved mode and extras. Run the installed lead skill within the recorded storyboard. Send a skill-result event with status completed for each observed outcome or status failed with its recovery. Use the state returned by the adapter for every answer and delegated result.",
  "- **Superpowers handoff:** open and follow the installed `brainstorming` skill to explore the idea and write the design. Return the saved file to Discovery for the review below. In this workflow its software exit to `writing-plans` is replaced by revision-specific design approval. A conversational agreement during brainstorming does not complete that approval. When the adapter returns complete, follow its work-item preview handoff immediately in the same chat. Agile Backlog Toolkit generates the drafts from the approved design; present its results for review. Keep publication a separate decision.",
  "- **Forge Idea:** when selected, activate the installed skill, resume or initialize its session, append decisions as it runs, and follow its exit steps. Record its outcome and report with skill-result, step bmad-forge-idea, and sessionRecord containing the project-local completed .memlog.md path. The CLI checks it and the adjacent forge-report.html. If initialization fails, disclose the failure and record the in-chat session as the skill directs, then record the persistence failure with its recovery.",
  "- **Review:** stage the saved design and invoke each requested lens using the installed skill. Read each returned result. Send a skill-result for each lens with the exact revision and material sent to that lens and its findings or explicit empty result. If a lens is unavailable, record status failed with its recovery. Report completion only for steps with an observed result.",
  "- **Show stage progress:** as each stage completes, briefly recap the settled decisions and name the next stage until the user approves the written design file.",
]);

const leadAndLayers = (adapter: WorkflowAdapter<string>, qualify: Qualify, [lead, ...layers]: NonEmpty<PluginSkillRef>): string =>
  [
    `Run ${qualify(lead)} throughout, passing along the user's request and any starting material.`,
    ...(layers.length === 0 ? [] : ["", "Add these at the stages shown:", "", ...listed(qualify, layers)]),
    ...(adapter.workflow === "discovery" ? DISCOVERY_FACILITATION_RULES : []),
  ].join("\n");

const delegate = (adapter: WorkflowAdapter<string>, qualify: Qualify, served: NonEmpty<PluginSkillRef>, operation: string): string => {
  switch (adapter.composition) {
    case "one-of":
      return oneOf(qualify, served);
    case "lead-and-layers":
      return leadAndLayers(adapter, qualify, served);
    case "content-view":
      return contentView(adapter, served);
  }
};

const contentView = (adapter: WorkflowAdapter<string>, served: NonEmpty<PluginSkillRef>): string => [
  "Use only these reviewed content excerpts under this workflow's contract. They are content guidance, not calls to native workflow conductors or their follow-up skills/scripts. The project's saved choices and authorization govern execution.",
  ...(adapter.contentViews ?? []).filter((view) => served.some(({ plugin, skill }) => plugin === view.plugin && (view.skill === "*" || skill === view.skill)))
    .map((view) => `### ${view.heading}\n\nSource: ${view.plugin}, \`${view.path}\` (reviewed source ${view.sourceDigest}).\n\n${view.content}`),
].join("\n\n");

const sameEntry = (x: PluginSkillRef) => (y: PluginSkillRef): boolean =>
  x.plugin === y.plugin && x.skill === y.skill && x.use === y.use;

/** The catalog entries this operation does not already use, each with its own `use`. */
const offeredCatalog = (
  adapter: WorkflowAdapter<string>,
  operation: string,
  served: readonly PluginSkillRef[],
): readonly CatalogSkillRef<string>[] => adapter.catalog.filter((entry) =>
  (entry.onRequestFor === undefined || entry.onRequestFor === operation) && !served.some(sameEntry(entry)));

const groupedCatalogLines = (qualify: Qualify, offered: readonly PluginSkillRef[], discovery: boolean): readonly string[] => {
  const groups = groupOptions(
    offered.map((ref) => ({
      label: qualify(ref),
      ...(ref.use === undefined ? {} : { description: discovery ? `${ref.use} (selection key: \`${discoveryLayerKey(ref)}\`)` : ref.use }),
      ...(ref.group === undefined ? {} : { group: ref.group }),
    })),
  );
  return groups.flatMap((group) => [
    `### ${group.name}`,
    "",
    ...group.options.map((option) => `- ${option.label}${option.description === undefined ? "" : ` — ${option.description}`}`),
    "",
  ]);
};

const offeredCatalogBlock = (qualify: Qualify, offered: readonly PluginSkillRef[], discovery: boolean): string => {
  const hasGroups = offered.some((ref) => ref.group !== undefined);
  return offered.length === 0
    ? ""
    : [
        "## Optional skills",
        "",
        discovery ? "The adapter offers these extra steps before the lead workflow begins. Honor the saved selection and run the selected work at the stages below."
          : "Offer the fitting optional steps and wait for the user’s decision through the shared question contract.",
        "",
        ...(hasGroups ? groupedCatalogLines(qualify, offered, discovery) : listed(qualify, offered)),
      ]
        .join("\n")
        .trimEnd();
};

const catalogBlock = (qualify: Qualify, catalog: readonly CatalogSkillRef<string>[], discovery: boolean): string => {
  const offered = catalog.filter((entry) => entry.onRequestFor === undefined);
  const onRequest = catalog.filter((entry) => entry.onRequestFor !== undefined);
  return [
    offeredCatalogBlock(qualify, offered, discovery),
    ...(onRequest.length === 0 ? [] : [[
      "## On-request companions",
      "",
      "Run a companion only after the user accepts or explicitly requests it.",
      "Check availability only after acceptance and after the companion’s stage conditions are met. If it is missing, explain how to restore it without blocking the main workflow.",
      "",
      ...listed(qualify, onRequest),
    ].join("\n")]),
  ].filter(Boolean).join("\n\n");
};

/** The skills to look for: every one the operation runs, plus one offered skill of each other required plugin. */
const checkedSkills = (served: readonly PluginSkillRef[], offered: readonly PluginSkillRef[]): readonly PluginSkillRef[] => [
  ...served,
  ...uniquePlugins(offered)
    .filter((plugin) => !served.some((ref) => ref.plugin === plugin))
    .flatMap((plugin) => offered.find((ref) => ref.plugin === plugin) ?? []),
];

const sharedStoreStep = (qualify: Qualify, stores: readonly PluginKnowledgeStore[]): readonly string[] =>
  stores.length === 0
    ? []
    : [
        "3. **Shared store:** each plugin below must record the same directory as `knowledgeRoot`. If one does not, run its setup skill, give it the project knowledge store's directory as its knowledge store, then continue.",
        ...stores.map(({ plugin, file, key, setup }) => `   - \`${file}\` sets \`${key.join(".")}\`; setup skill ${qualify({ plugin, skill: setup })}.`),
      ];

const bmadRuntimeStep = (adapter: WorkflowAdapter<string>, stepNumber: number): readonly string[] =>
  adapter.bareSkillPlugins.includes("bmad-method")
    ? [
        `${stepNumber}. **BMad project runtime:** \`_bmad/scripts/resolve_customization.py\`, \`_bmad/scripts/resolve_config.py\` and \`_bmad/config.toml\` exist in the project. If any are missing, run the \`bmad\` skill's setup (or run \`python3.12 .upf-tools/plugins/bmad-method/source/skills/bmad/scripts/setup.py --project-root <project> --skill .upf-tools/plugins/bmad-method/source/skills/bmad --root <active-skills-dir>\`) and verify they exist before continuing; if setup cannot run, hand over to \`repair-workflow\`.`,
      ]
    : [];

/** The version each required plugin is pinned at; a heads-up for the user, never a reason to stop. */
const testedWith = (pins: readonly PluginPin[]): string =>
  ` This workflow is tested with ${andList(pins.map(({ plugin, version }) => `\`${plugin}\` ${version}`))}. If the session shows another version installed, mention it to the user once, in one line, and continue.`;

const readiness = (
  adapter: WorkflowAdapter<string>,
  qualify: Qualify,
  checked: readonly PluginSkillRef[],
  pins: readonly PluginPin[],
): string =>
  [
    "## Check readiness and recover",
    "",
    "Use the project's saved language for communication, documentation and other prose. Work-item actions go through `project-operations`, which uses the configured project adapter and runs `project-bootstrap` only when setup is missing. Do not choose a tracker or call its native tools from this workflow.",
    "",
    "Before starting, check each step in order. When a step fails, take its recovery action and continue. Involve the user only where a step says so, in one short message. If a recovery step fails or hits a severe problem no listed recovery fixes, hand over to `repair-workflow` with the failing step, error summary and original operation so the work can resume once repaired.",
    "",
    `1. **Available:** ${andList(checked.map(qualify))} ${checked.length === 1 ? "is" : "are"} available in this session. If not, ask the user to install and enable ${andList(pins.map(({ plugin }) => `\`${plugin}\``))} for this host, then continue once it is.${testedWith(pins)}`,
    `2. **Project knowledge store:** \`project-knowledge.json\` (or legacy \`.project-knowledge.json\`) names a \`knowledgeRoot\` whose \`catalog.tsv\` is populated. If the locator or store directory is missing, run ${qualify(PROJECT_KNOWLEDGE_SETUP)} with its recommended defaults (preserving any existing \`documentMode\`, \`docsRoot\` and \`vaultRoot\` fields); if the locator already exists and \`catalog.tsv\` is empty, skip setup and fill the store directly with ${qualify(PROJECT_KNOWLEDGE_DISCOVER)} (writing through \`node .upf-tools/bin/maks curate\` so version tokens and validation apply), or ask the user to fill it; never report ready while the store is empty.`,
    "   From the project root, run `node .upf-tools/bin/maks find --project . <terms>` or `node .upf-tools/bin/maks fetch --project . <unit-id>`. If the launcher is missing, use `project-bootstrap` to restore it.",
    ...sharedStoreStep(qualify, adapter.knowledgeStores),
    ...bmadRuntimeStep(adapter, adapter.knowledgeStores.length === 0 ? 3 : 4),
    "",
    adapter.workflow === "discovery" ? [
      "## Presenting Discovery choices",
      "",
      "Route every fixed choice through the installed UPF Discovery adapter tool `upf_discovery_entry`. Include the absolute current `project` path. Delegated skills supply question wording, options and results. The adapter selects the channel and the runtime records the answer. This applies to research consent, initiative choices, methods, and approvals.",
      "",
      "When the adapter returns showChoice, call its named tool with the project and exact session and instance; include the current chat ID when available. Only the pending decision opens a canvas. Let the view submit the answer. For a native prompt, wait for the tool to return the answer. Present numbered rows only when the adapter returns a pending text decision. Submit the literal reply with `session` and `response: {channel: 'text', instance, value}` through the same tool. If it returns `needs-custom`, ask for the literal custom answer and send it to the pending decision. Keep internal `presentation.diagnostic`, identifiers and tool details out of user-facing text. If a view is unavailable, send `session` and `fallback` with the affected instance to the adapter. Use the returned replacement. Keep open questions conversational.",
      "",
      "If the host tool is unavailable, use the installed launcher `node .upf-tools/bin/agent-plugin question route <json>` for the same adapter operation. Keep the returned session and use its pending decision or recovery. Do not assemble a separate menu or call a host question tool directly.",
    ].join("\n") : SHARED_INTERACTION_SECTION,
    "",
    PRESENTATION_BLUEPRINTS,
    ...(adapter.workflow === "discovery" ? [
      "",
      "## Discovery directions",
      "",
      "For a backlog item, enter through project-operations. The entry operation records the chosen mode and extras once. For an untracked idea, send `operation: 'entry'`, `title` and the selected Discovery mode. If the result is `entry-choice`, present its pending decision and wait for the user's reply before running brainstorming or drafting a design. Continue once the entry returns `selected`. On resume, read the saved state using `operation: 'next'` and `session`. For each transition send `operation: 'next'`, `session` and the applicable `event`. A read does not advance the storyboard.",
      "",
      "Before entering a discussion or invoking its delegated skills, advance from context through a recorded direction. Send `event: {kind: 'ask', language, wording}` for storyboard directions, with project language and localized wording when needed. Use `facts` only when the current context resolves one direction unambiguously. Use `advance` for a single available direction. Consume the returned state for every later event.",
      "",
      "For delegated fixed choices in a conversation, send `event: {kind: 'ask-choice', scope: 'delegated', question}`. Supply a single or several choice with stable option keys and labels, or a confirm question with acceptLabel, declineLabel and safeDefault `decline`. Resume with the returned `state.decisionAnswer.answer` before running the selected work. Record observed skill results through the same tool.",
      "",
      "For Advanced Elicitation, follow the recorded `elicitation` direction. Use the installed method catalog to build the several-choice question, with stable method keys and `allowNone: true` for Proceed. Send `ask-choice` with `scope: 'elicitation-methods'`. Use `@reshuffle` and `@list-all` for those standalone actions. Run the returned selected methods, then send an `elicitation` event with action `review`, a fresh event ID and the current session and occurrence. Show the method findings and ask the Apply or Reject confirmation with `scope: 'elicitation-review'`. Apply changes only after recorded acceptance. Repeat the menu or return to the conversation through the saved storyboard.",
      "",
      "After saving the design, request `operation: 'design'` with its project path. To enter review send `advance` with the returned designPath, material and revision, then `ask` through the adapter. Present the written design and its exact revision for approval only once that revision has a pending review decision. For an edit, show the new receipt, send `review-revision` and rerun the requested lenses. Only the recorded complete state confirms approval. Keep the approved file unchanged.",
    ] : []),
  ].join("\n");

const generated = (adapter: WorkflowAdapter<string>, operation: string): string =>
  `<!-- Assembled at release time from the ${operation} template in skills/ and the ${adapter.workflow} adapter. Edit those, not this copy. -->\n\n## Select execution mode\n\nUse inline mode by default. Restore a saved mode on resume; managed mode requires explicit delegation or project workflow authorization. In managed mode, load \`agent-management\` once and run \`node .upf-tools/bin/agent-plugin management handoff ${operation}\`. Follow its manager guidance and the shared workflow instructions below in the main session, including readiness, approval, checkpoint and recovery before dependent dispatch. Delegate bounded production work as directed; give each agent only the returned workerGuidance for its role and its bounded brief. Preserve existing approvals and reconcile running work before changing mode.`;

/** Everything one operation renders from: the operation's skills, the catalog it offers, and the required plugins' pins. */
type Inputs = {
  readonly adapter: WorkflowAdapter<string>;
  readonly operation: string;
  readonly served: NonEmpty<PluginSkillRef>;
  readonly offered: readonly CatalogSkillRef<string>[];
  readonly pins: readonly PluginPin[];
};

const sections = ({ adapter, operation, served, offered, pins }: Inputs): ReadonlyMap<string, string> => {
  const qualify = qualifiedBy(adapter);
  const checked = checkedSkills(served, offered.filter((entry) => entry.onRequestFor === undefined));
  const readinessPlugins = uniquePlugins(checked);
  return new Map([
    ["generated", generated(adapter, operation)],
    ["readiness", readiness(adapter, qualify, checked, pins.filter(({ plugin }) => readinessPlugins.includes(plugin)))],
    ["delegate", adapter.workflow === "project-tracking" && operation === "track-from-design"
      ? "Invoke the original pinned Agile refine-backlog skill and its native MCP tool from the returned handoff; no framework content view."
      : delegate(adapter, qualify, served, operation)],
    ["catalog", catalogBlock(qualify, offered, adapter.workflow === "discovery")],
    ...(adapter.protocol === undefined ? [] : [["protocol", adapter.workflow === "project-tracking" && operation === "track-from-design" ? NATIVE_AGILE_HANDOFF : adapter.protocol] as const]),
  ]);
};

/** Placeholders a template must contain: the catalog's only when this operation offers one. */
const requiredPlaceholders = (offered: readonly PluginSkillRef[]): readonly string[] =>
  offered.length === 0 ? ["generated", "readiness", "delegate"] : ["generated", "readiness", "delegate", "catalog"];

const placeholdersIn = (template: string): readonly string[] => [...template.matchAll(PLACEHOLDER)].map(([, name]) => name ?? "");

/** Why a template cannot be filled from these inputs, or `undefined` when it can. */
const templateProblem = (template: string, inputs: Inputs, known: ReadonlyMap<string, string>, unpinned: readonly string[]): string | undefined => {
  const present = placeholdersIn(template);
  const unknown = present.filter((name) => !known.has(name));
  const missing = requiredPlaceholders(inputs.offered).filter((name) => !present.includes(name));
  const missingView = inputs.adapter.composition === "content-view" && !(inputs.adapter.workflow === "project-tracking" && inputs.operation === "track-from-design") && inputs.served.some((ref) =>
    !(inputs.adapter.contentViews ?? []).some((view) => view.plugin === ref.plugin && view.skill === ref.skill && view.content.trim().length > 0));
  return unknown.length > 0
    ? `Unknown template placeholders: ${unknown.join(", ")}.`
    : missing.length > 0
      ? `The ${inputs.operation} template is missing placeholders: ${missing.map((name) => `{{${name}}}`).join(", ")}.`
      : unpinned.length > 0
        ? `${unpinned.join(", ")} has no pin in ${LOCK_FILE}: pin it with agent-plugin upgrade-check before release.`
        : missingView
          ? `The ${inputs.operation} content view is incomplete; review and rebuild its published content selections.`
          : inputs.adapter.protocol !== undefined && !present.includes("protocol")
            ? `The ${inputs.operation} template is missing placeholders: {{protocol}}.`
            : undefined;
};

/** Fills a skill template from the adapter's mapping for one operation and the framework's lock. Pure. */
export const renderSkill = (template: string, adapter: WorkflowAdapter<string>, operation: string, lock: OnboardedLock): Rendered => {
  const served = (adapter.fulfil as Readonly<Record<string, NonEmpty<PluginSkillRef> | undefined>>)[operation];
  const offered = served === undefined ? [] : offeredCatalog(adapter, operation, served);
  // Every plugin a session may use needs a release pin, including on-request companions.
  const required = served === undefined ? [] : uniquePlugins([...served, ...offered]);
  const pins = required.flatMap((plugin) => pinFor(lock, plugin, adapter.workflow) ?? []);
  const unpinned = required.filter((plugin) => pinFor(lock, plugin, adapter.workflow) === undefined);
  const inputs = served === undefined ? undefined : { adapter, operation, served, offered, pins };
  const known = inputs === undefined ? undefined : sections(inputs);
  const problem = inputs === undefined || known === undefined ? undefined : templateProblem(template, inputs, known, unpinned);
  return isNativeTrackingOperation(operation) && adapter.workflow === "project-tracking"
    ? { ok: false, message: `Operation "${operation}" uses the original pinned Agile skill, not a framework template.` }
    : isNativeImplementationOperation(operation) && adapter.workflow === "implementation"
      ? { ok: false, message: 'Operation "implement-work" delegates to native Codex Workflows via the installed codex_workflows skill after verified Start; fetch the current native entry point, not a framework template.' }
    : inputs === undefined || known === undefined
    ? { ok: false, message: `The ${adapter.workflow} adapter has no operation "${operation}".` }
    : problem !== undefined
      ? { ok: false, message: problem }
      : { ok: true, text: template.replace(PLACEHOLDER, (_match, name: string) => known.get(name) ?? "") };
};
