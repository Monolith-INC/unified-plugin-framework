#!/usr/bin/env node
// Standalone installation edge. It only places a verified distribution and invokes the shared bootstrap.
import {execFileSync, spawn, spawnSync} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {constants, existsSync, lstatSync, readFileSync, readdirSync, readlinkSync} from 'node:fs';
import {appendFile, chmod, cp, lstat, mkdir, mkdtemp, open, readdir, readFile, realpath, rename, rm, stat, unlink, writeFile} from 'node:fs/promises';
import {tmpdir, userInfo} from 'node:os';
import {dirname, isAbsolute, join, relative, resolve, sep} from 'node:path';
import {parseArgs} from 'node:util';
import {createInterface} from 'node:readline/promises';
import {pathToFileURL} from 'node:url';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const repo='Monolith-INC/unified-plugin-framework';
const PYTHON_VERSION='3.12.16';
const UV=Object.freeze({version:'0.13.7',archives:Object.freeze({
 'x86_64-unknown-linux-gnu':'c5221ff41b7892bfc223543883600125f6a47fe845093e0f5bdff4f359196d83',
 'aarch64-unknown-linux-gnu':'71279f8d3c67241e807b9d8db872d1bf541579fb9f08b7d1eb1682196d1e57dc',
 'x86_64-unknown-linux-musl':'287491da03f2a785c70fa75b13e1f849918c2f2b5415fe84876b8214eeb792f9',
 'aarch64-unknown-linux-musl':'2d3ec076a0c4c0e8250bb6418c44080828b544f1a3be0b6e46adf9fb6923de45',
 'x86_64-apple-darwin':'20c47e4c1f630b8abaff8c291fa9b9aa300fef92c4fbff95adf198b55287cda7',
 'aarch64-apple-darwin':'81b811b57e4624df7ed3aac148e0359100d9962f3d9dce00aec533dc2e086731'})});
const usage='Interactive: node install.mjs [--project <project>] [--version <version>]\nAutomation: node install.mjs --input <accepted-plan.json> --project <project> [--version <version>]\nLocal archive: --source <archive> --checksums <SHA256SUMS>\nPython executable: --python <python3.12+>';
const stop=message=>{throw new Error(message);}; // Boundary: report installation failures once without partial activation.
// Stops before the run log exists: cause, the recovery table's instruction, and why there is no log to read.
const stopEarly=(cause,instruction)=>stop(`${cause} ${instruction} No log was written because the installer stopped before changing the project.`);
const needsInput=(args,project)=>({
 ok:false,outcome:'needs-input',
 decision:{ref:'installation-choices',question:'How should setup choices be supplied?',answerForms:['accepted-plan','interactive-terminal']},
 continuation:{project,args:[...args]},exitCode:1,
});
const RERUN='then run the installer again.';
const CHECKSUM_TWICE='Try again later or from another network.';
const NEED_PYTHON=`Install Python 3.12 or newer, or pass --python <executable>, ${RERUN}`;
const options=args=>parseArgs({args,options:{help:{type:'boolean'},strict:{type:'boolean'},version:{type:'string'},dest:{type:'string'},project:{type:'string'},input:{type:'string'},source:{type:'string'},checksums:{type:'string'},python:{type:'string'}},strict:true}).values;
const NODE_IO=Object.freeze({env:process.env,platform:process.platform,arch:process.arch,libc:process.report?.getReport?.().header?.glibcVersionRuntime?'gnu':'musl',
 nodeVersion:process.versions.node,stdinIsTTY:process.stdin.isTTY,
 stdoutIsTTY:process.stdout.isTTY,stderrIsTTY:process.stderr.isTTY,terminalSize:()=>({columns:process.stderr.columns,rows:process.stderr.rows}),cwd:()=>process.cwd(),fetch:(...args)=>fetch(...args),spawnSync:(...args)=>spawnSync(...args),
 spawn:(...args)=>spawn(...args),execFileSync:(...args)=>execFileSync(...args),writeStdout:text=>process.stdout.write(text),writeStderr:text=>process.stderr.write(text),
 ask:prompt=>{const terminal=createInterface({input:process.stdin,output:process.stdout});return terminal.question(prompt).finally(()=>terminal.close());},
 sleep:milliseconds=>new Promise(resolve=>setTimeout(resolve,milliseconds)),now:()=>Date.now(),
 onInterrupt:callback=>{
  const handlers=['SIGINT','SIGTERM'].map(signal=>[signal,()=>{clear();callback(signal);process.kill(process.pid,signal);}]);
  const clear=()=>handlers.forEach(([signal,handler])=>process.removeListener(signal,handler));
  handlers.forEach(([signal,handler])=>process.once(signal,handler));
  return clear;
 },
 processAlive:pid=>{try{process.kill(pid,0);return true;}catch(error){return error.code==='EPERM';}},killGroup:(pid,signal)=>process.kill(-pid,signal)});
const inspectTree=root=>readdirSync(root).toSorted().flatMap(name=>{
 const path=join(root,name);const stat=lstatSync(path);
 return stat.isSymbolicLink() ? [[name,`link:${readlinkSync(path)}`]] : stat.isDirectory()
  ? inspectTree(path).map(([child,hash])=>[`${name}/${child}`,hash]) : [[name,digest(readFileSync(path))]];
});
const checkedAncestors=(project,target)=>{
 const relative=target.slice(project.length+1).split(/[\\/]/);
 return relative.every((_,index)=>{
  const path=join(project,...relative.slice(0,index+1));
  const stat=lstatSync(path,{throwIfNoEntry:false});
  return stat===undefined || stat.isDirectory() && !stat.isSymbolicLink();
 });
};
const retryDelay=attempt=>[250,750][attempt] ?? 1500;
const retryable=(error)=>error?.status===429 || error?.status>=500 || error instanceof TypeError || error?.name==='TimeoutError';
const retryDownload=async(operation,url,accept,io,attempt=0)=>{
 const result=await operation().then(response=>({response}),error=>({error}));
 if(result.error===undefined && result.response.ok) return Buffer.from(await result.response.arrayBuffer());
 const failure=result.error ?? Object.assign(new Error(`Could not download ${url} (HTTP ${result.response.status}).`),{status:result.response.status});
 return attempt>=2 || !retryable(failure) ? stopEarly(`Download failed after ${attempt+1} attempt(s): ${url} (${failure.status ?? failure.message}); nothing installed.`,`Check the network connection, ${RERUN}`)
  : io.sleep(retryDelay(attempt)).then(()=>retryDownload(operation,url,accept,io,attempt+1));
};
export const downloadBytes=(url,accept='application/octet-stream',io=NODE_IO)=>retryDownload(
 ()=>io.fetch(url,{signal:AbortSignal.timeout(60_000),headers:{Accept:accept}}),url,accept,io);
