import { readFile, realpath, lstat } from "node:fs/promises";
import { dirname, join, relative, resolve, isAbsolute } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { collect, fail, flatMap, isArtifact, isKind, isState, object, ok, page, parseJson, text, type Artifact, type JsonObject, type Request, type Result, type Task, type TrackerReply, type WorkItem } from "./model.js";
import type { LocalItem } from "./local.js";

export type NativeLocalBinding = { readonly python:string; readonly gateway:string; readonly root:string; readonly format:string; readonly lanes:unknown };
const unavailable=():Result<never>=>fail("native-local-unavailable","The selected native CWP tracker could not be read.","Restore its native setup; do not fall back to the legacy UPF board.");
const invalid=():Result<never>=>fail("invalid-native-reply","CWP returned an incomplete tracker result.","Read the exact native item and reconcile before retrying.");
const guarded=():Result<never>=>fail("unsupported-operation","This guarded operation belongs to CWP.","Use its native approval and checkpoint operation; do not replay through UPF.");
const missing=(error:unknown):boolean=>object(error)&&error.code==="ENOENT";
const exists=(path:string):Promise<boolean>=>lstat(path).then(()=>true).catch((error:unknown)=>missing(error)?false:Promise.reject(error));
const under=(root:string,path:string):boolean=>{const rel=relative(root,path);return rel!==""&&!rel.startsWith("..")&&!isAbsolute(rel);};
const selectedPath=(project:string):string=>join(project,".codex-workflows","integrations.json");
const runtimeRoot=(project:string):string=>join(project,".upf-tools","native-codex-workflows");

/** The currently selected owner transport is authoritative; no fallback on native failure. */
export const nativeLocalBinding=async(project:string):Promise<Result<NativeLocalBinding|null>>=>{
  const path=selectedPath(project);
  const raw=await readFile(path,"utf8").then(parseJson).catch(async(error:unknown)=>missing(error)&&!await exists(runtimeRoot(project))&&!await exists(path+".last-good")?ok(undefined):unavailable());
  if(!raw.ok)return raw;
  if(raw.value===undefined)return ok(null);
  const tracker=object(raw.value)&&object(raw.value.tracker)?raw.value.tracker:undefined;
  if(tracker?.adapter!=="local_tracker")return unavailable();
  const connection=object(tracker.connection)?tracker.connection:undefined;
  const args=connection?.args;
  const launcher=Array.isArray(args)&&typeof args[0]==="string"?args[0]:"";
  // Historical non-selected developer/legacy routes remain usable only until
  // their own migration; never write the old store after the native owner is selected.
  if(connection?.command===join(project,".upf-tools","bin","agent-plugin")||under(join(project,".upf-tools","codex-workflows-dev"),launcher)&&launcher.endsWith("/scripts/integrations/run_local_tracker.py"))return ok(null);
  if(!text(launcher)||!under(runtimeRoot(project),launcher)||!launcher.endsWith("/scripts/integrations/run_local_tracker.py")
    ||!text(connection?.command)||!/^python(?:3(?:\.\d+)?)?$/u.test(connection.command)||!text(tracker.root)
    ||tracker.checkpointConnection!==undefined)return unavailable();
  const gateway=join(dirname(launcher),"run_gateway.py");
  const proven=await Promise.all([realpath(gateway),realpath(launcher)]).then(([g,l])=>g===gateway&&l===launcher).catch(()=>false);
  return proven?ok({python:connection.command,gateway,root:tracker.root,format:typeof tracker.storageFormat==="string"?tracker.storageFormat:"json",lanes:tracker.lanes??null}):unavailable();
};

export const nativeBoardIdentity=async(project:string):Promise<Result<unknown>>=>flatMap(await nativeLocalBinding(project),binding=>
  ok(binding===null?null:{owner:"codex-workflows",root:binding.root,format:binding.format,lanes:binding.lanes}));

const nativeCall=async(project:string,binding:NativeLocalBinding,name:string,args:JsonObject,write=false):Promise<Result<unknown>>=>{
  const client=new Client({name:"upf-native-local-client",version:"1"});
  const transport=new StdioClientTransport({command:binding.python,args:[binding.gateway],cwd:project,stderr:"pipe",
    env:{...Object.fromEntries(Object.entries(process.env).filter(([key,value])=>["PATH","HOME","LANG","LC_ALL","TMPDIR","TEMP","USERPROFILE","SYSTEMROOT"].includes(key)&&typeof value==="string") as [string,string][]),CODEX_PROJECT_ROOT:project,PYTHONDONTWRITEBYTECODE:"1"}});
  try{
    await client.connect(transport,{timeout:8000});
    const response=await client.callTool({name,arguments:args},undefined,{timeout:30000});
    const entry=Array.isArray(response.content)?response.content.find(part=>object(part)&&part.type==="text"):undefined;
    const result=object(entry)&&text(entry.text)?parseJson(entry.text):invalid();
    return response.isError===true
      ? result.ok&&object(result.value)&&text(result.value.code)?fail(result.value.code,text(result.value.message)?result.value.message:"CWP rejected the request.","Reconcile the exact native tracker item and approval."):invalid()
      : result;
  }catch{return write?fail("outcome-unknown","Native CWP did not confirm the write.","Read back the same request key and item; do not replay with a new key."):unavailable();}
  finally{await client.close().catch(()=>undefined);}
};

