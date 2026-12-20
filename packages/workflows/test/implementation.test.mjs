import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {IMPLEMENTATION_OPERATIONS, superpowersImplementationAdapter as adapter, assembleSkills, renderSkill, renderImplementationMode, pinFor} from "../dist/index.js";

const source=new URL("../../../",import.meta.url);
const lock=JSON.parse(readFileSync(new URL("io.github.monolith-inc.upf/onboarded.lock.json",source),"utf8"));
const template=(op)=>readFileSync(new URL(`skills/${op}/SKILL.md`,source),"utf8");

test("request-time assembly selects a single execution mode and retains reviewed inline content",()=>{
  const inline=renderImplementationMode("inline");
  const managed=renderImplementationMode("managed");
  assert.match(inline,/Execute the plan yourself/);
  assert.match(inline,/reviewed source f38e8f2ddcf079f65493adc713c1fed78421dfaf5f4dbf6b3a6b2b1d95466e71/);
  assert.doesNotMatch(inline,/Use agent-management/);
  assert.match(managed,/Use agent-management/);
  assert.doesNotMatch(managed,/Execute the plan yourself|no implementer\s+subagent per task/);
  const assembled=assembleSkills(new Map([["implement-work",template("implement-work")]]),lock);
  assert.equal(assembled.ok,true,assembled.message);
  const installed=assembled.skills.get("implement-work");
  assert.match(installed,/management mode <inline\|managed>/);
  assert.match(installed,/If the CLI is unavailable and inline mode is selected/);
  assert.doesNotMatch(installed,/Execute the plan yourself|no implementer\s+subagent per task|## Inline mode only/);
  assert.ok(installed.indexOf("## Select execution mode") < installed.indexOf("## Start a ready ticket"));
  assert.match(installed,/preflight tracker, checkout and knowledge reads to Discovery.*checkpoint and continuity recovery to Knowledge/);
  assert.match(installed,/journal pointer.*structured assignment, ownership, current status, completed effects, interruption evidence and remaining recovery/);
});

test("implementation assembles reviewed guidance without invoking native conductors",()=>{
  assert.equal(Object.isFrozen(adapter),true);
  assert.deepEqual(Object.keys(adapter.fulfil),IMPLEMENTATION_OPERATIONS);
  assert.ok(pinFor(lock,"superpowers","discovery"));
  assert.ok(pinFor(lock,"superpowers","implementation"));
  IMPLEMENTATION_OPERATIONS.forEach((op)=>{
    assert.doesNotMatch(template(op),/superpowers|Azure|Linear|Jira|Confluence/);
    const result=renderSkill(template(op),adapter,op,lock);
    assert.equal(result.ok,true,result.message);
    assert.match(result.text,op === "implement-work" ? /selected at request time/ : /reviewed content excerpts/);
    assert.match(result.text,/Evidence|evidence/);
    assert.doesNotMatch(result.text,/\{\{|sdd-workspace|using-git-worktrees|finishing-a-development-branch|scripts\/task-start/);
    assert.doesNotMatch(result.text,/Project operations supply reads, hierarchy changes and publication/);
  });
});

test("missing reviewed execution content cannot be silently released",()=>{
  const changed={...adapter,contentViews:adapter.contentViews.filter((view)=>view.skill!=="executing-plans")};
  const result=renderSkill(template("implement-work"),changed,"implement-work",lock);
  assert.equal(result.ok,false);
  assert.match(result.message,/content view is incomplete/);
});

test("the public contract preserves project authority and evidence-based resume/review",()=>{
  const work=template("implement-work");
  const verify=template("implement-verify");
  assert.match(work,/historical session approvals do not grant new permission/);
  assert.match(work,/chat outline is not an approved implementation plan/i);
  assert.match(work,/first unfinished authorized task/);
  assert.match(work,/continuity-checkpoint/);
  assert.match(work,/resolve an uncertain write before replaying it/i);
  assert.match(verify,/review-task.*review-story.*review-feature/);
  assert.match(verify,/Reuse an already completed review of the same unchanged scope/);
  assert.match(verify,/publication.*merged|merged.*ticket done/);
});

test("the rendered protected Start uses one action and recovers on the same Story",()=>{
  const rendered=renderSkill(template("implement-work"),adapter,"implement-work",lock);
  assert.equal(rendered.ok,true,rendered.message);
  const start=rendered.text.split("## Establish the authorized scope")[0];
  assert.equal([...start.matchAll(/project native-start/g)].length,1);
  assert.doesNotMatch(start,/native-activate|orchestrator tool/);
  assert.match(start,/ticket-flow procedure.*before previewing Start/);
  assert.match(start,/implementation authorization if the exact action still needs it/);
  assert.match(start,/matching saved Discovery session.*recover-story-start/);
  assert.match(start,/inputs changed, show the new preview/);
  const operations=template("project-operations");
  assert.match(operations,/matching saved Discovery session.*tracker_resume_story.*exact `ref` and current Git `head`/);
  assert.match(operations,/protected `start-ticket` step to `implement-work` with the same Story ID and Ready evidence/);
  assert.match(operations,/requested status-only activation.*project native-activate/);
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
