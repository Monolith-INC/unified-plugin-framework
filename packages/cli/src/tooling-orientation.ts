import { isDeepStrictEqual } from "node:util";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { fail, object, ok, parseJson, type Result } from "@agent-plugins/project";
import { HOSTS } from "./host-table.js";
import type { BootstrapInput } from "./tooling-input.js";
import { directory, readConfinedText, readToml, safePath, setupFailure, writeText } from "./tooling-files.js";

const script = fileURLToPath(new URL("../scripts/codex-orientation.py", import.meta.url));
export const needsOrientation = (input:BootstrapInput):boolean => (input.host==="codex" || input.host==="claude")
  && input.workflows.some((workflow)=>["discovery","project-tracking","implementation","code-review","knowledge","continuity"].includes(workflow));

const shell = (args:readonly string[]):string => process.platform==="win32"
  ? "& "+args.map((arg)=>"'"+arg.replaceAll("'","''")+"'").join(" ")
  : args.map((arg)=>"'"+arg.replaceAll("'","'\"'\"'")+"'").join(" ");
const invocation = (project:string,python:string,source=script):string=>shell([python,"-I",source,project]);
const group = (command:string,matcher:string)=>({matcher,hooks:[{type:"command",command,timeout:10}]});

const owned = (value:unknown, project:string, matcher:string):boolean => {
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
  return ours&&isDeepStrictEqual(value,group(command,matcher));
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
  const path=join(project,...HOSTS[host].knowledgeHooks);
  if (!await safePath(project,path)) return setupFailure("The Project orientation hook path is unsafe.");
  const read=await readConfinedText(project,path,python);
  if (!read.ok) return read;
  const existing=read.value===null ? ok({}) : parseJson(read.value);
  if (!existing.ok || !object(existing.value)) return setupFailure("Project hook settings are not a readable JSON object.");
  const hooks=existing.value.hooks ?? {};
  if (!object(hooks)) return setupFailure("Project hook settings must be grouped by event.");
  const events = [["SessionStart","startup|resume"],["UserPromptSubmit",""]] as const;
  const merged = events.map(([event, matcher]) => {
    const current=hooks[event];
    if (current!==undefined && !Array.isArray(current)) return null;
    const entries=current ?? [];
    if (entries.filter((entry:unknown)=>owned(entry,project,matcher)).length>1) return null;
    const index=entries.findIndex((entry:unknown)=>owned(entry,project,matcher));
    const next=group(invocation(project,python),matcher);
    return [event,index===-1 ? [...entries,next] : entries.map((entry:unknown,offset:number)=>offset===index ? next : entry)] as const;
  });
  if (merged.some(entry=>entry===null)) return setupFailure("UPF orientation hooks are malformed or duplicated; preserve and reconcile the existing groups.");
  const config={...existing.value,hooks:{...hooks,...Object.fromEntries(merged.filter(entry=>entry!==null))}};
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
