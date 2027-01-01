// Artifact-only integration check: the same installer, CLI, bootstrap staging and payload installer users receive.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync,spawn,spawnSync} from 'node:child_process';
import {cp,mkdir,mkdtemp,readdir,readFile,writeFile,rename,rm} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {REVIEW_VERSION} from '../dist/tooling-review-runtime-pin.js';
const output=resolve(process.argv[2] ?? 'release-assets');
const version=process.env.UPF_RELEASE_VERSION ?? '0.0.0-dev';
const project=await mkdtemp(join(tmpdir(),'upf-artifact-project-'));
const planFields={python:process.env.PYTHON ?? 'python3.12',workflows:['code-review','discovery','project-tracking','continuity','implementation','knowledge'],pluginRoots:[],steps:['cli'],knowledge:{knowledgeRoot:'knowledge',documentMode:'shared',docsRoot:'docs',vaultRoot:'docs'}};
const hosts=['codex','claude'];
const multiHostPlan={...planFields,hosts};
const legacyPlan={...planFields,host:'codex'};
const launchArgs=(target)=>['--version',version,'--source',join(output,'unified-plugin-framework-'+version+'.tar.gz'),'--project',target,'--python',planFields.python];
const installArgs=(target,input)=>[join(output,'install.mjs'),...launchArgs(target),'--input',input];
const install=(target,input)=>JSON.parse(execFileSync(process.execPath,installArgs(target,input),{encoding:'utf8',maxBuffer:16*1024*1024}));
// The packaged launcher and bootstrap child run as separate processes.
const installWithBootstrapProbe=async (probe,accelerate=false)=>{
 const target=await mkdtemp(join(tmpdir(),'upf-artifact-bootstrap-probe-'));
 const plan=join(target,'plan.json');
 const preload=join(target,'bootstrap-probe.mjs');
 const probeReceipt=join(target,'bootstrap-probe.reached');
 const descendantPid=join(target,'bootstrap-probe.descendant');
 await writeFile(plan,JSON.stringify(multiHostPlan));
 await writeFile(preload,`
  const entry=process.argv[1]?.replaceAll('\\\\','/');
  if (${accelerate} && entry?.endsWith('/install.mjs')) {
   const schedule=setTimeout;
   globalThis.setTimeout=(callback,delay,...args)=>schedule(callback,delay===15*60_000?2500:delay,...args);
  }
  if (entry?.endsWith('/dist/installer-bootstrap-child.js')) {
   process.getBuiltinModule('node:fs').writeFileSync(${JSON.stringify(probeReceipt)},'reached');
   process.stderr.write('Bootstrap probe reached.\\n');
   ${probe}
  }
 `);
 const result=spawnSync(process.execPath,installArgs(target,plan),{
  encoding:'utf8',maxBuffer:16*1024*1024,timeout:35_000,
  env:{...process.env,UPF_TEST_DESCENDANT:descendantPid,UPF_TEST_LATE_REPORT:join(target,'bootstrap-probe.late'),NODE_OPTIONS:[process.env.NODE_OPTIONS,'--import='+pathToFileURL(preload).href].filter(Boolean).join(' ')},
 });
 assert.ifError(result.error);
 assert.equal(await readFile(probeReceipt,'utf8'),'reached');
 assert.doesNotMatch(result.stderr,/Bootstrap probe reached\./,'raw worker stderr is not a human progress channel');
 return {target,result};
};
const silent=await installWithBootstrapProbe('process.stdout.write=()=>true;');
assert.equal(silent.result.status,0,silent.result.stderr);
const silentReport=JSON.parse(silent.result.stdout);
assert.equal(silentReport.ok,true);
assert.equal(silentReport.result.value.project.status,'ready');
const interrupted=await installWithBootstrapProbe("process.kill(process.pid,'SIGTERM');");
assert.equal(interrupted.result.status,1,interrupted.result.stderr);
const logs=join(interrupted.target,'.upf-tools','logs');
const [log]=await readdir(logs);
assert.match(log,/^run-.*\.jsonl$/);
assert.equal(interrupted.result.stderr.trimEnd().split('\n').at(-1),`Setup stopped before returning a report. Log: ${join(logs,log)}`);
const assertBootstrapFailure=({result},message)=>{
 const report=JSON.parse(result.stdout);
 assert.equal(result.status,1,result.stderr);
 assert.equal(report.ok,false);
 assert.equal(report.result,null);
 assert.equal(report.exitCode,1);
 assert.equal(typeof report.log,'string');
 assert.match(result.stderr,message);
};
assertBootstrapFailure(interrupted,/Setup stopped before returning a report/);
assert.equal(JSON.parse(interrupted.result.stdout).log,join(logs,log));
const missing=await installWithBootstrapProbe('process.exit(0);');
const malformed=await installWithBootstrapProbe(`
 process.getBuiltinModule('node:fs').writeFileSync(process.argv[2],JSON.stringify({ok:true,value:{status:'ready',tooling:{steps:[]}}}));
 process.exit(0);
`);
assertBootstrapFailure(missing,/unreadable result/);
assertBootstrapFailure(malformed,/unreadable result/);
const timedOut=await installWithBootstrapProbe(`
 process.once('SIGTERM',()=>{
  process.getBuiltinModule('node:fs').writeFileSync(process.argv[2],${JSON.stringify(JSON.stringify(silentReport.result))});
  process.getBuiltinModule('node:fs').writeFileSync(process.env.UPF_TEST_LATE_REPORT,'late report');
  process.stderr.write('Bootstrap probe wrote a late report.\\n');
  process.exit(0);
 });
 setInterval(()=>{},5000);
 await new Promise(()=>{});
`,true);
assert.equal(await readFile(join(timedOut.target,'bootstrap-probe.late'),'utf8'),'late report');
assert.doesNotMatch(timedOut.result.stderr,/Bootstrap probe wrote a late report\./);
assertBootstrapFailure(timedOut,/Setup timed out before returning a report/);
const lingeringPipe=await installWithBootstrapProbe(`
 const worker=process.getBuiltinModule('node:child_process').spawn(process.execPath,
  ['-e',"setTimeout(()=>require('node:fs').writeFileSync(process.argv[1],'finished'),20000)",process.env.UPF_TEST_DESCENDANT+'.done'],
  {stdio:['ignore','inherit','ignore'],detached:true});
 process.getBuiltinModule('node:fs').writeFileSync(process.env.UPF_TEST_DESCENDANT,String(worker.pid));
 worker.unref();
 process.on('SIGTERM',()=>{});
 setInterval(()=>{},5000);
 await new Promise(()=>{});
`,true);
const descendant=Number(await readFile(join(lingeringPipe.target,'bootstrap-probe.descendant'),'utf8'));
try {
 // If the launcher's new stdout pipe was left open, exec would not return until its holder quit.
 await assert.rejects(readFile(join(lingeringPipe.target,'bootstrap-probe.descendant.done')),{code:'ENOENT'});
 assertBootstrapFailure(lingeringPipe,/Setup timed out before returning a report/);
} finally {
 try {process.kill(descendant,'SIGKILL');} catch(error){if(error.code!=='ESRCH')throw error;}
}

