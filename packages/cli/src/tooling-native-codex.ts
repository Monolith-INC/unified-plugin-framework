import { isDeepStrictEqual } from "node:util";
import { lstat, readFile, rename } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";
import { sha256 } from "@agent-plugins/compiler";
import { ACTIVITY_CHECKPOINT_KIND, DELIVERY_CHECKPOINT_KIND, READY_CHECKPOINT_KIND, START_CHECKPOINT_KIND, fail, flatMap, KINDS, nativeCodexRuntimeRoot, nodeProjectIO, object, ok, parseJson, parseSettings, STATES, trackerCapabilities, type Result } from "@agent-plugins/project";
import type { ProjectServer, RegisterProjectServers } from "./project-server.js";
import { NATIVE_CODEX_RELEASE } from "./native-codex-pin.js";
import { directory, readConfinedText, safePath, withSetupStage, writeText } from "./tooling-files.js";
import type { BootstrapInput } from "./tooling-input.js";
import { command } from "./tooling-process.js";

const source = fileURLToPath(new URL(`../../../native-dependencies/${NATIVE_CODEX_RELEASE.file}`, import.meta.url));
const supportsNativeTracker = (adapter:Parameters<typeof trackerCapabilities>[0]):boolean=>trackerCapabilities(adapter).nativeStart!==undefined;
const installer = fileURLToPath(new URL("../scripts/native-codex-bootstrap.py", import.meta.url));
const gatewaySource = fileURLToPath(new URL("../scripts/native-codex-gateway.py", import.meta.url));
const runtime = (project:string):string => join(nativeCodexRuntimeRoot(project),NATIVE_CODEX_RELEASE.version);
const gateway = (project:string):string => join(runtime(project),"upf-gateway.py");
const interpreterPath = (project:string):string => join(runtime(project),"upf-python.json");
const configPath = (project:string):string => join(runtime(project),"upf-integrations.json");
const runner = (project:string,leaf:string):string => join(runtime(project),"scripts",leaf);
const gated = (message:string):Result<never>=>fail("host-configuration-conflict",message,
  "Preserve the existing Codex Workflows or host configuration and reconcile it before rerunning UPF setup.");
const unavailable = ():Result<never>=>fail("distribution-incomplete","The verified Codex Workflows release asset is unavailable.",
  "Use a full UPF distribution containing the pinned native release.");
const pairs = (values: readonly string[])=>Object.fromEntries(values.map((value)=>[value,value]));
export const needsNativeCodex = (input:BootstrapInput):boolean => process.platform==="linux"
  && input.workflows.includes("project-tracking") && input.workflows.includes("implementation");

const configuration = (project:string)=>({
  schemaVersion:1,branchTemplate:"{category}/{key}-{slug}",
  tracker:{adapter:"local_tracker",root:".unified-plugin-framework",storagePolicy:"ignored",
    connection:{command:join(project,".upf-tools","bin","agent-plugin"),args:["project","serve-local-tracker-reads","--project",project]},
    checkpointConnection:{command:join(project,".upf-tools","bin","agent-plugin"),args:["project","serve-native-checkpoint","--project",project],grantEnv:"UPF_CWP_CHECKPOINT_GRANT",tool:"commit_checkpoint"},
    checkpointKinds:{activation:ACTIVITY_CHECKPOINT_KIND,ready:READY_CHECKPOINT_KIND,start:START_CHECKPOINT_KIND,delivery:DELIVERY_CHECKPOINT_KIND,readyTitle:"UPF Story Ready evidence",startTitle:"UPF implementation start evidence"},
    bindings:pairs(["get_work_item","list_children","list_artifacts","checkpoint_scope","verify_delivery"]),
    mappings:{kinds:pairs(KINDS),states:pairs(STATES)}},
  scm:{adapter:"github",bindings:{}},tracking:{mode:"enforced"},
});
const gatewayArgs = (project:string):readonly string[] =>
  ["-I",gateway(project),runner(project,"integrations/run_gateway.py"),project,configPath(project)];
const orchestratorArgs = (root:string):readonly string[] =>
  ["-I",join(root,"scripts","orchestrator","run_mcp_server.py")];
const previousGatewayArgs = (root:string,project:string):readonly string[] =>
  ["-I",join(root,"upf-gateway.py"),join(root,"scripts","integrations","run_gateway.py"),project,join(root,"upf-integrations.json")];

/** Migrate only exact registrations written by known UPF installations. */
export const nativeCodexServers = (project:string,python:string):readonly ProjectServer[] => {
  const legacy=["0.5.26","0.5.29","0.5.30","0.5.31"].map(version=>join(nativeCodexRuntimeRoot(project),version));
  const previous=join(nativeCodexRuntimeRoot(project),"0.5.32");
  return [
    {name:"agentic-orchestrator",command:python,args:orchestratorArgs(runtime(project)),
      previousArgs:orchestratorArgs(previous),legacyArgs:legacy.map(orchestratorArgs)},
    {name:"workflow-integrations",command:python,args:gatewayArgs(project),
      previousArgs:previousGatewayArgs(previous,project),legacyArgs:legacy.map(root=>previousGatewayArgs(root,project))},
  ];
};

const resolvePython = async(project:string,python:string):Promise<Result<string>>=>{
  const result=await command(python,["-I","-c","import sys,tomllib; assert sys.version_info >= (3, 11); print(sys.executable)"],project,10_000);
  return result.ok && isAbsolute(result.value.trim()) ? ok(result.value.trim())
    : gated("The selected native Python could not be resolved to an installed Python 3.11 or newer.");
};

