import { readFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { sha256 } from '@agent-plugins/compiler';
import { fail, object, ok, parseJson, text, type Result } from '@agent-plugins/project';
import { agileArtifacts, AGILE_SERVER, inspectNativeAgile } from './tooling-agile-runtime.js';
import { safePath } from './tooling-files.js';
import { callNativeWorkflow } from './native-workflow-client.js';
import { decodeNativeBacklogPublication, publicationApprovalEvent, publicationConsent, publicationDecision, readSavedDiscovery, saveDiscovery, verifiedRequirements, type NativeBacklogPublication, type RequirementsRef } from './question-session.js';
import { discoveryState } from './question-command.js';
import { NATIVE_CODEX_RELEASE } from './native-codex-pin.js';
import { command } from './tooling-process.js';
import { discoveryProgress } from './discovery-progress.js';
import type { DiscoveryDelivery } from '@agent-plugins/workflows';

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
    instruction:selected===undefined?'Choose the existing published Story to plan; do not redraft or republish the backlog.':
      'Hand this exact Story and its Tasks to native Codex Workflows write-spec. For a multi-Story source, native BMad scopes the named requirements with the existing IDs before CWP verifies planning. Refine the existing Agile plan, publish and verify the native specifications, then follow native Ready and Start. No implementation is authorized here.'});
}

/** Read the native owner's current continuation, without re-running Agile. */
export async function nativeStoryContinuation(root:string,receipt:NativeBacklogPublication,story?:string):Promise<Result<Readonly<Record<string,unknown>>>> {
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
    ok({...brief.value,planning:assessment.value});
}

/** The only fresh integrated backlog handoff. ABT decides maturity and CWP
 * owns tracker preview/apply. UPF retains only the returned references. */
export async function nativeAgileStage(root:string,result:DiscoveryDelivery,session:string,language:string,tracker:string,story?:string):Promise<DiscoveryDelivery> {
  const opened=readSavedDiscovery(root,session,discoveryState);
  if(opened===undefined)return recover(result,'state-missing','Restore the same Discovery session.');
  const requirements=verifiedRequirements(root,opened.record);
  if(requirements===undefined)return recover(result,'requirements-unverified','Complete the native BMad requirements handoff.');
  const existing=opened.record.nativeBacklog;
  if(existing!==undefined){
    if(tracker!=='local')return recover(result,'tracker-scope-changed','Restore the native tracker selected for this publication receipt.');
    if(existing.sourceRevision!==requirements.revision)return recover(result,'native-publication-stale','Restore the exact source tied to the native publication receipt.');
    const brief=await nativeStoryContinuation(root,existing,story);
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
      instruction:'Invoke the native Agile tool once. Let its review component own the interaction. After it reports complete, call UPF next with the same session. Do not ask additional refinement or Task-selection questions.'}}};
  }
  if(tracker!=='local')return recover(result,'native-publication-unavailable','Agile refinement is complete. Native CWP batch publication is not qualified for the selected '+tracker+' provider. Preserve the exact reviewed artifacts, reconcile the configured native provider and retry; never switch to a different tracker.');
  const rows=await nativePublicationRows(root,requirements,inspected.value);
  if(!rows.ok)return recover(result,rows.error.code,rows.error.message+' '+rows.error.recovery);
  const preview=await callNativeWorkflow(root,'tracker_preview_work_item_publication',{items:rows.value});
  if(!preview.ok||!object(preview.value)||!text(preview.value.approvalDigest))return recover(result,preview.ok?'native-publication-unverified':preview.error.code,preview.ok?'Restore the native CWP publication preview.':preview.error.message+' '+preview.error.recovery);
  const digest=preview.value.approvalDigest;
  if(publicationDecision(opened.record.state,digest)?.answer.consent==='declined')return {...result,message:{kind:'ready',state:result.state,workflow:{
    step:'backlog-refinement',next:'publication-declined',owner:'codex-workflows-plugin',preview:preview.value,
    resumeApprovalEvent:publicationApprovalEvent(digest),
    instruction:'The user declined publication. Retain the native reviewed drafts; do not ask again or write to the tracker. Only use resumeApprovalEvent if the user explicitly asks to publish this same batch.'}}};
  if(publicationConsent(opened.record.state,digest)===undefined)return {...result,message:{kind:'ready',state:result.state,workflow:{step:'backlog-refinement',next:'native-publication-approval',owner:'codex-workflows-plugin',
    preview:preview.value,approvalEvent:publicationApprovalEvent(digest),
    instruction:'Agile is complete. Review the native CWP preview and obtain the one exact tracker publication approval; submit the returned approval event in the same session. Do not modify the approved native work items.'}}};
  const published=await callNativeWorkflow(root,'tracker_commit_work_item_publication',{items:rows.value,approvalDigest:digest});
  if(!published.ok||!object(published.value)||published.value.kind!=='publication-read-back'||published.value.approvalDigest!==digest)return recover(result,published.ok?'native-publication-unverified':published.error.code,published.ok?'Reconcile the same keyed native batch.':published.error.message+' '+published.error.recovery);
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
  if(saveDiscovery(opened,{...opened.record,nativeBacklog:receipt},discoveryState)!==undefined)return recover(result,'state-conflict','Retry next with the same approved source; native CWP reconciles the keyed batch.');
  const brief=nativePlanningBrief(receipt,story);
  return brief.ok?{...result,message:{kind:'ready',state:result.state,workflow:brief.value}}:recover(result,brief.error.code,brief.error.message+' '+brief.error.recovery);
}
