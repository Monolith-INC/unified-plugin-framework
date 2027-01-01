import { isDeepStrictEqual } from "node:util";
import { lstat, realpath } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { execFile } from "node:child_process";
import { fail, object, ok, type Result } from "@agent-plugins/project";
import { stableJson } from "@agent-plugins/compiler";
import { type HostName } from "./host-names.js";
import { readConfinedText, safePath } from "./tooling-files.js";
import { parseStrictJson, parseToml, readRegistrationSources, selectHookRegistry } from "./tooling-registration-sources.js";
import { command, selectEnvironment } from "./tooling-process.js";
import { releaseIdentity } from "./tooling-upgrade-journal.js";
import { OWNER_CAPABILITIES, runOwnerLifecycle, type OwnerLifecycleAdapter, type OwnerObservation, type OwnerOperation } from "./tooling-owner-lifecycle.js";

export const CONTINUITY_DRIVER_SHA256 = "06c2552223af8076cf5506c6558295373ac05d1b863b62f67a362e198a9c2847";
export const CONTINUITY_LIFECYCLE_SHA256 = "247910c7c06b10f4505b17ca475d0025459e95f84241ddfd8b486978bfb476b4";
export const CONTINUITY_EVENTS = ["SessionStart","Stop"] as const;
export const continuityReceiptRelative = (host:HostName) => `.agent-continuity/project-hooks-${host}.json`;
export interface ContinuityOwnerContext {readonly project:string;readonly host:HostName;readonly python:string;readonly root:string;readonly source:string}
const blocked = ():Result<never>=>fail("continuity-owner-conflict","Agent Continuity registration or journal ownership is uncertain.","Preserve and reconcile the existing lifecycle registrations and journal before retrying.");
const rec=(value:unknown):Readonly<Record<string,unknown>>=>object(value)?value:{};
const list=(value:unknown):readonly unknown[]=>Array.isArray(value)?value:[];
const quote=(value:string)=>/^[A-Za-z0-9_@%+=:,./-]+$/u.test(value)?value:"'"+value.replaceAll("'","'\"'\"'")+"'";
const lifecyclePath=(source:string)=>join(source,"skills/session-continue/scripts/lifecycle.py");
const driverPath=(source:string)=>join(source,"scripts/project-hooks.py");
export const continuityOwnerGroup=(context:ContinuityOwnerContext,script=lifecyclePath(context.source))=>({
  hooks:[{type:"command",command:["python3",script,"--project",context.project,"--root",context.root,"--host",context.host].map(quote).join(" ")}],
});
export const mentionsContinuity=(value:unknown):boolean=>/lifecycle\.py|codex-continuity\.py/iu.test(JSON.stringify(value)??"");
const canonical=(value:unknown)=>stableJson(value as Parameters<typeof stableJson>[0]);
export const continuityUnrelated=(value:unknown):string=>{
  const doc=rec(value);
  const hooks=Object.fromEntries(Object.entries(rec(doc.hooks)).flatMap(([event,groups])=>{
    const kept=list(groups).filter(group=>!mentionsContinuity(group));
    return kept.length?[[event,kept]]:[];
  }));
  return releaseIdentity(canonical({...doc,hooks}));
};
export const readContinuityRoot=async(project:string,python:string):Promise<Result<string>>=>{
  const settings=await readConfinedText(project,join(project,".unified-plugin-framework.json"),python);
  if(!settings.ok)return blocked();
  const notConfigured=()=>fail("continuity-setup-needed","The project journal root has not been configured.","Set the journal root in project setup before enabling owner hooks.");
  if(settings.value===null)return notConfigured();
  const parsed=await parseStrictJson(python,settings.value).catch(()=>null);
  if(!object(parsed))return blocked();
  if(parsed.continuity===undefined)return notConfigured();
  if(!object(parsed.continuity))return blocked();
  const root=parsed.continuity.journalRoot;
  if(root===undefined)return notConfigured();
  if(typeof root!=="string"||root.trim()===""||isAbsolute(root)||root.includes("\\")||root.split("/").some(part=>!part||part===".."||part==="."))return blocked();
  const path=join(project,root);
  const valid=await safePath(project,path)&&await lstat(path).then(stat=>stat.isDirectory()).catch(error=>rec(error).code==="ENOENT");
  return valid?ok(root):blocked();
};
export const continuityContext=async(project:string,host:HostName,python:string):Promise<Result<ContinuityOwnerContext>>=>{
  const root=await readContinuityRoot(project,python);
  return root.ok?ok({project:await realpath(project),host,python,root:root.value,source:join(project,".upf-tools/plugins/agent-continuity/source")}):root;
};
export const verifyContinuityDriver=async(context:ContinuityOwnerContext):Promise<Result<unknown>>=>{
  const files=[[driverPath(context.source),CONTINUITY_DRIVER_SHA256],[lifecyclePath(context.source),CONTINUITY_LIFECYCLE_SHA256]] as const;
  const checks=await Promise.all(files.map(async([path,digest])=>{
    const read=await readConfinedText(context.project,path,context.python);
    return read.ok&&read.value!==null&&releaseIdentity(read.value)===digest;
  }));
  return checks.every(Boolean)?ok(true):fail("continuity-owner-script-unverified","Agent Continuity 0.15.2 owner driver or lifecycle script does not match the verified release.","Stage the pinned owner source and retry.");
};
const split=(python:string,text:string):Promise<unknown>=>new Promise((resolve,reject)=>{
  const child=execFile(python,["-I","-c","import json,shlex,sys;print(json.dumps(shlex.split(sys.stdin.read())))"],{timeout:30000,maxBuffer:1024*1024},(error,output)=>error?reject(error):resolve(JSON.parse(output)));
  child.stdin?.on("error",reject);child.stdin?.end(text);
});
type Registry={readonly path:string;readonly format:"json"|"toml";readonly raw:string|null;readonly value:unknown;readonly unrelated:string};
export const readContinuityRegistry=async(context:ContinuityOwnerContext):Promise<Result<Registry>>=>{
  const {project,host,python}=context;
  const sources=await readRegistrationSources(project,host,python);
  const selected=selectHookRegistry(project,host,sources);
  if(selected.status!=="available")return blocked();
  const source=selected.source;
  const other=sources.filter(item=>item.path!==source.path&&(item.path===join(project,".claude/settings.json")||item.path===join(project,".codex/hooks.json")||item.path===join(project,".codex/config.toml")));
  if(other.some(item=>item.status==="failure"||item.status==="parsed"&&mentionsContinuity(rec(item.value).hooks)))return blocked();
  if(other.some(item=>item.status==="parsed"&&rec(item.value).disableAllHooks===true))return fail("continuity-hooks-disabled","The host configuration explicitly disables hooks.","Preserve the setting; enable hooks only if the project owner approves.");
  const raw=await readConfinedText(project,source.path,python);
  if(!raw.ok)return raw;
  const parsed=raw.value===null?{}:await (source.format==="toml"?parseToml(python,raw.value):parseStrictJson(python,raw.value)).catch(()=>null);
  if(!object(parsed)||source.status==="parsed"&&!isDeepStrictEqual(parsed,source.value)||source.status==="absent"&&raw.value!==null||
    (rec(parsed).hooks!==undefined&&!object(rec(parsed).hooks))||Object.values(rec(rec(parsed).hooks)).some(rows=>!Array.isArray(rows)||rows.some(group=>!object(group))))return blocked();
  return ok({path:source.path,format:source.format,raw:raw.value,value:parsed,unrelated:continuityUnrelated(parsed)});
};
type Receipt={readonly raw:string;readonly group:unknown;readonly current:boolean};
const receipt=async(context:ContinuityOwnerContext,registry:Registry):Promise<Result<Receipt|null>>=>{
  const raw=await readConfinedText(context.project,join(context.project,continuityReceiptRelative(context.host)),context.python);
  if(!raw.ok)return raw;
  if(raw.value===null)return ok(null);
  const value=rec(await parseStrictJson(context.python,raw.value).catch(()=>null));
  const group=rec(value.entry);
  const handler=rec(list(group.hooks)[0]);
  const parts=typeof handler.command==="string"?await split(context.python,handler.command).catch(()=>null):null;
  const format=registry.format==="toml"?{format:"toml"}:{};
  if(!isDeepStrictEqual(value,{schema:1,host:context.host,root:context.root,entry:group,...format})||
    !Array.isArray(parts)||parts.length!==8||typeof parts[1]!=="string"||
    !isDeepStrictEqual(parts.slice(2),["--project",context.project,"--root",context.root,"--host",context.host])||
    parts[0]!=="python3"||!isAbsolute(parts[1])||!parts[1].endsWith("/skills/session-continue/scripts/lifecycle.py")||
    !isDeepStrictEqual(group,continuityOwnerGroup(context,parts[1])))return blocked();
  const script=await readConfinedText(context.project,parts[1],context.python);
  if(!script.ok||script.value===null||releaseIdentity(script.value)!==CONTINUITY_LIFECYCLE_SHA256)return blocked();
  return ok({raw:raw.value,group,current:parts[1]===lifecyclePath(context.source)});
};
const rows=(registry:Registry,event:string)=>list(rec(rec(registry.value).hooks)[event]);
const nativeCall=(context:ContinuityOwnerContext,action:"inspect"|"install"|"repair"|"upgrade"|"remove")=>
  command(context.python,["-B","-I",driverPath(context.source),action,"--project",context.project,"--host",context.host,"--root",context.root],context.project,60_000,
    selectEnvironment(process.env,["PATH","HOME","USERPROFILE","SYSTEMROOT","SystemRoot","TEMP","TMP","TMPDIR","LANG","LC_ALL"]));
