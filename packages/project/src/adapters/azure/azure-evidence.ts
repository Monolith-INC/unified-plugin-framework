import { createHash } from "node:crypto";
import { validAzureItem } from "./azure-scope.js";
import { ACTIVITY_CHECKPOINT_KIND, collect, fail, flatMap, isArtifact, object, ok, page, parseJson, READY_CHECKPOINT_KIND, START_CHECKPOINT_KIND,
  DELIVERY_CHECKPOINT_KIND, type Artifact, type JsonObject, type Result, type Task } from "../../model.js";
import type { TrackerSettings } from "../../settings.js";

export const azureFailure = (code:string,message:string) => fail(code,message,
  "Keep the original Azure item. Recheck its scope, permissions and evidence before retrying.");
export const AZURE_DESKTOP_SIGN_IN =
  "Retry the read from a terminal on your local desktop, or use your host’s approved local execution. Let Microsoft open the system-default browser. Confirm that your account can read the same item. Do not enter a PAT.";
export const failAzureDesktopSignIn = (message: string) => fail("azure-desktop-sign-in", message, AZURE_DESKTOP_SIGN_IN);
export type AzurePatch = readonly {readonly op:"test"|"add"; readonly path:string; readonly value:unknown}[];
export type AzureEffects = {
  readonly requireCurrentRevision?:boolean;
  readonly read:(ref:string)=>Task<unknown>;
  readonly revisions:(ref:string,skip:number)=>Task<unknown>;
  readonly attachment:(id:string)=>Task<string>;
  readonly patch:(ref:string,changes:AzurePatch)=>Task<unknown>;
};
export const digestAzureText = (value:string):string => `sha256:${createHash("sha256").update(value).digest("hex")}`;
export const azureScopeKey = (settings:TrackerSettings):string => JSON.stringify([
  settings.values.organization?.toLowerCase(),settings.values.project?.toLowerCase(),
  Object.entries(settings.values).filter(([key])=>key.startsWith("kind.")||key.startsWith("state.")).sort(([a],[b])=>a.localeCompare(b)),
]);

const named = Object.freeze({"draft-spec.md":"draft-spec","upf-publication.json":"upf-publication","requirements.md":"requirements","implementation-plan.md":"implementation-plan","tech-spec.md":"tech-spec","implementation-verification.json":"implementation-verification","requirements-review.json":"requirements-review","parent-acceptance-review.json":"parent-acceptance-review"} as const);
const rels = (raw:JsonObject):readonly JsonObject[] => Array.isArray(raw.relations) ? raw.relations.filter(object) : [];
const urlOf = (value:unknown):URL|undefined => typeof value==="string" ? URL.parse(value) ?? undefined : undefined;
const suffix = (settings:TrackerSettings,rel:JsonObject,path:RegExp):string|undefined =>{
  const url=urlOf(rel.url);
  const parts=url?.pathname.split("/");
  return url?.origin==="https://dev.azure.com" && parts?.[1]?.toLowerCase()===settings.values.organization?.toLowerCase()
    ? path.exec(url.pathname)?.[1] : undefined;
};
const linkedWorkItems = (settings:TrackerSettings,raw:JsonObject,kind:string):Result<readonly string[]> =>
  collect(rels(raw).filter(({rel})=>rel===kind).map((link)=>{
    const id=suffix(settings,link,/\/_apis\/wit\/workitems\/([0-9]+)$/iu);
    return validAzureItem(id) ? ok(id) : azureFailure("invalid-reply","An Azure hierarchy link is not in the accepted organization.");
  }));
export const azureChildIds = (settings:TrackerSettings,raw:JsonObject):Result<readonly string[]> =>
  linkedWorkItems(settings,raw,"System.LinkTypes.Hierarchy-Forward");
export const azureParent = (settings:TrackerSettings,raw:JsonObject):Result<string> =>
  flatMap(linkedWorkItems(settings,raw,"System.LinkTypes.Hierarchy-Reverse"),ids=>ids.length<=1
    ? ok(ids[0]??"") : azureFailure("invalid-reply","The item returned multiple Azure hierarchy parents."));

const attachmentLinks = (raw:JsonObject):readonly {readonly rel:JsonObject;readonly kind:string;readonly title:string}[] =>
  rels(raw).flatMap((rel)=>{
    const title=object(rel.attributes) ? rel.attributes.name : undefined;
    const kind=typeof title==="string" ? Object.entries(named).find(([name])=>name===title.toLowerCase())?.[1] : undefined;
    return rel.rel==="AttachedFile" && typeof title==="string" && kind!==undefined ? [{rel,kind,title}] : [];
  });
