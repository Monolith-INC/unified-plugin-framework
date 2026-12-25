import { isDeepStrictEqual } from "node:util";
import { join } from "node:path";
import { fail, object, ok, type Result } from "@agent-plugins/project";
import { HOSTS } from "./host-table.js";
import { readConfinedText } from "./tooling-files.js";
import { type AcceptedPlan, type KnowledgeRetirementApproval } from "./tooling-input.js";
import { type HostName } from "./host-names.js";
import { parseStrictJson, readRegistrationSources, selectHookRegistry } from "./tooling-registration-sources.js";
import { ensureKnowledgeOwner, inspectKnowledgeGroups, legacyKnowledgeGroups, knowledgeReceiptRelative, recordMigratedKnowledgeOwner, runMigratedKnowledgeOwner, verifyKnowledgeInstaller, type KnowledgeOwnerContext } from "./tooling-owner-knowledge.js";
import { captureOwnerMigrationIntent, recoverOwnerMigration } from "./tooling-owner-migration.js";
import { readBoundOwnerIntents, releaseIdentity, type OwnerMigrationIntent, type UpgradeJournal } from "./tooling-upgrade-journal.js";

const conflict = (): Result<never> => fail("owner-migration-conflict","The approved knowledge retirement no longer matches the exact legacy registrations.",
  "Preserve the registry. Review registration-preview and approve the exact legacy retirement; do not adopt uncertain hooks automatically.");
const launcherFor = (project: string) => join(project,".upf-tools/bin/maks");
const registryFor = (host: HostName) => HOSTS[host].hooksFile;
/** Only the exact historical UPF group set is eligible for explicit retirement. All other rows remain unchanged. */
export const knowledgeRetiredText = async (raw: string, launcher: string, python: string): Promise<string | null> => {
  try {
    const value = await parseStrictJson(python,raw);
    if (!object(value) || !object(value.hooks)) return null;
    const expected = legacyKnowledgeGroups(launcher);
    const rows = Object.entries(value.hooks);
    const owned = rows.flatMap(([event,groups])=>Array.isArray(groups) ? groups.flatMap((group,index)=>
      object(group) && (typeof group.command==="string" && group.command.includes(launcher) ||
        Array.isArray(group.hooks) && group.hooks.some(hook=>object(hook)&&typeof hook.command==="string"&&hook.command.includes(launcher)))
        ? [{event,group,index}] : []) : []);
    if (rows.some(([,groups])=>!Array.isArray(groups)) || owned.length!==expected.length ||
      expected.some(({event,group})=>owned.filter(item=>item.event===event&&isDeepStrictEqual(item.group,group)).length!==1)) return null;
    const hooks = Object.fromEntries(rows.map(([event,groups])=>[event,(groups as readonly unknown[]).filter((_,index)=>!owned.some(item=>item.event===event&&item.index===index))]));
    const retired={...value,hooks};
    return inspectKnowledgeGroups(retired,launcher).state==="absent" ? JSON.stringify(retired,null,2)+"\n" : null;
  } catch { return null; }
};
const eligible = async (project: string,host: HostName,python: string): Promise<{readonly raw:string;readonly retired:string} | null> => {
  const sources=await readRegistrationSources(project,host,python);
  const selected=selectHookRegistry(project,host,sources);
  if (host==="claude" && sources.some(source=>source.path===join(project,".claude/settings.json") &&
      (source.status==="failure" || source.status==="parsed" && inspectKnowledgeGroups(source.value,launcherFor(project)).state!=="absent"))) return null;
  if (selected.status!=="available" || selected.source.format!=="json" || selected.source.status!=="parsed") return null;
  const receipt=await readConfinedText(project,join(project,knowledgeReceiptRelative(host)),python);
  if (!receipt.ok || receipt.value!==null) return null;
  const raw=await readConfinedText(project,selected.source.path,python);
  if (!raw.ok || raw.value===null) return null;
  const retired=await knowledgeRetiredText(raw.value,launcherFor(project),python);
  return retired===null ? null : {raw:raw.value,retired};
};
/** Report fingerprints only. The user must explicitly identify these exact rows as legacy UPF entries. */
export const previewKnowledgeRetirement = async (project:string,host:HostName,python:string):Promise<KnowledgeRetirementApproval|null>=>{
  const candidate=await eligible(project,host,python);
  return candidate===null ? null : {host,beforeDigest:releaseIdentity(candidate.raw),retiredDigest:releaseIdentity(candidate.retired)};
};
export const knowledgeApprovalMatchesIntent = (intent:OwnerMigrationIntent,approval:KnowledgeRetirementApproval) =>
  intent.owner==="knowledge" && intent.path===registryFor(approval.host) && intent.bridgeDigest===approval.beforeDigest &&
  releaseIdentity(intent.retired)===approval.retiredDigest;
