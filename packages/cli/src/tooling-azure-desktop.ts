import { execFile } from 'node:child_process';
import { chmod, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fail, flatMap, nodeProjectIO, object, ok, parseSettings, trackerCapabilities, type HostDesktopRegistration, type Result } from '@agent-plugins/project';
import { directory, readConfinedText, safePath, writeText } from './tooling-files.js';

const failure = () => fail('host-configuration-conflict','The tracker desktop launcher cannot be safely installed.',
  'Preserve existing project configuration and reconcile the launcher before retrying.');
const plan = String.raw`
import json,sys,tomllib
r=json.load(sys.stdin)
s=r['content']; old=tomllib.loads(s); servers=old.get('mcp_servers',{})
if not isinstance(servers,dict): raise ValueError()
args=r['match']['args']; command=r['match']['command']
managed=[name for name,v in servers.items() if isinstance(v,dict) and v.get('command')==r['launcher'] and v.get('args')==args and v.get('env_vars')==r['vars'] and 'env' not in v]
plain=[name for name,v in servers.items() if isinstance(v,dict) and v.get('command')==command and v.get('args')==args and 'env_vars' not in v and 'env' not in v]
if len(managed)==1 and not plain: print(json.dumps({'kind':'managed','content':s})); sys.exit()
if len(plain)>1 or managed: print(json.dumps({'kind':'conflict','content':s})); sys.exit()
if not plain: print(json.dumps({'kind':'unchanged','content':s})); sys.exit()
name=plain[0]; target={**servers[name], 'command':r['launcher'], 'env_vars':r['vars']}
expected={**old,'mcp_servers':{**servers,name:target}}
rows=s.splitlines(keepends=True); nl='\r\n' if '\r\n' in s else '\n'
for i,row in enumerate(rows):
    if not row.strip().startswith('command'): continue
    for j in range(len(rows)+1):
        changed=rows.copy(); changed[i]='command = '+json.dumps(r['launcher'],ensure_ascii=False)+nl
        changed.insert(j,'env_vars = '+json.dumps(r['vars'])+nl)
        candidate=''.join(changed)
        try:
            if tomllib.loads(candidate)==expected:
                print(json.dumps({'kind':'change','content':candidate})); sys.exit()
        except ValueError: pass
print(json.dumps({'kind':'conflict','content':s}))
`;
type Plan = {readonly kind:'change'|'managed'|'unchanged'|'conflict'; readonly content:string};
const analyze = (python:string, project:string, content:string, profile:HostDesktopRegistration, launcher:string):Promise<Result<Plan>> => new Promise(resolve=>{
  const child=execFile(python,['-I','-c',plan],{cwd:project,timeout:30_000,maxBuffer:4*1024*1024},(error,stdout)=>{
    try {
      const value:unknown=error===null?JSON.parse(stdout):null;
      resolve(object(value)&&(value.kind==='change'||value.kind==='managed'||value.kind==='unchanged'||value.kind==='conflict')&&typeof value.content==='string'
        ? ok({kind:value.kind,content:value.content}):failure());
    } catch { resolve(failure()); }
  });
  child.stdin?.on('error',()=>resolve(failure()));
  child.stdin?.end(JSON.stringify({content,match:profile.match,launcher,vars:profile.environment}));
});
const scriptPath=(project:string,profile:HostDesktopRegistration,name:string)=>join(project,...profile.directory,name);
const scriptReady=async(project:string,python:string,profile:HostDesktopRegistration,name:string,content:string):Promise<boolean>=>{
  const path=scriptPath(project,profile,name);
  const value=await readConfinedText(project,path,python);
  const mode=await stat(path).then(info=>info.mode,()=>0);
  return value.ok&&value.value===content&&(mode&0o111)!==0;
};
const installScript=async(project:string,python:string,profile:HostDesktopRegistration,name:string,content:string):Promise<Result<string>>=>{
  const path=scriptPath(project,profile,name);
  if (!await safePath(project,path)) return failure();
  const current=await readConfinedText(project,path,python);
  if (!current.ok || current.value!==null&&current.value!==content) return failure();
  if (current.value===null) {
    const saved=await writeText(project,path,content,null,python);
    if (!saved.ok) return saved;
  }
  return chmod(path,0o755).then(()=>ok(path),()=>failure());
};
/** Apply the selected adapter's exact-match desktop profile to an existing host registration. */
export const applyHostDesktopProfile = async(project:string,python:string,profile:HostDesktopRegistration,apply:boolean):Promise<Result<boolean>>=>{
  if (process.platform!=='linux') return ok(true);
  const path=join(project,'.codex','config.toml');
  const raw=await readConfinedText(project,path,python);
  if (!raw.ok) return raw;
  if (raw.value===null) return ok(true);
  const proposal=await analyze(python,project,raw.value,profile,scriptPath(project,profile,profile.launcher));
  if (!proposal.ok) return proposal;
  if (proposal.value.kind==='unchanged') return ok(true);
  if (proposal.value.kind==='conflict') return failure();
  const entries=Object.entries(profile.files);
  const managed=join(project,...profile.directory);
  if (!apply) {
    if (proposal.value.kind!=='managed' || !await safePath(project,managed)) return ok(false);
    const existing=await readdir(managed).catch(()=>[]);
    if (existing.some(name=>!Object.hasOwn(profile.files,name))) return failure();
    return ok((await Promise.all(entries.map(([name,content])=>scriptReady(project,python,profile,name,content)))).every(Boolean));
  }
  const folder=await directory(project,join(project,...profile.directory));
  if (!folder.ok) return folder;
  const existing=await readdir(folder.value);
  if (existing.some(name=>!Object.hasOwn(profile.files,name))) return failure();
  const installed=await Promise.all(entries.map(([name,content])=>installScript(project,python,profile,name,content)));
  const error=installed.find(result=>!result.ok);
  if (error!==undefined&&!error.ok) return error;
  if (proposal.value.kind==='managed') return ok(true);
  const saved=await writeText(project,path,proposal.value.content,raw.value,python,true);
  return saved.ok ? ok(true) : saved;
};

/** Select desktop support from the configured tracker without choosing a provider here. */
export const configureHostDesktop = async(project:string,python:string,apply:boolean):Promise<Result<boolean>>=>{
  const settings=flatMap(await nodeProjectIO(project).readSettings(),parseSettings);
  if (!settings.ok) return ok(true);
  const profile=trackerCapabilities(settings.value.tracker.adapter).hostDesktop?.(settings.value.tracker);
  return profile===undefined ? ok(true) : applyHostDesktopProfile(project,python,profile,apply);
};
