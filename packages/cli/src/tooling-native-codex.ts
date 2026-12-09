import { isDeepStrictEqual } from "node:util";
import { lstat, readFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sha256 } from "@agent-plugins/compiler";
import { fail, flatMap, KINDS, nodeProjectIO, object, ok, parseJson, parseSettings, STATES, type Result } from "@agent-plugins/project";
import { setupCodexServers, type CodexServer } from "./host-table.js";
import { NATIVE_CODEX_RELEASE } from "./native-codex-pin.js";
import { directory, readConfinedText, safePath, withSetupStage, writeText } from "./tooling-files.js";
import type { BootstrapInput } from "./tooling-input.js";
import { command } from "./tooling-process.js";

const source = fileURLToPath(new URL(`../../../native-dependencies/${NATIVE_CODEX_RELEASE.file}`, import.meta.url));
const installer = fileURLToPath(new URL("../scripts/native-codex-bootstrap.py", import.meta.url));
const gatewaySource = fileURLToPath(new URL("../scripts/native-codex-gateway.py", import.meta.url));
const runtime = (project:string):string => join(project,".upf-tools","native-codex-workflows",NATIVE_CODEX_RELEASE.version);
const gateway = (project:string):string => join(runtime(project),"upf-gateway.py");
const configPath = (project:string):string => join(runtime(project),"upf-integrations.json");
const runner = (project:string,leaf:string):string => join(runtime(project),"scripts",leaf);
const gated = (message:string):Result<never>=>fail("host-configuration-conflict",message,
  "Preserve the existing Codex Workflows or host configuration and reconcile it before rerunning UPF setup.");
const unavailable = ():Result<never>=>fail("distribution-incomplete","The verified Codex Workflows release asset is unavailable.",
  "Use a full UPF distribution containing the pinned native release.");
const pairs = (values: readonly string[])=>Object.fromEntries(values.map((value)=>[value,value]));
export const needsNativeCodex = (input:BootstrapInput):boolean => input.host==="codex" && process.platform==="linux"
  && input.workflows.includes("project-tracking") && input.workflows.includes("implementation");

const configuration = (project:string)=>({
  schemaVersion:1,branchTemplate:"{category}/{key}-{slug}",
  tracker:{adapter:"local_tracker",root:".unified-plugin-framework",storagePolicy:"ignored",
    connection:{command:join(project,".upf-tools","bin","agent-plugin"),args:["project","serve-local-tracker-reads","--project",project]},
    bindings:pairs(["get_work_item","list_children","list_artifacts"]),
    mappings:{kinds:pairs(KINDS),states:pairs(STATES)}},
  scm:{adapter:"github",bindings:{}},tracking:{mode:"enforced"},
});
const gatewayArgs = (project:string):readonly string[] =>
  ["-I",gateway(project),runner(project,"integrations/run_gateway.py"),project,configPath(project)];
const servers = (project:string,python:string):readonly CodexServer[] => [
  {name:"agentic-orchestrator",command:python,args:["-I",runner(project,"orchestrator/run_mcp_server.py")]},
  {name:"workflow-integrations",command:python,args:gatewayArgs(project)},
];

/** Reuse the exact package paths and project binding in the approved native Start call. */
export const nativeCodexInvocation = (project:string) => ({
  gateway:gatewayArgs(project), orchestrator:runner(project,"orchestrator/run_mcp_server.py"),
  config:configPath(project),
});

const enabled = async (project:string):Promise<Result<boolean>> => {
  const settings=flatMap(await nodeProjectIO(project).readSettings(),parseSettings);
  return settings.ok ? ok(settings.value.tracker.adapter==="local") : settings;
};
const nativeInstalled = async(project:string,python:string):Promise<Result<boolean>> => {
  const manifest=join(runtime(project),"codex-workflows-plugin.json");
  const raw=await readConfinedText(project,manifest,python);
  if (!raw.ok) return raw;
  if (raw.value===null) return ok(false);
  const parsed=parseJson(raw.value);
  if (!parsed.ok || !object(parsed.value) || parsed.value.name!=="codex-workflows-plugin" || parsed.value.version!==NATIVE_CODEX_RELEASE.version)
    return gated("The staged native runtime differs from its pinned version.");
  const expected=await readFile(gatewaySource,"utf8");
  const installed=await readConfinedText(project,gateway(project),python);
  return installed.ok && installed.value===expected ? ok(true) : gated("The native gateway launcher differs from its approved copy.");
};
const stageNative = async (project:string,python:string):Promise<Result<boolean>> => {
  const bytes=await readFile(source).catch(()=>undefined);
  if (bytes===undefined || sha256(bytes)!==NATIVE_CODEX_RELEASE.sha256) return unavailable();
  const target=runtime(project);
  if (!await safePath(project,target)) return gated("The native runtime destination is linked or outside this project.");
  const occupied=await lstat(target).then(()=>true).catch((error:unknown)=>!object(error)||error.code!=="ENOENT");
  if (occupied) return gated("An unmanaged native runtime already exists; preserve it before retrying.");
  // Use the vendor's runtime-only installer to avoid overwriting hooks or creating its default tracker.
  return withSetupStage(project,python,async (work)=>{
    const staged=await command(python,["-I",installer,source,work,project],project,80_000);
    if (!staged.ok) return staged;
    const stagedGateway=await writeText(project,join(work,"runtime","upf-gateway.py"),await readFile(gatewaySource,"utf8"),null,python);
    if (!stagedGateway.ok) return stagedGateway;
    const parent=join(project,".upf-tools","native-codex-workflows");
    const made=await directory(project,parent);
    return made.ok ? rename(join(work,"runtime"),target).then(()=>ok(true)).catch(()=>gated("A native runtime already exists; preserve it before retrying.")) : made;
  });
};
const binding = async(project:string,python:string,apply:boolean):Promise<Result<boolean>> => {
  const path=configPath(project);
  const raw=await readConfinedText(project,path,python);
  if (!raw.ok) return raw;
  const expected=configuration(project);
  if (raw.value===null && !apply) return ok(false);
  if (raw.value===null) {
    const saved=await writeText(project,path,JSON.stringify(expected,null,2)+"\n",null,python,true);
    return saved.ok ? ok(true) : saved;
  }
  const parsed=parseJson(raw.value);
  return parsed.ok && isDeepStrictEqual(parsed.value,expected) ? ok(true)
    : gated("The installed native tracker binding differs from the accepted UPF local, read-only binding.");
};
const adopt = async(project:string,python:string,apply:boolean):Promise<Result<boolean>> => {
  const active=await enabled(project);
  if (!active.ok || !active.value) return active.ok ? ok(true) : active;
  const observed=await nativeInstalled(project,python);
  if (!observed.ok || !observed.value && !apply) return observed;
  const installed=observed.value ? observed : await stageNative(project,python);
  if (!installed.ok) return installed;
  const connected=await binding(project,python,apply);
  if (!connected.ok || !connected.value) return connected;
  const wired=await setupCodexServers(project,python,servers(project,python),apply);
  if (!wired.ok || !wired.value) return wired;
  const probe=await command(python,[...gatewayArgs(project),"--probe"],project,15_000);
  return probe.ok && probe.value.trim()==="UPF scoped read verified" ? ok(true)
    : fail("host-activation-needed","Codex Workflows could not prove a scoped read against UPF’s configured local tracker.",
      "Check the native gateway and UPF launcher, then retry the read-only verification.");
};

export const nativeCodexReady = (project:string,python:string):Promise<Result<boolean>> => adopt(project,python,false);
export const configureNativeCodex = (project:string,python:string):Promise<Result<boolean>> => adopt(project,python,true);
