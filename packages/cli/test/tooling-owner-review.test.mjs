import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile, cp, readdir, rename } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { stageReviewRuntime, reviewRuntime, reviewRuntimeVerified } from "../dist/tooling-review-runtime.js";
import { ensureReviewOwner, reviewLifecycle, reviewKnowledgeHost } from "../dist/tooling-owner-review.js";
import { nodeToolingIO } from "../dist/tooling-node.js";
import { distributionFiles } from "../dist/distribution.js";
import { registrationPreview } from "../dist/tooling-registration-preview.js";

const source=process.env.UPF_TEST_REVIEW_SOURCE;
const old=process.env.UPF_TEST_REVIEW_OLD_DISTRIBUTION;
const python=process.env.UPF_TEST_REVIEW_PYTHON??"python3.12";
const json=(value)=>JSON.stringify(value,null,2)+"\n";
const read=async(file)=>JSON.parse(await readFile(file,"utf8"));
const run=(program,args,cwd,input,env=process.env)=>spawnSync(program,args,{cwd,input,env,encoding:"utf8",timeout:30000});
const fixture=async()=>{
  const project=await mkdtemp(join(tmpdir(),"upf-review-owner-"));
  await mkdir(join(project,"knowledge"));
  await mkdir(join(project,".monolithic-code-review"));
  await mkdir(join(project,".codex"));
  await mkdir(join(project,".claude"));
  await writeFile(join(project,".codex/config.toml"),'model = "synthetic"\n[mcp_servers.sentinel]\ncommand = "echo"\n');
  await writeFile(join(project,".claude/settings.json"),json({hooks:{SessionStart:[{hooks:[{type:"command",command:"echo sentinel"}]}]}}));
  await writeFile(join(project,".mcp.json"),json({mcpServers:{sentinel:{command:"echo"}}}));
  const sources={version:2,quota_used_threshold:95,scm:{provider:"github",owner:"synthetic",repo:"synthetic",capabilities:{
    post_inline_comment:{kind:"mcp_tool",server:"github",tool:"post_comment",access:"write",effect:"scm.comment.create"}},
    unsupported:["get_pull_request","get_pull_request_diff"]},tracker:{capabilities:{},unsupported:["fetch_work_item","fetch_parent","list_linked_artifacts"]},knowledge:{root:"knowledge",committed:false}};
  await writeFile(join(project,".monolithic-code-review/sources.json"),json(sources));
  const context=(host,kind="review")=>({project,python,host,kind,root:join(project,"knowledge")});
  return {project,sources,context};
};
const stage=async(project)=>assert.equal((await stageReviewRuntime(project,python,source)).ok,true);
const active=async(context)=>assert.deepEqual(await ensureReviewOwner(context,false),{ok:true,value:true});
const relativeReceipt=(host,kind)=>join(host==="codex"?".codex":".claude",kind==="review"?`mcrt-${host}-review-adapter-install.json`:"mcrt-knowledge-adapter-install.json");