const input=join(project,'plan.json');await writeFile(input,JSON.stringify(multiHostPlan));
assert.equal(install(project,input).ok,true);
const invalidInput=join(project,'invalid-plan.json');await writeFile(invalidInput,'{}');
assert.throws(()=>execFileSync(process.execPath,installArgs(project,invalidInput),{encoding:'utf8',stdio:'pipe'}),error=>error.stdout.includes('invalid-bootstrap'));
assert.equal(install(project,input).ok,true);
const legacyProject=await mkdtemp(join(tmpdir(),'upf-artifact-legacy-'));
const legacyInput=join(legacyProject,'plan.json');await writeFile(legacyInput,JSON.stringify(legacyPlan));
assert.equal(install(legacyProject,legacyInput).ok,true);
// Use the shipped launcher and real bootstrap. The injected picker supplies only already accepted choices.
const {main: launch}=await import(pathToFileURL(join(output,'install.mjs')).href);
const interactive=async(target,selection,extra=[])=>{
 const stdout=[];const stderr=[];
 const isolatedState=`${target}-state`;
 const code=await launch([...launchArgs(target),...extra],{
  cwd:()=>target,env:{...process.env,XDG_STATE_HOME:isolatedState,CLAUDE_CONFIG_DIR:join(target,'claude-home')},
  nodeVersion:process.versions.node,platform:process.platform,stdinIsTTY:true,stdoutIsTTY:true,
  execFileSync,spawn,spawnSync,now:Date.now,sleep:ms=>new Promise(resolve=>setTimeout(resolve,ms)),
  writeStdout:line=>stdout.push(line),writeStderr:line=>stderr.push(line),wizard:async()=>selection,
 });
 assert.deepEqual(stdout,[],'interactive output must not append JSON');
 return {code,text:stderr.join('').trimEnd()};
};
const fixture=()=>mkdtemp(join(tmpdir(),'upf-artifact-receipt-'));
const pick=(target,plan)=>({ok:true,value:{project:target,plan}});
const cleanProject=await fixture();
const clean=await interactive(cleanProject,pick(cleanProject,{...multiHostPlan,steps:['cli']}));
assert.equal(clean.code,0,clean.text);
assert.match(clean.text,/selected checks passed/);
assert.doesNotMatch(clean.text,/Installation checks passed:/);
const wizardProject=await fixture();
const selected={...multiHostPlan,workflows:['code-review'],steps:['cli','skills','dependencies','host-discovery','review']};
const pending=await interactive(wizardProject,pick(wizardProject,selected));
assert.equal(pending.code,2,pending.text);
assert.match(pending.text,/Installation checks passed: Codex, Claude Code/);
assert.match(pending.text,/Needs setup in your next session: code review/);
assert.equal(pending.text.match(/Use the project-bootstrap skill to finish setup/g)?.length,1);
assert.match(pending.text,/Next: Open a new Codex or Claude Code session [^\n]+$/);
const strict=await interactive(wizardProject,pick(wizardProject,selected),['--strict']);
assert.equal(strict.code,1,strict.text);
assert.match(strict.text,/setup needs attention/);