const readAttachment = async (settings:TrackerSettings,link:ReturnType<typeof attachmentLinks>[number],effects:AzureEffects):Promise<Result<Artifact>> => {
  const id=suffix(settings,link.rel,/\/_apis\/wit\/attachments\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/iu);
  return id===undefined ? azureFailure("invalid-reply","A named Azure attachment is outside the accepted organization or has an invalid ID.")
    : flatMap(await effects.attachment(id)(),content=>content.trim().length>0
      ? ok({title:link.title,kind:link.kind,content,revision:digestAzureText(content)})
      : azureFailure("invalid-reply","A named Azure attachment is empty."));
};

const prefix="UPF-CHECKPOINT-1:";
export const azureMarker = (artifact:Artifact):string =>
  prefix+Buffer.from(JSON.stringify(artifact),"utf8").toString("base64url");
const updatedArtifact = (value:unknown):readonly Artifact[] => {
  const field=object(value)&&object(value.fields) ? value.fields["System.History"] : undefined;
  const candidate=typeof field==="string"?field.trim():"";
  // Azure may wrap history text in its own HTML paragraph or div.
  const match=/^(?:<(div|p)>)?UPF-CHECKPOINT-1:([A-Za-z0-9_-]+)(?:<\/\1>)?$/u.exec(candidate);
  if (match?.[2]===undefined) return [];
  const artifact=parseJson(Buffer.from(match[2],"base64url").toString("utf8"));
  return artifact.ok&&isArtifact(artifact.value)&&([ACTIVITY_CHECKPOINT_KIND,READY_CHECKPOINT_KIND,START_CHECKPOINT_KIND,DELIVERY_CHECKPOINT_KIND].includes(artifact.value.kind)
    || artifact.value.kind.replaceAll("_","-")==="parent-acceptance-review"&&artifact.value.revision===digestAzureText(artifact.value.content))
    ? [artifact.value] : [];
};
const revisionOf = (value:unknown):number|undefined => object(value)&&typeof value.rev==="number"&&Number.isSafeInteger(value.rev) ? value.rev : undefined;
const linkedDesignCandidates = (rows:readonly JsonObject[]):Result<readonly Artifact[]> => collect(rows.flatMap((row,index)=>{
  const value=history(row);
  if (value===history(rows[index-1]) || typeof value!=="string" || !value.includes("UPF-APPROVED-DESIGN-1:")) return [];
  const match=/^(?:<(?:div|p)>)?UPF-APPROVED-DESIGN-1:([A-Za-z0-9_-]+)(?:<\/(?:div|p)>)?$/u.exec(value.trim());
  const decoded=match?.[1]===undefined ? azureFailure("invalid-reply","The approved design marker is malformed.")
    : parseJson(Buffer.from(match[1],"base64url").toString("utf8"));
  return [flatMap(decoded,artifact=>isArtifact(artifact)&&artifact.kind==="approved-design"&&artifact.revision===digestAzureText(artifact.content)
    ? ok({...artifact,kind:"linked-design-candidate"}) : azureFailure("invalid-reply","The linked design marker has an invalid artifact or content digest."))];
}));
const readRevisions=async(settings:TrackerSettings,ref:string,effects:AzureEffects,previous:readonly JsonObject[]=[]):Promise<Result<readonly JsonObject[]>>=>{
  const result=await effects.revisions(ref,previous.length)();
  if (!result.ok) return result;
  const rows=result.value;
  if (!Array.isArray(rows)||rows.some(row=>!object(row)||String(row.id)!==ref||!object(row.fields)
    || (typeof row.fields["System.TeamProject"]==="string"&&row.fields["System.TeamProject"].toLowerCase()!==settings.values.project?.toLowerCase())
    || revisionOf(row)===undefined))
    return azureFailure("invalid-reply","Azure returned a revision outside the verified work item or project.");
  const combined=[...previous,...rows] as readonly JsonObject[];
  if (new Set(combined.map(revisionOf)).size!==combined.length || combined.length>10_000)
    return azureFailure("invalid-reply","Azure audit history duplicated a revision or exceeded the supported limit.");
  if (effects.requireCurrentRevision === true) {
    if (rows.some((row,index)=>revisionOf(row)!==previous.length+index+1))
      return azureFailure("invalid-reply","Azure did not return contiguous item revisions at this cursor.");
    const markers=linkedDesignCandidates([...previous.slice(-1),...rows] as readonly JsonObject[]);
    if (!markers.ok) return markers;
  }
  return rows.length<200 ? ok(combined) : readRevisions(settings,ref,effects,combined);
};
const state=(row:JsonObject|undefined):unknown=>object(row?.fields)?row.fields["System.State"]:undefined;
const history=(row:JsonObject|undefined):unknown=>object(row?.fields)?row.fields["System.History"]:undefined;
const currentMarkers = (rows:readonly JsonObject[],rev:number,includeHistoricalTransitions:boolean):readonly Artifact[]=>{
  const ordered=[...rows].sort((a,b)=>(revisionOf(a)??0)-(revisionOf(b)??0)).filter(row=>(revisionOf(row)??0)<=rev);
  const stated=ordered.filter((row)=>typeof state(row)==="string");
  const changed=stated.filter((row,index)=>state(row)!==state(stated[index-1]));
  const lastStateChange=changed.at(-1);
  return ordered.flatMap((row,index)=>history(row)===history(ordered[index-1])?[]
    :updatedArtifact(row).filter(artifact=>includeHistoricalTransitions||artifact.kind===READY_CHECKPOINT_KIND
      || artifact.kind.replaceAll("_","-")==="parent-acceptance-review"
      || (revisionOf(row)??0)>=(revisionOf(lastStateChange)??Infinity)));
};
/** A board without a dedicated Ready state can use an approved marker in its current Backlog state. */
export const azureReadyInCurrentState = async (settings:TrackerSettings,ref:string,raw:JsonObject,effects:AzureEffects):Promise<Result<{ readonly ready:boolean;readonly cycle?:number }>> => {
  const rev=revisionOf(raw);
  if (rev===undefined || rev<1) return azureFailure("invalid-reply","Azure did not supply an auditable item revision.");
  return flatMap(await readRevisions(settings,ref,effects),rows=>{
    const current=rows.filter(row=>(revisionOf(row)??0)<=rev).sort((a,b)=>(revisionOf(a)??0)-(revisionOf(b)??0));
    const last=current.at(-1);
    if (revisionOf(last)!==rev || state(last)!==state(raw)) return azureFailure("state-conflict","Azure item and audit history are not at the same revision.");
    const entered=current.reduce((lastState,row,index)=>typeof state(row)==="string"&&state(row)!==state(current[index-1])?index:lastState,-1);
    const cycle=entered>0?revisionOf(current[entered]):undefined;
    const ready=current.some((row,index)=>index>=entered&&history(row)!==history(current[index-1])&&updatedArtifact(row).some(artifact=>{
      const check=parseJson(artifact.content);
      return artifact.kind===READY_CHECKPOINT_KIND&&check.ok&&object(check.value)&&check.value.id===ref;
    }));
    return ok({ready,...(cycle===undefined?{}:{cycle})});
  });
};
export const azureArtifactSnapshot = async (settings:TrackerSettings,ref:string,raw:JsonObject,effects:AzureEffects,includeHistoricalTransitions=false) => {
  const rev=revisionOf(raw);
  const links=attachmentLinks(raw);
  if (rev===undefined||rev<1) return azureFailure("invalid-reply","Azure did not supply an auditable item revision.");
  if (new Set(links.map(({kind})=>kind)).size!==links.length)
    return azureFailure("ambiguous-artifact","The Azure Story has duplicate named specification attachments.");
  if (effects.requireCurrentRevision !== true) {
    const [history,files]=await Promise.all([readRevisions(settings,ref,effects),
      Promise.all(links.map((link)=>readAttachment(settings,link,effects))).then(collect)]);
    return flatMap(history,rows=>flatMap(files,artifacts=>ok({...page([...artifacts,...currentMarkers(rows,rev,includeHistoricalTransitions)]),
      historicalMarkers:currentMarkers(rows,rev,true)})));
  }
  const history=await readRevisions(settings,ref,effects);
  if (!history.ok) return history;
  const markers=currentMarkers(history.value,rev,includeHistoricalTransitions);
  const designs=discoveryDesigns(history.value,rev);
  if (!designs.ok) return designs;
  const files=await links.reduce(async (previous,link)=>{
    const saved=await previous;
    if (!saved.ok) return saved;
    return flatMap(await readAttachment(settings,link,effects),file=>ok([...saved.value,file]));
  },Promise.resolve(ok<readonly Artifact[]>([])));
  return flatMap(files,artifacts=>ok({...page([...artifacts,...markers,...designs.value]),historicalMarkers:currentMarkers(history.value,rev,true)}));
};
export const azureArtifacts = async (settings:TrackerSettings,ref:string,raw:JsonObject,effects:AzureEffects,includeHistoricalTransitions=false) =>
  flatMap(await azureArtifactSnapshot(settings,ref,raw,effects,includeHistoricalTransitions),({historicalMarkers:_,...artifacts})=>ok(artifacts));
const discoveryDesigns = (history:readonly JsonObject[],rev:number):Result<readonly Artifact[]> => {
  const current=history.filter(row=>(revisionOf(row)??0)<=rev).sort((a,b)=>(revisionOf(a)??0)-(revisionOf(b)??0));
  if (current.length!==rev || current.some((row,index)=>revisionOf(row)!==index+1))
    return azureFailure("invalid-reply","Azure did not return the complete item revision history.");
  return linkedDesignCandidates(current);
};
