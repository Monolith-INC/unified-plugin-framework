import { realpath } from "node:fs/promises";
import { fail, object, ok, text, trackerCapabilities, type Result, type Settings } from "@agent-plugins/project";
import { callNativeWorkflow } from "./native-workflow-client.js";

type WorkflowCall = (project:string,name:string,args:Readonly<Record<string,unknown>>)=>Promise<Result<unknown>>;
const rejected = (message:string):Result<never> => fail("invalid-request",message,"Reconcile the same Story and its workflow evidence before retrying.");
export const supportsNativeTracker = (adapter:Settings["tracker"]["adapter"]):boolean => trackerCapabilities(adapter).nativeStart!==undefined;
const rootOf = async(project:string):Promise<string|undefined> => realpath(project).catch(()=>undefined);

/** Delegate Ready and recovery decisions to the installed workflow gateway. */
export const readinessService = (call:WorkflowCall) => ({
  verify:async(project:string,raw:unknown,approved?:string):Promise<Result<unknown>>=>{
    if (!object(raw) || !text(raw.id)) return rejected("Supply the existing Story ID and proposed Ready evidence.");
    const root=await rootOf(project);
    if (root===undefined) return rejected("The project is unavailable.");
    const input={ref:raw.id,...(raw.key===undefined?{}:{key:raw.key}),revisions:raw.artifacts,files:raw.files,coverage:raw.coverage};
    if (approved!==undefined) {
      const selected=await call(root,"tracker_get_work_item",{ref:raw.id});
      if (!selected.ok) return selected;
      if (!object(selected.value)||selected.value.id!==raw.id)
        return rejected("Use the canonical Story ID shown in the Ready preview before applying the approval.");
      const committed=await call(root,"tracker_commit_ready_input",{input,approvalDigest:approved});
      return !committed.ok ? committed : object(committed.value)&&committed.value.kind==="story-ready-confirmed"
        && committed.value.id===raw.id&&committed.value.approvalDigest===approved
        ? committed : rejected("The workflow did not confirm the selected Story's Ready receipt.");
    }
    const preview=await call(root,"tracker_preview_story_ready",input);
    if (!preview.ok) return preview;
    if (!object(preview.value) || !object(preview.value.snapshot) || !text(preview.value.snapshot.id) || !text(preview.value.approvalDigest)) return rejected("The workflow did not return a complete Ready preview.");
    const {snapshot,approvalDigest}=preview.value;
    return ok({kind:"story-ready-preview",id:snapshot.id,state:snapshot.state,approvalDigest,files:snapshot.files,
      ...(snapshot.id===raw.id?{}:{guidance:"Approve and apply this preview using the canonical Story ID shown above."}),
      artifacts:Array.isArray(snapshot.artifacts)?snapshot.artifacts.map((item)=>object(item)?{kind:item.kind,revision:item.revision}:item):snapshot.artifacts,coverage:snapshot.coverage});
  },
  recheck:async(project:string,id:string,revision:string):Promise<Result<unknown>>=>{
    const root=await rootOf(project);
    if (root===undefined) return rejected("The project is unavailable.");
    const checked=await call(root,"tracker_verify_story_ready",{ref:id,readyRevision:revision});
    return !checked.ok ? checked : object(checked.value)&&checked.value.kind==="story-ready-verified"&&checked.value.id===id&&checked.value.revision===revision
      ? checked : rejected("The workflow did not confirm the selected Ready receipt.");
  },
  recover:async(project:string,raw:unknown):Promise<Result<unknown>>=>{
    if (!object(raw) || !text(raw.id) || !text(raw.readyDigest) || !text(raw.branch)) return rejected("Supply the Story ID, Ready revision and branch.");
    const root=await rootOf(project);
    if (root===undefined) return rejected("The project is unavailable.");
    const recovered=await call(root,"tracker_recover_story_start",{ref:raw.id,readyRevision:raw.readyDigest,branch:raw.branch});
    return !recovered.ok ? recovered : object(recovered.value)&&recovered.value.kind==="story-start-recovered"&&recovered.value.id===raw.id
      &&recovered.value.branch===raw.branch&&recovered.value.readyDigest===raw.readyDigest
      ? recovered : rejected("The workflow did not confirm the selected Start receipt.");
  },
});

const service=readinessService(callNativeWorkflow);
export const verifyStoryReadiness=service.verify;
export const recheckStoryReadyForStart=service.recheck;
export const recoverStoryStart=service.recover;