// Finish the pending review setup against the actual bundled owner sources.
// Registration is verified here, not a live host trust or provider operation.
await mkdir(join(wizardProject,'.monolithic-code-review'),{recursive:true});
await writeFile(join(wizardProject,'.monolithic-code-review/sources.json'),JSON.stringify({version:2,
 scm:{provider:'local',capabilities:{},unsupported:['get_pull_request','get_pull_request_diff']},
 tracker:{capabilities:{},unsupported:['fetch_work_item','fetch_parent','list_linked_artifacts']},
 knowledge:{root:planFields.knowledge.knowledgeRoot,committed:false},
}));
const reviewSettings=join(wizardProject,'.monolithic-code-review/sources.json');
const unchanged=await readFile(reviewSettings,'utf8');
const needsQuota=await interactive(wizardProject,pick(wizardProject,selected));
assert.match(needsQuota.text,/Needs setup in your next session: code review/);
assert.equal(await readFile(reviewSettings,'utf8'),unchanged);
await assert.rejects(readFile(join(wizardProject,'.codex/mcrt-codex-review-adapter-install.json')),{code:'ENOENT'});
// Test operator selects 95 explicitly through the native owner installer.
const ownerSetup=spawnSync(planFields.python,['-B','-I',join(wizardProject,'.upf-tools','native-review-toolkit',REVIEW_VERSION,'adapters','codex','install_codex_adapter.py'),'--scope','project','--project',wizardProject,'--quota-used-threshold','95'],{encoding:'utf8'});
assert.equal(ownerSetup.status,0,ownerSetup.stderr);
const nativeReview=await interactive(wizardProject,pick(wizardProject,selected));
assert.equal(nativeReview.code,0,nativeReview.text);
const nativeReceipt=(host,name)=>readFile(join(wizardProject,host==='codex'?'.codex':'.claude',name),'utf8').then(JSON.parse);
assert.equal((await nativeReceipt('codex','mcrt-codex-review-adapter-install.json')).schema_version,2);
assert.equal((await nativeReceipt('claude','mcrt-claude-review-adapter-install.json')).schema_version,2);
const mcrtKnowledge=await nativeReceipt('codex','mcrt-knowledge-adapter-install.json');
assert.equal(mcrtKnowledge.schema_version,2);
assert.equal(mcrtKnowledge.knowledge_root,join(wizardProject,planFields.knowledge.knowledgeRoot));
assert.equal(mcrtKnowledge.entry.args[0],join(wizardProject,'.upf-tools','native-review-toolkit',REVIEW_VERSION,'adapters','knowledge','mcrt_knowledge_mcp.py'));


// Exercise the actual first-session knowledge commands before rerunning the packaged installer.
const knowledgeProject=await fixture();
const knowledgePlan=join(knowledgeProject,'plan.json');
await writeFile(knowledgePlan,JSON.stringify({
 ...planFields,hosts:['codex'],workflows:['knowledge','continuity'],
 answers:{language:'en',artifactsPath:'docs/work-items',tracker:{adapter:'local',values:{}}},
 steps:undefined,consent:{headlessDiscovery:false},
}));
await writeFile(join(knowledgeProject,'README.md'),'# Trail Notes\n\nFormats walking journal labels.\n');
await mkdir(join(knowledgeProject,'.monolithic-code-review'));
await writeFile(join(knowledgeProject,'.monolithic-code-review/sources.json'),JSON.stringify({version:2,
 scm:{provider:'none',capabilities:{},unsupported:['get_pull_request','get_pull_request_diff']},
 tracker:{capabilities:{},unsupported:['fetch_work_item','fetch_parent','list_linked_artifacts']},
 knowledge:{root:planFields.knowledge.knowledgeRoot},
}));
const knowledgeEnv={...process.env,XDG_STATE_HOME:await fixture(),PYTHONDONTWRITEBYTECODE:'',PYTHONPYCACHEPREFIX:''};
const knowledgeInstall=()=>spawnSync(process.execPath,installArgs(knowledgeProject,knowledgePlan),{encoding:'utf8',env:knowledgeEnv});
const firstKnowledgeInstall=knowledgeInstall();
assert.equal(firstKnowledgeInstall.status,2,firstKnowledgeInstall.stderr);
assert.deepEqual(JSON.parse(firstKnowledgeInstall.stdout).result.value.handoffs.toSorted(),['continuity-setup','knowledge-discovery']);
assert.match(firstKnowledgeInstall.stderr,/Needs setup in your next session: project knowledge, session continuity/);

