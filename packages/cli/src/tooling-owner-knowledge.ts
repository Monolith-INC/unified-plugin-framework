import { isDeepStrictEqual } from "node:util";
import { join, resolve } from "node:path";
import { object, fail, ok, type Result } from "@agent-plugins/project";
import { stableJson } from "@agent-plugins/compiler";
import { type HostName } from "./host-names.js";
import { directory, readConfinedText, writeText } from "./tooling-files.js";
import { command, selectEnvironment } from "./tooling-process.js";
import { parseStrictJson, parseToml, readRegistrationSources, selectHookRegistry } from "./tooling-registration-sources.js";
import { OWNER_CAPABILITIES, runOwnerLifecycle, type OwnerLifecycleAdapter, type OwnerObservation, type OwnerOperation } from "./tooling-owner-lifecycle.js";
import { releaseIdentity } from "./tooling-upgrade-journal.js";

/** Expected readback of the verified hooks-only owner contract, not a registry writer. */
const quote = (value: string): string => /^[A-Za-z0-9_@%+=:,./-]+$/u.test(value) ? value : "'" + value.replaceAll("'", "'\"'\"'") + "'";
const KNOWLEDGE_OWNER_VERSION = "0.4.4" as const;
type KnowledgeVersion = "0.4.3" | typeof KNOWLEDGE_OWNER_VERSION;
export const knowledgeOwnerGroups = (launcher: string,host:HostName="codex",version:KnowledgeVersion=KNOWLEDGE_OWNER_VERSION) => [
  { event: "SessionStart", matcher: "", action: "orient" },
  { event: "UserPromptSubmit", matcher: "", action: "inject" },
  { event: "PreToolUse", matcher: "Read|Edit|Write|MultiEdit|apply_patch|Bash|Grep|Glob", action: "gate" },
  ...(host==="codex"&&version===KNOWLEDGE_OWNER_VERSION?[{event:"PostToolUse",matcher:"^Bash$",action:`observe-query --launcher ${quote(launcher)}`}]:[]),
  { event: "Stop", matcher: "", action: "session-end" },
].map(({event, matcher, action}) => ({ event, group: { matcher, hooks: [{ type: "command", command: `${quote(launcher)} ${action}` }] } }));

/** Historical UPF JSON spelling, used only to recognize an explicitly approved retirement. */
export const legacyKnowledgeGroups = (launcher: string) => knowledgeOwnerGroups(launcher,"codex","0.4.3").map(({event,group})=>({
  event, group:{...group,hooks:group.hooks.map(hook=>({...hook,command:JSON.stringify(launcher)+" "+hook.command.split(" ").at(-1)}))},
}));