test("actual pinned owners: fresh multi-host bootstrap, exact repeat, held state, repair and removal", {skip:!source},async()=>{
  const {project,sources,context}=await fixture();
  const runtime=reviewRuntime(project);
  const held=join(project,".monolithic-code-review","held-sentinel.json");
  await writeFile(held,json({status:"held",finding:"synthetic"}));
  const bindings=await readFile(join(project,".monolithic-code-review/sources.json"),"utf8");
  const input={host:"codex",reviewHosts:["codex","claude"],python,workflows:["code-review"],pluginRoots:[`monolithic-code-review-toolkit@0.6.2=${join(source,"plugins/monolithic-code-review-toolkit")}`],knowledge:{knowledgeRoot:"knowledge",documentMode:"shared",docsRoot:"docs",vaultRoot:"docs"},steps:["review"]};
  const io=nodeToolingIO(project,input,{});
  assert.equal((await io.inspect("review")()).value.status,"missing");
  const applied=await io.configure("review")();assert.equal(applied.ok,true,JSON.stringify(applied));
  assert.equal((await io.inspect("review")()).value.status,"ready");
  const paths=[".codex/config.toml",".claude/settings.json",".mcp.json",relativeReceipt("codex","review"),relativeReceipt("claude","review"),relativeReceipt("codex","knowledge")];
  const before=await Promise.all(paths.map(path=>readFile(join(project,path),"utf8")));
  assert.equal((await io.configure("review")()).ok,true);
  assert.deepEqual(await Promise.all(paths.map(path=>readFile(join(project,path),"utf8"))),before);
  assert.equal(await readFile(join(project,".monolithic-code-review/sources.json"),"utf8"),bindings);
  assert.deepEqual(await read(held),{status:"held",finding:"synthetic"});
  assert.equal((await reviewKnowledgeHost(project,python,["claude","codex"])).value,"codex");
  assert.equal((await reviewKnowledgeHost(project,python,["claude"])).ok,false);
  // Actual review guards reject the unauthorized tool call; never execute the proposed tool.
  for(const host of ["codex","claude"]){
    const base=join(project,host==="codex"?".codex":".claude");
    const agents=await readdir(join(base,"agents"));
    assert.equal(agents.length,host==="codex"?5:4);
    assert.match(await readFile(join(base,"skills/mcrt-review/SKILL.md"),"utf8"),/mcrt-review/);
    const script=join(runtime,"adapters",host,host==="codex"?"mcrt_review_hook.py":"mcrt_poster_guard_hook.py");
    const guard=run("python3.12",[script],project,json({hook_event_name:"PreToolUse",cwd:project,agent_type:"mcrt_review_poster",tool_name:"mcp__github__post_comment",tool_use_id:"test",tool_input:{body:"not authorized [mcrt:synthetic]",pull_request_id:"42"}}));
    assert.equal(guard.status,2,guard.stderr);
    assert.equal(await reviewRuntimeVerified(project),true,"ordinary native imports must not invalidate owner source");
    const target=join(base,"agents",agents[0]);
    await rename(target,join(project,host+"-agent-backup"));
    assert.equal((await ensureReviewOwner(context(host),false)).value,false);
    assert.equal((await ensureReviewOwner(context(host),true)).ok,true);
    await active(context(host));
  }
  const preview=await registrationPreview(project,python);
  assert.equal(preview.reviewReceipt.nativeVerified.length,6);
  const remove=await reviewLifecycle(context("codex","knowledge"),"remove",true);assert.equal(remove.ok,true,JSON.stringify(remove));
  assert.equal((await ensureReviewOwner(context("claude","knowledge"),true)).ok,true);
  await active(context("claude","knowledge"));
  for(const host of ["codex","claude"]){
    assert.equal((await reviewLifecycle(context(host),"remove",true)).ok,true);
    assert.equal((await ensureReviewOwner(context(host),true)).ok,true);
    await active(context(host));
  }
  assert.equal((await reviewLifecycle(context("claude","knowledge"),"remove",true)).ok,true);
  assert.equal((await read(join(project,".mcp.json"))).mcpServers.sentinel.command,"echo");
  assert.equal((await read(join(project,".claude/settings.json"))).hooks.SessionStart[0].hooks[0].command,"echo sentinel");
  assert.match(await readFile(join(project,".codex/config.toml"),"utf8"),/\[mcp_servers.sentinel\]/);
  assert.deepEqual(await read(held),{status:"held",finding:"synthetic"});
});

test("unknown owner / simultaneous knowledge registration and changed source are preserved", {skip:!source},async()=>{
  const {project,context}=await fixture();await stage(project);
  await writeFile(join(project,".codex/hooks.json"),json({hooks:{PreToolUse:[{matcher:"Bash",hooks:[{type:"command",command:"python3.12 /unknown/mcrt_review_hook.py"}]}]}}));
  const saved=await readFile(join(project,".codex/hooks.json"),"utf8");
  assert.equal((await ensureReviewOwner(context("codex"),true)).ok,false);
  assert.equal(await readFile(join(project,".codex/hooks.json"),"utf8"),saved);
  await writeFile(join(project,".mcp.json"),json({mcpServers:{"mcrt-knowledge":{command:"unknown"}}}));
  await writeFile(join(project,".codex/config.toml"),'[mcp_servers.mcrt-knowledge]\ncommand = "unknown"\n');
  assert.equal((await reviewKnowledgeHost(project,python,["codex","claude"])).ok,false);
  const driver=join(reviewRuntime(project),"adapters/claude/install_claude_adapter.py");
  await writeFile(driver,"raise SystemExit('must never execute')\n");
  assert.equal((await ensureReviewOwner(context("claude"),true)).ok,false);
  assert.equal((await stageReviewRuntime(project,python,source)).ok,false);
});

