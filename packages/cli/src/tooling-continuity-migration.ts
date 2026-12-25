import { join } from "node:path";
import { fail, object, ok, type Result } from "@agent-plugins/project";
import { HOSTS } from "./host-table.js";
import { readConfinedText } from "./tooling-files.js";
import type { AcceptedPlan, ContinuityRetirementApproval } from "./tooling-input.js";
import type { HostName } from "./host-names.js";
import { parseStrictJson, readRegistrationSources, selectHookRegistry } from "./tooling-registration-sources.js";
import { continuityGroups } from "./tooling-continuity.js";
import { continuityContext, continuityReceiptRelative, ensureContinuityOwner, mentionsContinuity, readContinuityRegistry, readContinuityRoot, verifyContinuityDriver, continuityUnrelated, type ContinuityOwnerContext } from "./tooling-owner-continuity.js";
import { captureOwnerMigrationIntent, recoverOwnerMigration } from "./tooling-owner-migration.js";
import { readBoundOwnerIntents, releaseIdentity, type OwnerMigrationIntent, type UpgradeJournal } from "./tooling-upgrade-journal.js";

const conflict=():Result<never>=>fail("owner-migration-conflict","The approved Continuity retirement no longer matches the exact legacy registration or journal root.","Preserve the registry, receipt and journal; approve only the confirmed legacy entries in registration-preview.");
const registryFor=(host:HostName)=>HOSTS[host].hooksFile;
const settingsPath=".unified-plugin-framework.json";
export const continuityRetiredText=async(raw:string,project:string,host:HostName,python:string):Promise<string|null>=>{
  const value=await parseStrictJson(python,raw).catch(()=>null);
  if(!object(value)||!object(value.hooks))return null;
  const expected=continuityGroups(project,python,host);
  const rows=Object.entries(value.hooks);
  const found=rows.flatMap(([event,groups])=>Array.isArray(groups)?groups.flatMap((group,index)=>mentionsContinuity(group)?[{event,group,index}]:[]):[]);
  if(rows.some(([,groups])=>!Array.isArray(groups))||found.length!==expected.length||
    expected.some(spec=>found.filter(item=>item.event===spec.event&&spec.owns(item.group)).length!==1))return null;
  const hooks=Object.fromEntries(rows.map(([event,groups])=>[event,(groups as readonly unknown[]).filter((_,index)=>!found.some(item=>item.event===event&&item.index===index))]));
  return JSON.stringify({...value,hooks},null,2)+"\n";
};
const candidate=async(project:string,host:HostName,python:string)=>{
  const context=await continuityContext(project,host,python);
  if(!context.ok)return null;
  const registry=await readContinuityRegistry(context.value);
  if(!registry.ok||registry.value.format!=="json"||registry.value.raw===null)return null;
  const receipt=await readConfinedText(project,join(project,continuityReceiptRelative(host)),python);
  if(!receipt.ok||receipt.value!==null)return null;
  const retired=await continuityRetiredText(registry.value.raw,project,host,python);
  return retired===null?null:{raw:registry.value.raw,retired,root:context.value.root};
};
export const previewContinuityRetirement=async(project:string,host:HostName,python:string):Promise<ContinuityRetirementApproval|null>=>{
  const observed=await candidate(project,host,python);
  return observed===null?null:{host,beforeDigest:releaseIdentity(observed.raw),retiredDigest:releaseIdentity(observed.retired),journalRoot:observed.root};
};
export const continuityApprovalMatchesIntent=(intent:OwnerMigrationIntent,approval:ContinuityRetirementApproval)=>
  intent.owner==="continuity"&&intent.path===registryFor(approval.host)&&intent.bridgeDigest===approval.beforeDigest&&releaseIdentity(intent.retired)===approval.retiredDigest;
export const continuityMigrationIntents=async(project:string,state:string,plan:AcceptedPlan,release:string):Promise<Result<readonly OwnerMigrationIntent[]>>=>{
  const saved=await readBoundOwnerIntents(project,state,plan,release);
  if(!saved.ok)return saved;
  const approvals=plan.continuityRetirements??[];
  const results=await Promise.all(approvals.map(async approval=>{
    const prior=saved.value.find(intent=>continuityApprovalMatchesIntent(intent,approval));
    if(prior!==undefined)return ok(prior);
    const observed=await candidate(project,approval.host,plan.python);
    if(observed===null||observed.root!==approval.journalRoot||releaseIdentity(observed.raw)!==approval.beforeDigest||releaseIdentity(observed.retired)!==approval.retiredDigest)return conflict();
    return captureOwnerMigrationIntent(project,plan.python,{owner:"continuity",path:registryFor(approval.host),beforeDigest:approval.beforeDigest,retired:observed.retired,retiredDigest:approval.retiredDigest,receiptPaths:[continuityReceiptRelative(approval.host),settingsPath]});
  }));
  const failed=results.find(result=>!result.ok);
  return failed!==undefined&&!failed.ok?failed:ok(results.flatMap(result=>result.ok?[result.value]:[]));
};
export const continuityMigrationPort=(context:ContinuityOwnerContext,intent:OwnerMigrationIntent,journal?:UpgradeJournal)=>({
  id:"continuity",
  verify:async()=>{
    const driver=await verifyContinuityDriver(context);
    if(!driver.ok)return driver;
    const root=await readContinuityRoot(context.project,context.python);
    if(!root.ok||root.value!==context.root)return conflict();
    const registry=await readContinuityRegistry(context);
    if(!registry.ok)return registry;
    if(registry.value.path!==join(context.project,intent.path))return ok("conflict" as const);
    const receipt=await readConfinedText(context.project,join(context.project,continuityReceiptRelative(context.host)),context.python);
    if(!receipt.ok)return receipt;
    if(registry.value.raw===intent.bridge||registry.value.raw===intent.retired)return ok(receipt.value===null?"absent" as const:"conflict" as const);
    const actual=await ensureContinuityOwner(context,false);
    if(!actual.ok||!actual.value)return actual.ok?ok("conflict" as const):actual;
    if(journal!==undefined){
      const saved=await journal.owner(intent);
      if(!saved.ok)return saved;
      if(saved.value?.phase==="installing"){
        const retired=await parseStrictJson(context.python,intent.retired).catch(()=>null);
        if(!object(retired)||continuityUnrelated(retired)!==registry.value.unrelated)return ok("conflict" as const);
      }
    }
    return ok("verified" as const);
  },
  install:()=>ensureContinuityOwner(context,true),
});
export const migrateContinuityOwner=(context:ContinuityOwnerContext,intent:OwnerMigrationIntent,journal:UpgradeJournal)=>
  recoverOwnerMigration({project:context.project,python:context.python,intent,adapter:continuityMigrationPort(context,intent,journal),journal});
export const continuityIntentForHost=(intents:readonly OwnerMigrationIntent[],host:HostName)=>intents.find(intent=>intent.owner==="continuity"&&intent.path===registryFor(host));