export const knowledgeMigrationIntents = async (project:string,state:string,plan:AcceptedPlan,release:string):Promise<Result<readonly OwnerMigrationIntent[]>>=>{
  const saved=await readBoundOwnerIntents(project,state,plan,release);
  if (!saved.ok) return saved;
  const approvals=plan.knowledgeRetirements??[];
  const results=await Promise.all(approvals.map(async approval=>{
    const prior=saved.value.find(intent=>knowledgeApprovalMatchesIntent(intent,approval));
    if (prior!==undefined) return ok(prior);
    const candidate=await eligible(project,approval.host,plan.python);
    if (candidate===null || releaseIdentity(candidate.raw)!==approval.beforeDigest || releaseIdentity(candidate.retired)!==approval.retiredDigest) return conflict();
    return captureOwnerMigrationIntent(project,plan.python,{owner:"knowledge",path:registryFor(approval.host),beforeDigest:approval.beforeDigest,retired:candidate.retired,retiredDigest:approval.retiredDigest,receiptPaths:[knowledgeReceiptRelative(approval.host)]});
  }));
  const failed=results.find(result=>!result.ok);
  return failed!==undefined&&!failed.ok ? failed : ok(results.flatMap(result=>result.ok?[result.value]:[]));
};
export const knowledgeMigrationPort = (context:KnowledgeOwnerContext,intent:OwnerMigrationIntent,journal?:UpgradeJournal) => ({
  id:"knowledge",
  verify:async()=>{
    const installer = await verifyKnowledgeInstaller(context);
    if (!installer.ok) return installer;
    const read=await readConfinedText(context.project,join(context.project,intent.path),context.python);
    if (!read.ok) return read;
    const currentRegistry=selectHookRegistry(context.project,context.host,await readRegistrationSources(context.project,context.host,context.python));
    if (currentRegistry.status!=="available" || currentRegistry.source.path!==join(context.project,intent.path)) return ok("conflict" as const);
    const receipt=await readConfinedText(context.project,join(context.project,knowledgeReceiptRelative(context.host)),context.python);
    if (!receipt.ok) return receipt;
    if (read.value===intent.bridge || read.value===intent.retired) return ok(receipt.value===null?"absent" as const:"conflict" as const);
    // The scoped journal was durably marked installing before native invocation. Reconstruct only
    // its exact expected completed registry, then record the owner proof; read-only preview never does this.
    if (journal!==undefined) {
      const saved=await journal.owner(intent);
      if (!saved.ok) return saved;
      if(saved.value?.phase==="installing"){
        const recovered=await recordMigratedKnowledgeOwner(context,intent.retired);
        return recovered.ok&&recovered.value?ok("verified" as const):recovered.ok?ok("conflict" as const):recovered;
      }
    }
    const current=await ensureKnowledgeOwner(context,false);
    if (current.ok&&current.value) return ok("verified" as const);
    return current.ok ? ok("conflict" as const) : current;
  },
  install:()=>runMigratedKnowledgeOwner(context,intent.retired),
});
export const migrateKnowledgeOwner = (context:KnowledgeOwnerContext,intent:OwnerMigrationIntent,journal:UpgradeJournal) =>
  recoverOwnerMigration({project:context.project,python:context.python,intent,adapter:knowledgeMigrationPort(context,intent,journal),journal});
export const knowledgeContextFor = (project:string,host:HostName,python:string):KnowledgeOwnerContext=>({
  project,host,python,launcher:launcherFor(project),
  installer:join(project,".upf-tools/plugins/monolithic-agent-knowledge-store/source/scripts/install.sh"),
});
export const knowledgeIntentForHost = (intents:readonly OwnerMigrationIntent[],host:HostName) =>
  intents.find(intent=>intent.owner==="knowledge" && intent.path===registryFor(host));
