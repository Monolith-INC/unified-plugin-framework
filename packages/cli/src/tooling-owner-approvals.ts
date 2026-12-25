import { fail, ok, type Result } from "@agent-plugins/project";
import type { AcceptedPlan } from "./tooling-input.js";
import type { OwnerMigrationIntent } from "./tooling-upgrade-journal.js";
import { knowledgeApprovalMatchesIntent, knowledgeContextFor, knowledgeMigrationIntents, knowledgeMigrationPort, previewKnowledgeRetirement } from "./tooling-knowledge-migration.js";
import { continuityApprovalMatchesIntent, continuityMigrationIntents, continuityMigrationPort, previewContinuityRetirement } from "./tooling-continuity-migration.js";
import { continuityContext } from "./tooling-owner-continuity.js";

/** A shared registry cannot have two independently approved whole-file before images applied at once.
 * Complete one scoped retirement, then preview and approve the next from real owner output. */
export const ownerMigrationIntents=async(project:string,state:string,plan:AcceptedPlan,release:string):Promise<Result<readonly OwnerMigrationIntent[]>>=>{
  const admissions=[...(plan.knowledgeRetirements??[]),...(plan.continuityRetirements??[])];
  if(new Set(admissions.map(entry=>entry.host)).size!==admissions.length)return fail("owner-migration-shared-registry",
    "Two retirement approvals target the same host registry.","Complete one owner-scoped accepted plan, then preview and approve the next retirement against the resulting registry.");
  if(plan.steps.includes("knowledge-server")){
    const missing=await Promise.all(plan.hosts.map(async host=>{
      const knowledge=plan.workflows.includes("knowledge")&&!plan.knowledgeRetirements?.some(entry=>entry.host===host)
        ? await previewKnowledgeRetirement(project,host,plan.python):null;
      const continuity=plan.workflows.includes("continuity")&&!plan.continuityRetirements?.some(entry=>entry.host===host)
        ? await previewContinuityRetirement(project,host,plan.python):null;
      return knowledge!==null||continuity!==null;
    }));
    if(missing.some(Boolean))return fail("owner-migration-approval-required","An exact legacy registration requires operator confirmation before opening setup.","Use registration-preview; accept one scoped owner retirement per shared host registry before the full setup.");
  }
  const [knowledge,continuity]=await Promise.all([knowledgeMigrationIntents(project,state,plan,release),continuityMigrationIntents(project,state,plan,release)]);
  return !knowledge.ok?knowledge:!continuity.ok?continuity:ok([...knowledge.value,...continuity.value]);
};
export const verifyApprovedOwner=async(project:string,plan:AcceptedPlan,intent:OwnerMigrationIntent):Promise<Result<unknown>>=>{
  const knowledge=plan.knowledgeRetirements?.find(entry=>knowledgeApprovalMatchesIntent(intent,entry));
  const continuity=plan.continuityRetirements?.find(entry=>continuityApprovalMatchesIntent(intent,entry));
  if(knowledge!==undefined){
    const checked=await knowledgeMigrationPort(knowledgeContextFor(project,knowledge.host,plan.python),intent).verify();
    return checked.ok&&checked.value==="verified"?ok(checked.value):checked.ok?unverified():checked;
  }
  if(continuity!==undefined){
    const context=await continuityContext(project,continuity.host,plan.python);
    if(!context.ok||context.value.root!==continuity.journalRoot)return unverified();
    const checked=await continuityMigrationPort(context.value,intent).verify();
    return checked.ok&&checked.value==="verified"?ok(checked.value):checked.ok?unverified():checked;
  }
  return unverified();
};
const unverified=():Result<never>=>fail("owner-verification-failed","The approved native owner registration could not be verified.","Preserve the owner migration record and reconcile the registration.");
