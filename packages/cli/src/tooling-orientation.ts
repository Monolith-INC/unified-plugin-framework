import { isDeepStrictEqual } from "node:util";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { fail, object, ok, parseJson, type Result } from "@agent-plugins/project";
import type { BootstrapInput } from "./tooling-input.js";
import { directory, readConfinedText, readToml, safePath, setupFailure, writeText } from "./tooling-files.js";

const script = fileURLToPath(new URL("../scripts/codex-orientation.py", import.meta.url));
export const needsOrientation = (input:BootstrapInput):boolean => (input.host==="codex" || input.host==="claude")
  && input.workflows.some((workflow)=>["discovery","project-tracking","implementation","code-review","knowledge","continuity"].includes(workflow));

const shell = (args:readonly string[]):string => process.platform==="win32"
  ? "& "+args.map((arg)=>"'"+arg.replaceAll("'","''")+"'").join(" ")
  : args.map((arg)=>"'"+arg.replaceAll("'","'\"'\"'")+"'").join(" ");
const invocation = (project:string,python:string,source=script):string=>shell([python,"-I",source,project]);
const group = (command:string)=>({matcher:"startup|resume",hooks:[{type:"command",command,timeout:10}]});

const owned = (value:unknown, project:string):boolean => {
  if (!object(value) || !Array.isArray(value.hooks) || !object(value.hooks[0]) || typeof value.hooks[0].command!=="string") return false;
  const {command}=value.hooks[0];
  const version=/(?:^|[\\/])distributions[\\/]([\d.]+(?:-[A-Za-z0-9.-]+)?)[\\/]/u.exec(command)?.[1];
  const paths=version===undefined ? [script] : [script,join(project,".upf-tools","distributions",version,"packages","cli","scripts","codex-orientation.py")];
  const ours=paths.some((source)=>{
    const [prefix="",suffix=""]=invocation(project,"__UPF_PYTHON__",source).split("__UPF_PYTHON__");
    if (!command.startsWith(prefix) || !command.endsWith(suffix)) return false;
    const python=command.slice(prefix.length,command.length-suffix.length)
      .replaceAll(process.platform === "win32" ? "''" : "'\"'\"'", "'");
    return python!=="" && command===invocation(project,python,source);
  });
  return ours&&isDeepStrictEqual(value,group(command));
};

/** Avoid installing competing hook registries or changing existing host trust. */
export const checkCodexHookRegistry = async(project:string,python:string):Promise<Result<true>>=>{
  const path=join(project,".codex","config.toml");
  if (!await safePath(project,path)) return setupFailure("The Codex configuration path is unsafe.");
  const config=await readToml(python,path,project);
  if (!config.ok) return config;
  const hooks=object(config.value) ? config.value.hooks : undefined;
  return hooks===undefined || object(hooks) && Object.keys(hooks).length===0 ? ok(true)
    : fail("host-configuration-conflict","Codex project TOML already declares hooks; UPF will not create a competing .codex/hooks.json registry.",
      "Reconcile the project hook declarations in .codex/config.toml and .codex/hooks.json, preserving unrelated hooks and reviewing normal host trust.");
};

const inspect = async(project:string,python:string,host:BootstrapInput["host"])=>{
  const registry=host==="codex" ? await checkCodexHookRegistry(project,python) : ok(true);
  if (!registry.ok) return registry;
  const path=join(project,...(host==="claude" ? [".claude","settings.local.json"] : [".codex","hooks.json"]));
  if (!await safePath(project,path)) return setupFailure("The Project orientation hook path is unsafe.");
  const read=await readConfinedText(project,path,python);
  if (!read.ok) return read;
  const existing=read.value===null ? ok({}) : parseJson(read.value);
  if (!existing.ok || !object(existing.value)) return setupFailure("Project hook settings are not a readable JSON object.");
  const hooks=existing.value.hooks ?? {};
  if (!object(hooks) || hooks.SessionStart!==undefined && !Array.isArray(hooks.SessionStart)) return setupFailure("Project SessionStart hooks must be an array.");
  const current=Array.isArray(hooks.SessionStart)?hooks.SessionStart:[];
  const next=group(invocation(project,python));
  const ownedCount=current.filter((entry)=>owned(entry,project)).length;
  if (ownedCount>1) return setupFailure("Multiple UPF orientation hooks already exist; preserve their order and reconcile them explicitly.");
  const ownedIndex=current.findIndex((entry)=>owned(entry,project));
  const updated=ownedIndex===-1 ? [...current,next] : current.map((entry,index)=>index===ownedIndex?next:entry);
  const config={...existing.value,hooks:{...hooks,SessionStart:updated}};
  return ok({path,raw:read.value,config,ready:isDeepStrictEqual(config,existing.value)});
};

export const installedOrientation = async(project:string,python:string,host:BootstrapInput["host"]="codex"):Promise<boolean>=>{
  const result=await inspect(project,python,host);
  return result.ok&&result.value.ready;
};
export const wireOrientation = async(project:string,python:string,host:BootstrapInput["host"]="codex"):Promise<Result<string>>=>{
  const result=await inspect(project,python,host);
  if (!result.ok) return result;
  const {path,raw,config,ready}=result.value;
  if (ready) return ok(path);
  const parent=await directory(project,dirname(path));
  return parent.ok ? writeText(project,path,JSON.stringify(config,null,2)+"\n",raw,python,true) : parent;
};
