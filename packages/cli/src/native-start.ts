import { realpath } from "node:fs/promises";
import { fail, object, ok, text, type Result } from "@agent-plugins/project";
import { callNativeWorkflow } from "./native-workflow-client.js";

type WorkflowCall=(project:string,name:string,args:Readonly<Record<string,unknown>>)=>Promise<Result<unknown>>;
const denied=(message:string):Result<never>=>fail("invalid-request",message,"Reconcile the same ticket, branch and workflow evidence before retrying.");

/** The workflow plugin owns activation, Ready and Start decisions. */
export const nativeStartService=(call:WorkflowCall)=>({
  activate:async(project:string,input:unknown,approved?:string):Promise<Result<unknown>>=>{
    if (!object(input)||!text(input.ref)||(input.reconcile!==undefined&&typeof input.reconcile!=="boolean")) return denied("Supply the exact tracker reference and optional reconciliation intent.");
    const root=await realpath(project).catch(()=>undefined);
    if (root===undefined) return denied("The project is unavailable.");
    const args={ref:input.ref,reconcile:input.reconcile===true};
    const preview=await call(root,"tracker_activate_work_item",args);
    if (!preview.ok) return preview;
    if (!object(preview.value)||preview.value.status!=="preview"||!text(preview.value.planId)) return denied("The workflow did not return a complete activation plan.");
    if (approved===undefined) return ok({kind:"native-activation-preview",ref:input.ref,approvalDigest:preview.value.planId,activation:preview.value});
    const applied=await call(root,"tracker_activate_work_item",{...args,expectedPlan:approved});
    if (applied.ok && object(applied.value) && applied.value.status==="incomplete" && applied.value.planId===approved
      && object(applied.value.error) && text(applied.value.error.code) && text(applied.value.error.message))
      return fail(applied.value.error.code,applied.value.error.message,
        "Read back and reconcile this same ticket and its ancestors before retrying. Restore access or authentication if needed.",
        {failedId:applied.value.failedId,confirmedIds:applied.value.confirmedIds,changedIds:applied.value.changedIds});
    return !applied.ok ? applied : object(applied.value)&&applied.value.status==="activated"&&applied.value.planId===approved
      ? applied : denied("The workflow did not confirm the complete activation plan.");
  },
  start:async(project:string,input:unknown,approved?:string):Promise<Result<unknown>>=>{
    if (!object(input)||!text(input.id)||!text(input.key)||!text(input.branch)||!text(input.readyDigest)) return denied("Supply the Story ID, key, branch and exact Ready revision.");
    const root=await realpath(project).catch(()=>undefined);
    if (root===undefined) return denied("The project is unavailable.");
    if (approved!==undefined) {
      const applied=await call(root,"tracker_commit_start_input",{ref:input.id,key:input.key,branch:input.branch,readyRevision:input.readyDigest,approvalDigest:approved});
      return !applied.ok ? applied : object(applied.value)&&applied.value.kind==="story-start-confirmed"&&applied.value.id===input.id
        &&applied.value.branch===input.branch&&applied.value.readyRevision===input.readyDigest
        ? ok({kind:"native-start-confirmed",id:input.id,key:input.key,branch:input.branch,readyDigest:input.readyDigest})
        : denied("The workflow did not confirm the selected Story's Start receipt.");
    }
    const preview=await call(root,"tracker_preview_story_start",{ref:input.id,readyRevision:input.readyDigest});
    if (!preview.ok) return preview;
    if (!object(preview.value)||!object(preview.value.plan)||!text(preview.value.approvalDigest)) return denied("The workflow did not return a complete Start plan.");
    const {plan,approvalDigest}=preview.value;
    if (plan.id!==input.id||plan.key!==input.key||plan.branch!==input.branch) return denied("The Start plan does not match the selected Story and branch.");
    return ok({kind:"native-start-preview",id:input.id,key:input.key,branch:input.branch,readyDigest:input.readyDigest,approvalDigest,activation:plan});
  },
});
const service=nativeStartService(callNativeWorkflow);
export const activateNativeTicket=service.activate;
export const startNativeStory=service.start;