const launchKnowledge=(subcommand,args=[],env=knowledgeEnv)=>spawnSync(process.execPath,[
 join(knowledgeProject,'.upf-tools/bin/maks'),subcommand,'--project',knowledgeProject,...args,
],{cwd:knowledgeProject,encoding:'utf8',env});
const curated=launchKnowledge('curate',[
 '--unit','identity/purpose','--fact-id','formatting','--title','Trail Notes purpose','--tier','1',
 '--type','identity','--area','Trail Notes','--read-when','Checking walking journal label behavior',
 '--text','Trail Notes formats walking journal labels.','--owner','store','--direction','stated',
 '--origin','repository','--source','README.md','--event','initial-discovery','--if-version','new','--verify-sources',
]);
assert.equal(curated.status,0,curated.stderr);
const knowledgeSession=['--session','artifact-launcher'];
const oriented=launchKnowledge('orient',knowledgeSession);
assert.equal(oriented.status,0,oriented.stderr);
assert.match(JSON.parse(oriented.stdout).query_command,/^node \.upf-tools\/bin\/maks find /);
const blocked=launchKnowledge('gate',[...knowledgeSession,'--action','Bash','--target','git status']);
assert.equal(blocked.status,2,blocked.stderr);
assert.match(JSON.parse(blocked.stdout).suggested_command,/^node \.upf-tools\/bin\/maks find /);
assert.match(blocked.stderr,/node \.upf-tools\/bin\/maks find /);
const found=launchKnowledge('find',[...knowledgeSession,'walking journal labels']);
assert.equal(found.status,0,found.stderr);
assert.equal(JSON.parse(found.stdout).hits[0].unit_id,'identity/purpose');
const allowed=launchKnowledge('gate',[...knowledgeSession,'--action','Bash','--target','git status']);
assert.equal(allowed.status,0,allowed.stderr);
assert.equal(JSON.parse(allowed.stdout).reason,'observed_query');

const noScratch=await fixture();
await writeFile(join(noScratch,'sitecustomize.py'),`import tempfile
def unavailable():
    raise FileNotFoundError("No usable temporary directory")
tempfile.gettempdir = unavailable
`);
const readOnlyEnv={...knowledgeEnv,PYTHONPATH:noScratch};
const readOnlySession=['--session','artifact-read-only'];
const readOnlyFind=launchKnowledge('find',[...readOnlySession,'walking journal labels'],readOnlyEnv);
assert.equal(readOnlyFind.status,0,readOnlyFind.stderr);
assert.equal(JSON.parse(readOnlyFind.stdout).hits[0].unit_id,'identity/purpose');
assert.deepEqual(JSON.parse(readOnlyFind.stdout).query_observation,{status:"deferred",reason:"scratch-unwritable"});
await writeFile(join(noScratch,'sitecustomize.py'),`from errno import EACCES
from pathlib import Path
original_mkdir = Path.mkdir
def mkdir(path, *args, **kwargs):
    if path.name == "maks-gate":
        raise PermissionError(EACCES, "Session scratch is not writable", str(path))
    return original_mkdir(path, *args, **kwargs)
Path.mkdir = mkdir
`);
const readOnlyFetch=launchKnowledge('fetch',[...readOnlySession,'identity/purpose'],readOnlyEnv);
assert.equal(readOnlyFetch.status,0,readOnlyFetch.stderr);
assert.match(readOnlyFetch.stdout,/Trail Notes formats walking journal labels/);
assert.deepEqual(JSON.parse(readOnlyFetch.stdout).query_observation,{status:"deferred",reason:"scratch-unwritable"});
const gateAfterReadOnly=launchKnowledge('gate',[...readOnlySession,'--action','Bash','--target','git status']);
assert.equal(gateAfterReadOnly.status,2,gateAfterReadOnly.stderr);
assert.equal(JSON.parse(gateAfterReadOnly.stdout).reason,'query_required');
// A real MAKS read without writable scratch is not permission to skip the gate.
// Replay the documented Codex completion event through the installed owner hook.
const ownerHooks=JSON.parse(await readFile(join(knowledgeProject,'.codex/hooks.json'),'utf8')).hooks;
const observe=ownerHooks.PostToolUse.flatMap(group=>group.hooks).find(hook=>hook.command.includes(' observe-query --launcher '));
assert.ok(observe,'native MAKS post-tool observer installed');
const queryCommand=`node .upf-tools/bin/maks find --project "${knowledgeProject}" --session artifact-read-only "walking journal labels"`;
const postEvent={hook_event_name:'PostToolUse',tool_name:'Bash',session_id:'artifact-read-only',cwd:knowledgeProject,tool_input:{command:queryCommand},tool_response:readOnlyFind.stdout};
const observeResult=spawnSync( 'bash',['-c',observe.command],{cwd:knowledgeProject,input:JSON.stringify(postEvent),env:knowledgeEnv,encoding:'utf8'});
assert.equal(observeResult.status,0,observeResult.stderr);
const observedGate=launchKnowledge('gate',[...readOnlySession,'--action','Bash','--target','git status']);
assert.equal(observedGate.status,0,observedGate.stderr);
assert.equal(JSON.parse(observedGate.stdout).reason,'observed_query');