const inspect=async(context:ContinuityOwnerContext):Promise<Result<OwnerObservation>>=>{
  const verified=await verifyContinuityDriver(context);
  if(!verified.ok)return verified;
  const root=await readContinuityRoot(context.project,context.python);
  if(!root.ok||root.value!==context.root)return blocked();
  const registry=await readContinuityRegistry(context);
  if(!registry.ok)return registry;
  const proof=await receipt(context,registry.value);
  if(!proof.ok)return proof;
  const ownership=proof.value;
  const actual=Object.entries(rec(rec(registry.value.value).hooks)).flatMap(([event,groups])=>list(groups).filter(mentionsContinuity).map(group=>({event,group})));
  const counts=CONTINUITY_EVENTS.map(event=>actual.filter(item=>item.event===event&&isDeepStrictEqual(item.group,ownership?.group)).length);
  const evidence=`Agent Continuity ${registry.value.format} native registration (${counts.join("/")})`;
  const conflict=actual.length!==counts.reduce((a,b)=>a+b,0)||counts.some(count=>count>1);
  if(conflict)return ok({state:"conflict",evidence});
  const native=await nativeCall(context,"inspect");
  if(!native.ok)return native;
  const data=rec(await Promise.resolve().then(()=>JSON.parse(native.value)).catch(()=>null));
  if(data.host!==context.host||data.settings!==registry.value.path||data.registered!==(ownership!==null)||
    !isDeepStrictEqual(data.entries,Object.fromEntries(CONTINUITY_EVENTS.map((event,index)=>[event,counts[index]]))))return blocked();
  if(data.disabled_in_settings===true)return fail("continuity-hooks-disabled","The host configuration explicitly disables hooks.","Preserve the setting; enable hooks in the host only if the project owner approves.");
  // Agent Continuity owns Git receipt exclusion and reports its native storage status.
  // UPF observes the owner result and delegates repair; it never edits Git exclusions.
  const receiptPolicy=data.receipt_git_status;
  if(typeof receiptPolicy!=="string"||!["missing","excluded","tracked","not-git"].includes(receiptPolicy))return blocked();
  const state=ownership===null?"absent":counts.every(count=>count===1)?!ownership.current?"upgradeable":receiptPolicy==="missing"?"repairable":"verified":"repairable";
  return ok({state,evidence:`${evidence}; receipt storage ${receiptPolicy}`});
};
const removedInline=async(context:ContinuityOwnerContext,previous:Registry,after:Registry):Promise<boolean>=>{
  if(previous.format!=="toml"||after.format!=="json"||after.raw!==null)return false;
  const raw=await readConfinedText(context.project,previous.path,context.python);
  if(!raw.ok||raw.value===null||/(?:BEGIN|END) Agent Continuity managed/u.test(raw.value))return false;
  const parsed=await parseToml(context.python,raw.value).catch(()=>null);
  return object(parsed)&&!mentionsContinuity(rec(parsed).hooks)&&continuityUnrelated(parsed)===previous.unrelated;
};
const invoke=async(context:ContinuityOwnerContext,operation:"install"|"repair"|"upgrade"|"remove"):Promise<Result<unknown>>=>{
  const before=await readContinuityRegistry(context);
  if(!before.ok)return before;
  const proof=await receipt(context,before.value);
  if(!proof.ok)return proof;
  const confirm=await inspect(context);
  if(!confirm.ok)return confirm;
  if((operation==="install"&&confirm.value.state!=="absent")||(operation==="repair"&&confirm.value.state!=="repairable")||
    (operation==="upgrade"&&confirm.value.state!=="upgradeable")||(operation==="remove"&&confirm.value.state!=="verified"&&confirm.value.state!=="upgradeable"))return blocked();
  const latest=await readContinuityRegistry(context);
  const latestProof=latest.ok?await receipt(context,latest.value):latest;
  if(!latest.ok||!latestProof.ok||latest.value.raw!==before.value.raw||latestProof.value?.raw!==proof.value?.raw)return blocked();
  const result=await nativeCall(context,operation);
  if(!result.ok)return result;
  const after=await readContinuityRegistry(context);
  if(!after.ok)return after;
  const transitioned=operation==="remove"&&await removedInline(context,before.value,after.value);
  if(!transitioned&&(after.value.path!==before.value.path||after.value.unrelated!==before.value.unrelated))return blocked();
  return result;
};
const adapter:OwnerLifecycleAdapter<ContinuityOwnerContext>={
  id:"continuity",capabilities:OWNER_CAPABILITIES.continuity,inspect,
  operations:{install:context=>invoke(context,"install"),repair:context=>invoke(context,"repair"),upgrade:context=>invoke(context,"upgrade"),remove:context=>invoke(context,"remove"),verify:async context=>inspect(context)},
};
export const continuityOwner=(context:ContinuityOwnerContext,operation:OwnerOperation,authorized:boolean)=>runOwnerLifecycle(adapter,context,operation,authorized);
export const ensureContinuityOwner=async(context:ContinuityOwnerContext,apply:boolean):Promise<Result<boolean>>=>{
  const observed=await continuityOwner(context,"inspect",false);
  if(!observed.ok)return observed;
  const {state}=observed.value;
  if(state==="conflict"||state==="unknown")return blocked();
  if(!apply)return ok(state==="verified");
  const operation=state==="repairable"?"repair":state==="upgradeable"?"upgrade":"install";
  const result=await continuityOwner(context,operation,true);
  return result.ok?ok(result.value.state==="verified"):result;
};
