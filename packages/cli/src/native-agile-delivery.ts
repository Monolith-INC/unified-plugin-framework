import { readFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { sha256 } from '@agent-plugins/compiler';
import { fail, object, ok, parseJson, text, type Result } from '@agent-plugins/project';
import { agileArtifacts, AGILE_SERVER, inspectNativeAgile } from './tooling-agile-runtime.js';
import { safePath } from './tooling-files.js';
import { callNativeWorkflow } from './native-workflow-client.js';
import { decodeNativeBacklogPublication, publicationApprovalEvent, publicationConsent, publicationDecision, readSavedDiscovery, saveDiscovery, verifiedRequirements, type NativeBacklogPublication, type RequirementsRef } from './question-session.js';
import { discoveryState, recordedRequest } from './question-command.js';
import { NATIVE_CODEX_RELEASE } from './native-codex-pin.js';
import { command } from './tooling-process.js';
import { discoveryProgress } from './discovery-progress.js';
import type { DiscoveryDelivery, PublicationChoice, QuestionCapabilities } from '@agent-plugins/workflows';

type ItemKind = 'epic'|'feature'|'user_story'|'task';
type Node = Readonly<{path:string;title:string;type:string;plans:readonly string[];children:readonly Node[]}>;
type Flat = Readonly<{node:Node;parent:string|null}>;
type Artifact = Readonly<{kind:string;title:string;content:string;revision:string}>;
type PublicationRow = Readonly<{ref:string;requestKey:string;kind:ItemKind;title:string;description:string;parent?:string;additionalArtifacts?:readonly Artifact[]}>;

const failure = (message:string):Result<never> => fail('native-agile-output',message,'Restore the exact native Agile output and call next again. Do not regenerate its work items.');
const kind = (type:string):ItemKind|undefined => ({Epic:'epic',Feature:'feature','User Story':'user_story',Task:'task'} as const)[type as 'Epic'|'Feature'|'User Story'|'Task'];
const node = (value:unknown):value is Node => object(value)&&text(value.path)&&text(value.title)&&text(value.type)&&kind(value.type)!==undefined
  && Array.isArray(value.plans)&&value.plans.every(text)&&Array.isArray(value.children)&&value.children.every(node);
const flatten = (root:Node,parent:string|null=null):readonly Flat[] => [{node:root,parent},...root.children.flatMap(child=>flatten(child,root.path))];
const sameSet = (left:readonly string[],right:readonly string[]):boolean => left.length===right.length&&new Set(left).size===left.length&&left.every(value=>right.includes(value));

/** Present only the native owner's actual preview. It binds the digest to the
 * same rows plus configured destination; UPF adds no publication policy. */
export function nativePublicationChoice(preview:unknown,rows:readonly PublicationRow[]):PublicationChoice|undefined {
  if(!object(preview)||preview.kind!=='publication-preview'||typeof preview.approvalDigest!=='string'||!/^sha256:[a-f0-9]{64}$/u.test(preview.approvalDigest)
    ||!object(preview.destination)||!text(preview.destination.project)||!text(preview.destination.board)
    ||!Array.isArray(preview.items)||preview.items.length!==rows.length||!preview.items.every((item,index)=>{
      const row=rows[index];
      return object(item)&&row!==undefined&&item.ref===row.ref&&item.title===row.title&&item.kind===row.kind
        &&item.parent===(row.parent??null)&&item.descriptionRevision==='sha256:'+sha256(row.description);
    }))return undefined;
  return {approvalDigest:preview.approvalDigest,destination:{project:preview.destination.project,board:preview.destination.board},
    items:rows.map(row=>({ref:row.ref,parent:row.parent??null,kind:row.kind,title:row.title}))};
}

async function readArtifact(project:string,root:string,path:string):Promise<Result<string>> {
  const absolute=resolve(project,path);
  const child=relative(root,absolute);
  if (relative(project,absolute).split(sep).join('/')!==path||isAbsolute(path)||child===''||child==='..'||child.startsWith('..'+sep)||isAbsolute(child)||!path.endsWith('.md')||!await safePath(project,absolute)) return failure('A returned native artifact path is outside its expected workspace.');
  const bytes=await readFile(absolute).catch(()=>undefined);
  return bytes!==undefined&&bytes.equals(Buffer.from(bytes.toString('utf8'),'utf8'))?ok(bytes.toString('utf8')):failure('A returned artifact is missing or is not UTF-8.');
}
const artifact=(kind:string,title:string,content:string):Artifact=>({kind,title,content,revision:'sha256:'+sha256(content)});

/** Translate native paths and parent relationships, never rewrite or interpret the document body. */
export async function nativePublicationRows(project:string, source:RequirementsRef, inspected:unknown):Promise<Result<readonly PublicationRow[]>> {
  if(!object(inspected)||inspected.status!=='complete'||!node(inspected.work_item_tree)||!Array.isArray(inspected.work_items)
    ||!inspected.work_items.every(text)||!Array.isArray(inspected.validated)||!inspected.validated.every(text))return failure('Agile has not returned a complete validated artifact tree.');
  const items=flatten(inspected.work_item_tree);
  if(!sameSet(items.map(item=>item.node.path),inspected.work_items)||!sameSet(inspected.work_items,inspected.validated))return failure('The native result does not identify the same validated item set.');
  const requirements=await readArtifact(project,project,source.path);
  if(!requirements.ok||artifact('requirements','Named requirements',requirements.value).revision!==source.revision)return failure('The exact approved requirements changed.');
  const singleStory=items.filter(item=>item.node.type==='User Story').length===1;
  const rows=await Promise.all(items.map(async ({node:entry,parent}):Promise<Result<PublicationRow>>=>{
    const body=await readArtifact(project,agileArtifacts(project),entry.path);
    const type=kind(entry.type);
    if(!body.ok||type===undefined)return failure('A native work-item output could not be read.');
    const linked=await Promise.all(entry.plans.map(async path=>{
      const plan=await readArtifact(project,agileArtifacts(project),path);
      return plan.ok?ok(artifact('implementation-plan','Implementation plan',plan.value)):plan;
    }));
    if(linked.some(value=>!value.ok))return failure('A native implementation plan could not be read.');
    const docs=linked.flatMap(value=>value.ok?[value.value]:[]);
    // Scoped named requirements are owned by BMad, not inferred from Tasks.
    const sourceDocs=type==='user_story'||parent===null
      ?[artifact(type==='user_story'&&singleStory?'requirements':'source-requirements','Named requirements',requirements.value)]:[];
    return ok({ref:entry.path,requestKey:sha256(JSON.stringify([source.revision,source.path,entry.path])),kind:type,title:entry.title,
      description:body.value,...(parent===null?{}:{parent}),additionalArtifacts:[...sourceDocs,...docs]});
  }));
  const bad=rows.find(row=>!row.ok);
  return bad!==undefined&&!bad.ok?bad:ok(rows.flatMap(row=>row.ok?[row.value]:[]));
}

const recover=(result:DiscoveryDelivery,reason:string,instruction:string):DiscoveryDelivery=>({...result,message:{kind:'recovery',state:result.state,reason,instruction}});
const nativeTool=(source:RequirementsRef,language:string)=>({server:AGILE_SERVER,tool:'refine-backlog',arguments:{source:source.path,source_kind:'path',destination:'local',language}});
const cwpSkill=(skill:string)=>`.upf-tools/native-codex-workflows/${NATIVE_CODEX_RELEASE.version}/skills/${skill}/SKILL.md`;
export function nativePlanningBrief(receipt:NativeBacklogPublication,story?:string):Result<Readonly<Record<string,unknown>>> {
  const stories=receipt.items.filter(item=>item.kind==='user_story');
  const selected=story===undefined&&receipt.selectedStory===undefined&&stories.length===1?stories[0]:stories.find(item=>item.id===(story??receipt.selectedStory));
  if(story!==undefined&&selected===undefined)return failure('Choose a Story from the native publication receipt.');
  return ok({step:'implementation-planning',next:selected===undefined?'select-story':'plan-implementation',owner:'codex-workflows-plugin',stories,publication:receipt,
    ...(selected===undefined?{}:{id:selected.id,planPath:receipt.plans[selected.ref],taskIds:receipt.items.filter(item=>item.kind==='task'&&item.parent===selected.id).map(item=>item.id),
      nextAction:{plugin:'codex-workflows-plugin',skill:'write-spec'},skillPath:cwpSkill('write-spec')}),
    ...(selected===undefined?{storySelection:stories.map(item=>({id:item.id,request:{operation:'next',story:item.id}}))}:{}),
    instruction:selected===undefined?'Choose the existing published Story to plan; then call upf_discovery_entry with the same project and session, operation next and the top-level story field set to that exact canonical Story ID. Do not send an event, redraft or republish the backlog.':
      'Follow native Codex Workflows write-spec with the exact Story, Tasks and registered requirements. Draft the technical specification from the actual source and codebase; pass its substantive draft_content to the native critic rather than treating a template as a completed artifact. Refine the existing Agile plan, publish and read back the native specifications, then repeat UPF next for CWP assessment. No implementation is authorized here.'});
}

/** CWP owns the assessment; UPF forwards its missing prerequisite to the configured author. */
export function nativePlanningAction(brief:Readonly<Record<string,unknown>>,assessment:unknown,source:RequirementsRef):Readonly<Record<string,unknown>> {
  const missingRequirements=object(assessment)&&assessment.kind==='story-planning-incomplete'&&assessment.id===brief.id
    &&Array.isArray(assessment.missing)&&assessment.missing.includes('requirements');
  return missingRequirements?{...brief,planning:assessment,next:'prepare-scoped-requirements',owner:'bmad-method',
    nextAction:{plugin:'bmad-method',skill:'bmad-prd'},skillPath:'.upf-tools/plugins/bmad-method/source/skills/bmad-prd/SKILL.md',
    sourceRequirements:source,expectedOutput:'Story-scoped named requirements derived from the exact approved PRD',
    register:{server:'workflow-integrations',tool:'tracker_publish_artifact',arguments:{ref:brief.id,kind:'requirements',title:'Named requirements'},
      contentFrom:'Exact finalized native BMad Story-scoped PRD bytes',revisionFrom:'sha256 of those exact bytes',
      verify:{server:'workflow-integrations',tool:'tracker_list_artifacts',arguments:{ref:brief.id,kind:'requirements'}}},
    instruction:'Execute the pinned BMad bmad-prd skill in headless scope-first mode now. Read the exact sourceRequirements path and revision, the existing selected Story and its delivery Tasks through native CWP. Produce only the applicable named requirements from the approved PRD, retaining their original IDs and wording; do not invent, renumber, or re-open Discovery. Preserve the original Feature PRD and all published work items. Register the exact finalized scoped artifact through the returned native CWP tool using its content and SHA-256 revision, verify the same artifact by native read-back, then call UPF next with the same session and Story. Do not repeat Agile, ask the user to fix missing files, or request a new approval for unchanged scope. If an actual substantive source ambiguity remains, identify that exact decision. No implementation is authorized.'}
    :{...brief,planning:assessment};
}

/** Read the native owner's current continuation, without re-running Agile. */
export async function nativeStoryContinuation(root:string,receipt:NativeBacklogPublication,source:RequirementsRef,story?:string):Promise<Result<Readonly<Record<string,unknown>>>> {
  const brief=nativePlanningBrief(receipt,story);
  if(!brief.ok||!text(brief.value.id))return brief;
  const id=brief.value.id;
  const head=await command('git',['rev-parse','HEAD'],root,5_000);
  const progress=await callNativeWorkflow(root,'tracker_resume_story',{ref:id,head:head.ok?head.value.trim():null});
  if(!progress.ok)return progress;
  const native=discoveryProgress(progress.value,id);
  if(native===null)return failure('CWP could not verify the existing published Story.');
  if(native.step!=='published'){
    const owner=native.step==='implementation-verified'?'monolithic-code-review-toolkit':'codex-workflows-plugin';
    const skill=native.next==='delivery'?'resolve-ticket':native.next;
    return ok({...brief.value,...native,owner,
      nextAction:text(skill)?{plugin:owner,skill}:null,
      skillPath:text(skill)?owner==='codex-workflows-plugin'?cwpSkill(skill):`.upf-tools/plugins/monolithic-code-review-toolkit/source/skills/${skill}/SKILL.md`:null,
      instruction:'Continue the exact native owner action and return its verified result. Do not repeat refinement or publication.'});
  }
  const assessment=await callNativeWorkflow(root,'tracker_assess_story_planning',{ref:id});
  if(!assessment.ok)return assessment;
  const completed=object(assessment.value)&&assessment.value.kind==='story-planning-complete'&&assessment.value.id===id
    && object(assessment.value.preview)&&assessment.value.preview.kind==='story-ready-preview'&&text(assessment.value.preview.approvalDigest);
  return completed?ok({...brief.value,step:'implementation',next:'story-readiness',planning:assessment.value,
    nextAction:{plugin:'codex-workflows-plugin',skill:'start-ticket'},skillPath:cwpSkill('start-ticket'),
    evidence:(assessment.value as {preview:{approvalDigest:string}}).preview.approvalDigest,authorization:'readiness-and-start-required',
    instruction:'Use the native CWP Ready preview and start-ticket skill. Ready and Start require their separate authorizations.'}):
    ok(nativePlanningAction(brief.value,assessment.value,source));
}

/** The only fresh integrated backlog handoff. ABT decides maturity and CWP
 * owns tracker preview/apply. UPF retains only the returned references. */
export async function nativeAgileStage(root:string,result:DiscoveryDelivery,session:string,language:string,tracker:string,story?:string,
  capabilities:QuestionCapabilities={native:null,canvas:null,reply:true}):Promise<DiscoveryDelivery> {
  const opened=readSavedDiscovery(root,session,discoveryState);
  if(opened===undefined)return recover(result,'state-missing','Restore the same Discovery session.');
  const requirements=verifiedRequirements(root,opened.record);
  if(requirements===undefined)return recover(result,'requirements-unverified','Complete the native BMad requirements handoff.');
  const existing=opened.record.nativeBacklog;
  if(existing!==undefined){
    if(tracker!=='local')return recover(result,'tracker-scope-changed','Restore the native tracker selected for this publication receipt.');
    if(existing.sourceRevision!==requirements.revision)return recover(result,'native-publication-stale','Restore the exact source tied to the native publication receipt.');
    const brief=await nativeStoryContinuation(root,existing,requirements,story);
    if(brief.ok&&text(brief.value.id)&&existing.selectedStory!==brief.value.id){
      const saved=saveDiscovery(opened,{...opened.record,nativeBacklog:{...existing,selectedStory:brief.value.id}},discoveryState);
      if(saved!==undefined)return recover(result,'state-conflict','Fetch the same native Story before continuing.');
    }
    return brief.ok?{...result,message:{kind:'ready',state:result.state,workflow:brief.value}}:recover(result,brief.error.code,brief.error.message+' '+brief.error.recovery);
  }
  const planPath=join(root,'.upf-tools/setup-plan.json');
  const plan=await safePath(root,planPath)?await readFile(planPath,'utf8').then(parseJson).catch(()=>undefined):undefined;
  const python=plan?.ok&&object(plan.value)&&text(plan.value.python)?plan.value.python:'python3';
  const inspected=await inspectNativeAgile(root,requirements.path,python);
  if(!inspected.ok)return recover(result,inspected.error.code,inspected.error.message+' '+inspected.error.recovery);
  if(object(inspected.value)&&inspected.value.status==='blocked')return recover(result,
    text(inspected.value.reason)?inspected.value.reason:'native-agile-blocked',
    text(inspected.value.recovery)?inspected.value.recovery:'Resolve the native Agile inspection failure and retry the same source.');
  if(!object(inspected.value)||inspected.value.status!=='complete'){
    const original=result.message.handoff;
    return {...result,message:{...result.message,handoff:{...(object(original)?original:{}),tool:nativeTool(requirements,language),
      instruction:'Invoke the native Agile tool once. A review_required result is interim: the user reviews in the native component, which continues independently. Do not infer a missing component, failure or final outcome from that result. On its completion notice or a user request to resume, call UPF next with the same session to read the actual saved outcome. Do not repeat Agile approvals, ask additional refinement questions or treat the notice as publication approval.'}}};
  }
  if(tracker!=='local')return recover(result,'native-publication-unavailable','Agile refinement is complete. Native CWP batch publication is not qualified for the selected '+tracker+' provider. Preserve the exact reviewed artifacts, reconcile the configured native provider and retry; never switch to a different tracker.');
  const rows=await nativePublicationRows(root,requirements,inspected.value);
  if(!rows.ok)return recover(result,rows.error.code,rows.error.message+' '+rows.error.recovery);
  const preview=await callNativeWorkflow(root,'tracker_preview_work_item_publication',{items:rows.value});
  if(!preview.ok||!object(preview.value)||!text(preview.value.approvalDigest))return recover(result,preview.ok?'native-publication-unverified':preview.error.code,preview.ok?'Restore the native CWP publication preview.':preview.error.message+' '+preview.error.recovery);
  const digest=preview.value.approvalDigest;
  const presentation=nativePublicationChoice(preview.value,rows.value);
  if(presentation===undefined)return recover(result,'native-publication-unverified','Restore the native CWP preview including the verified destination and exact item summaries; do not request approval or write.');
  const event=publicationApprovalEvent(digest,presentation);
  const attempt=opened.record.nativePublicationAttempt;
  if(attempt!==undefined&&attempt.digest!==digest)return recover(result,'native-publication-changed','An earlier publication attempt is unresolved. Restore its exact approved batch and configured destination before native read-back; do not publish replacements.');
  const consent=publicationDecision(opened.record.state,digest,event.question);
  if(attempt!==undefined&&consent?.answer.consent!=='accepted')return recover(result,'native-publication-approval-missing','Restore the exact saved approval for the unresolved native publication attempt before read-back. Do not request another approval or claim that drafts were retained.');
  if(consent?.answer.consent==='declined')return {...result,message:{kind:'ready',state:result.state,workflow:{
    step:'backlog-refinement',next:'publication-declined',owner:'codex-workflows-plugin',preview:preview.value,
    resumeApprovalEvent:event,
    instruction:'The user declined publication. Retain the native reviewed drafts; do not ask again or write to the tracker. Only use resumeApprovalEvent if the user explicitly asks to publish this same batch.'}}};
  if(publicationConsent(opened.record.state,digest,event.question)===undefined){
    const pending=recordedRequest(root,{session,event},capabilities);
    if(!object(pending)||!discoveryState(pending.state)||pending.state.phase!=='waiting')return recover(result,'native-publication-choice','Resume the same verified publication preview; no publication has been authorized.');
    return {state:pending.state,decision:pending.state.pending,message:{...pending,decision:pending.state.pending,workflow:{step:'backlog-refinement',next:'native-publication-approval',owner:'codex-workflows-plugin',
      preview:preview.value,instruction:'Show the single native publication choice. Its exact batch and destination require one explicit decision; no additional chat approval.'}}};
  }
  // Record the attempt before the only write call. An interruption before or after
  // native commit cannot be distinguished from the transport response alone.
  // Every subsequent attempt is native read-back only, including a legacy consent
  // whose earlier write outcome was never recorded in this session schema.
  const accepted=consent?.question;
  const legacy=accepted?.kind==='confirm'&&accepted.publication===undefined;
  const operation=attempt!==undefined||legacy?'tracker_read_work_item_publication':'tracker_commit_work_item_publication';
  if(attempt===undefined&&saveDiscovery(opened,{...opened.record,nativePublicationAttempt:{digest}},discoveryState)!==undefined)return recover(result,'state-conflict','Resume the same native publication from its saved choice; verify the existing attempt before any write.');
  const args={items:rows.value,approvalDigest:digest};
  const observed=await callNativeWorkflow(root,operation,args);
  // Only the native read-back's explicit incomplete verdict establishes that
  // approved effects are missing. Let the owner reconcile the same keyed rows
  // once, with its existing preflight. Timeout, conflict and unknown outcomes
  // never authorize another write. The next invocation first reads again.
  const reconciled=operation==='tracker_read_work_item_publication'&&!observed.ok&&observed.error.code==='publication_incomplete';
  const published=reconciled?await callNativeWorkflow(root,'tracker_commit_work_item_publication',args):observed;
  if(!published.ok||!object(published.value)||published.value.kind!=='publication-read-back'||published.value.approvalDigest!==digest)return recover(result,published.ok?'native-publication-unverified':published.error.code,
    (published.ok?'The native publication result could not be verified.':published.error.message)+' Resume the exact saved attempt through native read-back; do not approve again or repeat an uncertain write. If the native owner confirms an incomplete batch, reconcile it with CWP using the original approved digest.');
  const tree=inspected.value.work_item_tree;
  const plans=node(tree)?Object.fromEntries(flatten(tree).flatMap(({node})=>node.type==='User Story'&&node.plans.length===1?[[node.path,node.plans[0]]]:[])):{};
  const stories=rows.value.filter(row=>row.kind==='user_story');
  const returned=published.value.items;
  const selected=Array.isArray(returned)&&stories.length===1?returned.find(item=>object(item)&&item.ref===stories[0]?.ref):undefined;
  const receipt={approvalDigest:digest,sourceRevision:requirements.revision,items:returned,plans,
    ...(object(selected)&&text(selected.id)?{selectedStory:selected.id}:{})};
  if(!decodeNativeBacklogPublication(receipt)||!sameSet(receipt.items.map(item=>item.ref),rows.value.map(item=>item.ref))
    ||rows.value.some(row=>{
      const returned=receipt.items.find(item=>item.ref===row.ref);
      const parent=row.parent===undefined?'':receipt.items.find(item=>item.ref===row.parent)?.id;
      return returned?.kind!==row.kind||returned.parent!==parent;
    }))return recover(result,'native-publication-unverified','Recover the same native publication read-back.');
  const current=readSavedDiscovery(root,session,discoveryState);
  if(current===undefined||current.record.nativePublicationAttempt?.digest!==digest
    ||saveDiscovery(current,{...current.record,nativeBacklog:receipt},discoveryState)!==undefined)return recover(result,'state-conflict','Retry next with the same approved source; verify the existing native batch without repeating commit.');
  const brief=await nativeStoryContinuation(root,receipt,requirements,story);
  const continued=brief.ok?{...result,message:{kind:'ready',state:result.state,workflow:brief.value}}:recover(result,brief.error.code,brief.error.message+' '+brief.error.recovery);
  return {...continued,message:{...continued.message,publicationCompleted:{approvalDigest:digest,items:receipt.items,recovered:operation==='tracker_read_work_item_publication',reconciled}}};
}
