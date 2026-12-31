import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { fail, object, ok, parseJson, type Result } from '@agent-plugins/project';
import { readConfinedText, safePath, writeText } from './tooling-files.js';

/** ABT owns the MCP server, registration format and artifact workflow. The
 * integrated local flow stages approved output outside CWP's live board. */
export const AGILE_SERVER = 'agile-backlog-toolkit-orchestrator';
export const agileSource = (project: string): string => join(project, '.upf-tools/plugins/agile-backlog-toolkit/source');
export const agileArtifacts = (project: string): string => join(project, '.upf-tools/staging/agile');
const configPath = (project: string): string => join(project, '.codex/config.toml');
const unavailable = (): Result<never> => fail('native-agile-unavailable', 'The pinned Agile native MCP registration could not be verified.',
  'Restore the exact installed Agile dependency and project configuration, then retry setup.');

const registration = String.raw`
import json,sys,pathlib,tempfile,tomllib,shutil
value=json.load(sys.stdin)
source=pathlib.Path(value["source"])
sys.path.insert(0,str(source/"scripts"))
import install
native,_=install._mcp_server_payloads(proot=source,project_dir=pathlib.Path(value["project"]),azure_org=None,tool_paths={"python3":sys.executable},enable_azure=False,enable_linear=False)
name=install.MCP_ORCHESTRATOR
entry=native[name]
codex=shutil.which("codex")
entry={**entry,"tool_timeout_sec":1800,"env":{**entry["env"],"AGILE_NATIVE_HOST":"codex","AGILE_WORKFLOW_ARTIFACTS_PATH":value["artifacts"],"PYTHONDONTWRITEBYTECODE":"1",**({"AGILE_CODEX_EXECUTABLE":str(pathlib.Path(codex).absolute())} if codex else {})}}
original=value["content"]
parsed=tomllib.loads(original or "")
existing=parsed.get("mcp_servers",{}).get(name,{})
# Preserve host-owned tool approvals and explicit disabled state; installing
# a plugin is not authorization to change those policies.
if isinstance(existing,dict) and existing.get("enabled") is False:
    raise ValueError("Native Agile MCP is explicitly disabled. Re-enable the selected server in the host configuration before retrying setup.")
if isinstance(existing,dict) and all(existing.get(key)==val for key,val in entry.items()):
    print(json.dumps({"content":original,"ready":True}))
else:
    if isinstance(existing,dict) and set(existing)-set(entry):
        raise ValueError("Native Agile registration changed while custom host settings remain. Reconcile the existing server without overwriting its controls.")
    with tempfile.TemporaryDirectory() as scratch:
        path=pathlib.Path(scratch)/"config.toml"
        if original is not None: path.write_text(original,encoding="utf-8")
        install.wire_codex_mcp(path,{name:entry},"")
        candidate=path.read_text(encoding="utf-8")
        # Native ABT handles its own registration; verify unrelated project settings.
        observed=tomllib.loads(candidate)
        expected={**parsed,"mcp_servers":{**parsed.get("mcp_servers",{}),name:entry}}
        if observed!=expected: raise ValueError("Native registration would affect unrelated configuration")
        print(json.dumps({"content":candidate,"ready":False}))
`;

type Registration = Readonly<{ content: string; ready: boolean }>;
function nativeRegistration(project: string, python: string, content: string | null): Promise<Result<Registration>> {
  return new Promise(resolve => {
    const child = execFile(python, ['-B', '-I', '-c', registration], { cwd: project, timeout: 30_000, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      const detail=stderr.trim().split(/\r?\n/u).at(-1);
      const parsed = error === null ? parseJson(stdout) : fail('native-agile-unavailable',detail?.slice(0,500)||'Native Agile registration failed.',
        'Preserve the existing service settings. Reconcile the exact native Agile binding and retry setup.');
      const value = parsed.ok ? parsed.value : undefined;
      resolve(!parsed.ok?parsed:object(value) && typeof value.content === 'string' && typeof value.ready === 'boolean'
        ? ok({content:value.content,ready:value.ready}) : unavailable());
    });
    child.stdin?.on('error', () => resolve(unavailable()));
    child.stdin?.end(JSON.stringify({project,source:agileSource(project),artifacts:agileArtifacts(project),content}));
  });
}

/** Preserve all non-ABT project settings; the native installer renders the binding. */
export async function configureNativeAgile(project: string, python: string, apply: boolean): Promise<Result<boolean>> {
  if (!await safePath(project, agileSource(project)) || !await safePath(project, agileArtifacts(project))) return unavailable();
  const config = await readConfinedText(project, configPath(project), python);
  if (!config.ok) return config;
  const planned = await nativeRegistration(project, python, config.value);
  if (!planned.ok) return planned;
  if (planned.value.ready || !apply) return ok(planned.value.ready);
  const saved = await writeText(project, configPath(project), planned.value.content, config.value, python, true);
  return saved.ok ? ok(true) : saved;
}

/** Read the native inspector's result, using exactly the same staging scope
 * as the interactive server; this never dispatches a worker or prepares drafts. */
export async function inspectNativeAgile(project: string, source: string, python: string): Promise<Result<unknown>> {
  const env={...process.env,PYTHONPATH:agileSource(project),CODEX_PROJECT_ROOT:project,AGILE_WORKFLOW_ARTIFACTS_PATH:agileArtifacts(project),PYTHONDONTWRITEBYTECODE:'1'};
  return new Promise(resolve=>{
    execFile(python,['-B','-m','orchestrator_core','inspect-artifact','--source',source,'--source-kind','path','--destination','local'],
      {cwd:project,env,timeout:30_000,maxBuffer:4*1024*1024},(error,stdout)=>{
        const value=parseJson(stdout);
        // Native inspector deliberately exits 1 for a concrete blocked result.
        const blocked=value.ok&&object(value.value)&&value.value.status==='blocked';
        resolve(error===null||blocked?value:fail('native-agile-inspection-failed','The pinned native Agile inspector did not return an artifact result.','Restore the installed native Agile runtime and the same source, then retry.'));
      });
  });
}