const knowledgeTools=join(knowledgeProject,'.upf-tools');
const bytecode=(await readdir(knowledgeTools,{recursive:true,withFileTypes:true}))
 .filter(entry=>entry.isFile() && entry.name.endsWith('.pyc'));
assert.deepEqual(bytecode,[],'knowledge commands must not write Python bytecode inside installed tooling');
const settingsPath=join(knowledgeProject,'.unified-plugin-framework.json');
const settings=JSON.parse(await readFile(settingsPath,'utf8'));
await writeFile(settingsPath,JSON.stringify({...settings,continuity:{journalRoot:'docs/sessions',sourceRoots:['legacy']}}));
const knowledgeRerun=knowledgeInstall();
assert.equal(knowledgeRerun.status,0,knowledgeRerun.stderr);
assert.deepEqual(JSON.parse(knowledgeRerun.stdout).result.value.handoffs,[]);
assert.equal(JSON.parse(knowledgeRerun.stdout).result.value.optionalHandoff,false,'no notes means no first-session offer');
const assertNoJournal=()=>assert.rejects(readdir(join(knowledgeProject,'docs/sessions')),{code:'ENOENT'});
await assertNoJournal();

await mkdir(join(knowledgeProject,'legacy'));
await writeFile(join(knowledgeProject,'legacy/notes.md'),'# Decisions\n- Keep the walking journal labels\n');
const withEvidence=knowledgeInstall();
assert.equal(withEvidence.status,0,withEvidence.stderr);
assert.equal(JSON.parse(withEvidence.stdout).result.value.optionalHandoff,true);
const runOnboarding=(args)=>JSON.parse(execFileSync(process.execPath,[join(knowledgeTools,'bin/agent-plugin'),...args],
 {cwd:knowledgeProject,encoding:'utf8',env:knowledgeEnv}));
const claimOffer=()=>runOnboarding(['project','handoffs','--claim','reconciliation-offer']).value;
const offered=claimOffer();
assert.equal(offered.status,'claimed');
assert.equal(claimOffer().status,'busy','an active offer cannot be claimed by another chat');
const onboardingInputs=await fixture();
const onboardingRequest=join(onboardingInputs,'preview.json');
await writeFile(onboardingRequest,JSON.stringify({chat:'first-run-chat',python:planFields.python}));
const onboardingPreview=()=>runOnboarding(['reconcile','preview','--input',onboardingRequest]);
assert.equal(onboardingPreview().eligibility,'applicable');
await assertNoJournal();
assert.equal(runOnboarding(['project','handoffs','--task','reconciliation-offer','--finish',offered.token]).value.status,'done');
assert.equal(claimOffer().status,'ready','a completed or skipped offer is shown only once');
await assertNoJournal();
assert.equal(onboardingPreview().eligibility,'applicable','the on-demand preview remains available after onboarding');
await assertNoJournal();
await writeFile(join(knowledgeTools,'distributions',version,'LICENSE'),'edited packaged content');
const integrityFailure=knowledgeInstall();
assert.equal(integrityFailure.status,1,integrityFailure.stderr);
assert.match(integrityFailure.stderr,/Existing distribution differs from this verified release/);

const mixedProject=await fixture();
await mkdir(join(mixedProject,'.codex'));
const conflict=join(mixedProject,'.codex/config.toml');
await writeFile(conflict,'[broken');
const mixed=await interactive(mixedProject,pick(mixedProject,{...selected,consent:{codexQuestions:true}}));
assert.equal(mixed.code,1,mixed.text);
assert.match(mixed.text,/Installation checks passed: Claude Code/);
assert.match(mixed.text,/Installation checks incomplete: Codex/);
assert.match(mixed.text,/Kept \.codex\/config\.toml unchanged\./);
assert.equal(await readFile(conflict,'utf8'),'[broken');
const canceledProject=await fixture();
const canceled=await interactive(canceledProject,{ok:false,error:{message:'Installation canceled.',recovery:'Rerun when ready.'}});
assert.equal(canceled.code,1,canceled.text);
assert.match(canceled.text,/Preparing the UPF installer/);
assert.doesNotMatch(canceled.text,/checksum|elapsed|ETA unavailable/);
assert.deepEqual(await readdir(canceledProject),[],'cancellation must not activate a distribution or start a worker');
assert.match(canceled.text,/(?:^|\n)Installation canceled\. Rerun when ready\.$/);
assert.doesNotMatch(canceled.text,/Setting up UPF|Acquire setup lock/);
const unattended=spawnSync(process.execPath,[join(output,'install.mjs'),...launchArgs(canceledProject)],{encoding:'utf8'});
assert.equal(unattended.status,1);
assert.equal(JSON.parse(unattended.stdout).outcome,'needs-input');

