import { createHash } from "node:crypto";
import { validAzureItem } from "./azure-scope.js";
import { collect, fail, flatMap, isArtifact, object, ok, page, parseJson, READY_CHECKPOINT_KIND, START_CHECKPOINT_KIND,
  type Artifact, type JsonObject, type Result, type Task } from "./model.js";
import type { TrackerSettings } from "./settings.js";

export const azureFailure = (code:string,message:string) => fail(code,message,
  "Keep the original Azure item. Recheck its scope, permissions and evidence before retrying.");
export type AzurePatch = readonly {readonly op:"test"|"add"; readonly path:string; readonly value:unknown}[];
export type AzureEffects = {
  readonly read:(url:URL)=>Task<unknown>;
  readonly attachment:(url:URL)=>Task<string>;
  readonly patch:(url:URL,changes:AzurePatch)=>Task<unknown>;
};
export const digestAzureText = (value:string):string => `sha256:${createHash("sha256").update(value).digest("hex")}`;
export const azureScopeKey = (settings:TrackerSettings):string => JSON.stringify([
  settings.values.organization?.toLowerCase(),settings.values.project?.toLowerCase(),
  Object.entries(settings.values).filter(([key])=>key.startsWith("kind.")||key.startsWith("state.")).sort(([a],[b])=>a.localeCompare(b)),
]);

const named = Object.freeze({"requirements.md":"requirements","implementation-plan.md":"implementation-plan","tech-spec.md":"tech-spec"} as const);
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
const attachmentUrl = (item:URL,id:string):URL => {
  const url=new URL(item);
  url.pathname=item.pathname.replace(/\/workitems\/[^/]+$/u,`/attachments/${id}`);
  url.search="?api-version=7.1";
  return url;
};
const readAttachment = async (settings:TrackerSettings,item:URL,link:ReturnType<typeof attachmentLinks>[number],effects:AzureEffects):Promise<Result<Artifact>> => {
  const id=suffix(settings,link.rel,/\/_apis\/wit\/attachments\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/iu);
  return id===undefined ? azureFailure("invalid-reply","A named Azure attachment is outside the accepted organization or has an invalid ID.")
    : flatMap(await effects.attachment(attachmentUrl(item,id))(),content=>content.trim().length>0
      ? ok({title:link.title,kind:link.kind,content,revision:digestAzureText(content)})
      : azureFailure("invalid-reply","A named Azure attachment is empty."));
};

const prefix="UPF-CHECKPOINT-1:";
export const azureMarker = (artifact:Artifact):string =>
  prefix+Buffer.from(JSON.stringify(artifact),"utf8").toString("base64url");
const updatedArtifact = (value:unknown):readonly Artifact[] => {
  const field=object(value)&&object(value.fields) ? value.fields["System.History"] : undefined;
  const candidate=object(field)&&typeof field.newValue==="string" ? field.newValue.trim() : "";
  // Azure may wrap history text in its own HTML paragraph or div.
  const match=/^(?:<(div|p)>)?UPF-CHECKPOINT-1:([A-Za-z0-9_-]+)(?:<\/\1>)?$/u.exec(candidate);
  if (match?.[2]===undefined) return [];
  const artifact=parseJson(Buffer.from(match[2],"base64url").toString("utf8"));
  return artifact.ok&&isArtifact(artifact.value)&&[READY_CHECKPOINT_KIND,START_CHECKPOINT_KIND].includes(artifact.value.kind)
    ? [artifact.value] : [];
};
const updatesUrl = (item:URL,skip:number):URL=>{
  const url=new URL(item);
  url.pathname+="/updates";
  url.search="?api-version=7.1";
  url.searchParams.set("$top","200");
  url.searchParams.set("$skip",String(skip));
  return url;
};
const revisionOf = (value:unknown):number|undefined => object(value)&&typeof value.rev==="number"&&Number.isSafeInteger(value.rev) ? value.rev : undefined;
const readUpdates = async (item:URL,effects:AzureEffects,previous:readonly JsonObject[]=[]):Promise<Result<readonly JsonObject[]>>=>{
  const result=await effects.read(updatesUrl(item,previous.length))();
  if (!result.ok) return result;
  const rows=object(result.value)&&Array.isArray(result.value.value) ? result.value.value : undefined;
  const itemId=item.pathname.split("/").at(-1);
  if (rows===undefined || rows.some((row)=>!object(row)||String(row.workItemId)!==itemId||typeof row.id!=="number"||revisionOf(row)===undefined))
    return azureFailure("invalid-reply","Azure returned an unreadable work-item audit history.");
  const combined=[...previous,...rows] as readonly JsonObject[];
  if (new Set(combined.map((row)=>row.id)).size!==combined.length || combined.length>10_000)
    return azureFailure("invalid-reply","Azure work-item audit history was duplicated or exceeded the supported limit.");
  return rows.length<200 ? ok(combined) : readUpdates(item,effects,combined);
};
const changedState = (row:JsonObject):boolean=>{
  const change=object(row.fields)?row.fields["System.State"]:undefined;
  return object(change)&&typeof change.newValue==="string"&&change.oldValue!==change.newValue;
};
const currentMarkers = (rows:readonly JsonObject[],rev:number,includeHistoricalStarts:boolean):readonly Artifact[]=>{
  const ordered=[...rows].sort((a,b)=>(revisionOf(a)??0)-(revisionOf(b)??0)).filter(row=>(revisionOf(row)??0)<=rev);
  const lastStateChange=ordered.filter(changedState).at(-1);
  return ordered.flatMap(row=>updatedArtifact(row).filter(artifact=>includeHistoricalStarts||artifact.kind!==START_CHECKPOINT_KIND||row===lastStateChange));
};
export const azureArtifacts = async (settings:TrackerSettings,item:URL,raw:JsonObject,effects:AzureEffects,includeHistoricalStarts=false) => {
  const rev=revisionOf(raw);
  const links=attachmentLinks(raw);
  if (rev===undefined||rev<1) return azureFailure("invalid-reply","Azure did not supply an auditable item revision.");
  if (new Set(links.map(({kind})=>kind)).size!==links.length)
    return azureFailure("ambiguous-artifact","The Azure Story has duplicate named specification attachments.");
  const [history,files]=await Promise.all([readUpdates(item,effects),
    Promise.all(links.map((link)=>readAttachment(settings,item,link,effects))).then(collect)]);
  if (!history.ok) return history;
  if (!files.ok) return files;
  return ok(page([...files.value,...currentMarkers(history.value,rev,includeHistoricalStarts)]));
};