const record = (value: unknown): Readonly<Record<string, unknown>> => object(value) ? value : {};
const canonical = (value: unknown): string => stableJson(value as Parameters<typeof stableJson>[0]);
const candidate = (value: unknown, launcher: string): boolean => typeof value === "string" &&
  (value.includes(launcher) || value.includes(quote(launcher)) || value.includes(".upf-tools/bin/maks") || value.includes(".upf-tools\\bin\\maks") || value.includes(".monolithic-agent-knowledge-store/bin/maks") || /^(?:maks|['"]maks['"])(?:\s|$)/u.test(value));
const mentions = (group: unknown, launcher: string): boolean => candidate(record(group).command, launcher) ||
  (Array.isArray(record(group).hooks) && (record(group).hooks as readonly unknown[]).some(hook => candidate(record(hook).command, launcher)));

type ObservedGroups = { readonly state: "absent" | "exact" | "partial" | "conflict"; readonly unrelated: string };
export const inspectKnowledgeGroups = (value: unknown, launcher: string,host:HostName="codex",version:KnowledgeVersion=KNOWLEDGE_OWNER_VERSION): ObservedGroups => {
  const doc = record(value);
  const hooks = record(doc.hooks);
  const rows = Object.entries(hooks).flatMap(([event, groups]) => Array.isArray(groups) ? groups.map(group => ({event, group})) : []);
  const expected = knowledgeOwnerGroups(launcher,host,version);
  const found = rows.filter(({group}) => mentions(group, launcher));
  const complete = expected.filter(spec => found.filter(item => isDeepStrictEqual(item,spec)).length === 1);
  const unrelatedRows = Object.fromEntries(Object.entries(hooks).flatMap(([event, groups]) => {
    const kept = Array.isArray(groups) ? groups.filter(group => !mentions(group,launcher)) : [];
    return kept.length ? [[event,kept]] : [];
  }));
  const unrelated = releaseIdentity(canonical({ ...doc, hooks: unrelatedRows }));
  const invalid = !object(value) || (doc.hooks !== undefined && !object(doc.hooks)) ||
    Object.values(hooks).some(groups => !Array.isArray(groups) || groups.some(group => !object(group)));
  return { state: invalid || found.length !== complete.length ? "conflict" : found.length === 0 ? "absent" :
    found.length === expected.length ? "exact" : "partial", unrelated };
};

export interface KnowledgeOwnerContext {
  readonly project: string; readonly host: HostName; readonly python: string;
  readonly launcher: string; readonly installer: string;
}
type Registry = { readonly path: string; readonly format: "json" | "toml"; readonly raw: string | null; readonly groups: ObservedGroups };
type Receipt = { readonly schema: 1; readonly owner: "MAKS"; readonly version: KnowledgeVersion; readonly project: string;
  readonly host: HostName; readonly registry: string; readonly format: "json" | "toml"; readonly launcher: string;
  readonly phase: "installing" | "verified" | "removing" | "removed"; readonly unrelated: string };
const blocked = (): Result<never> => fail("knowledge-owner-conflict","MAKS registration ownership or the existing hook registry is uncertain.",
  "Preserve existing hooks and reconcile their provenance in the accepted migration plan before retrying.");
export const knowledgeReceiptRelative = (host: HostName): string => `.upf-tools/knowledge-owner-${host}.json`;
const receiptPath = (context: KnowledgeOwnerContext): string => join(context.project,knowledgeReceiptRelative(context.host));
const readRegistry = async (context: KnowledgeOwnerContext): Promise<Result<Registry>> => {
  const {project,host,python,launcher} = context;
  const sources = await readRegistrationSources(project,host,python);
  const selected = selectHookRegistry(project,host,sources);
  if (selected.status !== "available") return blocked();
  const other = sources.filter(source => host === "claude" && source.path === join(project,".claude/settings.json"));
  if (other.some(source => source.status === "failure" || source.status === "parsed" && inspectKnowledgeGroups(source.value,launcher,host).state !== "absent")) return blocked();
  const {source} = selected;
  const raw = await readConfinedText(project,source.path,python);
  if (!raw.ok) return raw;
  const parsed = await (raw.value === null ? Promise.resolve({}) : source.format === "toml" ? parseToml(python,raw.value) :
    parseStrictJson(python,raw.value!)).catch(() => null);
  if (parsed === null || (source.status === "parsed" && !isDeepStrictEqual(parsed,source.value)) ||
    (source.status === "absent" && raw.value !== null)) return blocked();
  const groups = inspectKnowledgeGroups(parsed,launcher,host);
  const marker = raw.value?.includes("BEGIN MAKS managed hooks") || raw.value?.includes("END MAKS managed hooks");
  // This exact block is checked only as a readback proof; the native installer writes it.
  const expectedBlock = (version:KnowledgeVersion) => "\n# BEGIN MAKS managed hooks\n" + knowledgeOwnerGroups(launcher,host,version).map(({event,group}) =>
    `[[hooks.${event}]]\nmatcher = ${JSON.stringify(group.matcher)}\n[[hooks.${event}.hooks]]\ntype = "command"\ncommand = ${JSON.stringify(group.hooks[0]!.command)}\n`).join("") + "# END MAKS managed hooks\n";
  const exactMarker = (version:KnowledgeVersion) => raw.value !== null && raw.value.split(expectedBlock(version)).length === 2 &&
    raw.value.split("BEGIN MAKS managed hooks").length === 2 && raw.value.split("END MAKS managed hooks").length === 2;
  const priorInline = groups.state === "partial" && exactMarker("0.4.3") && inspectKnowledgeGroups(parsed,launcher,host,"0.4.3").state === "exact";
  const conflict = source.format === "toml" && !priorInline && ((groups.state === "exact" && !exactMarker(KNOWLEDGE_OWNER_VERSION)) || (marker && !exactMarker(KNOWLEDGE_OWNER_VERSION)) ||
    (groups.state === "partial") || (groups.state === "absent" && marker));
  return ok({path:source.path,format:source.format,raw:raw.value,groups:conflict ? {...groups,state:"conflict"} : groups});
};
const receiptFor = (context: KnowledgeOwnerContext, registry: Registry, phase: Receipt["phase"]): Receipt => ({
  schema:1,owner:"MAKS",version:KNOWLEDGE_OWNER_VERSION,project:resolve(context.project),host:context.host,registry:registry.path,
  format:registry.format,launcher:context.launcher,phase,unrelated:registry.groups.unrelated,
});
/** A final inline owner removal can leave the config without a hook table. Check the old source directly. */
const removedInline = async (context:KnowledgeOwnerContext,registry:Registry,unrelated:string):Promise<boolean>=>{
  if (context.host!=="codex" || registry.format!=="json" || registry.raw!==null) return false;
  const text=await readConfinedText(context.project,join(context.project,".codex/config.toml"),context.python);
  if (!text.ok || text.value===null || /(?:BEGIN|END) MAKS managed hooks/u.test(text.value)) return false;
  const parsed=await parseToml(context.python,text.value).catch(()=>null);
  const groups=inspectKnowledgeGroups(parsed,context.launcher,context.host);
  return groups.state==="absent" && groups.unrelated===unrelated;
};
const readReceipt = async (context: KnowledgeOwnerContext, registry: Registry): Promise<Result<{readonly raw: string | null; readonly receipt: Receipt | null}>> => {
  const raw = await readConfinedText(context.project,receiptPath(context),context.python);
  if (!raw.ok) return raw;
  if (raw.value === null) return ok({raw:null,receipt:null});
  try {
    const value = record(await parseStrictJson(context.python,raw.value));
    const phase = value.phase;
    const transitioned=phase==="removing" && value.format==="toml" && typeof value.unrelated==="string" &&
      await removedInline(context,registry,value.unrelated);
    const expected = receiptFor(context,transitioned?{...registry,path:join(context.project,".codex/config.toml"),format:"toml"}:registry,phase as Receipt["phase"]);
    return ["installing","verified","removing","removed"].includes(String(phase)) &&
      typeof value.unrelated === "string" && /^[a-f0-9]{64}$/u.test(value.unrelated) &&
      (isDeepStrictEqual(value,{...expected,unrelated:value.unrelated}) ||
        value.version==="0.4.3" && phase==="verified" && isDeepStrictEqual(value,{...expected,version:"0.4.3",unrelated:value.unrelated})) ? ok({raw:raw.value,receipt:value as unknown as Receipt}) : blocked();
  } catch { return blocked(); }
};
const observe = (registry: Registry, receipt: Receipt | null): OwnerObservation => {
  const {state,unrelated} = registry.groups;
  const evidence = `MAKS hooks-only ${registry.format} registry: ${state}`;
  const proved = receipt?.phase === "verified" || receipt?.phase === "installing" && receipt.unrelated === unrelated ||
    receipt?.phase === "removing" && receipt.unrelated === unrelated || registry.format === "toml" && state === "exact";
  return {state:state === "conflict" ? "conflict" : state === "absent" ? "absent" : state === "exact" && proved ? "verified" :
    state === "partial" && (receipt?.phase === "verified" || receipt?.phase === "installing" && receipt.unrelated === unrelated) ? "repairable" : "conflict",evidence};
};
const inspect = async (context: KnowledgeOwnerContext): Promise<Result<OwnerObservation>> => {
  const verified = await verifyKnowledgeInstaller(context);
  if (!verified.ok) return verified;
  const registry = await readRegistry(context);
  if (!registry.ok) return registry;
  const receipt = await readReceipt(context,registry.value);
  return receipt.ok ? ok(observe(registry.value,receipt.value.receipt)) : receipt;
};
const saveReceipt = async (context: KnowledgeOwnerContext, registry: Registry, phase: Receipt["phase"], previous: string | null): Promise<Result<string>> => {
  const parent = await directory(context.project,join(context.project,".upf-tools"));
  return parent.ok ? writeText(context.project,receiptPath(context),JSON.stringify(receiptFor(context,registry,phase),null,2)+"\n",previous,context.python) : parent;
};
/** Pin the executable bytes separately: the portable manifest digest does not cover installer scripts. */
export const KNOWLEDGE_OWNER_INSTALLER_SHA256 = "e319fbe57603f202a10a026b5048db5b335771f9c8996b755ec1f03ab1530075";
export const verifyKnowledgeInstaller = async (context: KnowledgeOwnerContext): Promise<Result<string>> => {
  const source = await readConfinedText(context.project,context.installer,context.python);
  return source.ok && source.value !== null && releaseIdentity(source.value) === KNOWLEDGE_OWNER_INSTALLER_SHA256
    ? ok(context.installer) : fail("knowledge-owner-script-unverified","MAKS 0.4.4 native installer does not match its verified release.",
      "Stage the pinned owner release and retry; do not invoke the unverified script.");
};
const invokeInstaller = (context:KnowledgeOwnerContext,remove:boolean) => {
  return command("bash",[context.installer,"--dest",context.project,"--target",context.host,"--hooks-only","--launcher",context.launcher,...(remove?["--uninstall"]:[])],context.project,60_000,
    {...selectEnvironment(process.env,["PATH","HOME","USERPROFILE","SYSTEMROOT","SystemRoot","TEMP","TMP","TMPDIR","LANG","LC_ALL"]),MAKS_PYTHON:context.python});
};
const native = async (context: KnowledgeOwnerContext, remove: boolean): Promise<Result<unknown>> => {
  const installer = await verifyKnowledgeInstaller(context);
  if (!installer.ok) return installer;
  const previous = await readRegistry(context);
  if (!previous.ok) return previous;
  const receipt = await readReceipt(context,previous.value);
  if (!receipt.ok) return receipt;
  const status = observe(previous.value,receipt.value.receipt).state;
  if (!(remove ? ["verified","repairable"] : ["absent","repairable"]).includes(status)) return blocked();
  const phase = remove ? "removing" : "installing";
  const saved = await saveReceipt(context,previous.value,phase,receipt.value.raw);
  if (!saved.ok) return saved;
  const confirm = await readRegistry(context);
  if (!confirm.ok || confirm.value.raw !== previous.value.raw) return blocked();
  const result = await invokeInstaller(context,remove);
  if (!result.ok) return result;
  const after = await readRegistry(context);
  if (!after.ok) return after;
  const transitioned=remove && previous.value.format==="toml" && await removedInline(context,after.value,previous.value.groups.unrelated);
  if (!transitioned && (after.value.path !== previous.value.path || after.value.groups.state !== (remove ? "absent" : "exact") ||
    after.value.groups.unrelated !== previous.value.groups.unrelated)) return blocked();
  const live = await readReceipt(context,transitioned?previous.value:after.value);
  if (!live.ok || live.value.receipt?.phase !== phase || live.value.receipt.unrelated !== previous.value.groups.unrelated) return blocked();
  return saveReceipt(context,after.value,remove ? "removed" : "verified",live.value.raw);
};
/** Migration already has a private durable intent. Do not create a second pending receipt. */
export const runMigratedKnowledgeOwner = async (context:KnowledgeOwnerContext,retired:string):Promise<Result<unknown>>=>{
  const installer=await verifyKnowledgeInstaller(context);
  if (!installer.ok) return installer;
  const previous=await readRegistry(context);
  if (!previous.ok) return previous;
  const receipt=await readReceipt(context,previous.value);
  if (!receipt.ok || receipt.value.raw!==null || previous.value.raw!==retired || previous.value.groups.state!=="absent") return blocked();
  const result=await invokeInstaller(context,false);
  const after=await readRegistry(context);
  // Exact established owner output is authoritative even if the process acknowledgement was lost.
  return after.ok && after.value.path===previous.value.path && after.value.groups.state==="exact" &&
    after.value.groups.unrelated===previous.value.groups.unrelated ? ok(true) : result.ok ? blocked() : result;
};
/** Only the approved journal's installing phase may recover a lost final receipt. */
export const recordMigratedKnowledgeOwner = async (context:KnowledgeOwnerContext,retired:string):Promise<Result<boolean>>=>{
  const registry=await readRegistry(context);
  if (!registry.ok) return registry;
  const baseline=await parseStrictJson(context.python,retired).catch(()=>null);
  const expected=inspectKnowledgeGroups(baseline,context.launcher,context.host);
  if (expected.state!=="absent" || registry.value.groups.state!=="exact" ||
    registry.value.groups.unrelated!==expected.unrelated) return blocked();
  const receipt=await readReceipt(context,registry.value);
  if (!receipt.ok) return receipt;
  if (receipt.value.raw!==null) return receipt.value.receipt?.phase==="verified" && receipt.value.receipt.unrelated===expected.unrelated ? ok(true) : blocked();
  const saved=await saveReceipt(context,registry.value,"verified",null);
  return saved.ok?ok(true):saved;
};
const adapter: OwnerLifecycleAdapter<KnowledgeOwnerContext> = {
  id:"knowledge",capabilities:OWNER_CAPABILITIES.knowledge,inspect,
  operations:{install:context=>native(context,false),repair:context=>native(context,false),remove:context=>native(context,true),verify:async context=>inspect(context)},
};
export const knowledgeOwner = (context: KnowledgeOwnerContext, operation: OwnerOperation, authorized: boolean) =>
  runOwnerLifecycle(adapter,context,operation,authorized);

/** The setup operation chooses native install or guarded repair from exact owner evidence. */
export const ensureKnowledgeOwner = async (context: KnowledgeOwnerContext, apply: boolean): Promise<Result<boolean>> => {
  const observed = await knowledgeOwner(context,"inspect",false);
  if (!observed.ok) return observed;
  const state = observed.value.state;
  if (state === "conflict" || state === "unknown") return blocked();
  if (!apply) return ok(state === "verified");
  const operation = state === "repairable" ? "repair" : "install";
  const result = await knowledgeOwner(context,operation,true);
  if (!result.ok) return result;
  // Recover a successful install whose final receipt was interrupted, without replaying the installer.
  const registry = await readRegistry(context);
  if (!registry.ok) return registry;
  const receipt = await readReceipt(context,registry.value);
  if (!receipt.ok) return receipt;
  if (receipt.value.receipt?.phase !== "installing") return ok(result.value.state === "verified");
  if (registry.value.groups.state !== "exact" || receipt.value.receipt.unrelated !== registry.value.groups.unrelated) return blocked();
  const saved = await saveReceipt(context,registry.value,"verified",receipt.value.raw);
  return saved.ok ? ok(true) : saved;
};
