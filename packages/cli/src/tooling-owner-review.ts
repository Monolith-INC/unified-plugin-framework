import { randomUUID } from "node:crypto";
import { join, resolve } from "node:path";
import { readdir } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import { sha256 } from "@agent-plugins/compiler";
import { fail, object, ok, type Result } from "@agent-plugins/project";
import { bundledRoots } from "./distribution.js";
import { NODE_PLUGIN_FACTS_IO } from "./plugin-reader.js";
import { readConfinedText, safePath } from "./tooling-files.js";
import { parseStrictJson, parseToml, readRegistrationSources, selectHookRegistry } from "./tooling-registration-sources.js";
import { command, selectEnvironment } from "./tooling-process.js";
import { priorReviewRuntime, priorReviewRuntimeVerified, previousReviewRuntime, previousReviewRuntimeVerified, dev3ReviewRuntime, dev3ReviewRuntimeVerified, reviewRuntime, reviewRuntimeVerified } from "./tooling-review-runtime.js";
import { LEGACY_REVIEW_OWNER_FILES, PRIOR_REVIEW_RUNTIME_FILES, PREVIOUS_REVIEW_RUNTIME_FILES, DEV3_CODEX_REVIEW_RUNTIME_FILES, REVIEW_RUNTIME_FILES } from "./tooling-review-runtime-pin.js";
import type { HostName } from "./host-names.js";
import { OWNER_CAPABILITIES, runOwnerLifecycle, type OwnerLifecycleAdapter, type OwnerObservation, type OwnerOperation } from "./tooling-owner-lifecycle.js";

type OwnerKind = "review" | "knowledge";
export interface ReviewOwnerContext {readonly project:string;readonly python:string;readonly host:HostName;readonly root:string;readonly kind:OwnerKind}
const rec=(x:unknown):Readonly<Record<string,unknown>>=>object(x)?x:{};
const list=(x:unknown):readonly unknown[]=>Array.isArray(x)?x:[];
const blocked=()=>fail("review-owner-conflict","Review Toolkit owner registration is absent, conflicting or cannot be verified.","Preserve existing review handlers, providers and held reviews; reconcile the native owner receipt and run the supported installer.");
const base=(context:ReviewOwnerContext)=>join(context.project,context.host==="codex"?".codex":".claude");
const adapter=(context:ReviewOwnerContext)=>context.kind==="knowledge"?"knowledge":context.host;
const receiptPath=(context:ReviewOwnerContext)=>join(base(context),context.kind==="knowledge"?"mcrt-knowledge-adapter-install.json":`mcrt-${context.host}-review-adapter-install.json`);
const script=(context:ReviewOwnerContext)=>context.kind==="knowledge"?"mcrt_knowledge_mcp.py":context.host==="codex"?"mcrt_review_hook.py":"mcrt_poster_guard_hook.py";
const currentPath=(context:ReviewOwnerContext)=>join(reviewRuntime(context.project),"adapters",adapter(context));
const knowledgeRegistry=(context:ReviewOwnerContext)=>join(context.project,context.host==="codex"?".codex/config.toml":".mcp.json");
const quote=(value:string)=>/^[A-Za-z0-9_@%+=:,./-]+$/u.test(value)?value:"'"+value.replaceAll("'","'\"'\"'")+"'";
const hookCommand=(context:ReviewOwnerContext,root:string)=>`python3.12 ${quote(join(root,script(context)))}`;
const nativeArgs=(context:ReviewOwnerContext)=>context.kind==="review"?["--scope","project","--project",context.project]:["--host",context.host,"--project",context.project,"--knowledge-root",context.root];
const nativeCall=async(context:ReviewOwnerContext,operation:"install"|"verify"|"repair"|"remove"|"quota-status",dry=false):Promise<Result<string>>=>{
  if(!await reviewRuntimeVerified(context.project))return blocked();
  const name=adapter(context);
  return command(context.python,["-B","-I","-X","pycache_prefix="+join(context.project,".upf-tools","review-cache-"+randomUUID()),join(currentPath(context),`install_${name}_adapter.py`),...nativeArgs(context),
    ...(operation==="install"?[]:[operation==="remove"?"--uninstall":`--${operation}`]),...(dry?["--dry-run"]:[])],context.project,60_000,
    selectEnvironment(process.env,["PATH","HOME","USERPROFILE","SYSTEMROOT","SystemRoot","TEMP","TMP","TMPDIR","LANG","LC_ALL"]));
};