const root=join(project,'.upf-tools/distributions',version);
for (const retired of ['packages/cli/scripts/codex-continuity.py','packages/cli/scripts/native-codex-gateway.py',
 'packages/cli/dist/project-server.js','packages/cli/dist/tooling-claude-mcp.js']) {
 await assert.rejects(readFile(join(root,retired)),{code:'ENOENT'});
}
const markdownBoard=join(root,'packages/cli/scripts/markdown-board');
const markdownBoardHelp=execFileSync(planFields.python,['-B',join(markdownBoard,'run-markdown-board.py'),'--help'],{encoding:'utf8'});
assert.match(markdownBoardHelp,/--import-preview/);
assert.match(await readFile(join(markdownBoard,'requirements.txt'),'utf8'),/^PyYAML==\S+/m);
const importFromArchive=path=>import(pathToFileURL(join(root,path)).href);
const load=name=>importFromArchive('packages/cli/dist/'+name+'.js');
await Promise.all(['installer-wizard','install-report','installer-picker'].map(name=>importFromArchive('packages/cli/scripts/'+name+'.mjs')));
await Promise.all(['install-log','tooling-bootstrap','tooling-command','tooling-handoffs','tooling-recovery'].map(load));
const {parseBootstrap,forHost}=await load('tooling-input');
const parsed=parseBootstrap(multiHostPlan);
const legacy=parseBootstrap(legacyPlan);
assert.equal(parsed.ok,true,JSON.stringify(parsed));
assert.equal(legacy.ok,true,JSON.stringify(legacy));
assert.deepEqual(parsed.value.hosts,hosts);
assert.deepEqual(legacy.value.hosts,['codex']);
const plans=parsed.value.hosts.map(name=>forHost(parsed.value,name));
const [plan]=plans;
assert.deepEqual(plan.reviewHosts,['codex','claude']);
assert.deepEqual(forHost(legacy.value,'codex'),{...plan,reviewHosts:['codex']});
const host=await load('tooling-host');const runtime=await load('tooling-runtime');
const denied={fetch:async()=>assert.fail('An installed distribution must never fetch plugin repositories')};
await Promise.all(plans.map(async hostPlan=>{
 const pending=await host.pendingSources(project,hostPlan);
 assert.equal(pending.ok,true,JSON.stringify(pending));
 assert.deepEqual(pending.value,[],hostPlan.host);
}));
const {HOST_NAMES}=await load('host-names');
const {HOSTS}=await load('host-table');
const servedSkills=async name=>{
 assert.equal((await runtime.installSkills(project,name)).ok,true,name);
 assert.equal(await runtime.installedSkills(project,name),true,name);
 const folder=await HOSTS[name].skillsFolder(project);
 assert.equal(folder.ok,true,name);
 const served=host.frameworkSkills(name).map(({name})=>({name,path:join(folder.value,name,'SKILL.md'),scope:'repo'}));
 assert.equal(served.some(({name})=>name==='implement-work'),false,name);
 assert.equal(served.some(({name})=>name==='continuity-reconcile'),true,`${name}: reconciliation skill is in the installed host inventory`);
 assert.equal(await host.frameworkSkillsMatch(served,name),true,name);
 assert.equal(await host.frameworkSkillsMatch(served.slice(1),name),false,`${name}: a framework skill the host does not serve is not ready`);
 const cached=join(await mkdtemp(join(tmpdir(),'upf-cached-')),'skill');
 await cp(dirname(served[0].path),cached,{recursive:true});await writeFile(join(cached,'SKILL.md'),'earlier release');
 assert.equal(await host.frameworkSkillsMatch([{...served[0],path:join(cached,'SKILL.md')},...served.slice(1)],name),false,`${name}: a stale cached framework skill is not ready`);
};
// Distribution itself must be a directly loadable Agent Plugins v1.0.0 package with pre-assembled skills (zero raw placeholders).
const distSkill=await readFile(join(root,'skills/discover-quick/SKILL.md'),'utf8');
assert.equal(/\{\{[a-z]+\}\}/.test(distSkill),false,'distribution skills must be pre-assembled without raw template placeholders');
const reconcileSkill=await readFile(join(root,'skills/continuity-reconcile/SKILL.md'),'utf8');
assert.match(reconcileSkill,/name: continuity-reconcile/);
assert.match(reconcileSkill,/reconcile preview --input <absolute-request-path>/);
assert.match(reconcileSkill,/reconcile apply --input <absolute-proposal-path>/);
const distManifest=JSON.parse(await readFile(join(root,'plugin.json'),'utf8'));
assert.equal(distManifest.version,version,'distribution plugin.json version must match release version');
await HOST_NAMES.reduce((previous,name)=>previous.then(()=>servedSkills(name)),Promise.resolve());
const stageHost=async hostPlan=>{
 const staged=await host.stageDependencies(project,hostPlan,denied);
 assert.equal(staged.ok,true,JSON.stringify(staged));
 assert.equal(host.stagedBindings(project,hostPlan).ok,true,hostPlan.host);
};
await plans.reduce((previous,hostPlan)=>previous.then(()=>stageHost(hostPlan)),Promise.resolve());
assert.equal((await host.stageDependencies(project,plan,denied)).ok,true);
const manifest=JSON.parse(await readFile(join(root,'distribution.json'),'utf8'));
assert.deepEqual(manifest.plugins.map(({plugin})=>plugin).sort(),
 distManifest.extensions['io.github.monolith-inc.upf'].onboardedPlugins.map(({name})=>name).sort());
