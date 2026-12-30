import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {IMPLEMENTATION_OPERATIONS, superpowersImplementationAdapter as adapter, assembleSkills, renderSkill, renderImplementationMode, nativeImplementationSkillPath, isNativeImplementationOperation, pinFor} from "../dist/index.js";

const source=new URL("../../../",import.meta.url);
const lock=JSON.parse(readFileSync(new URL("io.github.monolith-inc.upf/onboarded.lock.json",source),"utf8"));
const template=(op)=>readFileSync(new URL(`skills/${op}/SKILL.md`,source),"utf8");

test("native execution replaces the framework projection",()=>{
  assert.ok(isNativeImplementationOperation("implement-work"));
  assert.equal(nativeImplementationSkillPath("0.5.36-dev.5"),".upf-tools/native-codex-workflows/0.5.36-dev.5/skills/codex_workflows/SKILL.md");
  assert.match(renderImplementationMode("managed"),/native CWP entry point in managed mode/);
  assert.doesNotMatch(renderImplementationMode("managed"),/superpowers|subagent-driven-development|executing-plans/i);
  assert.match(renderImplementationMode("inline"),/After native Codex Workflows confirms the Story Start/);
  const retired=readFileSync(new URL("docs/archive/retired-skills/implement-work.md",source),"utf8");
  const rejected = renderSkill(retired,adapter,"implement-work",lock);
  assert.equal(rejected.ok,false);
  assert.match(rejected.message,/native Codex Workflows.*codex_workflows/);
  assert.doesNotMatch(rejected.message,/superpowers|executing-plans/i);
  assert.equal(assembleSkills(new Map([["implement-work",retired]]),lock).ok,false);
  assert.throws(()=>template("implement-work"),{code:"ENOENT"});
});

test("implementation keeps the pinned binding and verification contract",()=>{
  assert.equal(Object.isFrozen(adapter),true);
  assert.deepEqual(Object.keys(adapter.fulfil),IMPLEMENTATION_OPERATIONS);
  assert.ok(pinFor(lock,"superpowers","discovery"));
  assert.ok(pinFor(lock,"superpowers","implementation"));
  const verify=template("implement-verify");
  assert.match(verify,/review-task.*review-story.*review-feature/);
  assert.match(verify,/Reuse an already completed review of the same unchanged scope/);
  assert.match(verify,/publication.*merged|merged.*ticket done/);
});

test("CWP owns readiness and protected Start without an UPF implementation projection",()=>{
  const orientation=template("using-upf");
  const operations=template("project-operations");
  assert.match(orientation,/exact pinned native Codex Workflows `start-ticket` entry point/);
  assert.match(orientation,/Only when CWP confirms Start and returns the logical `implement-work` action/);
  assert.match(operations,/native CWP `start-ticket` skill for Story readiness, Start and recovery/);
  assert.match(operations,/matching saved Discovery session.*tracker_resume_story.*exact `ref` and current Git `head`/);
  assert.match(operations,/requested status-only activation.*project native-activate/);
  assert.doesNotMatch(orientation+"\n"+operations,/use `implement-work`|step to `implement-work`/i);
});

test("rendered verification uses workflow evidence and preserves the project's safeguards",()=>{
  const rendered=renderSkill(template("implement-verify"),adapter,"implement-verify",lock);
  assert.equal(rendered.ok,true,rendered.message);
  assert.match(rendered.text,/inventory-guard\.py review --branch <current-branch>/);
  assert.match(rendered.text,/`outside` paths and follow the project's selected warn or block policy/);
  assert.match(rendered.text,/For UPF development, keep its existing inventory guard in force/);
  assert.match(rendered.text,/UPF's separate checkout and one-ticket rules/);
  assert.match(rendered.text,/review-story-postflight` on the open pull request.*separate Thermos/);
  assert.match(rendered.text,/small UPF change, do the project's self-check/);
  assert.match(rendered.text,/`implementation-verification` and `requirements-review` evidence on the same Story/);
  assert.match(rendered.text,/exact checked Git revision in both records.*saved verification artifact revision/);
  assert.match(rendered.text,/`supersedes` field to the previous revision of that same kind; link the replacement review to the new verification revision/);
});