test("exact old 0.6.0 native receipt is upgraded by the owner without touching held review", {skip:!source||!old},async()=>{
  const {project,context}=await fixture();await stage(project);
  const release=join(project,".upf-tools/distributions/0.14.10");
  const owner=join(release,"dependencies/monolithic-code-review-toolkit@0.6.0");
  await mkdir(join(release,"dependencies"),{recursive:true});
  await cp(join(old,"dependencies/monolithic-code-review-toolkit@0.6.0"),owner,{recursive:true});
  await cp(join(old,"distribution.json"),join(release,"distribution.json"));
  const install=run(python,["-B","-I",join(owner,"adapters/codex/install_codex_adapter.py"),"--scope","project","--project",project],project);
  assert.equal(install.status,0,install.stderr);
  const knowledge=run(python,["-B","-I",join(owner,"adapters/knowledge/install_knowledge_adapter.py"),"--project",project,"--knowledge-root",join(project,"knowledge")],project);
  assert.equal(knowledge.status,0,knowledge.stderr);
  const oldReceipt=await read(join(project,relativeReceipt("codex","review")));
  assert.equal(oldReceipt.schema_version,1);
  const recordPath=join(project,relativeReceipt("codex","review")), distributionPath=join(release,"distribution.json");
  const [recordBytes,distributionBytes]=await Promise.all([readFile(recordPath,"utf8"),readFile(distributionPath,"utf8")]);
  const managed=Object.keys(oldReceipt.file_hashes).find(path=>path.startsWith("agents/"));
  const template=join(owner,"adapters/codex",managed), installed=join(project,".codex",managed);
  const [templateBytes,installedBytes]=await Promise.all([readFile(template,"utf8"),readFile(installed,"utf8")]);
  await writeFile(template,templateBytes+"\n# forged old template\n");await writeFile(installed,installedBytes+"\n# forged old template\n");
  const {createHash}=await import("node:crypto");const forged=JSON.parse(recordBytes);
  forged.file_hashes[managed]=createHash("sha256").update(await readFile(installed)).digest("hex");forged.agent_hashes[managed.slice(7)]=forged.file_hashes[managed];
  await writeFile(recordPath,json(forged));
  const altered=JSON.parse(distributionBytes);altered.plugins.find(item=>item.plugin==="monolithic-code-review-toolkit").files=distributionFiles(owner);
  await writeFile(distributionPath,json(altered));
  assert.equal((await ensureReviewOwner(context("codex"),true)).ok,false);
  assert.match(await readFile(installed,"utf8"),/# forged old template/);
  await Promise.all([writeFile(template,templateBytes),writeFile(installed,installedBytes),writeFile(recordPath,recordBytes),writeFile(distributionPath,distributionBytes)]);

  assert.equal((await ensureReviewOwner(context("codex"),false)).value,false);
  const repaired=await ensureReviewOwner(context("codex"),true);assert.equal(repaired.ok,true,JSON.stringify(repaired));
  await active(context("codex"));
  const upgraded=await ensureReviewOwner(context("claude","knowledge"),true);assert.equal(upgraded.ok,true,JSON.stringify(upgraded));
  await active(context("claude","knowledge"));
  assert.equal((await read(join(project,relativeReceipt("codex","review")))).schema_version,2);
  assert.equal((await read(join(project,relativeReceipt("claude","knowledge")))).schema_version,2);
});

test("native paused checkpoint survives owner lifecycle and actual knowledge MCP resolves chosen catalog", {skip:!source},async()=>{
  const {project,context}=await fixture();await stage(project);
  const runtime=reviewRuntime(project);
  await cp(join(source,"adapters/knowledge/eval/fixture"),join(project,"knowledge"),{recursive:true});
  const create=run(python,["-B","-c",`
import json, sys
from pathlib import Path
sys.path.insert(0,sys.argv[1])
from core.review_harness.checkpoints import create
from core.review_harness.contracts import binding_digest
p=Path(sys.argv[2]); config=json.loads((p/'.monolithic-code-review/sources.json').read_text())
checkpoint=create(p,dict(workspace=str(p),repository='synthetic/synthetic',pull_request_id='42',binding_digest=binding_digest(config)))
# Deliberate synthetic paused-state fixture, not a production checkpoint mutation.
doc=json.loads(checkpoint.read_text()); doc['status']='paused'; checkpoint.write_text(json.dumps(doc))
print(checkpoint)
`,runtime,project],project);
  assert.equal(create.status,0,create.stderr);
  const checkpoint=create.stdout.trim(), before=await readFile(checkpoint,"utf8");
  assert.equal((await ensureReviewOwner(context("codex"),true)).ok,true);
  assert.equal((await reviewLifecycle(context("codex"),"remove",true)).ok,true);
  assert.equal((await ensureReviewOwner(context("codex"),true)).ok,true);
  assert.equal(await readFile(checkpoint,"utf8"),before);
  const resume=run(python,["-B","-c",`
import sys
from pathlib import Path
sys.path.insert(0,sys.argv[1])
from core.review_harness.checkpoints import resume
r=resume(Path(sys.argv[2])); assert r['status']=='running' and r['identity']['pull_request_id']=='42'
`,runtime,checkpoint],project);
  assert.equal(resume.status,0,resume.stderr);
  // Call only the exact native registered read-only MCP service. No model or remote provider.
  assert.equal((await ensureReviewOwner(context("codex","knowledge"),true)).ok,true);
  const proof=await read(join(project,relativeReceipt("codex","knowledge")));
  const catalog=run(python,["-B","-c",`
import asyncio,json,os,sys
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
entry=json.loads(sys.argv[1])
async def main():
    params=StdioServerParameters(command=entry['command'],args=entry['args'],env={**os.environ,**entry['env']})
    async with stdio_client(params) as (read,write):
        async with ClientSession(read,write) as session:
            await session.initialize()
            tools=await session.list_tools()
            assert any(t.name=='knowledge_catalog' for t in tools.tools)
            result=await session.call_tool('knowledge_catalog',{'path_prefix':'1-identity'})
            print(json.dumps(result.model_dump(mode='json')))
asyncio.run(main())
`,JSON.stringify(proof.entry)],project);
  assert.equal(catalog.status,0,catalog.stderr);
  assert.match(catalog.stdout,/1-identity\/purpose/);
  assert.doesNotMatch(catalog.stdout,/Catalog is empty|ERROR|StoreError/);
  assert.equal(await reviewRuntimeVerified(project),true);
});

test("forged receipt subset, edited agent hash and weakened guard matcher cannot qualify or replace resources", {skip:!source},async()=>{
  const {project,context}=await fixture();await stage(project);
  const registry=join(project,".codex/hooks.json");
  await writeFile(registry,json({hooks:{SessionStart:[{hooks:[{type:"command",command:"echo sentinel"}]}]}}));
  assert.equal((await ensureReviewOwner(context("codex"),true)).ok,true);
  const receipt=join(project,relativeReceipt("codex","review"));
  const original=await readFile(receipt,"utf8"), hooks=await readFile(registry,"utf8");
  const managed=Object.keys(JSON.parse(original).file_hashes).find(path=>path.startsWith("agents/"));
  const target=join(project,".codex",managed), content=await readFile(target,"utf8");
  await rename(target,join(project,"omitted-agent"));
  const subset=JSON.parse(original);delete subset.file_hashes[managed];delete subset.agent_hashes[managed.slice(7)];
  await writeFile(receipt,json(subset));
  assert.equal((await ensureReviewOwner(context("codex"),false)).ok,false);
  assert.equal((await ensureReviewOwner(context("codex"),true)).ok,false);
  assert.equal(await readFile(receipt,"utf8"),json(subset));
  await writeFile(target,content+"\n# user edit\n"); 
  const {createHash}=await import("node:crypto");
  const forged=JSON.parse(original);
  forged.file_hashes[managed]=createHash("sha256").update(await readFile(target)).digest("hex");forged.agent_hashes[managed.slice(7)]=forged.file_hashes[managed];
  await writeFile(receipt,json(forged));
  assert.equal((await ensureReviewOwner(context("codex"),true)).ok,false);
  assert.match(await readFile(target,"utf8"),/# user edit/);
  await writeFile(target,content);
  const narrow=JSON.parse(original);const config=JSON.parse(hooks);
  for(const event of ["PreToolUse","PostToolUse"]){
    narrow.config.entries[event].matcher="Read";
    config.hooks[event].find(group=>group.hooks.some(handler=>handler.command.includes("mcrt_review_hook.py"))).matcher="Read";
  }
  await writeFile(receipt,json(narrow)); await writeFile(registry,json(config));
  assert.equal((await ensureReviewOwner(context("codex"),false)).ok,false);
  assert.equal((await ensureReviewOwner(context("codex"),true)).ok,false);
  assert.equal(await readFile(registry,"utf8"),json(config));
});

test("operator-confirmed relocated legacy hook and duplicate knowledge reconciliation uses native repair", {skip:!source||!old},async()=>{
  const {project,context}=await fixture();await stage(project);
  const release=join(project,".upf-tools/distributions/0.14.10");
  const owner=join(release,"dependencies/monolithic-code-review-toolkit@0.6.0");
  await mkdir(join(release,"dependencies"),{recursive:true});
  await cp(join(old,"dependencies/monolithic-code-review-toolkit@0.6.0"),owner,{recursive:true});
  await cp(join(old,"distribution.json"),join(release,"distribution.json"));
  const driver=run(python,["-B","-I",join(owner,"adapters/codex/install_codex_adapter.py"),"--scope","project","--project",project],project);
  assert.equal(driver.status,0,driver.stderr);
  const knowledge=run(python,["-B","-I",join(owner,"adapters/knowledge/install_knowledge_adapter.py"),"--project",project,"--knowledge-root",join(project,"knowledge")],project);
  assert.equal(knowledge.status,0,knowledge.stderr);
  const codex=join(project,".codex/config.toml");
  const receipt=await read(join(project,relativeReceipt("codex","review")));
  const oldHooks=run(python,["-I","-c","import json,sys,tomllib;print(json.dumps(tomllib.loads(sys.stdin.read())['hooks']))"],project,receipt.config_edit.after);
  assert.equal(oldHooks.status,0,oldHooks.stderr);
  const groups=JSON.parse(oldHooks.stdout);
  const relocated=Object.fromEntries(Object.entries(groups).map(([event,rows])=>[event,rows.map(group=>({...group,hooks:group.hooks.map(h=>({...h,command:h.command.replace("python3.12 ","python3.12 -B ")}))}))]));
  // This is a deliberate synthetic reproduction of the real fixture's user-modified registration.
  const inline=await readFile(codex,"utf8");
  const stripped=inline.replace(/\[\[hooks\.(?:PreToolUse|PostToolUse)\]\][\s\S]*?(?=\[\[hooks\.(?:PreToolUse|PostToolUse)\]\]|$)/gu,"");
  assert.notEqual(stripped,inline);
  await writeFile(codex,stripped);
  const registry=join(project,".codex/hooks.json");const sentinel={hooks:{SessionStart:[{hooks:[{type:"command",command:"echo sentinel"}]}]}};
  await writeFile(registry,json({hooks:{...sentinel.hooks,...relocated}}));
  assert.equal((await ensureReviewOwner(context("codex"),true)).ok,false,"relocated entries require operator reconciliation");
  // Exact approved fixture retirement alone is not a replacement writer; 0.6.2 owns the repair.
  await writeFile(registry,json(sentinel));
  const migrated=await ensureReviewOwner(context("codex"),true);
  assert.equal(migrated.ok,true,JSON.stringify(migrated));
  await active(context("codex"));
  assert.equal((await read(registry)).hooks.SessionStart[0].hooks[0].command,"echo sentinel");
  const orig=await readFile(codex,"utf8");
  const knowledgePath=join(owner,"adapters/knowledge/mcrt_knowledge_mcp.py");
  const duplicate=orig+ `\n[mcp_servers.mcrt-knowledge]\ncommand = "python3.12"\nargs = [${JSON.stringify(knowledgePath)}]\nenv = { MCRT_KNOWLEDGE_ROOT = ${JSON.stringify(join(project,"knowledge"))}, PYTHONDONTWRITEBYTECODE = "1" }\n`;
  await writeFile(codex,duplicate);
  assert.equal((await reviewKnowledgeHost(project,python,["codex","claude"])).ok,false);
  const removed=await reviewLifecycle(context("claude","knowledge"),"remove",true);
  assert.equal(removed.ok,true,JSON.stringify(removed));
  assert.equal(await readFile(codex,"utf8"),duplicate);
  assert.equal((await read(join(project,".mcp.json"))).mcpServers.sentinel.command,"echo");
  // Operator confirmed the exact unreceipted duplicate, then native owner handles setup.
  await writeFile(codex,orig);
  const result=await ensureReviewOwner(context("codex","knowledge"),true);
  assert.equal(result.ok,true,JSON.stringify(result));await active(context("codex","knowledge"));
});

test("native quota choice is required and explicit, with no UPF default or registry writes", {skip:!source},async()=>{
  const {project,sources,context}=await fixture();
  const settings=join(project,".monolithic-code-review/sources.json");
  const {quota_used_threshold:_,...withoutQuota}=sources;
  await writeFile(settings,json(withoutQuota));
  const files=[".codex/config.toml",".claude/settings.json",".mcp.json",".monolithic-code-review/sources.json"];
  const before=await Promise.all(files.map(path=>readFile(join(project,path),"utf8")));
  const input={host:"claude",reviewHosts:["claude","codex"],python,workflows:["code-review"],pluginRoots:[`monolithic-code-review-toolkit@0.6.2=${join(source,"plugins/monolithic-code-review-toolkit")}`],knowledge:{knowledgeRoot:"knowledge",documentMode:"shared",docsRoot:"docs",vaultRoot:"docs"},steps:["review"]};
  const io=nodeToolingIO(project,input,{});
  const missing=await io.configure("review")();
  assert.equal(missing.ok,false);assert.equal(missing.error.code,"review-setup-needed");
  assert.deepEqual(await Promise.all(files.map(path=>readFile(join(project,path),"utf8"))),before);
  for(const host of ["codex","claude"])await assert.rejects(readFile(join(project,relativeReceipt(host,"review"))),{code:"ENOENT"});
  const runtime=reviewRuntime(project),driver=join(runtime,"adapters/codex/install_codex_adapter.py");
  const args=["-B","-I",driver,"--scope","project","--project",project];
  assert.deepEqual(JSON.parse(run(python,[...args,"--quota-status"],project).stdout),{status:"required"});
  const choice=run(python,[...args,"--quota-used-threshold","73.5"],project);
  assert.equal(choice.status,0,choice.stderr);
  assert.equal((await io.configure("review")()).ok,true);
  assert.deepEqual(JSON.parse(run(python,[...args,"--quota-status"],project).stdout),{status:"configured",quota_used_threshold:73.5});
  const guard=join(runtime,"adapters/codex/mcrt_review_guards.py"),signal=join(project,"signal.json");
  for(const [kind,percent,state] of [["used",73.49,"available"],["used",73.5,"paused"],["remaining",26.51,"available"],["remaining",26.5,"paused"]]){
    await writeFile(signal,json({workspace:project,quota_signal:{kind,percent}}));
    const result=run(python,["-B","-I",guard,"quota",signal],project);
    assert.equal(result.status,0,result.stderr);assert.equal(JSON.parse(result.stdout).state,state);
  }
  const saved=await readFile(settings,"utf8");
  assert.equal(run(python,[...args,"--quota-used-threshold","50"],project).status,2);
  assert.equal(await readFile(settings,"utf8"),saved);
  await active(context("codex"));
});

const priorSource=process.env.UPF_TEST_REVIEW_PRIOR_SOURCE;
test("current owner upgrades exact prior 0.6.1 staged runtime receipts", {skip:!source||!priorSource},async()=>{
  const {project,context}=await fixture();
  const {PRIOR_REVIEW_RUNTIME_FILES}=await import("../dist/tooling-review-runtime-pin.js");
  const {priorReviewRuntime,priorReviewRuntimeVerified}=await import("../dist/tooling-review-runtime.js");
  const prior=priorReviewRuntime(project);
  for(const [relative] of Object.entries(PRIOR_REVIEW_RUNTIME_FILES)){
    const target=join(prior,relative);
    await mkdir(join(target,".."),{recursive:true});
    await cp(join(priorSource,relative),target);
  }
  assert.equal(await priorReviewRuntimeVerified(project),true);
  const installer=run(python,["-B","-I",join(prior,"adapters/codex/install_codex_adapter.py"),"--scope","project","--project",project],project);
  assert.equal(installer.status,0,installer.stderr);
  const owner=await read(join(project,relativeReceipt("codex","review")));
  assert.equal(owner.schema_version,2);assert.equal(owner.config.entries.PreToolUse.handler.command,"python3.12 "+join(prior,"adapters/codex/mcrt_review_hook.py"));
  const sources=await readFile(join(project,".monolithic-code-review/sources.json"),"utf8");
  await stage(project);
  const result=await ensureReviewOwner(context("codex"),true);
  assert.equal(result.ok,true,JSON.stringify(result));
  await active(context("codex"));
  assert.equal(await readFile(join(project,".monolithic-code-review/sources.json"),"utf8"),sources);
  assert.equal(await priorReviewRuntimeVerified(project),true);
});