const workItem=(raw:unknown):Result<WorkItem>=>object(raw)&&text(raw.id)&&text(raw.title)&&typeof raw.description==="string"&&isKind(raw.kind)&&isState(raw.state)
  ?ok({id:raw.id,title:raw.title,description:raw.description,kind:raw.kind,state:raw.state,parent:typeof raw.parent_id==="string"?raw.parent_id:typeof raw.parentId==="string"?raw.parentId:"",url:typeof raw.url==="string"?raw.url:""}):invalid();
const metadata=(raw:unknown):JsonObject=>object(raw)&&object(raw.provider_data)
  ?object(raw.provider_data.provider_data)?raw.provider_data.provider_data:raw.provider_data
  :{};
const artifact=(raw:unknown):Result<Artifact>=>{
  const result=object(raw)?{kind:raw.kind,title:raw.title,revision:raw.revision,content:metadata(raw).content??raw.content}:null;
  return isArtifact(result)?ok(result):invalid();
};
const rows=<T>(raw:unknown,convert:(row:unknown)=>Result<T>):Result<readonly T[]>=>Array.isArray(raw)?collect(raw.map(convert)):invalid();
const requestPlan=(request:Request):Result<{readonly tool:string;readonly args:JsonObject}>=>{
  switch(request.operation){
    case "get_work_item":case "list_children":case "list_artifacts":return ok({tool:"tracker_"+request.operation,args:{ref:request.ref}});
    case "search_work_items":return ok({tool:"tracker_search_work_items",args:{query:request.query,...(request.cursor===undefined?{}:{cursor:request.cursor})}});
    case "create_work_item":return ok({tool:"tracker_create_work_item",args:{kind:request.kind,title:request.title,description:request.description,...(request.parent?{parentRef:request.parent}:{}),...(request.requestKey?{requestKey:request.requestKey}:{})}});
    case "update_work_item":return ok({tool:"tracker_update_work_item",args:{ref:request.ref,changes:request.changes}});
    case "transition_work_item":return request.expectedReady?guarded():ok({tool:"tracker_transition_work_item",args:{ref:request.ref,state:request.state,...(request.expectedTask?{expectedTask:request.expectedTask,expectedState:request.expectedState??""}:request.expectedState?{expectedState:request.expectedState}:{})}});
    case "publish_artifact":return request.expectedArtifacts?guarded():ok({tool:"tracker_publish_artifact",args:{ref:request.ref,...request.artifact}});
    case "commit_checkpoint":return guarded();
  }
};
const nativeReply=(request:Request,raw:unknown):Result<TrackerReply>=>{
  switch(request.operation){
    case "list_children":return flatMap(rows(raw,workItem),items=>ok(page(items)));
    case "list_artifacts":return flatMap(rows(raw,artifact),items=>ok(page(items)));
    case "search_work_items":return object(raw)?flatMap(rows(raw.items,workItem),items=>{
      const cursor=typeof raw.nextCursor==="string"?raw.nextCursor:typeof raw.cursor==="string"?raw.cursor:null;
      return ok({items,hasMore:cursor!==null,cursor});
    }):invalid();
    case "publish_artifact":return artifact(raw);
    default:return workItem(raw);
  }
};
export const nativeLocalRequest=(project:string,request:Request,legacy:Task<TrackerReply>):Task<TrackerReply>=>async()=>{
  const binding=await nativeLocalBinding(project);
  if(!binding.ok)return binding;
  if(binding.value===null)return legacy();
  const plan=requestPlan(request);
  if(!plan.ok)return plan;
  return flatMap(await nativeCall(project,binding.value,plan.value.tool,plan.value.args,!["get_work_item","search_work_items","list_children","list_artifacts"].includes(request.operation)),raw=>nativeReply(request,raw));
};

/** CWP's keyed lookup is the creation evidence; compare the exact approved payload at the caller. */
const nativeCreate=async(project:string,binding:NativeLocalBinding,key:string):Promise<Result<readonly LocalItem[]>>=>{
  const found=await nativeCall(project,binding,"tracker_find_create_request",{requestKey:key});
  if(!found.ok)return found.error.code==="work_item_not_found"?ok([]):found;
  const item=workItem(found.value);
  const creation=metadata(found.value).creation;
  if(!item.ok||!object(creation)||creation.key!==key||!text(creation.digest))return invalid();
  const artifacts=await nativeCall(project,binding,"tracker_list_artifacts",{ref:item.value.id});
  const proof=flatMap(artifacts,raw=>rows(raw,artifact));
  return flatMap(proof,values=>ok([{...item.value,artifacts:values,creation:{key,digest:creation.digest as string},nativeCreation:true}]));
};
export const readNativeLocalCreates=async(project:string,keys:readonly string[],legacy:()=>Promise<Result<readonly LocalItem[]>>):Promise<Result<readonly LocalItem[]>>=>{
  const binding=await nativeLocalBinding(project);
  if(!binding.ok)return binding;
  if(binding.value===null)return legacy();
  const owner=binding.value;
  const found=collect(await Promise.all(keys.map(key=>nativeCreate(project,owner,key))));
  return flatMap(found,values=>ok(values.flat()));
};
