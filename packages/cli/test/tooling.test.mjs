import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,mkdir,readdir,rename,rm,stat,symlink,chmod} from 'node:fs/promises';
import {homedir,tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync,spawn,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {parseBootstrap} from '../dist/tooling-input.js';
import {safePath,sweepSetupWrites,writeText} from '../dist/tooling-files.js';
import {configureKnowledge,configureReview,installedMaks,reviewBindingsValid,wireCli,installedCli,wireMaks} from '../dist/tooling-runtime.js';
import {nodeToolingIO} from '../dist/tooling-node.js';
import {bmadRuntimeReady,skillDrift,stageDependency} from '../dist/tooling-host.js';
import {readContentTree} from '../dist/plugin-reader.js';
import {distributionFiles} from '../dist/distribution.js';

const choices={host:'codex',python:'python3.12',workflows:['continuity'],pluginRoots:[],knowledge:{knowledgeRoot:'knowledge',documentMode:'shared',docsRoot:'docs',vaultRoot:'docs'},steps:['settings','knowledge-settings'],answers:{language:'en',artifactsPath:'docs/work-items',tracker:{adapter:'local',values:{}}}};
const cli=fileURLToPath(new URL('../dist/index.js',import.meta.url));
test('bootstrap parses supported choices and rejects escaping roots, unknown workflows and hosts',()=>{
  assert.equal(parseBootstrap(choices).ok,true);
  [ {...choices,host:'unsupported'}, {...choices,workflows:['invented']}, {...choices,knowledge:{...choices.knowledge,knowledgeRoot:'../outside'}}, {...choices,steps:['unknown']} ].map(value=>assert.equal(parseBootstrap(value).ok,false));
});
test('CLI plan is read-only; apply configures missing accepted choices and re-entry preserves them',async()=>{
  const project=await mkdtemp(join(tmpdir(),'upf-bootstrap-'));
  const input=join(project,'plan.json');await writeFile(input,JSON.stringify(choices));
  const run=(apply=false)=>JSON.parse(execFileSync(process.execPath,[cli,'project','bootstrap','--input',input,'--project',project,...(apply?['--apply']:[])],{encoding:'utf8'}));
  assert.equal(run().value.tooling.status,'action-required');
  assert.deepEqual((await readdir(project)).sort(),['plan.json']);
  await assert.rejects(readFile(join(project,'.unified-plugin-framework.json')));
  assert.equal(run(true).value.tooling.status,'ready');
  const before=await readFile(join(project,'.unified-plugin-framework.json'),'utf8');
  assert.equal(run(true).value.tooling.status,'ready');
  assert.equal(await readFile(join(project,'.unified-plugin-framework.json'),'utf8'),before);
  const old=JSON.parse(before);await writeFile(join(project,'.unified-plugin-framework.json'),JSON.stringify({...old,language:'pt-BR',artifactsPath:'old'}));
  assert.equal(run().value.tooling.steps.find(step=>step.step==='settings').status,'action-required');
  assert.equal(run(true).value.tooling.status,'ready');
  assert.equal(JSON.parse(await readFile(join(project,'.unified-plugin-framework.json'),'utf8')).language,'en');
});

test('bootstrap without discovery consent reports the knowledge hand-off with exit code 2',{ skip: process.platform === 'win32' }, async()=>{
  const project=await mkdtemp(join(tmpdir(),'upf-discovery-handoff-'));
  const state=await mkdtemp(join(tmpdir(),'upf-discovery-receipts-'));
  const options={encoding:'utf8',env:{...process.env,XDG_STATE_HOME:state}};
  const input=join(project,'plan.json');
  await writeFile(input,JSON.stringify({...choices,steps:['knowledge-content']}));
  const argv=[cli,'project','bootstrap','--input',input,'--project',project];
  const dry=spawnSync(process.execPath,argv,options);
  assert.equal(dry.status,0,dry.stderr);
  assert.equal(dry.stderr, '');
  const apply=spawnSync(process.execPath,[...argv,'--apply'],options);
  assert.equal(apply.status,2,apply.stderr);
  assert.match(apply.stderr, /\[project\] knowledge-content — action needed/);
  assert.match(apply.stderr, /\[setup\] Finalize setup and write report — finished with follow-up/);
  const {value}=JSON.parse(apply.stdout);
  assert.equal(value.tooling.steps[0].failure.code,'knowledge-discovery-needed');
  assert.match(value.next,/Use the project-bootstrap skill to finish setup/);
  const handoffs=[cli,'project','handoffs','--project',project];
  const runHandoffs=(...extra)=>JSON.parse(execFileSync(process.execPath,[...handoffs,...extra],options)).value;
  assert.deepEqual(runHandoffs().tasks,['knowledge-discovery']);
  const claimed=runHandoffs('--claim','knowledge-discovery');
  assert.equal(claimed.status,'claimed');
  assert.equal(runHandoffs('--task','knowledge-discovery','--finish',claimed.token).status,'not-ready');
  assert.equal(runHandoffs('--claim','knowledge-discovery').status,'busy');
  assert.equal(spawnSync(process.execPath,[...handoffs,'--claim','unrecognized'],options).status,1);
  await writeFile(value.pendingTasks,JSON.stringify({version:1,tasks:['review-setup']}));
  assert.equal(runHandoffs().status,'ignored');
  await assert.rejects(readFile(join(project,'knowledge','.upf-discovery-complete')));
});

test('review setup refuses incomplete bindings and preserves linked external configuration',{skip:process.platform==='win32'},async()=>{
  const project=await mkdtemp(join(tmpdir(),'upf-review-'));
  await mkdir(join(project,'.monolithic-code-review'));
  const path=join(project,'.monolithic-code-review','sources.json');await writeFile(path,'{}');
  assert.equal((await configureReview(project,choices)).error.code,'review-setup-needed');
  assert.equal(await readFile(path,'utf8'),'{}');
  assert.equal((await nodeToolingIO(project,choices,{claudeState:join(project,'.claude.json')}).inspect('review')()).value.status,'missing');
  assert.equal(reviewBindingsValid({knowledge:{root:'knowledge'}}),false);
  const linkedProject=await mkdtemp(join(tmpdir(),'upf-review-linked-'));
  await symlink(join(project,'.monolithic-code-review'),join(linkedProject,'.monolithic-code-review'));
  assert.equal((await configureReview(linkedProject,choices)).ok,false);
  assert.equal(await readFile(path,'utf8'),'{}');
});

test('review readiness accepts unsupported capabilities and rejects ambiguous or missing declarations',()=>{
  const scmKeys=['get_pull_request','get_pull_request_diff'];
  const trackerKeys=['fetch_work_item','fetch_parent','list_linked_artifacts'];
  const binding={kind:'path',path:'backlog/{work_item_id}*.md'};
  const section=keys=>({capabilities:Object.fromEntries(keys.map(key=>[key,binding]))});
  const full={scm:{provider:'example',...section(scmKeys)},tracker:section(trackerKeys)};
  const unsupported={scm:{provider:'none',capabilities:{},unsupported:scmKeys},tracker:{capabilities:{},unsupported:trackerKeys}};
  assert.equal(reviewBindingsValid(full),true);
  assert.equal(reviewBindingsValid(unsupported),true);
  assert.equal(reviewBindingsValid({...full,scm:{...full.scm,capabilities:{get_pull_request:binding},unsupported:['get_pull_request_diff']}}),true);
  assert.equal(reviewBindingsValid({...unsupported,tracker:{...unsupported.tracker,unsupported:trackerKeys.slice(1)}}),false);
  assert.equal(reviewBindingsValid({...full,scm:{...full.scm,unsupported:['get_pull_request']}}),false);
  assert.equal(reviewBindingsValid({...full,tracker:{...full.tracker,unsupported:'fetch_parent'}}),false);
  assert.equal(reviewBindingsValid({...full,tracker:{...full.tracker,capabilities:{...full.tracker.capabilities,fetch_parent:null},unsupported:['fetch_parent']}}),false);
});

test('v2 review bindings enforce the toolkit contract for supported and optional capabilities',async()=>{
  const project=await mkdtemp(join(tmpdir(),'upf-review-v2-'));
  await mkdir(join(project,'.monolithic-code-review'));
  const file=join(project,'.monolithic-code-review','sources.json');
  const binding={kind:'path',path:'backlog/{work_item_id}.md',access:'read',effect:'tracker.work_item.read'};
  const sources={version:2,scm:{provider:'example',capabilities:{get_pull_request:{kind:'command',program:'gh',args:['pr','view','{pull_request_id}'],access:'read',effect:'scm.pull_request.read'}},unsupported:['get_pull_request_diff','post_inline_comment']},tracker:{capabilities:{fetch_work_item:binding},unsupported:['fetch_parent','list_linked_artifacts']},knowledge:{root:'knowledge'}};
  assert.equal(reviewBindingsValid(sources),true);
  assert.equal(reviewBindingsValid({...sources,version:3}),false);
  assert.equal(reviewBindingsValid({...sources,version:'2'}),false);
  const legacy={...sources,version:1,scm:{...sources.scm,capabilities:{get_pull_request:'gh pr view'}}};
  assert.equal(reviewBindingsValid(legacy),true);
  const {version,...unversioned}=legacy;
  assert.equal(reviewBindingsValid(unversioned),true);
  assert.equal(reviewBindingsValid({...sources,scm:{...sources.scm,capabilities:{...sources.scm.capabilities,post_inline_comment:{kind:'mcp_tool',server:'github',tool:'comment',access:'write',effect:'scm.comment.create'}}}}),false);
  const invalid=[
    {...binding,access:undefined}, {...binding,effect:'tracker.artifact.read'}, {...binding,kind:'other'},
    {...binding,path:'../outside'}, {...binding,extra:true},
    {kind:'mcp_tool',server:'bad server',tool:'get',access:'read',effect:'tracker.work_item.read'},
    {kind:'command',program:'tool',args:['{unknown}'],access:'read',effect:'tracker.work_item.read'},
    {kind:'command',program:'tool',args:[],access:'read',effect:'tracker.work_item.read'},
  ];
  for(const value of invalid){
    const candidate={...sources,tracker:{...sources.tracker,capabilities:{fetch_work_item:value}}};
    assert.equal(reviewBindingsValid(candidate),false,JSON.stringify(value));
    await writeFile(file,JSON.stringify(candidate));
    assert.equal((await configureReview(project,choices)).error.code,'review-setup-needed');
    assert.equal((await nodeToolingIO(project,choices,{claudeState:join(project,'.claude.json')}).inspect('review')()).value.status,'missing');
  }
  for(const unsupported of [['get_pull_request_diff','typo'],['get_pull_request_diff','fetch_parent']])
    assert.equal(reviewBindingsValid({...sources,scm:{...sources.scm,unsupported}}),false);
  assert.equal(reviewBindingsValid({...sources,scm:{...sources.scm,capabilities:{...sources.scm.capabilities,post_summary_comment:{kind:'path',path:'comment',access:'write',effect:'scm.comment.create'}}}}),false);
  assert.equal(reviewBindingsValid({...sources,tracker:{...sources.tracker,capabilities:{...sources.tracker.capabilities,unknown:binding}}}),false);
  await writeFile(file,JSON.stringify(sources));
  assert.equal((await configureReview(project,choices)).ok,true);
  assert.equal((await nodeToolingIO(project,choices,{claudeState:join(project,'.claude.json')}).inspect('review')()).value.status,'ready');
});

test('review setup accepts unsupported capabilities through configuration and readiness checks',async()=>{
  const project=await mkdtemp(join(tmpdir(),'upf-review-unsupported-'));
  await mkdir(join(project,'.monolithic-code-review'));
  const file=join(project,'.monolithic-code-review','sources.json');
  const sources={version:2,scm:{provider:'none',capabilities:{},unsupported:['get_pull_request','get_pull_request_diff']},tracker:{capabilities:{},unsupported:['fetch_work_item','fetch_parent','list_linked_artifacts']},knowledge:{root:'knowledge'}};
  await writeFile(file,JSON.stringify(sources));
  assert.equal((await configureReview(project,choices)).ok,true);
  assert.equal((await nodeToolingIO(project,choices,{claudeState:join(project,'.claude.json')}).inspect('review')()).value.status,'ready');
  assert.deepEqual(JSON.parse(await readFile(file,'utf8')).scm.unsupported,sources.scm.unsupported);
});

test('interrupted staging cannot leave the final wrapper partial and retry can publish it',{ skip: process.platform === 'win32' }, async()=>{
  const project=await mkdtemp(join(tmpdir(),'upf-stage-'));
  const source=join(project,'source');
  assert.equal((await stageDependency(project,'fixture',source)).ok,false);
  await mkdir(join(source,'skills','one'),{recursive:true});await writeFile(join(source,'skills','one','SKILL.md'),'Original');
  const result=await stageDependency(project,'fixture',source);
  assert.equal(result.ok,true,JSON.stringify(result));
  assert.equal(await readFile(join(result.value,'source','skills','one','SKILL.md'),'utf8'),'Original');
});

test('dependency staging reports an unmanaged wrapper and preserves its files',async()=>{
  const project=await mkdtemp(join(tmpdir(),'upf-stage-preserve-'));
  const target=join(project,'.upf-tools/plugins/fixture');
  const existing=join(target,'notes.md');
  await mkdir(target,{recursive:true});
  await writeFile(existing,'user contents');
  assert.equal((await stageDependency(project,'fixture',join(project,'source'))).error.code,'unmanaged-file');
  assert.equal(await readFile(existing,'utf8'),'user contents');
});

test('active skill verification covers referenced files and ignores only the owned marker',async()=>{
  const project=await mkdtemp(join(tmpdir(),'upf-active-skill-'));
  await writeFile(join(project,'SKILL.md'),'Original');await writeFile(join(project,'reference.md'),'Rule');
  const original=readContentTree(project);
  await writeFile(join(project,'.upf-source'),'owner@version');
  assert.deepEqual(readContentTree(project),original);
  await writeFile(join(project,'reference.md'),'Edited rule');
  assert.notEqual(readContentTree(project).value,original.value);
});
test('setup writes reject stale content and preserve unrelated configuration',{ skip: process.platform === 'win32' }, async()=>{
  const project=await mkdtemp(join(tmpdir(),'upf-bootstrap-write-'));
  const path=join(project,'config','settings.txt');await mkdir(join(project,'config'));await writeFile(path,'original');
  assert.equal((await writeText(project,path,'new','stale')).error.code,'modified-file');
  assert.equal(await readFile(path,'utf8'),'original');
  assert.equal((await writeText(project,path,'new','original')).ok,true);
  assert.equal(await readFile(path,'utf8'),'new');
  assert.equal(await safePath(project,join(project,'..','outside')),false);
});
test('setup paths cannot traverse a linked directory',{skip:process.platform==='win32'},async()=>{
  const project=await mkdtemp(join(tmpdir(),'upf-bootstrap-links-'));
  const outside=await mkdtemp(join(tmpdir(),'upf-bootstrap-outside-'));
  await symlink(outside,join(project,'linked'));
  assert.equal(await safePath(project,join(project,'linked','file')),false);
  assert.equal((await writeText(project,join(project,'linked','file'),'unsafe',null)).error.code,'symlink-escape');
  await assert.rejects(readFile(join(outside,'file')));
});

test('an existing setup lock reports a busy write and preserves the file',{ skip: process.platform === 'win32' }, async()=>{
  const project=await mkdtemp(join(tmpdir(),'upf-write-busy-'));
  const path=join(project,'settings.json');
  await writeFile(path,'original');
  await writeFile(`${path}.upf.lock`,'owner');
  assert.equal((await writeText(project,path,'new','original')).error.code,'write-busy');
  assert.equal(await readFile(path,'utf8'),'original');
});

test('a killed lock owner releases its lease without deleting user files',{skip:process.platform==='win32',timeout:10000},async()=>{
  const project=await mkdtemp(join(tmpdir(),'upf-write-restart-'));
  const path=join(project,'settings.json');
  const neighbor=join(project,'settings.json.upf-user.tmp');
  const locks=join(project,'.upf-tools','write-locks');
  const key=createHash('sha256').update('settings.json').digest('hex');
  await mkdir(locks,{recursive:true,mode:0o700});
  await Promise.all([writeFile(path,'original'),writeFile(neighbor,'user contents')]);
  const child=spawn('python3',['-I','-c','import fcntl,sys,time; lock=open(sys.argv[1],"w"); fcntl.flock(lock,fcntl.LOCK_EX); print("locked",flush=True); time.sleep(30)',join(locks,key)],{stdio:['ignore','pipe','inherit']});
  const exited=once(child,'exit');
  try {
    await once(child.stdout,'data');
    assert.equal((await writeText(project,path,'new','original')).error.code,'write-busy');
    assert.equal(await readFile(path,'utf8'),'original');
  } finally {
    child.kill('SIGKILL');
    await exited;
  }
  assert.equal((await writeText(project,path,'new','original')).ok,true);
  assert.equal(await readFile(path,'utf8'),'new');
  assert.equal(await readFile(neighbor,'utf8'),'user contents');
});

test('rerun sweeps an interrupted writer temporary file with a matching receipt',{skip:process.platform==='win32',timeout:10000},async()=>{
  const project=await mkdtemp(join(tmpdir(),'upf-interrupted-write-'));
  const path=join(project,'settings.json');
  const neighbor=join(project,'settings.json.upf-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.tmp');
  const writer=fileURLToPath(new URL('../scripts/setup-write.py',import.meta.url));
  await Promise.all([writeFile(path,'original'),writeFile(neighbor,'user contents')]);
  const delayed=`import importlib.util, os, sys, time
from pathlib import Path
spec = importlib.util.spec_from_file_location("setup_writer", sys.argv[1])
writer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(writer)
def pause(*args, **kwargs):
    print("staged", flush=True)
    time.sleep(30)
os.replace = pause
writer.update(Path(sys.argv[2]).resolve(), Path(sys.argv[3]).resolve(), "new", "original")
`;
  const child=spawn('python3',['-IB','-c',delayed,writer,project,path],{stdio:['ignore','pipe','inherit']});
  const exited=once(child,'exit');
  try {
    await once(child.stdout,'data');
    assert.equal(await readFile(path,'utf8'),'original');
    assert.equal((await readdir(project)).filter(name=>name.endsWith('.tmp')).length,2);
  } finally {
    child.kill('SIGKILL');
    await exited;
  }
  assert.equal((await sweepSetupWrites(project,'python3')).ok,true);
  assert.deepEqual((await readdir(project)).filter(name=>name.endsWith('.tmp')),[neighbor.split('/').at(-1)]);
  assert.equal(await readFile(path,'utf8'),'original');
  assert.equal((await writeText(project,path,'new','original')).ok,true);
  assert.equal(await readFile(neighbor,'utf8'),'user contents');
});

test('startup moves an interrupted stage aside and preserves its contents',{skip:process.platform==='win32',timeout:10000},async()=>{
  const project=await mkdtemp(join(tmpdir(),'upf-stage-restart-'));
  const writer=fileURLToPath(new URL('../scripts/setup-write.py',import.meta.url));
  const staging=join(project,'.upf-tools','staging');
  await mkdir(staging,{recursive:true});
  const unrelated=join(staging,'unmanaged');
  await mkdir(unrelated);
  const child=spawn('python3',['-I',writer,project,'--stage'],{stdio:['pipe','pipe','inherit']});
  const exited=once(child,'exit');
  try {
    const [bytes]=await once(child.stdout,'data');
    const stage=join(staging,bytes.toString().trim());
    await writeFile(join(stage,'partial-copy.md'),'keep these bytes');
    assert.equal((await sweepSetupWrites(project,'python3')).ok,true);
    assert.equal(await readFile(join(stage,'partial-copy.md'),'utf8'),'keep these bytes');
  } finally {
    child.kill('SIGKILL');
    await exited;
  }
  assert.equal((await sweepSetupWrites(project,'python3')).ok,true);
  const entries=await readdir(staging);
  assert.equal(entries.some(name=>name.startsWith('stage-')),false);
  const moved=entries.find(name=>name.startsWith('recovered-'));
  assert.equal(await readFile(join(staging,moved,'partial-copy.md'),'utf8'),'keep these bytes');
  assert.deepEqual(await readdir(unrelated),[]);
});

test('configureKnowledge writes project-knowledge.json, creates docs/vault folders, scaffolds support files without clobbering, and rejects conflicting locators', async()=>{
  const project=await mkdtemp(join(tmpdir(),'upf-knowledge-locator-'));
  const input={...choices,knowledge:{knowledgeRoot:'Project_Knowledge',documentMode:'shared',docsRoot:'tracker',vaultRoot:'tracker'}};
  const created=await configureKnowledge(project,input);
  assert.equal(created.ok,true,JSON.stringify(created));
  assert.equal(created.value,join(project,'project-knowledge.json'));
  assert.equal((await stat(join(project,'tracker'))).isDirectory(),true);
  const locator=JSON.parse(await readFile(join(project,'project-knowledge.json'),'utf8'));
  assert.equal(locator.documentMode,'shared');
  assert.equal(locator.docsRoot,'tracker');
  assert.equal(locator.language,'en');
  assert.equal(locator.tracked,true);
  assert.match(await readFile(join(project,'Project_Knowledge','manifest.md'),'utf8'),/store_root: Project_Knowledge/);
  assert.match(await readFile(join(project,'Project_Knowledge','glossary.md'),'utf8'),/# Project Glossary/);
  assert.match(await readFile(join(project,'Project_Knowledge','QUERY_GUIDE.md'),'utf8'),/\.upf-tools\/bin\/maks/);
  await writeFile(join(project,'Project_Knowledge','glossary.md'),'custom glossary\n');
  assert.equal((await configureKnowledge(project,input)).ok,true);
  assert.equal(await readFile(join(project,'Project_Knowledge','glossary.md'),'utf8'),'custom glossary\n');
  await writeFile(join(project,'.project-knowledge.json'),JSON.stringify({schemaVersion:1,knowledgeRoot:'.project-knowledge/knowledge'}));
  const conflict=await configureKnowledge(project,input);
  assert.equal(conflict.ok,false);
  assert.match(conflict.error.message,/Conflicting knowledge locators/);
});

test('wireMaks creates the absolute project launcher without writing host hooks', async(t)=>{
  const project=await mkdtemp(join(process.platform==='win32'?homedir():tmpdir(),'upf-maks-launcher-'));
  t.after(()=>rm(project,{recursive:true,force:true}));
  const python=process.platform==='win32'?'python':'python3.12';
  assert.equal(await installedMaks(project,python),false);
  assert.equal((await wireMaks(project,python)).ok,true);
  assert.equal(await installedMaks(project,python),true);
  if(process.platform!=="win32"){
    await chmod(join(project,".upf-tools/bin/maks"),0o600);
    assert.equal(await installedMaks(project,python),false);
    assert.equal((await wireMaks(project,python)).ok,true);
    assert.equal(await installedMaks(project,python),true);
  }
  await assert.rejects(readFile(join(project,'.claude/settings.local.json')),{code:'ENOENT'});
  await assert.rejects(readFile(join(project,'.codex/hooks.json')),{code:'ENOENT'});
});

test('bmadRuntimeReady requires _bmad scripts and config when staged bmad-method ships setup.py', async()=>{
  const project=await mkdtemp(join(tmpdir(),'upf-bmad-runtime-'));
  const bmadInput={...choices,python:process.platform==='win32'?'python':'python3.12',workflows:['discovery']};
  assert.equal(await bmadRuntimeReady(project,bmadInput),true,'no staged bmad setup script yet');
  const setupScript=join(project,'.upf-tools/plugins/bmad-method/source/skills/bmad/scripts/setup.py');
  await mkdir(join(project,'.upf-tools/plugins/bmad-method/source/skills/bmad/scripts'),{recursive:true});
  await writeFile(setupScript,'# setup\n');
  assert.equal(await bmadRuntimeReady(project,bmadInput),false,'missing _bmad runtime');
  await mkdir(join(project,'_bmad/scripts'),{recursive:true});
  await Promise.all([
    writeFile(join(project,'_bmad/scripts/resolve_customization.py'),'# custom\n'),
    writeFile(join(project,'_bmad/scripts/resolve_config.py'),'# config\n'),
    writeFile(join(project,'_bmad/scripts/config_utils.py'),'# helper\n'),
    writeFile(join(project,'.upf-tools/plugins/bmad-method/source/skills/bmad/scripts/resolve_config.py'),'# config\n'),
    writeFile(join(project,'.upf-tools/plugins/bmad-method/source/skills/bmad/scripts/config_utils.py'),'# helper\n'),
    writeFile(join(project,'_bmad/config.toml'),'[core]\n'),
  ]);
  assert.equal(await bmadRuntimeReady(project,bmadInput),true,'all runtime files present');
});

test('skillDrift prefers repo-scoped project skills over unrelated global duplicates and names real drift', async()=>{
  const project=await mkdtemp(join(tmpdir(),'upf-drift-scope-'));
  const staged=join(project,'staged/review-setup');
  const repoCopy=join(project,'repo/review-setup');
  const globalCopy=join(project,'global/review-setup');
  await Promise.all([staged,repoCopy,globalCopy].map(dir=>mkdir(dir,{recursive:true})));
  await Promise.all([
    writeFile(join(staged,'SKILL.md'),'pinned skill\n'),
    writeFile(join(repoCopy,'SKILL.md'),'pinned skill\n'),
    writeFile(join(globalCopy,'SKILL.md'),'unrelated global skill\n'),
  ]);
  const discovered=[
    {name:'review-setup',path:join(globalCopy,'SKILL.md'),scope:'user',pluginId:null},
    {name:'review-setup',path:join(repoCopy,'SKILL.md'),scope:'repo',pluginId:null},
  ];
  assert.equal(skillDrift(discovered,'review-setup','monolithic-code-review-toolkit',true,staged),undefined);
  await writeFile(join(repoCopy,'SKILL.md'),'drifted repo skill\n');
  assert.deepEqual(skillDrift(discovered,'review-setup','monolithic-code-review-toolkit',true,staged),{
    name:'review-setup',
    paths:[join(repoCopy,'SKILL.md')],
    status:'modified',
  });
});

test('bootstrap holds a saved request while incomplete and applies it once after required setup',async()=>{
  const project=await mkdtemp(join(tmpdir(),'upf-bootstrap-resume-'));
  const state=await mkdtemp(join(tmpdir(),'upf-bootstrap-resume-state-'));
  const options={encoding:'utf8',env:{...process.env,XDG_STATE_HOME:state}};
  const input=join(project,'plan.json');await writeFile(input,JSON.stringify({...choices,hosts:['codex','claude']}));
  const request=join(project,'request.json');await writeFile(request,JSON.stringify({operation:'create_work_item',kind:'user_story',title:'Resume this saved request',description:'One accepted create.'}));
  const argv=[cli,'project','bootstrap','--input',input,'--project',project];
  const planned=JSON.parse(execFileSync(process.execPath,[...argv,'--resume',request],options));
  assert.equal(planned.value.request.title,'Resume this saved request');
  const items=join(project,'.unified-plugin-framework','items.json');
  await assert.rejects(readFile(items));
  const applyWith=(path)=>spawnSync(process.execPath,[...argv,'--apply','--resume',path],options);
  const first=applyWith(request);
  assert.equal(first.status,0,first.stdout);
  const applied=JSON.parse(first.stdout);
  assert.equal(applied.value.resumed.status,'completed');
  assert.deepEqual(applied.value.hosts.map(({host,status})=>[host,status]),[['codex','not-verified'],['claude','not-verified']]);
  assert.equal(applied.value.status,'not-verified');
  const originalItems=await readFile(items,'utf8');
  assert.equal(JSON.parse(originalItems).length,1);

  const laterRequest=join(project,'later-request.json');
  await writeFile(laterRequest,JSON.stringify({operation:'create_work_item',kind:'user_story',title:'New request after setup',description:'A separate create.'}));
  const later=applyWith(laterRequest);
  assert.equal(later.status,1,later.stdout);
  const refusal=JSON.parse(later.stdout);
  assert.equal(refusal.ok,false);
  assert.equal(refusal.error.code,'bootstrap-request-unverified');
  assert.match(refusal.error.recovery,/project request --input <request.json> --project <directory>/);
  const repeated=applyWith(request);
  assert.equal(repeated.status,1,repeated.stdout);
  assert.equal(JSON.parse(repeated.stdout).error.code,'bootstrap-request-unverified');
  assert.equal(await readFile(items,'utf8'),originalItems);

  const submitted=JSON.parse(execFileSync(process.execPath,[cli,'project','request','--input',laterRequest,'--project',project],options));
  assert.equal(submitted.value.status,'completed');
  assert.equal(JSON.parse(await readFile(items,'utf8')).length,2);
});

test('owned CLI can move to a new release while unmanaged or edited launchers are preserved',{ skip: process.platform === 'win32' }, async()=>{
  const project=await mkdtemp(join(tmpdir(),'upf-cli-upgrade-'));
  const first=new URL('file:///first-release/index.js');const second=new URL('file:///second-release/index.js');
  assert.equal((await wireCli(project,first)).ok,true);
  const old=await readFile(join(project,'.upf-tools/bin/agent-plugin'));
  assert.equal(await installedCli(project,first),true);
  await chmod(join(project,".upf-tools/bin/agent-plugin"),0o600);
  assert.equal(await installedCli(project,first),false);
  assert.equal((await wireCli(project,first)).ok,true);
  assert.equal(await installedCli(project,first),true);
  assert.equal(await installedCli(project,second),false);
  assert.equal((await wireCli(project,second)).ok,true);
  assert.equal(await installedCli(project,second),true);
  const bin=join(project,'.upf-tools/bin');
  const ledger=JSON.parse(await readFile(join(project,'.upf-tools/owned.json'),'utf8'));
  assert.equal(ledger.entries['.upf-tools/bin/agent-plugin'],createHash('sha256').update(await readFile(join(bin,'agent-plugin'))).digest('hex'));
  const backups=(await readdir(bin)).filter(name=>name.startsWith('agent-plugin.upf-backup-'));
  assert.equal(backups.length,1);
  assert.deepEqual(await readFile(join(bin,backups[0])),old);
  if(process.platform!=='win32') assert.equal((await stat(join(bin,backups[0]))).mode & 0o777,0o600);
  const path=join(project,'.upf-tools/bin/agent-plugin');await writeFile(path,'unmanaged');
  assert.equal((await wireCli(project,first)).ok,false);
  assert.equal(await readFile(path,'utf8'),'unmanaged');
});

test('the ownership ledger can migrate an existing valid launcher receipt',{ skip: process.platform === 'win32' }, async()=>{
  const project=await mkdtemp(join(tmpdir(),'upf-legacy-receipt-'));
  const bin=join(project,'.upf-tools/bin');
  const path=join(bin,'agent-plugin');
  const prior='previously installed launcher\n';
  await mkdir(bin,{recursive:true});
  await Promise.all([writeFile(path,prior),writeFile(`${path}.sha256`,createHash('sha256').update(prior).digest('hex'))]);
  assert.equal((await wireCli(project,new URL('file:///new-release/index.js'))).ok,true);
  const {entries}=JSON.parse(await readFile(join(project,'.upf-tools/owned.json'),'utf8'));
  assert.equal(entries['.upf-tools/bin/agent-plugin'],createHash('sha256').update(await readFile(path)).digest('hex'));
});

test('an empty local tracker is verified by read-only search without creating a work item',async()=>{
 const project=await mkdtemp(join(tmpdir(),'upf-empty-local-'));
 await writeFile(join(project,'.unified-plugin-framework.json'),JSON.stringify({schemaVersion:1,language:'en',artifactsPath:'docs',tracker:{adapter:'local',values:{}}}));
 const observed=await nodeToolingIO(project,choices,{claudeState:join(project,'.claude.json')}).inspect('tracker')();
 assert.equal(observed.ok,true,JSON.stringify(observed));assert.equal(observed.value.status,'ready');
 await assert.rejects(readFile(join(project,'.unified-plugin-framework/items.json')));
});

test('native backlog uses the accepted artifacts path without copying tracker or provider settings', {skip:process.platform==='win32'}, async()=>{
  const {configureBacklogArtifacts,inspectBacklogArtifacts}=await import('../dist/tooling-backlog.js');
  const project=await mkdtemp(join(tmpdir(),'upf-backlog-artifacts-'));
  const config=join(project,'.agile-backlog-toolkit','config.json');
  await writeFile(join(project,'.unified-plugin-framework.json'),JSON.stringify({
    schemaVersion:1,...choices.answers,
  }));
  assert.equal((await inspectBacklogArtifacts(project,choices.python)).value.kind,'configure');
  await assert.rejects(readFile(config));
  assert.equal((await configureBacklogArtifacts(project,choices.python)).ok,true);
  const bytes=await readFile(config,'utf8');
  assert.deepEqual(JSON.parse(bytes),{artifacts_path:'docs/work-items'});
  assert.equal((await inspectBacklogArtifacts(project,choices.python)).value.kind,'ready');
  assert.equal((await configureBacklogArtifacts(project,choices.python)).ok,true);
  assert.equal(await readFile(config,'utf8'),bytes);
  await writeFile(config,JSON.stringify({provider_mode:'remote',custom:{keep:true}}));
  assert.equal((await configureBacklogArtifacts(project,choices.python)).ok,true);
  assert.deepEqual(JSON.parse(await readFile(config,'utf8')),{provider_mode:'remote',custom:{keep:true},artifacts_path:'docs/work-items'});
  const conflict=JSON.stringify({artifacts_path:'different',custom:{keep:true}});
  await writeFile(config,conflict);
  assert.equal((await configureBacklogArtifacts(project,choices.python)).error.code,'backlog-artifacts-conflict');
  assert.equal(await readFile(config,'utf8'),conflict);
});

test('native backlog binding refuses linked config or artifacts directories', {skip:process.platform==='win32'}, async()=>{
  const {configureBacklogArtifacts}=await import('../dist/tooling-backlog.js');
  const project=await mkdtemp(join(tmpdir(),'upf-backlog-linked-'));
  const other=await mkdtemp(join(tmpdir(),'upf-backlog-target-'));
  const settings=join(project,'.unified-plugin-framework.json');
  await writeFile(settings,JSON.stringify({schemaVersion:1,...choices.answers,artifactsPath:'linked'}));
  await symlink(other,join(project,'linked'));
  assert.equal((await configureBacklogArtifacts(project,choices.python)).error.code,'backlog-artifacts-conflict');
  await writeFile(settings,JSON.stringify({schemaVersion:1,...choices.answers}));
  await symlink(other,join(project,'.agile-backlog-toolkit'));
  assert.equal((await configureBacklogArtifacts(project,choices.python)).ok,false);
  assert.deepEqual(await readdir(other),[]);
});

test('dependency staging upgrades an unchanged prior distribution wrapper and preserves edited wrappers',async()=>{
  const project=await mkdtemp(join(tmpdir(),'upf-stage-upgrade-'));
  const previous=join(project,'.upf-tools','distributions','0.14.8','dependencies','fixture@1');
  const next=join(project,'.upf-tools','distributions','candidate','dependencies','fixture@2');
  const target=join(project,'.upf-tools','plugins','fixture');
  await mkdir(previous,{recursive:true});await mkdir(next,{recursive:true});await mkdir(join(target,'source'),{recursive:true});
  await writeFile(join(previous,'value'),'previous');await writeFile(join(next,'value'),'next');await writeFile(join(target,'source','value'),'previous');
  await writeFile(join(project,'.upf-tools','distributions','0.14.8','distribution.json'),JSON.stringify({format:'upf-distribution/1',plugins:[{plugin:'fixture',version:'1',files:distributionFiles(previous)}]}));
  await writeFile(join(target,'upf-source.json'),JSON.stringify({source:previous,version:'1'},null,2));
  await writeFile(join(target,'source','value'),'user edit');
  const denied=await stageDependency(project,'fixture',next);
  assert.equal(denied.error.code,'modified-file');
  assert.equal(await readFile(join(target,'source','value'),'utf8'),'user edit');
  await writeFile(join(target,'source','value'),'previous');
  const updated=await stageDependency(project,'fixture',next);
  assert.equal(updated.ok,true,JSON.stringify(updated));
  assert.equal(await readFile(join(target,'source','value'),'utf8'),'next');
  assert.equal(await readFile(join(project,'.upf-tools','retired-dependencies','fixture@1','source','value'),'utf8'),'previous');
  assert.equal((await stageDependency(project,'fixture',next)).ok,true);
});

test('dependency upgrade retires exact prior source with generated Python caches; other extras stay protected',async()=>{
  const project=await mkdtemp(join(tmpdir(),'upf-stage-cache-'));
  const previous=join(project,'.upf-tools/distributions/0.14.10/dependencies/fixture@1');
  const next=join(project,'.upf-tools/distributions/0.14.11/dependencies/fixture@1');
  const target=join(project,'.upf-tools/plugins/fixture');
  const cache=join(target,'source/__pycache__');
  for(const root of [previous,next,cache])await mkdir(root,{recursive:true});
  for(const root of [previous,next,join(target,'source')])await writeFile(join(root,'worker.py'),'print("released")\n');
  await writeFile(join(project,'.upf-tools/distributions/0.14.10/distribution.json'),JSON.stringify({format:'upf-distribution/1',plugins:[{plugin:'fixture',version:'1',files:distributionFiles(previous)}]}));
  await writeFile(join(target,'upf-source.json'),JSON.stringify({source:previous,version:'1'},null,2));
  await writeFile(join(cache,'worker.cpython-310.pyc'),'generated bytes retained, not executed');
  await writeFile(join(cache,'orphan.cpython-310.pyc'),'unrecognized extra');
  assert.equal((await stageDependency(project,'fixture',next)).error.code,'modified-file');
  await rename(join(cache,'orphan.cpython-310.pyc'),join(project,'orphan.preserved'));
  await writeFile(join(cache,'notes.txt'),'user material');
  assert.equal((await stageDependency(project,'fixture',next)).error.code,'modified-file');
  await rename(join(cache,'notes.txt'),join(project,'notes.preserved'));
  await writeFile(join(target,'source/worker.py'),'edited source');
  assert.equal((await stageDependency(project,'fixture',next)).error.code,'modified-file');
  await writeFile(join(target,'source/worker.py'),'print("released")\n');
  const updated=await stageDependency(project,'fixture',next);
  assert.equal(updated.ok,true,JSON.stringify(updated));
  const prior=join(project,'.upf-tools/retired-dependencies/fixture@1/source/__pycache__/worker.cpython-310.pyc');
  assert.equal(await readFile(prior,'utf8'),'generated bytes retained, not executed');
  await assert.rejects(readFile(join(cache,'worker.cpython-310.pyc')),{code:'ENOENT'});
  assert.equal(await readFile(join(target,'source/worker.py'),'utf8'),'print("released")\n');
  assert.equal((await stageDependency(project,'fixture',next)).ok,true);
});


test('repeated retirement preserves both verified identical release wrappers and refuses a disputed backup',async()=>{
  const project=await mkdtemp(join(tmpdir(),'upf-stage-repeat-'));
  const tools=join(project,'.upf-tools');
  const previous=join(tools,'distributions','0.15.5-dev.8','dependencies','fixture@1');
  const earlier=join(tools,'distributions','0.15.5-dev.6','dependencies','fixture@1');
  const next=join(tools,'distributions','0.15.5-dev.9','dependencies','fixture@2');
  const target=join(tools,'plugins','fixture');
  const backup=join(tools,'retired-dependencies','fixture@1');
  for (const root of [previous,earlier,next,join(target,'source/__pycache__'),join(backup,'source/__pycache__')]) await mkdir(root,{recursive:true});
  for (const root of [previous,earlier,join(target,'source'),join(backup,'source')]) await writeFile(join(root,'worker.py'),'print("released")\n');
  await writeFile(join(next,'worker.py'),'print("new release")\n');
  for (const root of [previous,earlier]) await writeFile(join(root,'../..','distribution.json'),JSON.stringify({format:'upf-distribution/1',plugins:[{plugin:'fixture',version:'1',files:distributionFiles(root)}]}));
  const oldMarker=JSON.stringify({source:previous,version:'1'});
  const retiredMarker=JSON.stringify({source:earlier,version:'1'});
  await writeFile(join(target,'upf-source.json'),oldMarker);
  await writeFile(join(backup,'upf-source.json'),retiredMarker);
  const cache='source/__pycache__/worker.cpython-310.pyc';
  await writeFile(join(target,cache),'current generated cache');
  await writeFile(join(backup,cache),'earlier generated cache');
  await writeFile(join(backup,'source/worker.py'),'disputed archive');
  assert.equal((await stageDependency(project,'fixture',next)).error.code,'modified-file');
  assert.equal(await readFile(join(target,'upf-source.json'),'utf8'),oldMarker);
  assert.equal(await readFile(join(backup,'source/worker.py'),'utf8'),'disputed archive');
  // Even a verified archive with different released bytes is not equivalent.
  await writeFile(join(earlier,'worker.py'),'print("other release")\n');
  await writeFile(join(backup,'source/worker.py'),'print("other release")\n');
  const oldDistribution=join(earlier,'../..','distribution.json');
  await writeFile(oldDistribution,JSON.stringify({format:'upf-distribution/1',plugins:[{plugin:'fixture',version:'1',files:distributionFiles(earlier)}]}));
  assert.equal((await stageDependency(project,'fixture',next)).error.code,'modified-file');
  assert.equal(await readFile(join(backup,'source/worker.py'),'utf8'),'print("other release")\n');
  await writeFile(join(earlier,'worker.py'),'print("released")\n');
  await writeFile(join(backup,'source/worker.py'),'print("released")\n');
  await writeFile(oldDistribution,JSON.stringify({format:'upf-distribution/1',plugins:[{plugin:'fixture',version:'1',files:distributionFiles(earlier)}]}));
  const updated=await stageDependency(project,'fixture',next);
  assert.equal(updated.ok,true,JSON.stringify(updated));
  assert.equal(await readFile(join(target,'source/worker.py'),'utf8'),'print("new release")\n');
  assert.equal(await readFile(join(backup,'upf-source.json'),'utf8'),retiredMarker);
  assert.equal(await readFile(join(backup,cache),'utf8'),'earlier generated cache');
  const names=await readdir(join(tools,'retired-dependencies'));
  const repeated=names.filter(name=>name.startsWith('fixture@1.repeat-'));
  assert.equal(repeated.length,1);
  const retained=join(tools,'retired-dependencies',repeated[0]);
  assert.equal(await readFile(join(retained,'upf-source.json'),'utf8'),oldMarker);
  assert.equal(await readFile(join(retained,cache),'utf8'),'current generated cache');
  assert.equal((await stageDependency(project,'fixture',next)).ok,true);
});
