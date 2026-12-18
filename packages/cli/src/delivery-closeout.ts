import { realpath } from "node:fs/promises";
import { deliveryDenied as denied, object, ok, text, type Artifact, type Result } from "@agent-plugins/project";
import { callNativeWorkflow } from "./native-workflow-client.js";

type WorkflowCall=(project:string,name:string,args:Readonly<Record<string,unknown>>)=>Promise<Result<unknown>>;
const rootOf=async(project:string):Promise<string|undefined>=>realpath(project).catch(()=>undefined);

/** Keep provider transport in UPF and delivery policy in the workflow plugin. */
export const deliveryService=(call:WorkflowCall)=>({
  close:async(project:string,raw:unknown,approved?:string,localOnly=false):Promise<Result<unknown>>=>{
    if (!object(raw)||!text(raw.id)) return denied("Supply the exact Story and delivery evidence.");
    const root=await rootOf(project);
    if (root===undefined) return denied("The delivery checkout is unavailable.");
    if (approved!==undefined) {
      const committed=await call(root,localOnly?"tracker_commit_local_delivery_input":"tracker_commit_delivery_input",{input:raw,approvalDigest:approved});
      return !committed.ok ? committed : object(committed.value)&&committed.value.id===raw.id&&committed.value.approvalDigest===approved
        && text(committed.value.kind)&&committed.value.kind.endsWith("-delivery-closed")
        && (!localOnly||committed.value.kind==="local-delivery-closed") ? committed
        : denied("The workflow did not confirm the selected delivery receipt.");
    }
    const preview=await call(root,"tracker_preview_delivery",{input:raw});
    if (!preview.ok) return preview;
    if (!object(preview.value)||!object(preview.value.snapshot)||!text(preview.value.approvalDigest)||!text(preview.value.kind)
      ||preview.value.id!==raw.id||(localOnly&&!preview.value.kind.startsWith("local-"))) return denied("The workflow did not confirm the selected delivery target.");
    return preview;
  },
  verify:async(project:string,id:string,receipt?:Artifact,localOnly=false):Promise<Result<unknown>>=>{
    const root=await rootOf(project);
    if (root===undefined||!text(id)) return denied("The delivery checkout or Story reference is unavailable.");
    const verified=await call(root,"tracker_verify_delivery_receipt",{ref:id,...(receipt===undefined?{}:{receipt})});
    return !verified.ok ? verified : object(verified.value)&&verified.value.kind==="delivery-verified"&&verified.value.id===id
      && (!localOnly||verified.value.provider==="local") ? verified : denied("The selected Story has no currently verified delivery receipt.");
  },
});
const service=deliveryService(callNativeWorkflow);
export const closeoutDelivery=(project:string,raw:unknown,approved?:string):Promise<Result<unknown>>=>service.close(project,raw,approved);
export const closeoutLocalDelivery=(project:string,raw:unknown,approved?:string):Promise<Result<unknown>>=>service.close(project,raw,approved,true);
export const verifyClosedDelivery=async(project:string,id:string,receipt:Artifact):Promise<boolean> => (await service.verify(project,id,receipt)).ok;
export const verifyClosedLocalDelivery=async(project:string,id:string,receipt:Artifact):Promise<boolean> => (await service.verify(project,id,receipt,true)).ok;
export const verifyDeliveryReceipt=(project:string,id:string):Promise<Result<unknown>>=>service.verify(project,id);