const get=downloadBytes;
const latest=io=>get('https://api.github.com/repos/'+repo+'/releases/latest','application/vnd.github+json',io).then(bytes=>JSON.parse(bytes.toString('utf8')).tag_name);
const download=async(version,scratch,io)=>{
 const base=`https://github.com/${repo}/releases/download/v${version}`;
 const archive=join(scratch,`unified-plugin-framework-${version}.tar.gz`);
 const checksums=join(scratch,'SHA256SUMS');
 await Promise.all([[archive,`${base}/unified-plugin-framework-${version}.tar.gz`],[checksums,`${base}/SHA256SUMS`]].map(async([path,url])=>writeFile(path,await get(url,'application/octet-stream',io))));
 return {archive,checksums};
};
// The verified archive path, or null on a mismatch or a missing unique checksum.
const verify=async(files,version)=>{
 const entries=(await readFile(files.checksums,'utf8')).trim().split(/\r?\n/).filter(line=>line.endsWith(`  unified-plugin-framework-${version}.tar.gz`));
 const expected=entries.length===1 ? entries[0].split('  ')[0] : '';
 return /^[a-f0-9]{64}$/.test(expected) && digest(await readFile(files.archive))===expected ? files.archive : null;
};
const localFiles=args=>({archive:resolve(args.source),checksums:resolve(args.checksums ?? join(dirname(args.source),'SHA256SUMS'))});
const ARCHIVE_MISMATCH='Archive checksum mismatch or missing unique checksum; nothing installed.';
// A cache or proxy can corrupt one download, so a downloaded release is fetched once more before the mismatch stops.
const verifiedArchive=async(args,scratch,io,attempt=0)=>{
 const archive=await verify(args.source ? localFiles(args) : await download(args.version,scratch,io),args.version);
 return archive ?? (args.source ? stopEarly(ARCHIVE_MISMATCH,`Download the archive and its SHA256SUMS again, ${RERUN}`)
  : attempt>=1 ? stopEarly(ARCHIVE_MISMATCH,CHECKSUM_TWICE) : verifiedArchive(args,scratch,io,attempt+1));
};
const pythonExecutable=(preferred,io)=>{
 const candidates=preferred===undefined ? ['python3.12','python3','python3.13','python3.14'] : [preferred];
 const selected=candidates.find(program=>io.spawnSync(program,['-c','import sys; raise SystemExit(0 if sys.version_info >= (3,12) else 1)'],{stdio:'ignore',timeout:10_000}).status===0);
 return selected ?? null;
};
// Python's data extraction filter validates member paths and link targets before writes.
const extract=async(python,archive,scratch,version,io)=>{
 const destination=join(scratch,'extract');
 const arguments_=['-c',`import pathlib,sys,tarfile
archive,destination,version=sys.argv[1:]
with tarfile.open(archive) as source:
 members=source.getmembers()
 expected='unified-plugin-framework-'+version
 assert all(pathlib.PurePosixPath(m.name).parts[0]==expected for m in members), 'unexpected archive root'
 tuple(tarfile.data_filter(member,destination) for member in members)
 base=(pathlib.Path(destination)/expected).resolve()
 assert all(not m.issym() or (pathlib.Path(destination)/m.name).parent.joinpath(m.linkname).resolve().is_relative_to(base) for m in members), 'link escapes distribution'
 source.extractall(destination,filter='data')
`,archive,destination,version];
 await new Promise((resolve,reject)=>{
  const child=io.spawn(python,arguments_,{stdio:['ignore','ignore','pipe']});
  let diagnostics='';
  child.stderr?.setEncoding('utf8');
  child.stderr?.on('data',chunk=>{diagnostics=(diagnostics+chunk).slice(-2048);});
  const deadline=setTimeout(()=>{child.kill('SIGKILL');reject(new Error('Verified distribution unpacking exceeded 2 minutes.'));},120_000);
  child.once('error',error=>{clearTimeout(deadline);reject(error);});
  child.once('close',(status,signal)=>{
   clearTimeout(deadline);
   if(status===0&&signal===null)resolve();
   else {
    const reason=displayText(diagnostics.trim().split(/\r?\n/u).at(-1));
    reject(new Error(`Could not unpack the verified distribution.${reason ? ' '+reason : ' Check the Python version and archive, then retry.'}`));
   }
  });
 });
 return join(destination,`unified-plugin-framework-${version}`);
};
const publish=async(source,target)=>{
 return existsSync(target) ? JSON.stringify(inspectTree(source))===JSON.stringify(inspectTree(target)) ? target
  : stop('Existing distribution differs from this verified release; preserve it and choose a clean installation location.')
  : mkdir(dirname(target),{recursive:true}).then(()=>rename(source,target)).then(()=>target);
};
const interactiveOutput=(args,io)=>args.input===undefined && !!io.stdinIsTTY && !!io.stdoutIsTTY;
const DISPLAY_GROUPS=Object.freeze({setup:'Setup',project:'Project',codex:'Codex',claude:'Claude Code',cursor:'Cursor'});
const DISPLAY_CHECKS=Object.freeze({settings:'Project settings',cli:'UPF command',tracker:'Tracker access',review:'Code review',
 'knowledge-runtime':'Knowledge runtime','knowledge-settings':'Knowledge settings','knowledge-content':'Knowledge content',
 'knowledge-server':'Knowledge server','host-discovery':'Host configuration',skills:'Skills',dependencies:'Dependencies'});
const DISPLAY_STATES=new Set(['Running','Ready','Action needed','Deferred','Retrying','Stopped']);
const displayText=value=>String(value??'').replace(/\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07]*(?:\x07|\x1b\\))/gu,'').replace(/[\p{Cc}\p{Cf}]/gu,' ').trim();
const terminalText=value=>displayText(value).normalize('NFKD').replace(/\p{M}/gu,'').replace(/[^ -~]/gu,'?');
const limitLine=(value,width)=>value.length<=width ? value : `${value.slice(0,Math.max(0,width-3))}...`;
const timeLabel=seconds=>seconds<60?`${seconds}s`:`${Math.floor(seconds/60)}m ${seconds%60}s`;
const paintColor=Object.freeze({Ready:32,Running:36,Retrying:33,Deferred:33,'Action needed':33,Stopped:31});
const compactTiming=elapsed=>elapsed>=5?timeLabel(5*Math.floor(elapsed/5)):'';

