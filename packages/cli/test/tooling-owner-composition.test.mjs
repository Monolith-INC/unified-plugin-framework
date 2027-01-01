import assert from "node:assert/strict";
import test from "node:test";
import {cp,mkdir,mkdtemp,readFile,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
import {wireMaks} from "../dist/tooling-runtime.js";
import {wireOrientation} from "../dist/tooling-orientation.js";
import {stageReviewRuntime} from "../dist/tooling-review-runtime.js";
import {ensureReviewOwner} from "../dist/tooling-owner-review.js";
import {bootstrapHosts} from "../dist/tooling-bootstrap.js";
import {nodeToolingIO} from "../dist/tooling-node.js";
import {registrationPreview} from "../dist/tooling-registration-preview.js";
import {parseBootstrap,forHost} from "../dist/tooling-input.js";

const sources={maks:process.env.UPF_TEST_MAKS_SOURCE,continuity:process.env.UPF_TEST_CONTINUITY_SOURCE,review:process.env.UPF_TEST_REVIEW_SOURCE,workflows:process.env.UPF_NATIVE_CODEX_ARCHIVE,agile:process.env.UPF_TEST_AGILE_SOURCE};
const python="python3.12";
const read=(path)=>readFile(path,"utf8");
const json=value=>JSON.stringify(value,null,2)+"\n";
const run=(program,args,project,input)=>spawnSync(program,args,{cwd:project,encoding:"utf8",input,timeout:30000});
const parseToml=(project,path)=>JSON.parse(run(python,["-I","-c","import json,tomllib,sys;print(json.dumps(tomllib.load(open(sys.argv[1],'rb'))))",path],project).stdout);

test("native owner-first Codex TOML and UPF-first Claude JSON converge through one bootstrap", {skip:Object.values(sources).some(value=>!value)}, async()=>{
  const project=await mkdtemp(join(tmpdir(),"upf-owner-composition-"));
  assert.equal(run("git",["init","-b","main"],project).status,0);
  await mkdir(join(project,".unified-plugin-framework"));
  await writeFile(join(project,".unified-plugin-framework/items.json"),"[]");
  await writeFile(join(project,".unified-plugin-framework.json"),json({schemaVersion:1,language:"en",artifactsPath:"docs",tracker:{adapter:"local",values:{}},continuity:{journalRoot:"AI_Codex/Agent_Sessions"}}));
  await cp(sources.maks,join(project,".upf-tools/plugins/monolithic-agent-knowledge-store/source"),{recursive:true});
  await cp(sources.continuity,join(project,".upf-tools/plugins/agent-continuity/source"),{recursive:true});
  await cp(sources.agile,join(project,".upf-tools/plugins/agile-backlog-toolkit/source"),{recursive:true});
  const launcher=await wireMaks(project,python);assert.equal(launcher.ok,true);
  assert.equal(run(launcher.value,["setup","--project",project],project).status,0);
  const seed=run(launcher.value,["curate","--project",project,"--unit","rules/deploy","--fact-id","deploy.target","--title","Deploy rules","--tier","4","--type","rules","--area","ops","--owner","store","--direction","derived","--origin","discovery","--source","README.md","--event","init","--text","Synthetic deployment rule.","--if-version","new"],project);
  assert.equal(seed.status,0,seed.stderr);
  const root=join(project,"Project_Knowledge");
  await mkdir(join(project,".monolithic-code-review"));
  await writeFile(join(project,".monolithic-code-review/sources.json"),json({version:2,quota_used_threshold:95,scm:{provider:"local",capabilities:{},unsupported:["get_pull_request","get_pull_request_diff"]},tracker:{capabilities:{},unsupported:["fetch_work_item","fetch_parent","list_linked_artifacts"]},knowledge:{root:"Project_Knowledge",committed:false}}));
  // Owner-first Codex selects TOML; UPF-first Claude selects its JSON layer.
  assert.equal((await stageReviewRuntime(project,python,sources.review)).ok,true);
  assert.equal((await ensureReviewOwner({project,python,host:"codex",root,kind:"review"},true)).ok,true);
  assert.equal((await wireOrientation(project,python,"claude")).ok,true);
  const plan=parseBootstrap({hosts:["codex","claude"],python,workflows:["knowledge","continuity","project-tracking","implementation","discovery","code-review"],consent:{codexQuestions:true},pluginRoots:[`monolithic-code-review-toolkit@0.6.3=${join(sources.review,"plugins/monolithic-code-review-toolkit")}`],steps:["cli","knowledge-server","review"],knowledge:{knowledgeRoot:"Project_Knowledge",documentMode:"shared",docsRoot:"docs",vaultRoot:"docs"}}).value;
  const bootstrap=()=>bootstrapHosts(host=>nodeToolingIO(project,forHost(plan,host),{}),true,plan)();
  const first=await bootstrap();
  assert.equal(first.ok,true,JSON.stringify(first));assert.equal(first.value.project.status,"ready",JSON.stringify(first.value.project));
  assert.ok(first.value.hosts.every(host=>host.tooling.status==="ready"),JSON.stringify(first.value.hosts));
  const codex=join(project,".codex/config.toml"), claude=join(project,".claude/settings.local.json"), claudeReview=join(project,".claude/settings.json"), mcp=join(project,".mcp.json");
  const files=[codex,claude,claudeReview,mcp];
  const stable=await Promise.all(files.map(read));
  const again=await bootstrap();assert.equal(again.value.project.status,"ready",JSON.stringify(again));assert.ok(again.value.hosts.every(host=>host.tooling.status==="ready"));
  assert.deepEqual(await Promise.all(files.map(read)),stable);
  const codexData=parseToml(project,codex);
  const claudeData=JSON.parse(stable[1]), claudeProject=JSON.parse(stable[2]);
  await assert.rejects(read(join(project,".codex/hooks.json")),{code:"ENOENT"});
  for(const [host,hooks] of [["codex",codexData.hooks],["claude",claudeData.hooks]]){
    const commands=Object.values(hooks).flatMap(groups=>groups.flatMap(group=>group.hooks.map(handler=>handler.command)));
    assert.equal(commands.filter(command=>command.includes("codex-orientation.py")).length,2,host);
    const maksCommands=commands.filter(command=>command.includes("/bin/maks"));
    assert.equal(maksCommands.length,host==="codex"?5:4,host);
    for(const action of ["orient","inject","gate","session-end",...(host==="codex"?["observe-query"]:[])]){
      assert.equal(maksCommands.filter(command=>command.includes(` ${action}`)).length,1,`${host} ${action}`);
    }
    assert.equal(commands.filter(command=>command.includes("/skills/session-continue/scripts/lifecycle.py")).length,2,host);
    assert.ok(commands.every(command=>!command.includes("codex-continuity.py")),host);
    const orientation=hooks.SessionStart.flatMap(group=>group.hooks).find(handler=>handler.command.includes("codex-orientation.py"));
    const observed=run("bash",["-c",orientation.command],project,json({hook_event_name:"SessionStart",source:"startup",cwd:project,session_id:"controlled"}));
    assert.equal(observed.status,0,observed.stderr);assert.match(observed.stdout,/unified.plugin.framework|using.upf/i);
  }
  assert.equal(codexData.hooks.PreToolUse.flatMap(group=>group.hooks).filter(handler=>handler.command.includes("mcrt_review_hook.py")).length,1);
  assert.equal(claudeProject.hooks.PreToolUse.flatMap(group=>group.hooks).filter(handler=>handler.command.includes("mcrt_poster_guard_hook.py")).length,1);
  assert.deepEqual(Object.keys(codexData.mcp_servers).sort(),["agentic-orchestrator","mcrt-knowledge","upf_discovery","workflow-integrations"]);
  assert.deepEqual(Object.keys(JSON.parse(stable[3]).mcpServers).sort(),["agentic-orchestrator","workflow-integrations"]);
  assert.doesNotMatch(stable.join("\n"),/upf-gateway\.py|codex-continuity\.py/);
  // Receipt-proven entries are not qualified when the actual tracker binding is missing.
  await writeFile(join(project,".upf-tools/setup-plan.json"),json(plan));
  const preview=await registrationPreview(project,python);
  const workflowEntries=result=>result.expectedMcp.expectations.filter(item=>["agentic-orchestrator","workflow-integrations"].includes(item.name));
  assert.equal(workflowEntries(preview).length,4);
  assert.ok(workflowEntries(preview).every(item=>item.state==="present"&&item.ownerVerified===true));
  const binding=join(project,".codex-workflows/integrations.json");
  const original=await read(binding);
  await writeFile(binding,json({schemaVersion:1,tracker:{adapter:"unqualified"}}));
  const invalid=await registrationPreview(project,python);
  assert.ok(workflowEntries(invalid).every(item=>item.state==="present"&&item.ownerVerified===false));
  assert.deepEqual(await Promise.all(files.map(read)),stable);
  await writeFile(binding,original);
});