const proveRuntime = async(project:string,python:string):Promise<Result<true>>=>{
  const bytes=await readFile(source).catch(()=>undefined);
  if (bytes===undefined || sha256(bytes)!==NATIVE_CODEX_RELEASE.sha256) return unavailable();
  const checked=await command(python,["-I",installer,"--verify",source,runtime(project)],project,15_000);
  return checked.ok ? ok(true) : gated("Installed native Python sources differ from the verified release archive.");
};

/** Reuse the exact interpreter selected by setup and the pinned native runtime. */
export const nativeCodexInvocation = async(project:string)=>{
  const path=interpreterPath(project);
  if (!await safePath(project,path)) return gated("The recorded native interpreter path is unsafe.");
  const record=await readFile(path,"utf8").then(parseJson).catch(()=>gated("Rerun UPF setup to record the selected native interpreter."));
  if (!record.ok) return record;
  if (!object(record.value) || typeof record.value.python!=="string" || !isAbsolute(record.value.python))
    return gated("The verified native interpreter record is missing or invalid. Rerun UPF setup.");
  const python=record.value.python;
  if (!await safePath(project,runtime(project))) return gated("The installed native runtime path is unsafe.");
  const installed=await nativeInstalled(project,python);
  if (!installed.ok || !installed.value) return installed.ok ? gated("The verified native runtime is unavailable.") : installed;
  return ok({python,gateway:gatewayArgs(project),orchestrator:runner(project,"orchestrator/run_mcp_server.py"),config:configPath(project)});
};

const bindInterpreter = async(project:string,python:string,apply:boolean):Promise<Result<boolean>>=>{
  const path=interpreterPath(project);
  const raw=await readConfinedText(project,path,python);
  if (!raw.ok) return raw;
  const expected=JSON.stringify({python})+"\n";
  if (raw.value===expected) return ok(true);
  if (raw.value!==null) return gated("The recorded native interpreter differs from the selected setup interpreter.");
  if (!apply) return ok(false);
  const saved=await writeText(project,path,expected,null,python,true);
  return saved.ok ? ok(true) : saved;
};

const orchestratorAvailable = async(project:string,python:string):Promise<boolean>=>{
  const client=new Client({name:"upf-native-bootstrap",version:"1"});
  const transport=new StdioClientTransport({command:python,args:["-I",runner(project,"orchestrator/run_mcp_server.py")],cwd:project,stderr:"pipe"});
  try {
    await client.connect(transport,{timeout:8_000});
    return (await client.listTools(undefined,{timeout:8_000})).tools.some(({name})=>name==="start-ticket");
  } catch { return false; }
  finally { await client.close().catch(()=>undefined); }
};

const selectedTracker = async (project:string) => {
  const settings=flatMap(await nodeProjectIO(project).readSettings(),parseSettings);
  return flatMap(settings,value=>ok(value.tracker.adapter));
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
  return installed.ok && installed.value===expected ? proveRuntime(project,python) : gated("The native gateway launcher differs from its approved copy.");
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
  if (!parsed.ok) return gated("The installed native tracker binding is unreadable.");
  if (isDeepStrictEqual(parsed.value,expected)) return ok(true);
  const {checkpointConnection:_checkpoint,checkpointKinds:_kinds,...tracker}=expected.tracker;
  const {checkpoint_scope:_scope,verify_delivery:_delivery,...bindings}=tracker.bindings;
  const previous={...expected,tracker:{...tracker,bindings}};
  if (!isDeepStrictEqual(parsed.value,previous)) return gated("The installed native tracker binding differs from the accepted UPF binding.");
  if (!apply) return ok(false);
  const saved=await writeText(project,path,JSON.stringify(expected,null,2)+"\n",raw.value,python,true);
  return saved.ok ? ok(true) : saved;
};
const adopt = async(project:string,selected:string,register: RegisterProjectServers,apply:boolean):Promise<Result<boolean>> => {
  const active=await selectedTracker(project);
  if (!active.ok || !supportsNativeTracker(active.value)) return active.ok ? ok(true) : active;
  const resolved=await resolvePython(project,selected);
  if (!resolved.ok) return resolved;
  const python=resolved.value;
  const observed=await nativeInstalled(project,python);
  if (!observed.ok || !observed.value && !apply) return observed;
  const installed=observed.value ? observed : await stageNative(project,python);
  if (!installed.ok) return installed;
  const proved=observed.value ? ok(true) : await proveRuntime(project,python);
  if (!proved.ok) return proved;
  if (!await orchestratorAvailable(project,python)) return gated("The pinned native orchestrator does not advertise start-ticket.");
  const interpreter=await bindInterpreter(project,python,apply);
  if (!interpreter.ok || !interpreter.value) return interpreter;
  const connected=await binding(project,python,apply);
  if (!connected.ok || !connected.value) return connected;
  const wired=await register(project,python,nativeCodexServers(project,python),apply);
  if (!wired.ok || !wired.value) return wired;
  const probe=await command(python,[...gatewayArgs(project),"--probe"],project,15_000);
  return probe.ok && probe.value.trim()==="UPF scoped read verified" ? ok(true)
    : fail("host-activation-needed","Codex Workflows could not prove a scoped read against UPF’s configured tracker.",
      "Check the native gateway and UPF launcher, then retry the read-only verification.");
};

export const nativeCodexReady = (project:string,python:string,register: RegisterProjectServers):Promise<Result<boolean>> => adopt(project,python,register,false);
export const configureNativeCodex = (project:string,python:string,register: RegisterProjectServers):Promise<Result<boolean>> => adopt(project,python,register,true);