/** The native owner decides whether a project has a valid quota choice. UPF never interprets the value. */
export const reviewQuotaReady=async(context:ReviewOwnerContext):Promise<Result<boolean>>=>{
  if(context.host!=="codex"||context.kind!=="review")return ok(true);
  const status=await nativeCall(context,"quota-status");
  if(!status.ok)return blocked();
  const parsed=await parseStrictJson(context.python,status.value).catch(()=>null);
  if(rec(parsed).status==="configured")return ok(true);
  return rec(parsed).status==="required"
    ?fail("review-setup-needed","The Review Toolkit needs a project quota choice.",
      "Run the installed review-setup skill to choose the project's seven-day quota threshold, then resume bootstrap.")
    :blocked();
};
const legacyRoots=async(context:ReviewOwnerContext):Promise<readonly string[]>=>{
  const parent=join(context.project,".upf-tools/distributions");
  const releases=await readdir(parent).catch(()=>[] as string[]);
  const prior=await priorReviewRuntimeVerified(context.project)?[join(priorReviewRuntime(context.project),"adapters",adapter(context))]:[];
  const previous=await previousReviewRuntimeVerified(context.project)?[join(previousReviewRuntime(context.project),"adapters",adapter(context))]:[];
  const qualifiedDev=context.kind==="review"&&context.host==="codex"&&await dev3ReviewRuntimeVerified(context.project)
    ?[join(dev3ReviewRuntime(context.project),"adapters",adapter(context))]:[];
  return [...qualifiedDev,...previous,...prior,...(await Promise.all(releases.filter(v=>/^[0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?$/u.test(v)).map(async version=>{
    const root=join(parent,version);
    const owner=join(root,"dependencies/monolithic-code-review-toolkit@0.6.0");
    if(!await safePath(context.project,owner))return null;
    const plugin=NODE_PLUGIN_FACTS_IO.readPlugin(join(owner,"plugins/monolithic-code-review-toolkit"));
    const bundle=bundledRoots(root,[{plugin:"monolithic-code-review-toolkit",version:"0.6.0",path:"",repository:"",ref:""}]);
    const entry="adapters/"+adapter(context)+"/"+script(context);
    const raw=await readConfinedText(context.project,join(owner,entry),context.python);
    const origin=raw.ok&&raw.value!==null&&sha256(Buffer.from(raw.value))===LEGACY_REVIEW_OWNER_FILES[entry];
    return origin&&bundle?.ok&&plugin.ok&&plugin.value.checksum==="fb6ce6fa82be37782146a46d8b17f1bdb1f4982a9b49621d637a4dca10828395"
      ?join(owner,"adapters",adapter(context)):null;
  }))).filter((value):value is string=>value!==null)];
};
const hookEntries=(doc:unknown,context:ReviewOwnerContext)=>Object.entries(rec(rec(doc).hooks)).flatMap(([event,rows])=>
  list(rows).flatMap(group=>list(rec(group).hooks).filter(handler=>typeof rec(handler).command==="string"&&String(rec(handler).command).includes(script(context)))
    .map(handler=>({event,matcher:rec(group).matcher,handler}))));
const requiredEvents=(context:ReviewOwnerContext)=>context.host==="codex"?["PreToolUse","PostToolUse"]:["PreToolUse","PostToolUse","PostToolUseFailure"];
const receiptEntries=async(context:ReviewOwnerContext,record:Readonly<Record<string,unknown>>)=>record.schema_version===2
  ?Object.entries(rec(rec(record.config).entries)).map(([event,entry])=>({event,matcher:rec(entry).matcher,handler:rec(entry).handler}))
  :hookEntries(await (context.host==="codex"?parseToml(context.python,String(rec(record.config_edit).after)):parseStrictJson(context.python,String(rec(record.config_edit).after))).catch(()=>null),context);
const managedRelative=(context:ReviewOwnerContext,files:Readonly<Record<string,string>>=REVIEW_RUNTIME_FILES)=>Object.keys(files).filter(path=>path.startsWith("adapters/"+context.host+"/agents/")||path==="adapters/"+context.host+"/skills/mcrt-review/SKILL.md").map(path=>path.split("/").slice(2).join("/"));
const managedFiles=(context:ReviewOwnerContext)=>managedRelative(context).map(path=>join(base(context),path));
const defaultMatcher=(context:ReviewOwnerContext)=>context.host==="codex"?"^Bash$|.*comment.*|.*pull_request.*|.*review_thread.*":
  "Bash|.*comment.*|.*pull_request.*|.*review_thread.*|.*thread_write.*|.*create_review.*|.*post_review.*|.*submit_review.*|.*add_review.*|.*write_review.*";
const toolsList=(value:unknown):readonly string[]|null=>Array.isArray(value)&&value.every(item=>typeof item==="string"&&/^mcp__[A-Za-z0-9_.-]+__[A-Za-z0-9_.-]+$/u.test(item))?value as readonly string[]:null;
/** Readback only: establish the complete owner-rendered source identity rather than trusting claimed receipt hashes. */
const renderedHashes=async(context:ReviewOwnerContext,root:string,record:Readonly<Record<string,unknown>>):Promise<Readonly<Record<string,string>>|null>=>{
  const options=rec(record.options);
  const writes=toolsList(options.scm_tool??[]);
  const reads=toolsList(options.scm_read_tool??[]);
  if(writes===null||reads===null)return null;
  const runtimeFiles=root===currentPath(context)?REVIEW_RUNTIME_FILES
    :root===join(previousReviewRuntime(context.project),"adapters",adapter(context))?PREVIOUS_REVIEW_RUNTIME_FILES
    :root===join(priorReviewRuntime(context.project),"adapters",adapter(context))?PRIOR_REVIEW_RUNTIME_FILES
    :root===join(dev3ReviewRuntime(context.project),"adapters",adapter(context))?DEV3_CODEX_REVIEW_RUNTIME_FILES:LEGACY_REVIEW_OWNER_FILES;
  const values=await Promise.all(managedRelative(context,runtimeFiles).map(async path=>{
    const raw=await readConfinedText(context.project,join(root,path),context.python);
    if(!raw.ok||raw.value===null)return null;
    const expected=runtimeFiles["adapters/"+context.host+"/"+path];
    if(expected===undefined||sha256(Buffer.from(raw.value))!==expected)return null;
    const rendered=context.host==="codex"||path.startsWith("skills/")?raw.value.replaceAll("__MCRT_ADAPTER_ROOT__",root):
      raw.value.replaceAll("__MCRT_ADAPTER_ROOT__",root).replaceAll("__MCRT_SCM_TOOLS__",writes.map(tool=>", "+tool).join("")).replaceAll("__MCRT_SCM_READ_TOOLS__",reads.map(tool=>", "+tool).join(""));
    return [path,sha256(Buffer.from(rendered))] as const;
  }));
  return values.some(value=>value===null)?null:Object.fromEntries(values.flatMap(value=>value===null?[]:[value]));
};
const managedProof=async(context:ReviewOwnerContext,root:string,record:Readonly<Record<string,unknown>>):Promise<boolean>=>{
  const desired=await renderedHashes(context,root,record);
  const claimed=record.file_hashes;
  if(desired===null||!object(claimed))return false;
  const legacy=record.legacy_tools===true&&context.host==="claude"&&root===currentPath(context)
    ?await Promise.all((await legacyRoots(context)).map(async prior=>{
      const hashes=await renderedHashes(context,prior,record);
      return hashes===null?null:{...desired,...Object.fromEntries(Object.entries(hashes).filter(([path])=>path.startsWith("agents/")))};
    })): [];
  const verified=[desired,...legacy].find(candidate=>candidate!==null&&isDeepStrictEqual(candidate,claimed));
  if(verified===undefined||verified===null)return false;
  const agents=Object.fromEntries(Object.entries(verified).filter(([path])=>path.startsWith("agents/")).map(([path,digest])=>[path.slice(7),digest]));
  if(context.host==="codex"&&!isDeepStrictEqual(record.agent_hashes,agents))return false;
  const current=await renderedHashes(context,currentPath(context),record);
  const actual=await Promise.all(Object.entries(verified).map(async ([path,digest])=>{
    const raw=await readConfinedText(context.project,join(base(context),path),context.python);
    return raw.ok&&(raw.value===null||[digest,current?.[path]].includes(sha256(Buffer.from(raw.value))));
  }));
  return actual.every(Boolean);
};
const receipt=async(context:ReviewOwnerContext):Promise<Result<Readonly<Record<string,unknown>>|null>>=>{
  const raw=await readConfinedText(context.project,receiptPath(context),context.python);
  if(!raw.ok)return raw;
  if(raw.value===null)return ok(null);
  const parsed=await parseStrictJson(context.python,raw.value).catch(()=>null);
  return object(parsed)&&(parsed.schema_version===1||parsed.schema_version===2)?ok(parsed):blocked();
};
const allowedReceipt=async(context:ReviewOwnerContext,record:Readonly<Record<string,unknown>>,activeFormat:string,existing:boolean):Promise<Result<boolean>>=>{
  if(context.kind==="knowledge"){
    const root=record.adapter_root;
    const expected={command:"python3.12",args:[join(String(root),script(context))],env:{MCRT_KNOWLEDGE_ROOT:context.root}};
    return typeof root==="string"&&(root===currentPath(context)||(await legacyRoots(context)).includes(root))&&record.config_path===knowledgeRegistry(context)&&record.knowledge_root===context.root&&
      (record.host??"claude")===context.host&&(record.schema_version===1||isDeepStrictEqual(record.entry,expected))
      ?ok(record.schema_version===2&&root===currentPath(context)):blocked();
  }
  const entries=await receiptEntries(context,record);
  const events=requiredEvents(context);
  const format=record.schema_version===1?"toml":rec(record.config).representation;
  const matches=(root:string)=>entries.length===events.length&&events.every(event=>entries.filter(item=>item.event===event&&isDeepStrictEqual(item.handler,{type:"command",command:hookCommand(context,root),timeout:5})&&item.matcher===defaultMatcher(context)).length===1);
  const matching=matches(currentPath(context))?currentPath(context):(await legacyRoots(context)).find(matches);
  return matching!==undefined&&(context.host==="claude"?
    record.adapter_root===matching&&(record.schema_version===1||rec(record.options).matcher===defaultMatcher(context)):
    format===activeFormat||record.schema_version===1&&format==="toml"&&activeFormat==="json"&&!existing)&&await managedProof(context,matching,record)
    ?ok(record.schema_version===2&&matching===currentPath(context)):blocked();
};
const registryState=async(context:ReviewOwnerContext):Promise<Result<{readonly activeFormat:string;readonly existing:boolean}>>=>{
  const sources=await readRegistrationSources(context.project,context.host,context.python);
  if(sources.some(source=>source.status==="failure"))return blocked();
  const parsed=sources.flatMap(source=>source.status==="parsed"?[{source,value:source.value}]:[]);
  if(context.kind==="knowledge"){
    const entries=parsed.flatMap(({source,value})=>Object.entries(rec(rec(value)[context.host==="codex"?"mcp_servers":"mcpServers"])).filter(([name,entry])=>name==="mcrt-knowledge"||JSON.stringify(entry).includes(script(context))).map(([name])=>({source,name})));
    return entries.length>1||entries.some(item=>item.name!=="mcrt-knowledge"||item.source.path!==knowledgeRegistry(context))?blocked():ok({activeFormat:context.host==="codex"?"toml":"json",existing:entries.length===1});
  }
  const selection=selectHookRegistry(context.project,context.host,sources);
  if(selection.status!=="available")return blocked();
  const active=context.host==="claude"?join(base(context),"settings.json"):selection.source.path;
  const found=parsed.flatMap(({source,value})=>hookEntries(value,context).map(entry=>({source,entry})));
  return found.some(item=>item.source.path!==active)?blocked():ok({activeFormat:context.host==="claude"?"json":selection.source.format,existing:found.length>0});
};
const inspect=async(context:ReviewOwnerContext):Promise<Result<OwnerObservation>>=>{
  if(!await reviewRuntimeVerified(context.project)||!await safePath(context.project,context.root))return blocked();
  const registry=await registryState(context);
  if(!registry.ok)return registry;
  const proof=await receipt(context);
  if(!proof.ok)return proof;
  const evidence=`Review Toolkit ${context.kind} native owner for ${context.host}`;
  if(proof.value===null){
    const files=context.kind==="review"?await Promise.all(managedFiles(context).map(file=>readConfinedText(context.project,file,context.python))):[];
    return ok({state:registry.value.existing||files.some(file=>!file.ok||file.value!==null)?"conflict":"absent",evidence});
  }
  const allowed=await allowedReceipt(context,proof.value,registry.value.activeFormat,registry.value.existing);
  if(!allowed.ok)return allowed;
  const verified=await nativeCall(context,"verify");
  return ok({state:allowed.value&&verified.ok?"verified":"repairable",evidence});
};
const invoke=async(context:ReviewOwnerContext,operation:"install"|"repair"|"remove"):Promise<Result<unknown>>=>{
  const state=await inspect(context);
  if(!state.ok)return state;
  const eligible=operation==="install"?state.value.state==="absent":operation==="repair"?state.value.state==="repairable":state.value.state==="verified"||state.value.state==="repairable";
  if(!eligible)return blocked();
  const dry=await nativeCall(context,operation,true);
  return dry.ok?nativeCall(context,operation):blocked();
};
const lifecycle:OwnerLifecycleAdapter<ReviewOwnerContext>={id:"review",capabilities:OWNER_CAPABILITIES.review,inspect,operations:{
  verify:context=>nativeCall(context,"verify"),install:context=>invoke(context,"install"),repair:context=>invoke(context,"repair"),remove:context=>invoke(context,"remove"),
}};
export const reviewLifecycle=(context:ReviewOwnerContext,operation:OwnerOperation,authorized:boolean)=>runOwnerLifecycle(lifecycle,context,operation,authorized);
export const ensureReviewOwner=async(context:ReviewOwnerContext,apply:boolean):Promise<Result<boolean>>=>{
  const quota=await reviewQuotaReady(context);
  if(!quota.ok)return quota;
  const observation=await inspect(context);
  if(!observation.ok)return observation;
  switch(observation.value.state){
    case "verified":return ok(true);
    case "absent":case "repairable":return apply?reviewLifecycle(context,observation.value.state==="absent"?"install":"repair",true).then(result=>result.ok?ok(true):result):ok(false);
    default:return blocked();
  }
};

/** The native knowledge adapter supports a single registration per project. Keep the existing selected host. */
export const reviewKnowledgeHost=async(project:string,python:string,hosts:readonly HostName[]):Promise<Result<HostName>>=>{
  const observed=await Promise.all((["codex","claude"] as const).map(async host=>{
    const context={project,python,host,root:resolve(project,"knowledge"),kind:"knowledge"} as const;
    const [registry,proof]=await Promise.all([registryState(context),receipt(context)]);
    return !registry.ok||!proof.ok?blocked():ok({host,used:registry.value.existing||proof.value!==null});
  }));
  if(observed.some(item=>!item.ok))return blocked();
  const used=observed.flatMap(item=>item.ok&&item.value.used?[item.value.host]:[]);
  const chosen=used[0]??hosts[0];
  return used.length>1||chosen===undefined||!hosts.includes(chosen)?blocked():ok(chosen);
};

/** Proof for registration inventory, only after current-owner native verification. */
export const reviewOwnerProof=async(context:ReviewOwnerContext)=>{
  const verified=await ensureReviewOwner(context,false);
  if(!verified.ok||!verified.value)return [];
  const proof=await receipt(context);
  if(!proof.ok||proof.value===null)return [];
  if(context.kind==="knowledge")return [{host:context.host,path:knowledgeRegistry(context),kind:"mcp",name:"mcrt-knowledge",definition:proof.value.entry}];
  const registry=await registryState(context);
  if(!registry.ok)return [];
  const path=join(base(context),context.host==="claude"?"settings.json":registry.value.activeFormat==="toml"?"config.toml":"hooks.json");
  return (await receiptEntries(context,proof.value)).map(entry=>({host:context.host,path,kind:"hook",name:entry.event,definition:{matcher:entry.matcher,handler:entry.handler}}));
};