const knowledgeDependency=manifest.plugins.find(({plugin})=>plugin==='monolithic-agent-knowledge-store');
assert.ok(knowledgeDependency);
assert.equal((await readFile(join(root,'dependencies',`monolithic-agent-knowledge-store@${knowledgeDependency.version}`,'scripts/query.py'),'utf8')).includes('Standalone stdlib Python 3.12+ CLI'),true);
assert.equal((await readFile(join(root,'dependencies',`monolithic-code-review-toolkit@${REVIEW_VERSION}`,'LICENSE'),'utf8')).length>0,true);
// Exercise the packaged CLI with its pinned dependency in an isolated checkout.
const reconcileProject=await mkdtemp(join(tmpdir(),'upf-reconcile-installed-'));
const reconcileInputs=await mkdtemp(join(tmpdir(),'upf-reconcile-inputs-'));
const continuityDependency=manifest.plugins.find(({plugin})=>plugin==='agent-continuity');
assert.ok(continuityDependency);
const continuity=join(root,'dependencies',`agent-continuity@${continuityDependency.version}`);
assert.equal((await readFile(join(continuity,'skills/session-continue/scripts/session.py'),'utf8')).length>0,true);
await cp(continuity,join(reconcileProject,'.upf-tools/plugins/agent-continuity/source'),{recursive:true});
await writeFile(join(reconcileProject,'.unified-plugin-framework.json'),JSON.stringify({schemaVersion:1,language:'en',artifactsPath:'docs',tracker:{adapter:'local',values:{}},continuity:{journalRoot:'sessions',sourceRoots:['notes']}}));
await mkdir(join(reconcileProject,'notes'));
await writeFile(join(reconcileProject,'notes/history.md'),'# Decisions\n- Keep the local release qualification choice\n');
const sourceHash=createHash('sha256').update(await readFile(join(reconcileProject,'notes/history.md'))).digest('hex');
const packagedRuntime=await importFromArchive('packages/cli/dist/tooling-runtime.js');
assert.equal((await packagedRuntime.wireCli(reconcileProject)).ok,true);
const launcher=join(reconcileProject,'.upf-tools/bin/agent-plugin');
const runReconcile=(args)=>JSON.parse(execFileSync(process.execPath,[launcher,...args],{cwd:reconcileProject,encoding:'utf8'}));
const reconcileTree=async(path,prefix='')=>Object.fromEntries((await Promise.all((await readdir(path,{withFileTypes:true})).map(async entry=>{
 const child=join(path,entry.name);const key=prefix?`${prefix}/${entry.name}`:entry.name;
 return entry.isDirectory()?Object.entries(await reconcileTree(child,key)):[[key,(await readFile(child)).toString('base64')]];
}))).flat());
const chatTree=async(chat)=>Object.fromEntries(Object.entries(await reconcileTree(join(reconcileProject,'sessions'))).filter(([path,bytes])=>path.endsWith('.json')&&JSON.parse(Buffer.from(bytes,'base64').toString('utf8')).chat===chat));
const requestPath=join(reconcileInputs,'request.json');
const proposalPath=join(reconcileInputs,'proposal.json');
await writeFile(requestPath,JSON.stringify({chat:'installed-chat-one',python:planFields.python}));
const emptyBefore=await reconcileTree(reconcileProject);
const firstPreview=runReconcile(['reconcile','preview','--input',requestPath]);
assert.equal(firstPreview.eligibility,'applicable',JSON.stringify(firstPreview));
assert.deepEqual(await reconcileTree(reconcileProject),emptyBefore,'packaged preview leaves checkout bytes unchanged');
await writeFile(proposalPath,JSON.stringify(firstPreview.proposal));
const firstReceipt=runReconcile(['reconcile','apply','--input',proposalPath,'--approve',firstPreview.proposal.approvalId,'--chat','installed-chat-one','--python',planFields.python]);
assert.equal(firstReceipt.disposition,'recorded',JSON.stringify(firstReceipt));
const firstChatBytes=await chatTree('installed-chat-one');
await writeFile(join(reconcileProject,'notes/history-later.md'),'# Decisions\n- Preserve the later verified release qualification choice\n');
await writeFile(requestPath,JSON.stringify({chat:'installed-chat-two',python:planFields.python}));
const secondPreview=runReconcile(['reconcile','preview','--input',requestPath]);
assert.equal(secondPreview.eligibility,'applicable',JSON.stringify(secondPreview));
await writeFile(proposalPath,JSON.stringify(secondPreview.proposal));
const secondReceipt=runReconcile(['reconcile','apply','--input',proposalPath,'--approve',secondPreview.proposal.approvalId,'--chat','installed-chat-two','--python',planFields.python]);
assert.equal(secondReceipt.disposition,'recorded',JSON.stringify(secondReceipt));
assert.deepEqual(await chatTree('installed-chat-one'),firstChatBytes,'another chat apply preserves the first chat journal bytes');
const secondJournalBytes=await reconcileTree(join(reconcileProject,'sessions'));
assert.equal(runReconcile(['reconcile','apply','--input',proposalPath,'--approve',secondPreview.proposal.approvalId,'--chat','installed-chat-two','--python',planFields.python]).disposition,'already-recorded');
assert.deepEqual(await reconcileTree(join(reconcileProject,'sessions')),secondJournalBytes,'exact replay does not add a checkpoint');
assert.equal(createHash('sha256').update(await readFile(join(reconcileProject,'notes/history.md'))).digest('hex'),sourceHash,'apply preserves source bytes');
const sessionScript=join(reconcileProject,'.upf-tools/plugins/agent-continuity/source/skills/session-continue/scripts/session.py');
const resumed=JSON.parse(execFileSync(planFields.python,['-E','-s','-X','utf8',sessionScript,'--project',reconcileProject,'--root','sessions'],{cwd:reconcileProject,encoding:'utf8',input:JSON.stringify({operation:'continue',chat:'installed-chat-one',checkout:reconcileProject})}));
assert.ok(resumed.session.progress.decisions.includes('Keep the local release qualification choice (notes/history.md:2)'),JSON.stringify(resumed));
await rm(reconcileInputs,{recursive:true,force:true});
const relocated=join(await mkdtemp(join(tmpdir(),'upf-relocated-')),'distribution');
await cp(root,relocated,{recursive:true,verbatimSymlinks:true});
const movedHost=await import(pathToFileURL(join(relocated,'packages/cli/dist/tooling-host.js')).href);
const movedRuntime=await import(pathToFileURL(join(relocated,'packages/cli/dist/tooling-runtime.js')).href);
assert.equal(await movedRuntime.installedCli(project),false);
assert.equal((await movedRuntime.wireCli(project)).ok,true);
assert.equal(await movedRuntime.installedCli(project),true);
assert.equal((await movedHost.stageDependencies(project,plan,denied)).ok,true,'identical pins can be reused after distribution relocation');
const plugin=manifest.plugins.find(entry=>entry.plugin==='pr-review-canvas');
assert.ok(plugin);
const canvasAssembler=plugin.files.find(({path})=>path==='skills/pr-review-canvas/assemble.py');
assert.ok(canvasAssembler);
assert.ok(plugin.files.some(({path})=>path==='LICENSE'));
const skill=join(project,'.upf-tools/plugins/superpowers/source/skills/brainstorming/SKILL.md');
const original=await readFile(skill,'utf8');await writeFile(skill,`${original}\nchanged`);
assert.equal((await host.stageDependencies(project,plan,denied)).ok,false,'staged drift cannot be accepted by its marker');
await writeFile(skill,original);
const companionRoot=join(root,'dependencies',`${plugin.plugin}@${plugin.version}`);
const checkCompanion=()=>spawnSync(process.execPath,[join(root,'packages/cli/dist/index.js'),
 'adapter-check','code-review','--project',project,'--companion',plugin.plugin],{encoding:'utf8'});
const readyCompanion=checkCompanion();
assert.equal(readyCompanion.status,0,readyCompanion.stderr);
assert.equal(JSON.parse(readyCompanion.stdout).pluginRoot,companionRoot);
await writeFile(join(companionRoot,canvasAssembler.path),'tampered');
assert.equal((await host.pendingSources(project,plan)).ok,true,'an optional renderer cannot block core setup');
assert.equal((await host.stageDependencies(project,plan,denied)).ok,true,'core setup does not stage the optional renderer');
const brokenCompanion=checkCompanion();
assert.equal(brokenCompanion.status,1,brokenCompanion.stderr);
assert.match(JSON.parse(brokenCompanion.stderr).recovery.message,/Reinstall a verified complete release/);
await rename(join(root,'distribution.json'),join(root,'distribution.hidden'));
assert.equal((await host.pendingSources(project,plan)).ok,false);
process.stdout.write(`Artifact install, CLI, both payloads for every setup host, all declared dependencies, re-entry and drift refusal passed: ${project}\n`);
