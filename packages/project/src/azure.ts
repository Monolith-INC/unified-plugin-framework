import { validAzureItem, validAzureOrganization, validAzureProject } from "./azure-scope.js";
import { fail, flatMap, isKind, isState, object, ok, text, type Request, type Result, type Task, type TrackerReply } from "./model.js";
import type { TrackerSettings } from "./settings.js";

const kinds = Object.freeze({epic:"Epic",feature:"Feature",user_story:"User Story",task:"Task",bug:"Bug"});
const states = Object.freeze({backlog:"New",ready:"Approved",in_progress:"Active",done:"Closed",canceled:"Removed"});
const failed = (code: string, message: string) => fail(code, message,
  "Check the accepted Azure Boards scope, read credential, and existing work-item ID. No write was attempted.");

export const azureReadUrl = (settings: TrackerSettings, ref: string): Result<URL> => {
  if (!validAzureItem(ref) || !validAzureOrganization(settings.values.organization) || !validAzureProject(settings.values.project))
    return failed("invalid-request", "Azure Boards needs an exact numeric work-item ID and the accepted organization and project.");
  const url = new URL(`https://dev.azure.com/${encodeURIComponent(settings.values.organization)}/${encodeURIComponent(settings.values.project)}/_apis/wit/workitems/${ref}`);
  url.searchParams.set("api-version","7.1");
  url.searchParams.set("fields","System.Id,System.TeamProject,System.WorkItemType,System.State,System.Title,System.Description");
  return ok(url);
};

const rawItem = (settings: TrackerSettings, ref: string, value: unknown) => {
  if (!object(value) || !object(value.fields) || String(value.id)!==ref)
    return failed("invalid-reply", "Azure Boards did not return the exact requested work-item ID.");
  const name=value.fields["System.TeamProject"];
  return typeof name==="string" && name.toLowerCase()===settings.values.project?.toLowerCase()
    ? ok(value.fields) : failed("outside-project", "The returned work item is outside the confirmed Azure Boards project.");
};
const reply = (settings: TrackerSettings, ref: string, value: unknown): Result<TrackerReply> =>
  flatMap(rawItem(settings,ref,value), fields=>{
    const kind=Object.entries(kinds).find(([key,name])=>(settings.values[`kind.${key}`]??name)===fields["System.WorkItemType"])?.[0];
    const state=Object.entries(states).find(([key,name])=>(settings.values[`state.${key}`]??name)===fields["System.State"])?.[0];
    if (!isKind(kind)) return failed("unmapped-kind","The Azure Boards work-item type has no project mapping.");
    if (!isState(state)) return failed("unmapped-state","The Azure Boards state has no project mapping.");
    const title=fields["System.Title"];
    return text(title) ? ok({id:ref,kind,state,title,description:typeof fields["System.Description"]==="string" ? fields["System.Description"] : "",
      parent:"",url:`https://dev.azure.com/${encodeURIComponent(settings.values.organization??"")}/${encodeURIComponent(settings.values.project??"")}/_workitems/edit/${ref}`})
      : failed("invalid-reply","Azure Boards did not return a readable title.");
  });

type ReadPort = (url: URL) => Task<unknown>;
const read = (settings:TrackerSettings, ref:string, port:ReadPort):Task<unknown> => () => {
  const planned=azureReadUrl(settings,ref);
  return planned.ok ? port(planned.value)() : Promise.resolve(planned);
};
export const azureWorkItem = (settings:TrackerSettings, request:Request, port:ReadPort):Task<TrackerReply> =>
  request.operation!=="get_work_item" ? () => Promise.resolve(fail("unsupported-operation",
    `Azure Boards ${request.operation} is not supported by this release.`, "Keep using the same Azure Boards item; do not create a Local copy."))
    : () => read(settings,request.ref,port)().then(result=>flatMap(result,value=>reply(settings,request.ref,value)));
export const azureProbe = (settings: TrackerSettings, ref: unknown, port: ReadPort): Task<string> => () => {
  if (!validAzureItem(ref)) return Promise.resolve(fail("tracker-attention", "Azure Boards needs an existing item ID for setup verification.",
    "Set trackerRef in the accepted installer plan to an existing work item in the selected project; then resume setup."));
  return azureWorkItem(settings, { operation: "get_work_item", ref }, port)().then(result =>
    flatMap(result, () => ok("Azure Boards returned the exact work item in the confirmed project without a write.")));
};

/** Fixed Azure DevOps endpoint, no redirects, and no credential or provider body in error messages. */
export const azureHttpsRead = (token: string, request: typeof fetch = fetch): ReadPort => url => async () => {
  if (!token) return failed("authentication-needed","Set AZURE_DEVOPS_PAT with read access in the connector environment.");
  if (url.origin !== "https://dev.azure.com") return failed("invalid-request","The Azure Boards URL is outside the permitted provider.");
  try {
    const response=await request(url,{ method:"GET",redirect:"error",signal:AbortSignal.timeout(10000),
      headers:{Accept:"application/json",Authorization:`Basic ${Buffer.from(`:${token}`).toString("base64")}`} });
    if (response.status===401 || response.status===403) return failed("authentication-needed","Azure Boards rejected the read credential or scope.");
    if (response.status===404) return failed("not-found","Azure Boards did not find that item in the configured project.");
    if (!response.ok) return failed("tracker-error","Azure Boards did not complete the read.");
    if (!response.headers.get("content-type")?.includes("application/json")) return failed("invalid-reply","Azure Boards returned a non-JSON reply.");
    return ok(await response.json());
  } catch {
    return failed("connection-unavailable","The Azure Boards read timed out or could not reach the provider.");
  }
};
