import { AsyncLocalStorage } from "node:async_hooks";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { getDefaultEnvironment, StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { azureFailure, failAzureDesktopSignIn, type AzureEffects, type AzurePatch } from "./azure-evidence.js";
import { validAzureItem, validAzureOrganization, validAzureProject } from "./azure-scope.js";
import { flatMap, object, ok, parseJson, type JsonObject, type Result, type Task } from "./model.js";
import type { TrackerSettings } from "./settings.js";

const browserNames=["DISPLAY","WAYLAND_DISPLAY","XDG_RUNTIME_DIR","XDG_CURRENT_DESKTOP","XDG_CONFIG_HOME","XDG_CONFIG_DIRS","XDG_DATA_HOME","XDG_DATA_DIRS","DBUS_SESSION_BUS_ADDRESS","XAUTHORITY"];
/** Forward desktop routing, not credentials or an auth callback. The Microsoft MCP owns the browser flow. */
export const azureBrowserEnvironment=(source:NodeJS.ProcessEnv):Record<string,string>=>({
  ...getDefaultEnvironment(),
  ...Object.fromEntries(browserNames.flatMap(key=>typeof source[key]==="string"?[[key,source[key]]]:[])),
});
const sessions=new AsyncLocalStorage<Map<string,Promise<Result<Client>>>>();
const connectorFailure=()=>failAzureDesktopSignIn("Azure DevOps MCP could not complete the connection.");
export const withAzureBrowserSession=async<A>(run:()=>Promise<A>):Promise<A>=>{
  if (sessions.getStore()!==undefined) return run();
  const scoped=new Map<string,Promise<Result<Client>>>();
  return sessions.run(scoped,async()=>{
    try { return await run(); }
    finally {
      await Promise.all([...scoped.values()].map(connected=>connected.then(result=>result.ok?result.value.close().catch(()=>undefined):undefined)));
    }
  });
};

const connect=async(org:string):Promise<Result<Client>>=>{
  const client=new Client({name:"upf-azure-boards",version:"1"});
  const transport=new StdioClientTransport({command:"npx",args:["-y","@azure-devops/mcp@2.11.0",org,"--authentication","interactive","--domains","work-items","repositories"],
    env:azureBrowserEnvironment(process.env),stderr:"pipe"}); // fp-allow: no-ambient-effect -- owned process/browser boundary
  try {
    await client.connect(transport, {timeout:60_000});
    return ok(client);
  } catch {
    await client.close().catch(()=>undefined);
    return connectorFailure();
  }
};
const clientFor=(org:string,scope:Map<string,Promise<Result<Client>>>):Promise<Result<Client>>=>{
  const cached=scope.get(org);
  if (cached!==undefined) return cached;
  const started=connect(org);
  // Cache the connection promise, not credentials; first calls share the same browser sign-in.
  scope.set(org,started);
  return started;
};
const unwrap=(value:string):string=>{
  const framing=/^<<([a-f0-9]{32})>> \[UNTRUSTED [^\r\n]+\] <<\1>>\n([\s\S]*)\n<<\/\1>>$/u.exec(value);
  return framing?.[2]??value;
};
const content=(reply:unknown):Result<readonly unknown[]>=>object(reply)&&Array.isArray(reply.content)
  ? ok(reply.content) : azureFailure("invalid-reply","Azure DevOps MCP returned an unreadable response.");
const textPart=(reply:unknown):Result<string>=>flatMap(content(reply),parts=>{
  const value=parts.find(part=>object(part)&&part.type==="text"&&typeof part.text==="string");
  return object(value)&&typeof value.text==="string"?ok(unwrap(value.text)):azureFailure("invalid-reply","Azure DevOps MCP returned no text response.");
});
const providerFailure=(reply:unknown,write:boolean):Result<never>=>{
  const data=textPart(reply);
  const value=data.ok?data.value:"";
  if (/\b(?:401|403)\b|authentication|sign.?in|oauth|access denied|not authorized/iu.test(value))
    return write
      ? azureFailure("authentication-needed","Azure DevOps MCP could not sign in or does not have permission to edit this item. Verify browser sign-in and edit access before resuming the same Story.")
      : failAzureDesktopSignIn("Azure DevOps MCP could not sign in or does not have access to this item.");
  if (/\b404\b|TF401232|does not exist|not found/iu.test(value)) return azureFailure("not-found","Azure DevOps MCP could not find the requested work item or attachment.");
  if (write&&/\b(?:400|409|412|422)\b|revision|rule validation/iu.test(value))
    return azureFailure("state-conflict","Azure Boards rejected the revision, state mapping or project process rule.");
  return azureFailure(write?"outcome-unknown":"tracker-error",write
    ?"Azure DevOps MCP did not confirm the write. Use recovery before another attempt."
    :"Azure DevOps MCP did not complete the read.");
};
export type AzureTool = {readonly name:string;readonly arguments:JsonObject};
const invoke=(org:string,tool:AzureTool,write:boolean):Task<unknown>=>()=>withAzureBrowserSession(async()=>{
  const scope=sessions.getStore();
  if (scope===undefined) return connectorFailure();
  const connected=await clientFor(org,scope);
  if (!connected.ok) return connected;
  try {
    const reply=await connected.value.callTool(tool,undefined,{timeout:180_000});
    return reply.isError===true?providerFailure(reply,write):ok(reply);
  } catch {
    // A failed request invalidates this connection. A later read may reconnect, never replay the write.
    scope.delete(org);
    await connected.value.close().catch(()=>undefined);
    return write?azureFailure("outcome-unknown","Azure DevOps MCP disconnected during the write. Read the item before trying again."):connectorFailure();
  }
});
const spec=(reply:unknown):Result<string>=>{
  const max=256*1024;
  const text=textPart(reply);
  if (text.ok) return Buffer.byteLength(text.value)<=max?text:azureFailure("invalid-reply","The Azure attachment exceeds the supported size.");
  return flatMap(content(reply),parts=>{
    const block=parts.find(part=>object(part)&&part.type==="resource");
    const resource=object(block)&&object(block.resource)?block.resource:undefined;
    const data=resource?.blob;
    if (typeof data!=="string"||data.length>Math.ceil(max/3)*4)
      return azureFailure("invalid-reply","Azure DevOps MCP did not supply a bounded attachment.");
    const bytes=Buffer.from(data,"base64");
    if (bytes.length>max||bytes.toString("base64")!==data) return azureFailure("invalid-reply","The Azure attachment is not valid base64.");
    try {return ok(new TextDecoder("utf-8",{fatal:true}).decode(bytes));}
    catch {return azureFailure("invalid-reply","The Azure attachment is not UTF-8 Markdown.");}
  });
};
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu;
export type AzureInvoke = (tool:AzureTool,write:boolean)=>Task<unknown>;
export const azureMcpEffects=(settings:TrackerSettings,execute?:AzureInvoke):AzureEffects=>{
  const {organization:org,project}=settings.values;
  const invalid=()=>azureFailure("invalid-request","Azure Boards needs an accepted organization, project and exact target.");
  const call=(name:string,args:JsonObject,write=false):Task<unknown>=>validAzureOrganization(org)&&validAzureProject(project)
    ? (execute??((tool,mutation)=>invoke(org,tool,mutation)))({name,arguments:{project,...args}},write)
    : async()=>invalid();
  const json=(task:Task<unknown>)=>()=>task().then(result=>flatMap(flatMap(result,textPart),parseJson));
  return {
    read:ref=>validAzureItem(ref)?json(call("wit_work_item",{action:"get",id:Number(ref),expand:"Relations"})):async()=>invalid(),
    revisions:(ref,skip)=>validAzureItem(ref)?json(call("wit_work_item",{action:"list_revisions",workItemId:Number(ref),top:200,skip})):async()=>invalid(),
    attachment:id=>uuid.test(id)?()=>call("wit_work_item_attachment",{attachmentId:id})().then(value=>flatMap(value,spec)):async()=>invalid(),
    patch:(ref,updates:AzurePatch)=>validAzureItem(ref)?json(call("wit_work_item_write",{action:"update",id:Number(ref),updates},true)):async()=>invalid(),
  };
};

/** Read a scoped Azure PR with its work item references through the same OAuth client. */
export const azurePullRequest = (settings:TrackerSettings,repository:string,id:string):Task<unknown> => {
  const {organization,project}=settings.values;
  if(settings.adapter!=="azure_devops"||!validAzureOrganization(organization)||!validAzureProject(project)
    ||!validAzureItem(id)||!(/^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u.test(repository)))
    return async()=>azureFailure("invalid-request","Azure pull request requires the configured project, repository and exact PR ID.");
  const call=invoke(organization,{name:"repo_pull_request",arguments:{action:"get",repositoryId:repository,project,
    pullRequestId:Number(id),includeWorkItemRefs:true}},false);
  return ()=>call().then(value=>flatMap(flatMap(value,textPart),parseJson));
};