/** Own only the installer's bounded region. Tool text is never used as terminal control. */
export const installerPresentation=(io,interactive)=>{
 const rows=new Map();
 const announced=new Set();
 let painted=[], previousWidth=0, shown=false, accepted=false, closed=false, current=null, project='', hosts=[], detailLog=null;
 let redraw=interactive&&io.stderrIsTTY===true&&io.env?.TERM!=='dumb';
 const color=()=>redraw&&io.env?.NO_COLOR===undefined;
 const write=text=>{try {io.writeStderr(text);} catch {redraw=false;}};
 const up=count=>count>0?`\x1b[${count}F`:'';
 const erase=()=>{
  const {columns=80,rows:height=24}=io.terminalSize?.()??{};
  if(painted.length===0)return;
  if(previousWidth===columns-1&&painted.length<height)write(`${up(painted.length)}\x1b[J`);
  else {redraw=false;write('Live view ended.\n');}
  painted=[];
 };
 const headline=()=>accepted?`Setting up UPF | ${terminalText(project)}${hosts.length?' | '+hosts.map(id=>DISPLAY_GROUPS[id]??terminalText(id)).join(', '):''}`:'Preparing the UPF installer';
 const lines=width=>{
  const labelWidth=Math.min(31,Math.max(12,width-25));
  const groups=['setup','project',...hosts,...Object.keys(DISPLAY_GROUPS)].filter((group,index,all)=>all.indexOf(group)===index);
  const cells=groups.flatMap(group=>{
   const visible=[...rows.values()].filter(row=>row.group===group);
   return visible.length===0?[]:[{text:DISPLAY_GROUPS[group]},...visible.map(row=>{
    const label=limitLine(terminalText(DISPLAY_CHECKS[row.key]??row.label),labelWidth).padEnd(labelWidth);
    const time=row.state==='Running'?compactTiming(row.elapsed):'';
    return {text:`  ${label}  ${row.state}${time?'  '+time:''}`,state:row.state};
   })];
  });
  const action=current?.action?[`Action: ${terminalText(current.action)}`]:[];
  return [{text:headline()},...cells,...action.map(text=>({text}))].map(({text,state})=>{
   const clipped=limitLine(text,width);
   return state===undefined||!color()?clipped:`\x1b[${paintColor[state]}m${clipped}\x1b[0m`;
  });
 };
 const plainStart=()=>{if(!shown){write(`${headline()}\n`);shown=true;}};
 const reconcile=()=>{
  if(!redraw){plainStart();return;}
  const dimensions=io.terminalSize?.()??{};
  const width=(dimensions.columns??80)-1;
  const next=lines(width);
  if(width<43||next.length>=(dimensions.rows??24)||painted.length>0&&previousWidth!==width){
   // Previously painted rows are bounded by the old viewport. Stop before writing a new region on resize.
   const existingFrame=painted.length>0;
   if(previousWidth===width&&painted.length<(dimensions.rows??24))erase();
   else painted=[];
   redraw=false;
   if(existingFrame){write('Live view ended; setup continues below.\n');shown=true;}
   plainStart();
   return;
  }
  if(next.length===painted.length&&next.every((row,index)=>row===painted[index]))return;
  const count=painted.length;
  const first=next.findIndex((row,index)=>row!==painted[index]);
  const offset=first<0?0:first;
  write(`${up(count-offset)}${next.slice(offset).map(row=>`\x1b[2K${row}\n`).join('')}${next.length<count?'\x1b[J':''}`);
  painted=next;
  previousWidth=width;
 };
 const accept=(path,selected)=>{
  accepted=true; project=path.replace(/[/\\]+$/u,'').split(/[/\\]/u).at(-1)??path; hosts=selected;
  shown=false; reconcile();
 };
 const event=row=>{
  if(closed||!Object.hasOwn(DISPLAY_GROUPS,row.group)||typeof row.key!=='string'||row.key.length>100||
    typeof row.label!=='string'||!DISPLAY_STATES.has(row.state)||!Number.isSafeInteger(row.elapsed)||row.elapsed<0)return;
  const key=`${row.group}/${row.key}`;
  const prior=rows.get(key);
  if(prior&&['Ready','Deferred','Stopped'].includes(prior.state)&&row.state==='Running')return;
  if(row.state==='Running'&&prior?.state==='Running'&&prior.elapsed>row.elapsed)return;
  if(!prior&&rows.size>=48)return;
  const value={...row,label:displayText(row.label),action:row.action===undefined?'':displayText(row.action)};
  rows.set(key,value); current=value;
  reconcile();
  if(!redraw&&value.action&& !announced.has(value.action)){
   announced.add(value.action);write(`Action: ${value.action}\n`);
  }
 };
 const suspend=()=>{erase();rows.clear();current=null;shown=false;};
 const finish=message=>{if(!closed){closed=true;write(`\n${message}\n`);}};
return {accept,event,suspend,finish, setLog:log=>{detailLog=log;},
  interrupt:()=>finish(`UPF setup interrupted.${current?.state==='Running'||current?.state==='Retrying'? ` Unfinished: ${displayText(DISPLAY_CHECKS[current.key]??current.label)}.`:''}${detailLog===null?'':`\nTroubleshooting log: ${displayText(detailLog)}`}`)};
};
const runMain=async(args,parsed,io)=>{
 return parsed.help ? {ok:true,message:`${usage}\n`,exitCode:0}
  : Number(io.nodeVersion.split('.')[0])<22 ? stopEarly('Node.js 22+ is required.',`Install Node.js 22 or newer, ${RERUN}`)
  : isSourceCheckout(resolve(parsed.project ?? parsed.dest ?? io.cwd())) ? stopEarly(SOURCE_CHECKOUT,'Install into a separate test project instead, then run the installer there.')
  : parsed.input===undefined && !interactiveOutput(parsed,io) ? needsInput(args,resolve(parsed.project ?? parsed.dest ?? io.cwd()))
    : prepare(parsed,io);
};
export const main=async(args,io=NODE_IO)=>{
 let clearInterrupt;
 try {
  const parsed=options(args);
  const presentation=installerPresentation(io,interactiveOutput(parsed,io));
  let stopWorker;
  clearInterrupt=io.onInterrupt?.(signal=>{
   presentation.interrupt();
   stopWorker?.(signal);
  });
  const installIo={...io,env:{...io.env},presentation,workerInterrupt:handler=>{stopWorker=handler;}};
  const result=await runMain(args,parsed,installIo);
  if(!interactiveOutput(parsed,io) || parsed.help) io.writeStdout(`${JSON.stringify(result)}\n`);
  if(result.outcome==='needs-input') io.writeStderr('Interactive installation needs a terminal. Run the installer in a terminal or supply --input for automation.\n');
  return result.exitCode ?? 0;
 } catch(error) {
  io.writeStderr(`${error instanceof Error ? error.message : 'Unexpected installer failure.'}\n`);
  return 1;
 } finally {
  clearInterrupt?.();
 }
};
// A UPF source checkout holds the framework's own plugin and CLI sources. Installing into it makes sessions there load
// the frozen installed skills instead of the editable ones in plugins/, so dogfooding happens in a separate project.
const SOURCE_MARKERS=Object.freeze(['plugin.json','io.github.monolith-inc.upf/onboarded.lock.json','packages/cli/package.json']);
const isSourceCheckout=project=>SOURCE_MARKERS.every(marker=>existsSync(join(project,marker)));
const SOURCE_CHECKOUT='This folder is a Unified Plugin Framework source checkout; installing UPF here would make its sessions load installed skills instead of the editable ones in skills/.';
const prepare=async(args,io)=>{
 const acceptedPlan=args.input===undefined ? null : await readFile(resolve(args.input),'utf8').then(JSON.parse).catch(()=>null);
 const python=pythonExecutable(args.python ?? acceptedPlan?.python,io) ?? await reusablePrivatePython(args.project ?? args.dest ?? io.cwd(),io);
 const consented=python!==null ? true : acceptedPlan?.consent?.privatePython===true || args.input===undefined && await privatePythonConsent(args,io);
 if(!consented) return stopEarly('A private Python 3.12 installation requires explicit consent; no project files were changed.',NEED_PYTHON);
 const privateRuntime=python===null ? await installPrivatePython(args,io) : null;
 try {
  const version=String(args.version ?? io.env.UPF_VERSION ?? await latest(io)).replace(/^v/,'');
  return !/^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/.test(version) || args.project!==undefined && args.dest!==undefined
   ? stop(usage) : await install({...args,version,python,privateRuntime,extractionPython:python ?? privateRuntime.python,project:args.project ?? args.dest ?? io.cwd()},io);
 } finally {
  if(privateRuntime!==null) await rm(privateRuntime.scratch,{recursive:true,force:true});
 }
};
const privatePythonConsent=async(args,io)=>args.input!==undefined
 ? readFile(resolve(args.input),'utf8').then(JSON.parse).then(plan=>plan.consent?.privatePython===true).catch(()=>false)
 : askYesNo(io,'Python 3.12+ is unavailable. Allow the installer to add a private Python 3.12.16? yes/no: ');
const PRIVATE_PYTHON=join('.upf-tools','python');
const savedPlanPython=project=>readFile(join(project,'.upf-tools','setup-plan.json'),'utf8').then(text=>JSON.parse(text).python).catch(()=>undefined);
const privateInterpreters=project=>readdir(join(project,PRIVATE_PYTHON)).then(names=>names.filter(name=>name.startsWith(`cpython-${PYTHON_VERSION}-`))
 .map(name=>join(project,PRIVATE_PYTHON,name,'bin','python3.12')),()=>[]);
// A rerun after a killed or partial run reuses the project's private Python instead of asking and downloading again.
const reusablePrivatePython=async(project,io)=>{
 const candidates=[await savedPlanPython(resolve(project)),...await privateInterpreters(resolve(project))].filter(path=>typeof path==='string');
 return candidates.find(path=>pythonExecutable(path,io)!==null) ?? null;
};
const YES_NO=new Map([['y',true],['yes',true],['n',false],['no',false]]);
// Anything else is asked again with an example; after three unclear replies the safe answer, no, stands.
export const askYesNo=(io,prompt,attempts=3)=>io.ask(prompt).then(answer=>YES_NO.get(String(answer??'').trim().toLowerCase())
 ?? (attempts>1 ? askYesNo(io,`Please answer yes or no, for example: yes. ${prompt}`,attempts-1) : false));
const uvTriple=io=>io.platform==='darwin' ? `${io.arch==='arm64'?'aarch64':'x86_64'}-apple-darwin`
 : io.platform==='linux' ? `${io.arch==='arm64'?'aarch64':'x86_64'}-unknown-linux-${io.libc}` : null;
const uvEnvironment=(base,scratch,pythonRoot)=>Object.freeze({
 ...Object.fromEntries(Object.entries(base).filter(([key])=>['PATH','HOME','TMPDIR','SSL_CERT_FILE','SSL_CERT_DIR','SYSTEMROOT','WINDIR'].includes(key))),
 UV_NO_CONFIG:'1',UV_CACHE_DIR:join(scratch,'cache'),UV_PYTHON_INSTALL_DIR:pythonRoot,
 UV_PYTHON_BIN_DIR:pythonRoot,UV_PYTHON_PREFERENCE:'only-managed',
});
const installPrivatePython=async(args,io)=>{
 const triple=uvTriple(io);
 const expected=UV.archives[triple];
 return triple===null || expected===undefined ? stopEarly('Private Python is unsupported on this platform; no project files were changed.',NEED_PYTHON)
  : installPinnedPython(triple,expected,io);
};
// One re-download on a mismatch, as for the release archive; a second mismatch is a real integrity failure.
const pinnedBytes=(url,expected,io,attempt=0)=>downloadBytes(url,'application/octet-stream',io).then(bytes=>digest(bytes)===expected ? bytes
 : attempt>=1 ? stopEarly('Pinned uv checksum mismatch; private Python was not installed.',CHECKSUM_TWICE) : pinnedBytes(url,expected,io,attempt+1));
const installPinnedPython=async(triple,expected,io)=>{
 const scratch=await mkdtemp(join(tmpdir(),'upf-private-python-'));
 try {
 const archive=join(scratch,`uv-${triple}.tar.gz`);
 const url=`https://github.com/astral-sh/uv/releases/download/${UV.version}/uv-${triple}.tar.gz`;
 await writeFile(archive,await pinnedBytes(url,expected,io));
 const extracted=join(scratch,'uv-extract');
 const pythonRoot=join(scratch,'python');
 await mkdir(extracted);
 const env=uvEnvironment(io.env,scratch,pythonRoot);
 io.execFileSync('tar',['-xzf',archive,'-C',extracted],{timeout:120_000,stdio:'ignore'});
 const binary=join(extracted,`uv-${triple}`,'uv');
 await chmod(binary,0o700);
 const installed=io.spawnSync(binary,['python','install',PYTHON_VERSION,'--install-dir',pythonRoot],{encoding:'utf8',timeout:180_000,stdio:'pipe',env});
 const located=installed.status===0 ? io.spawnSync(binary,['python','find',PYTHON_VERSION],{encoding:'utf8',timeout:20_000,stdio:'pipe',env}) : installed;
 const python=located.status===0 ? located.stdout.trim() : '';
 const verified=python.length>0 && resolve(python).startsWith(`${resolve(pythonRoot)}/`)
  && io.spawnSync(python,['--version'],{encoding:'utf8',timeout:10_000,stdio:'pipe',env}).status===0;
 return verified ? {scratch,pythonRoot,python} : stopEarly('Pinned Python 3.12.16 could not be installed and verified.',NEED_PYTHON);
 } catch(error) {
  await rm(scratch,{recursive:true,force:true});
  throw error;
 }
};
const validTarget=(project,target)=>existsSync(project) && lstatSync(project).isDirectory() && !lstatSync(project).isSymbolicLink() && checkedAncestors(project,target);
const install=async(args,io)=>{
 const scratch=await mkdtemp(join(tmpdir(),'upf-install-'));
 return stageArchive(args,scratch,io).finally(()=>rm(scratch,{recursive:true,force:true}));
};
const stageArchive=async(args,scratch,io)=>{
 const project=resolve(args.project);
 const target=join(project,'.upf-tools/distributions',args.version);
 return !validTarget(project,target) ? stopEarly('The project directory is missing or has linked installation paths.',`Choose an existing project directory with no linked installation paths, ${RERUN}`) : prepareArchive(args,scratch,project,io);
};
const launcherProgress=async(io,key,label,task)=>{
 const started=performance.now();
 const update=state=>io.presentation.event({group:'setup',key,label,state,elapsed:Math.max(0,Math.floor((performance.now()-started)/1000))});
 update('Running');
 const heartbeat=setInterval(()=>update('Running'),5_000);
 try {
  const result=await task();
  update('Ready');
  return result;
 } catch(error) {
  update('Stopped');
  throw error;
 } finally {
  clearInterval(heartbeat);
 }
};
const prepareArchive=async(args,scratch,project,io)=>{
 const archive=await launcherProgress(io,'checksum','Verify download',()=>verifiedArchive(args,scratch,io));
 const python=args.extractionPython ?? pythonExecutable(args.python,io);
 const extracted=await launcherProgress(io,'unpack','Unpack verified files',()=>extract(python,archive,scratch,args.version,io));
 const manifest=JSON.parse(await readFile(join(extracted,'distribution.json'),'utf8'));
 return manifest.format!=='upf-distribution/1' || manifest.version!==args.version ? stopEarly('Distribution identity does not match the selected release.','Download the installer again, then run it.')
  : chooseInstallation({...args,extractionPython:python},extracted,project,io);
};
// Stable releases from 0.7.1 through 0.15.0 shipped the file lock in their launcher and a bootstrap report worker.
const preJournalRelease=version=>{
 const [,minor,patch]=/^0\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(version)??[];
 return Number(minor)===7 && Number(patch)>=1 || Number(minor)>=8 && Number(minor)<=14 || minor==='15' && patch==='0';
};
const journalFailure=(code,message,recovery)=>({ok:false,error:{code,message,recovery}});
const legacyStateAccess=()=>journalFailure('upgrade-state-access','Private upgrade state could not be accessed safely.',
 'Preserve the private upgrade state and restore safe access before choosing a release.');
const legacyEvidenceConflict=()=>journalFailure('upgrade-evidence-conflict','The private upgrade record could not be verified.',
 'Preserve the project and installer evidence. Resume the accepted release with upgrade recovery to reconcile its record, backups, and handoffs.');
const legacyPlanConflict=()=>journalFailure('upgrade-plan-conflict','An unfinished upgrade belongs to a different accepted plan or release.',
 'Resume the prior accepted plan and release first. Preserve its recorded backups and pending tasks.');
const entryOrMissing=path=>lstat(path).catch(error=>error.code==='ENOENT' ? null : Promise.reject(error));
const existingStateParent=path=>realpath(path).catch(error=>error.code==='ENOENT' && dirname(path)!==path
 ? existingStateParent(dirname(path)) : Promise.reject(error));
const inside=(project,path)=>{
 const offset=relative(project,path);
 return !isAbsolute(offset) && offset!=='..' && !offset.startsWith(`..${sep}`);
};
// Pre-journal archives have no reader. Only the read-only gate and its on-disk conventions live here.
const legacyStateRoot=env=>join(isAbsolute(env.XDG_STATE_HOME ?? '') ? env.XDG_STATE_HOME
 : join((process.platform==='win32' ? env.USERPROFILE : env.HOME) || userInfo().homedir,'.local/state'),
 'unified-plugin-framework','upgrades');
const privateStateEntry=entry=>process.getuid!==undefined && entry.uid===process.getuid() && (entry.mode&0o077)===0;
const MAX_UPGRADE_RECORD=8*1024*1024;
const readLegacyRecord=async(path,entry)=>{
 const flags=constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK;
 const handle=await open(path,flags);
 try {
  const current=await handle.stat();
  return current.dev!==entry.dev || current.ino!==entry.ino || !current.isFile() || !privateStateEntry(current)
   || current.size>MAX_UPGRADE_RECORD ? null : await handle.readFile('utf8');
 } finally {
  await handle.close();
 }
};
const fingerprint=value=>typeof value==='string' && /^[a-f0-9]{64}$/u.test(value);
// Only archives with journal support can verify live resources or a published handoff.
const emptyInstallation=(value,parseBootstrap)=>fingerprint(value?.release) && typeof value.plan==='string'
 && parseBootstrap(JSON.parse(value.plan)).ok && Array.isArray(value.resources) && value.resources.length===0;
const checkLegacyRecord=(text,project,identity,parseBootstrap)=>{
 try {
  const record=JSON.parse(text);
  if (record?.version!==1 || record.project!==project || record.identity!==identity) return legacyEvidenceConflict();
  if (record.phase==='intent') return legacyPlanConflict();
  return record.phase==='complete' && emptyInstallation(record,parseBootstrap)
   && (record.previous===null || emptyInstallation(record.previous,parseBootstrap))
   && record.handoff===undefined
   && record.owner===undefined ? {ok:true} : legacyEvidenceConflict();
 } catch {
  return legacyEvidenceConflict();
 }
};
const checkLegacyIntent=async(directory,env,parseBootstrap)=>{
 try {
  const project=await realpath(directory);
  const state=legacyStateRoot(env);
  if (inside(project,state) || inside(project,await existingStateParent(state))) return legacyStateAccess();
  const root=await entryOrMissing(state);
  if (root===null) return {ok:true};
  if (!root.isDirectory() || !privateStateEntry(root)) return legacyStateAccess();
  const path=join(state,`${digest(project)}.json`);
  const entry=await entryOrMissing(path);
  if (entry===null) return {ok:true};
  if (!entry.isFile() || !privateStateEntry(entry)) return legacyStateAccess();
  if (entry.size>MAX_UPGRADE_RECORD) return legacyEvidenceConflict();
  const [{dev,ino},text]=await Promise.all([stat(project,{bigint:true}),readLegacyRecord(path,entry)]);
  return text===null ? legacyStateAccess() : checkLegacyRecord(text,project,`${dev}:${ino}`,parseBootstrap);
 } catch {
  return legacyStateAccess();
 }
};
const openReleaseIntent=async(extracted,module,accepted,env)=>{
 const {openUpgradeJournal,releaseIdentity,upgradeStateRoot}=await import(pathToFileURL(module).href);
 const release=releaseIdentity(await readFile(join(extracted,'distribution.json'),'utf8'));
 const migrationModule=join(extracted,'packages/cli/dist/tooling-owner-approvals.js');
 const currentOwners=await entryOrMissing(migrationModule)===null?null:await import(pathToFileURL(migrationModule).href);
 if(currentOwners===null){
  if(accepted.plan.knowledgeRetirements?.length){
   const {knowledgeMigrationIntents}=await import(pathToFileURL(join(extracted,'packages/cli/dist/tooling-knowledge-migration.js')).href);
   const owners=await knowledgeMigrationIntents(accepted.project,upgradeStateRoot(env),accepted.plan,release);
   return owners.ok ? openUpgradeJournal(accepted.project,upgradeStateRoot(env),accepted.plan,release,true,owners.value) : owners;
  }
  return openUpgradeJournal(accepted.project,upgradeStateRoot(env),accepted.plan,release,true);
 }
 const owners=await currentOwners.ownerMigrationIntents(accepted.project,upgradeStateRoot(env),accepted.plan,release);
 return owners.ok ? openUpgradeJournal(accepted.project,upgradeStateRoot(env),accepted.plan,release,true,owners.value) : owners;
};
const chooseInstallation=async(args,extracted,project,io)=>{
 const [wizard,report,{parseBootstrap,validateWorkflowSelection}]=await Promise.all([
  import(pathToFileURL(join(extracted,'packages/cli/scripts/installer-wizard.mjs')).href),
  import(pathToFileURL(join(extracted,'packages/cli/scripts/install-report.mjs')).href),
  import(pathToFileURL(join(extracted,'packages/cli/dist/tooling-input.js')).href),
 ]);
 if(args.input===undefined)io.presentation.suspend();
 const selection=args.input!==undefined ? await explicitPlan(args.input,project) : await (io.wizard ?? wizard.interactiveInstallation)({
  project,version:args.version,python:args.python,detectedPython:args.extractionPython,privatePython:args.privateRuntime!==null,
 });
 if(!selection.ok) return reportFailure(selection,args,io);
 const acceptedProject=selection.value.project;
 const decoded=parseBootstrap(selection.value.plan);
 // Older verified archives do not export the newer selection contract.
 const parsed=decoded.ok&&typeof validateWorkflowSelection==='function'?validateWorkflowSelection(decoded.value):decoded;
 if(!parsed.ok) return reportFailure(parsed,args,io);
 const python=args.privateRuntime===null ? parsed.value.python : privatePythonPath(acceptedProject,args.privateRuntime);
 const accepted={project:acceptedProject,plan:{...parsed.value,python}};
 if(!validTarget(acceptedProject,join(acceptedProject,'.upf-tools/distributions',args.version))) return stopEarly('The chosen project directory is missing or has linked installation paths.',`Choose an existing project directory with no linked installation paths, ${RERUN}`);
 io.presentation.accept(acceptedProject,accepted.plan.hosts);
 const currentLock=join(extracted,'packages/cli/dist/tooling-installation-lock.js');
 const compiledLock=existsSync(currentLock);
 const journal=join(extracted,'packages/cli/dist/tooling-upgrade-journal.js');
 const legacy=!compiledLock && preJournalRelease(args.version) && !existsSync(journal);
 // The legacy lock may create or chmod .upf-tools. Reject known conflicts before acquiring it.
 const preflight=legacy ? await checkLegacyIntent(acceptedProject,io.env,parseBootstrap) : null;
 if(preflight?.ok===false) return reportFailure(preflight,args,io);
 const log=legacy ? null : await beginRunLog(extracted,acceptedProject,args.version,io);
 io.presentation.setLog(log);
 const lockModule=compiledLock ? currentLock : join(extracted,'scripts/install-release.mjs');
 const locks=await import(pathToFileURL(lockModule).href);
 if(typeof locks.acquireProjectLock!=='function'||typeof locks.releaseProjectLock!=='function')
  return stopEarly('The verified release has no supported installer lock.','Choose a release with project locking and run its installer.');
 const lock=await launcherProgress(io,"lock","Acquire setup lock",()=>locks.acquireProjectLock(acceptedProject,io));
 try {
  const intent=legacy ? await checkLegacyIntent(acceptedProject,io.env,parseBootstrap)
   : await openReleaseIntent(extracted,journal,accepted,io.env);
  if (!intent.ok) return reportFailure(intent,args,io);
  const activeLog=legacy ? await beginRunLog(extracted,acceptedProject,args.version,io) : log;
  io.presentation.setLog(activeLog);
  if (args.privateRuntime!==null) await persistPrivatePython(acceptedProject,args.privateRuntime,io,activeLog);
  await logEvent(activeLog,{event:'lock-acquired'},io);
  await ignoreToolFolders(acceptedProject,io);
  return await activate(args,extracted,accepted,io,report.finishInstall,activeLog,lock);
 } finally {
  await locks.releaseProjectLock(lock);
 }
};
const reportFailure=(result,args,io)=>{
 if(!interactiveOutput(args,io)) io.writeStdout(`${JSON.stringify(result)}\n`);
 return stop(`${result.error.message} ${result.error.recovery}`);
};
const explicitPlan=async(input,project)=>({ok:true,value:{project,plan:JSON.parse(await readFile(resolve(input),'utf8'))}});
const withLog=(message,log)=>`${message}${log===null?' Setup log could not be saved.':` Log: ${log}`}`;
const privatePythonPath=(project,runtime)=>join(project,PRIVATE_PYTHON,relative(runtime.pythonRoot,runtime.python));
// An existing target holding the same verified interpreter is the runtime a previous run already placed: reuse it.
const persistPrivatePython=async(project,runtime,io,log)=>{
 const target=join(project,PRIVATE_PYTHON);
 const relativePython=relative(runtime.pythonRoot,runtime.python);
 return relativePython.startsWith('..') ? stop(withLog('The private Python path escaped its temporary installation directory. This is an installer defect; report it with the log.',log))
  : existsSync(target) && pythonExecutable(join(target,relativePython),io)!==null ? join(target,relativePython)
  : existsSync(target) ? stop(withLog(`An existing .upf-tools/python directory is preserved because its interpreter could not be verified. Move it away (the knowledge runtime may link to it), ${RERUN}`,log))
    : mkdir(join(project,'.upf-tools'),{recursive:true,mode:0o700}).then(()=>chmod(join(project,'.upf-tools'),0o700))
      .then(()=>cp(runtime.pythonRoot,target,{recursive:true,verbatimSymlinks:true,errorOnExist:true}))
      .then(()=>join(target,relativePython));
};
export const beginRunLog=async(root,project,version,io)=>{
 const {writeInstallLog}=await import(pathToFileURL(join(root,'packages/cli/dist/install-log.js')).href);
 const path=await (io.writeInstallLog ?? writeInstallLog)(project,[{type:'launcher',event:'accepted',version,at:new Date(io.now()).toISOString()}]);
 return path;
};
export const reportLogPath=(report,fallback)=>report?.value?.log ?? report?.log ?? fallback;
const ignoreToolFolders=async(project,io)=>{
 const resolved=io.spawnSync('git',['rev-parse','--git-path','info/exclude'],{cwd:project,encoding:'utf8',stdio:'pipe',timeout:10_000});
 return resolved.status!==0 || resolved.stdout.trim()==='' ? undefined : appendExcludes(resolve(project,resolved.stdout.trim()));
};
const appendExcludes=async(path)=>{
 const existing=await readFile(path,'utf8').catch(()=>null);
 const rules=existing===null ? [] : ['/\.upf-tools/','/.project-knowledge/'].filter(rule=>!existing.split(/\r?\n/).includes(rule));
 const stat=lstatSync(path,{throwIfNoEntry:false});
 return stat===undefined || stat.isSymbolicLink() || !stat.isFile() || rules.length===0 ? undefined
  : appendFile(path,`${existing.endsWith('\n')?'':'\n'}${rules.join('\n')}\n`);
};
const activate=async(args,extracted,selection,io,finishInstall,log,lock)=>{
 const {project,plan}=selection;
 const target=join(project,'.upf-tools/distributions',args.version);
 return !validTarget(project,target) ? stop('Choose an existing project directory with no linked installation paths.') : activateSafe(args,extracted,project,target,plan,io,finishInstall,log,lock);
};
const activateSafe=async(args,extracted,project,target,plan,io,finishInstall,log,lock)=>{
 if (existsSync(target)) {
  const root=await publish(extracted,target);
  return savePlanAndBootstrap(root,project,plan,args,io,finishInstall,log,lock);
 }
 await mkdir(dirname(target),{recursive:true});
 const staging=await mkdtemp(join(dirname(target),'.install-'));
 return cp(extracted,join(staging,'distribution'),{recursive:true,verbatimSymlinks:true})
  .then(()=>publish(join(staging,'distribution'),target)).then(root=>savePlanAndBootstrap(root,project,plan,args,io,finishInstall,log,lock))
  .finally(()=>rm(staging,{recursive:true,force:true}));
};
// Logging never fails the install: a run log that cannot be appended to is skipped.
const logEvent=(log,event,io)=>log===null ? Promise.resolve()
 : appendFile(log,`${JSON.stringify({type:'launcher',...event,at:new Date(io.now()).toISOString()})}\n`,{mode:0o600}).catch(()=>undefined);
const validPlanText=(text,parseBootstrap)=>Promise.resolve(text).then(JSON.parse).then(value=>parseBootstrap(value).ok,()=>false);
// The recovery table's set-aside: an invalid saved plan is kept as .broken-<time> before the accepted plan replaces it.
export const setAsideInvalidPlan=async(input,previous,parseBootstrap,io,log)=>previous===null || await validPlanText(previous,parseBootstrap) ? previous
 : rename(input,`${input}.broken-${new Date(io.now()).toISOString().replace(/[:.]/g,'-')}`)
  .then(()=>logEvent(log,{event:'set-aside',code:'invalid-saved-plan'},io)).then(()=>null,
   ()=>stop(withLog('The saved setup plan could not be read and could not be set aside. Move .upf-tools/setup-plan.json away, then run the installer again.',log)));
const savePlanAndBootstrap=async(root,project,plan,args,io,finishInstall,log,lock)=>{
 const {directory,writeText,readText}=await import(pathToFileURL(join(root,'packages/cli/dist/tooling-files.js')).href);
 const {planFile,parseBootstrap}=await import(pathToFileURL(join(root,'packages/cli/dist/tooling-input.js')).href);
 const input=join(project,'.upf-tools/setup-plan.json');
 const previous=await readText(input);
 const created=previous.ok ? await directory(project,join(project,'.upf-tools')) : previous;
 const kept=created.ok ? await setAsideInvalidPlan(input,previous.value,parseBootstrap,io,log) : null;
 const content=JSON.stringify(planFile(plan),null,2);
 const saved=created.ok && content!==kept ? await writeText(project,input,content,kept,plan.python) : created;
 return !saved.ok ? stop(saved.error.message) : bootstrap(root,project,input,args,io,finishInstall,log,lock);
};
const REPORT_LIMIT=16*1024*1024;
const BOOTSTRAP_TIMEOUT=15*60_000;
const BOOTSTRAP_GRACE=5000;
const readBootstrapReport=async path=>{
 const info=await stat(path).catch(()=>null);
 return info?.isFile() && info.size<=REPORT_LIMIT ? readFile(path,'utf8').catch(()=>'') : '';
};
const bootstrap=async(root,project,input,args,io,finishInstall,log,lock)=>{
 const scratch=await mkdtemp(join(tmpdir(),'upf-bootstrap-report-'));
 const reportPath=join(scratch,'report.json');
 const commandArgs=[join(root,'packages/cli/dist/installer-bootstrap-child.js'),reportPath,
  'project','bootstrap','--project',project,'--input',input,'--apply',...(log===null?[]:['--log',log])];
 try {
  const result=await runChild(process.execPath,commandArgs,project,io,lock);
  return result.kind==='completed'
   ? bootstrapReport(await readBootstrapReport(reportPath),root,project,result.status,args,io,finishInstall,log)
   : bootstrapFailure(io,project,log,null,result.kind==='timeout'
    ? withLog('Setup timed out before returning a report.',log)
    : withLog('Setup stopped before returning a report.',log));
 } finally {
  await rm(scratch,{recursive:true,force:true});
 }
};
const signalBootstrap=(child,io,signal)=>{
 try {
  return child.pid===undefined || io.platform==='win32' ? child.kill(signal) : io.killGroup(child.pid,signal);
 } catch (error) {
  return error.code==='ESRCH' || child.kill(signal);
 }
};
const registerChild=async({path,id},childPid)=>{
 const owner=JSON.parse(await readFile(path,'utf8'));
 if(owner.id!==id||owner.pid!==process.pid) return stop(`Lost installer lock ownership at ${path}.`);
 const stage=`${path}.${randomUUID()}`;
 await writeFile(stage,JSON.stringify({...owner,childPid}),{mode:0o600,flag:'wx'})
  .then(()=>rename(stage,path)).finally(()=>unlink(stage).catch(()=>undefined));
};
const runChild=(command,arguments_,cwd,io,lock)=>new Promise(resolveResult=>{
 const runId=randomUUID();
 const child=io.spawn(command,arguments_,{cwd,stdio:['ignore','pipe','pipe'],detached:io.platform!=='win32',env:{...io.env,UPF_INSTALL_PROGRESS_RUN:runId,UPF_INSTALL_LOCK_ID:lock.id}});
 io.workerInterrupt?.(signal=>signalBootstrap(child,io,signal));
 let seq=0, pending='', discarded=false;
 child.stdout?.setEncoding?.('utf8');
 child.stdout?.on('data',chunk=>{
  const lines=String(chunk).split('\n');
  for (const [index,line] of lines.entries()) {
   const last=index===lines.length-1;
   if(discarded||pending.length+line.length>8192){pending='';discarded=last;continue;}
   if(last){pending+=line;continue;}
   try {
    const event=JSON.parse(pending+line);
    if(event?.protocol==='upf-install-progress/1'&&event.runId===runId&&Number.isSafeInteger(event.sequence)&&event.sequence>seq){
     seq=event.sequence;io.presentation.event(event);
    }
   } catch { /* unknown worker output is not a progress event */ }
   pending='';
  }
 });
 const owner=child.pid===undefined ? Promise.resolve() : registerChild(lock,child.pid).catch(()=>{
  signalBootstrap(child,io,'SIGTERM');
 });
 const expired=new AbortController();
 const finished=new AbortController();
 const finish=result=>{
  clearTimeout(deadline);
  finished.abort();
  io.workerInterrupt?.(undefined);
  return owner.then(()=>resolveResult(result));
 };
 const deadline=setTimeout(()=>{
  expired.abort();
  signalBootstrap(child,io,'SIGTERM');
  const escalation=setTimeout(()=>{
   signalBootstrap(child,io,'SIGKILL');
   child.stdout?.destroy();
   child.stderr.destroy();
   child.unref();
   void finish({kind:'timeout'});
  },BOOTSTRAP_GRACE);
  finished.signal.addEventListener('abort',()=>clearTimeout(escalation),{once:true});
 },BOOTSTRAP_TIMEOUT);
 child.stderr.resume?.(); // Worker details are recorded in the structured report and existing log.
 child.once('error',()=>finish({kind:expired.signal.aborted?'timeout':'failed'}));
 child.once('close',(status,signal)=>finish(expired.signal.aborted ? {kind:'timeout'}
  : signal===null && [0,1,2].includes(status) ? {kind:'completed',status} : {kind:'failed'}));
});
// Steps an agent completes after installation. A conflict in one of them, or any other unfinished step, means
// installation itself did not finish and must not read like the routine follow-ups every fresh install reports.
const FOLLOW_UPS=new Set(['knowledge-content','knowledge-server','review','tracker']);
const followUp=({step,failure})=>FOLLOW_UPS.has(step) && failure.code!=='host-configuration-conflict';
const bootstrapFailure=(io,project,log,result,message)=>{
 io.presentation.finish(message);
 return {ok:false,project,...(log===null?{}:{log}),result,exitCode:1};
};
const bootstrapReport=(output,root,project,exitCode,args,io,finishInstall,log)=>{
 const report=decodeReport(output);
 const savedLog=reportLogPath(report,log);
 if (report?.ok===true && (exitCode!==1 || report.value.status!=='ready'))
  return finishStructured(report,root,project,args,io,finishInstall,savedLog,exitCode);
 const failure=report?.ok===false ? report : null;
 const finished=finishInstall(failure===null?'':output,{strict:args.strict,log:savedLog});
 return bootstrapFailure(io,project,savedLog,failure,finished.message);
};
const record=value=>value!==null && typeof value==='object' && !Array.isArray(value);
const status=value=>['ready','action-required','not-verified'].includes(value);
const validTooling=value=>record(value) && status(value.status) && Array.isArray(value.steps)
 && value.steps.every(step=>record(step) && typeof step.step==='string'
  && (step.status==='ready' || step.status==='action-required' && record(step.failure) && typeof step.failure.code==='string'));
const validBootstrapResult=value=>record(value) && status(value.status)
 && validTooling(value.tooling) && validTooling(value.project) && Array.isArray(value.hosts) && value.hosts.length>0
 && value.hosts.every(host=>record(host) && typeof host.host==='string' && status(host.status) && validTooling(host.tooling))
 && [value.workflows,value.handoffs,value.backups,value.hostCliPaths].every(items=>Array.isArray(items));
const decodeReport=output=>{
 try {
  const parsed=JSON.parse(output);
  return parsed?.ok===true && validBootstrapResult(parsed.value) || parsed?.ok===false && record(parsed.error) ? parsed : null;
 } catch { return null; }
};
const finishStructured=(report,root,project,args,io,finishInstall,log,exitCode)=>{
 const finished=finishInstall(JSON.stringify(report),{strict:args.strict,version:args.version,project,log,bootstrapFailed:exitCode===1});
 const open=(report.value.tooling.steps??[]).filter(({status})=>status!=='ready');
 const followUps=open.filter(followUp).map(({step})=>step);
 io.presentation.finish(finished.message);
 const result={ok:true,distribution:root,project,followUps,...(log===null?{}:{log}),status:report.value.status,result:report};
 return {...result,exitCode:exitCode===1 ? 1 : finished.exitCode};
};
if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) process.exitCode=await main(process.argv.slice(2));
