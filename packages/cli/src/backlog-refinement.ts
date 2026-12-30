import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve, relative } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { sha256 } from '@agent-plugins/compiler';
import { isArtifact, object, text, nativeLocalBinding, type ProjectIO } from '@agent-plugins/project';
import { entryChoice, normalizeQuestionAnswer, prepareRenderedQuestion, type DiscoveryDelivery, type QuestionCapabilities, type QuestionResponse } from '@agent-plugins/workflows';
import { question } from './question-command.js';
import { safePath } from './tooling-files.js';
import { readRefinementDrafts, draftReferences, refinementDigest, publishRefinement, localRefinementScope, reconcileNativeTaskStates, nativeBreakdownReady, nativeRefinementPublication } from './refinement-publication.js';
import { readSavedDiscovery } from './question-session.js';
import { discoveryState } from './question-command.js';
import { savePlanningSelection } from './discovery-continuity.js';
import { NATIVE_CODEX_RELEASE } from './native-codex-pin.js';
import { callNativeWorkflow } from './native-workflow-client.js';
import { command } from './tooling-process.js';
import { discoveryProgress } from './discovery-progress.js';
import type { PublicationRef, RefinementReceipt } from './question-session.js';

export const refinementEvent = (event: unknown): boolean => object(event) &&
  (event.kind === 'refinement-task-selection' || event.kind === 'refinement-complete' || event.kind === 'refinement-publish');

const planRevision = async (root: string, path: string, story: string): Promise<string | undefined> => {
  const file = resolve(root, path);
  const body = await safePath(root, file) ? await readFile(file, 'utf8').catch(() => undefined) : undefined;
  const frontmatter = body?.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u)?.[1];
  return body !== undefined && frontmatter?.split(/\r?\n/u).some(line => line.trim() === 'story: ' + story)
    ? 'sha256:' + sha256(body) : undefined;
};
type Rows = (story: string) => Promise<readonly unknown[] | null>;

/** Consume the native owner's result. Artifact presence alone never advances planning. */
export const nativePlanningHandoff = (original: DiscoveryDelivery, receipt: RefinementReceipt, rows: readonly unknown[] | null, assessment?: unknown): DiscoveryDelivery => {
  if (rows === null) return { ...original, message: { kind: 'recovery', state: original.state, instruction: 'Restore the configured tracker read for the selected Story.' } };
  const linkedArtifacts = rows.filter(isArtifact).map(({kind,title,revision})=>({kind,title,revision}));
  const plan = linkedArtifacts.filter(row=>row.kind==='implementation-plan').at(-1);
  const complete = object(assessment) && assessment.kind === 'story-planning-complete' && assessment.id === receipt.story
    && object(assessment.preview) && assessment.preview.kind === 'story-ready-preview' && text(assessment.preview.approvalDigest);
  const skill = complete ? 'start-ticket' : 'write-spec';
  return { ...original, message: { kind:'ready', state:original.state, workflow:{
    step:complete?'implementation':'implementation-planning', next:complete?'story-readiness':'plan-implementation',
    id:receipt.story, tasks:receipt.tasks, planPath:receipt.planPath, planRevision:plan?.revision??receipt.planRevision,
    linkedArtifacts, ...(assessment===undefined?{}:{planning:assessment}),
    ...(complete?{evidence:(assessment.preview as Record<string,unknown>).approvalDigest}:{}),
    nextAction:{plugin:'codex-workflows-plugin',skill},
    skillPath:'.upf-tools/native-codex-workflows/'+NATIVE_CODEX_RELEASE.version+'/skills/'+skill+'/SKILL.md',
    authorization:'readiness-and-start-required',
    instruction:complete
      ? 'Native CWP has verified the planning inputs and returned a Ready preview. Load native start-ticket and present its exact current Ready proposal. Ready and Start require their separate authorizations.'
      : 'Load native Codex Workflows write-spec. Use tracker_assess_story_planning and resolve its exact missing inputs. Reuse named requirements authored by BMad from the approved design; for an older published Story missing requirements, run the native BMad bmad-prd skill in scope-scaled headless mode, reconcile the existing Story and Tasks against those requirements without changing product intent, then register them through CWP. Produce or reuse tech-spec and refine the existing Agile plan at the same path with exact requirement-to-delivery-Task coverage and file inventory. Review, publish and read back through the native gateway. Retry tracker_assess_story_planning; return to the storyboard after a successful result. Do not request Ready or Start until native planning succeeds.'
  } } };
};

export async function resumeNativePlanning(root: string, original: DiscoveryDelivery, receipt: RefinementReceipt, rows: readonly unknown[] | null): Promise<DiscoveryDelivery> {
  const binding = await nativeLocalBinding(root);
  if (!binding.ok) return {...original,message:{kind:'recovery',state:original.state,instruction:binding.error.message}};
  if (binding.value === null) return nativePlanningHandoff(original,receipt,rows);
  const head = await command('git',['rev-parse','HEAD'],root,5_000);
  const progress = await callNativeWorkflow(root,'tracker_resume_story',{ref:receipt.story,head:head.ok?head.value.trim():null});
  if (!progress.ok) return {...original,message:{kind:'recovery',state:original.state,instruction:progress.error.message}};
  const lifecycle = discoveryProgress(progress.value,receipt.story);
  if (lifecycle===null) return {...original,message:{kind:'recovery',state:original.state,instruction:'Restore the same native Story lifecycle evidence.'}};
  if (lifecycle.step!=='published') return {...original,message:{kind:'ready',state:original.state,workflow:lifecycle}};
  const assessment = await callNativeWorkflow(root,'tracker_assess_story_planning',{ref:receipt.story});
  return assessment.ok ? nativePlanningHandoff(original,receipt,rows,assessment.value)
    : {...original,message:{kind:'recovery',state:original.state,instruction:assessment.error.message}};
}

/** Record native Agile's decision and verified output; never generate or persist a Task here. */
export const resumeBacklogRefinement = async (root: string, original: DiscoveryDelivery, marker: PublicationRef,
    capabilities: QuestionCapabilities, pages: Rows, io:ProjectIO, artifacts:string, artifactRows:Rows, event?: unknown, response?: QuestionResponse, fallback?: string): Promise<DiscoveryDelivery> => {
  const recover = (instruction: string): DiscoveryDelivery => ({ ...original, message: { kind: 'recovery', state: original.state, instruction } });
  const binding=await nativeLocalBinding(root);
  if(!binding.ok)return recover(binding.error.message);
  const native=binding.value!==null;
  const planning = marker.planning;
  const saved = planning?.refinement;
  const currentStory = saved?.story ?? (object(event) && text(event.story) ? event.story : undefined);
  if (planning === undefined || currentStory === undefined || !planning.selected?.includes(currentStory) || planning.selected.length !== 1)
    return recover('Select exactly one existing published Story for this refinement handoff. Multi-Story refinement needs a separate qualification.');
  const store = (refinement: RefinementReceipt) => savePlanningSelection(root, marker, { ...planning, refinement });
  const present = (receipt: RefinementReceipt): DiscoveryDelivery => {
    const publication = receipt.publication;
    const decision = receipt.selected === undefined ? receipt.choice : publication !== undefined && publication.consent === undefined ? publication.choice : undefined;
    return { ...original, ...(decision === undefined ? {} : { decision }),
      message: { kind: decision === undefined ? 'ready' : decision.kind === 'needs-input' ? 'needs-input' : 'waiting', state: original.state,
        workflow: {
          step: receipt.tasks !== undefined ? 'implementation-planning' : receipt.drafts !== undefined ? 'publication' : 'backlog-refinement',
          next: receipt.tasks !== undefined ? 'plan-implementation' : receipt.drafts !== undefined
            ? publication?.consent === 'accepted' ? 'apply-refinement-publication' : publication?.consent === 'declined' ? 'publication-declined' : 'approve-refinement-publication'
            : receipt.selected === undefined ? 'select-refinement-tasks' : 'persist-refinement-tasks',
          id: receipt.story, planPath: receipt.planPath, planRevision: receipt.planRevision,
          ...(receipt.selected === undefined ? {} : { selected: receipt.selected, taskOptions: receipt.choice.question.kind === 'several'
            ? receipt.choice.question.options.filter(option => receipt.selected?.includes(option.key ?? '')) : [] }),
          ...(receipt.drafts === undefined ? {} : { drafts: receipt.drafts, publicationDigest: publication?.digest, destination: { adapter:"local", project:root } }),
          ...(receipt.tasks === undefined ? {} : { tasks: receipt.tasks, nextAction:{plugin:"codex-workflows-plugin",skill:"write-spec"}, skillPath:".upf-tools/native-codex-workflows/"+NATIVE_CODEX_RELEASE.version+"/skills/write-spec/SKILL.md" }),
          ...(receipt.tasks === undefined && publication?.consent === 'accepted' ? {
            event: {kind:'refinement-publish',story:receipt.story,digest:publication.digest} } : {}),
          instruction: receipt.tasks !== undefined ? 'Pass the verified existing Story, Tasks and registered requirements to native Codex Workflows write-spec. Follow native planning through tech-spec, refined plan, publication/read-back and tracker_assess_story_planning. This does not authorize implementation.'
            : receipt.drafts !== undefined ? publication?.consent === 'accepted' ? 'Publication consent is saved. Send the returned event to next; the native CWP gateway publishes and returns verified references. Do not call native tracker creation or construct keys.'
              : publication?.consent === 'declined' ? 'Publication declined; preserve the ready-to-publish artifacts.' : 'Agile refinement is complete. Review the exact Task draft paths, titles, parent Story and configured local destination, then ask once for batch publication using the returned decision.'
            : receipt.selected === undefined ? 'Present the saved native Agile task selection; wait for the user. Discovery is complete.'
            : 'Resume native Agile breakdown in filesystem mode. Write the selected Task artifacts using its original skill; include one explicit task_role: breakdown with a standalone State: Done body line and the verified breakdown Definition of Done. Return their paths, keyed by selected option, in event {kind:"refinement-complete",story,drafts}. Do not publish, create tracker items, or ask for another planning approval. The native CWP gateway handles publication after receiving the finished artifacts.',
        } },
    };
  };
  if (saved === undefined) {
    if (!object(event) || event.kind !== 'refinement-task-selection' || !text(event.planPath) || !question(event.question)
      || event.question.kind !== 'several' || !event.question.options.every(option => text(option.key) && text(option.label))
      || new Set(event.question.options.map(option => option.key)).size !== event.question.options.length)
      return recover('Use native Agile to prepare the task list from the saved plan. Submit refinement-task-selection with story, planPath and its several-choice question.');
    const revision = await planRevision(root, event.planPath, currentStory);
    const choice = entryChoice(event.question, randomUUID(), capabilities);
    if (revision === undefined || choice === null) return recover('Restore the plan bound to the selected Story and a valid native Task list.');
    const receipt = { story: currentStory, planPath: relative(root, resolve(root, event.planPath)), planRevision: revision, choice };
    return store(receipt) === undefined ? recover('The refinement receipt changed; read the current saved state.') : present(receipt);
  }
  if (saved.tasks === undefined && await planRevision(root, saved.planPath, saved.story) !== saved.planRevision)
    return recover('The saved native plan changed. Reconcile this exact plan and task selection before proceeding.');
  if (object(event) && event.kind === 'refinement-task-selection' && (event.story !== saved.story
    || typeof event.planPath !== 'string' || relative(root, resolve(root, event.planPath)) !== saved.planPath
    || !isDeepStrictEqual(event.question, saved.choice.question))) return recover('The native Task proposal changed. Reconcile the recorded plan and choice before selecting again.');
  if (object(event) && event.kind === 'refinement-complete') {
    if (event.story !== saved.story || saved.tasks !== undefined || !await localRefinementScope(io,artifacts))
      return recover('Use the real selected Story and configured local tracker for this refinement output.');
    const drafts = await readRefinementDrafts(root,artifacts,saved,event.drafts,native);
    if (drafts === undefined) return recover('Return the exact selected native Task draft paths with their original title and parent. Do not create tracker IDs in Agile.');
    if (!native && !nativeBreakdownReady(drafts)) return recover('Ask native Agile to finish exactly one Task with task_role: breakdown and a standalone State: Done line in its body, with actual completed breakdown evidence, before requesting batch publication.');
    const refs = draftReferences(drafts);
    if (saved.drafts !== undefined) return isDeepStrictEqual(saved.drafts,refs) ? present(saved) : recover('The saved native artifacts changed; reconcile the original publication.');
    const preview=native?await nativeRefinementPublication(root,marker,saved,drafts):undefined;
    if(preview!==undefined&&(!preview.ok||!object(preview.value)||!text(preview.value.approvalDigest)))
      return recover(preview.ok?'Native CWP did not return a Task publication preview.':preview.error.message);
    const digest = preview?.ok && object(preview.value) && text(preview.value.approvalDigest)
      ?preview.value.approvalDigest:refinementDigest(root,marker,saved,drafts);
    const choice = prepareRenderedQuestion({instance:randomUUID(),question:{kind:'confirm',explanation:'Publish the reviewed Task drafts under Story '+saved.story+'?\n'+digest,acceptLabel:'Publish Tasks',declineLabel:'Keep drafts locally',safeDefault:'decline'},displayedKeys:['apply','reject'],acceptKey:'apply',answered:false,channel:'needs-input'},capabilities,true);
    if (choice.kind === 'invalid') return recover('The Task publication decision could not be prepared.');
    const receipt={...saved,drafts:refs,publication:{digest,choice}};
    return store(receipt) === undefined ? recover('The saved refinement changed; read the current stage.') : present(receipt);
  }
  if (saved.drafts !== undefined && saved.publication !== undefined) {
    const paths=Object.fromEntries(Object.entries(saved.drafts).map(([key,draft])=>[key,draft.path]));
    const drafts=await readRefinementDrafts(root,artifacts,saved,paths,native);
    const published=saved.publication;
    if (drafts===undefined || !isDeepStrictEqual(draftReferences(drafts),saved.drafts)
      || !native && refinementDigest(root,marker,saved,drafts)!==published.digest || !await localRefinementScope(io,artifacts))
      return recover('The ready-to-publish Task artifacts or destination changed. Preserve the original batch and reconcile.');
    if (object(event) && event.kind==='refinement-publish' && (event.story!==saved.story || event.digest!==published.digest || published.consent!=='accepted'))
      return recover('The exact Task batch needs its saved publication approval before any write.');
    if (saved.tasks !== undefined) return resumeNativePlanning(root,original,saved,await artifactRows(saved.story));
    if (object(event) && event.kind==='refinement-publish') {
      if (!native && !nativeBreakdownReady(drafts)) return recover('The approved native batch lacks an explicit completed Breakdown artifact. Reconcile the actual Agile output and approval before any new writes.');
      const stillApproved=async()=>{
        const latest=readSavedDiscovery(root,marker.session,discoveryState)?.record.publication;
        const current=await readRefinementDrafts(root,artifacts,saved,paths,native);
        return isDeepStrictEqual(latest,marker)&&await localRefinementScope(io,artifacts)&&await planRevision(root,saved.planPath,saved.story)===saved.planRevision
          &&current!==undefined&&isDeepStrictEqual(draftReferences(current),saved.drafts);
      };
      if (!await stillApproved()) return recover('The exact Task batch changed before publication.');
      const result=native?await nativeRefinementPublication(root,marker,saved,drafts,published.digest):undefined;
      if(result!==undefined&&!result.ok)return recover(result.error.message+' '+result.error.recovery);
      const receiptValue=result?.ok?result.value:undefined;
      if(native&&(!object(receiptValue)||receiptValue.kind!=="publication-read-back"||receiptValue.approvalDigest!==published.digest
        ||!Array.isArray(receiptValue.items)||receiptValue.items.length!==drafts.length||
        !receiptValue.items.every((item:unknown,index:number)=>object(item)&&item.ref===drafts[index]?.key&&text(item.id))))
        return recover('Native CWP did not confirm every approved Task reference.');
      const tasks=native&&object(receiptValue)&&Array.isArray(receiptValue.items)
        ?Object.fromEntries(receiptValue.items.map((item:Record<string,string>)=>[item.ref,item.id]))
        :await publishRefinement(root,io,marker,saved,drafts,stillApproved,()=>pages(saved.story));
      if(tasks===undefined)return recover('Task publication stopped. Reconcile exact saved keys and artifacts, then resume the same approved batch; never create replacements.');
      const receipt={...saved,tasks};
      if (!native && !await reconcileNativeTaskStates(io,receipt,drafts,()=>pages(saved.story),stillApproved))
        return recover('The explicit native Breakdown state could not be confirmed. Use the native tracker workflow to verify its actual completed breakdown evidence and satisfy the local Definition of Done, then retry the same approved batch without creating replacements.');
      const updated = store(receipt);
      return updated===undefined?recover('Task read-back succeeded but receipt changed; reconcile the same approved batch.')
        :resumeBacklogRefinement(root,original,updated,capabilities,pages,io,artifacts,artifactRows);
    }
    if (published.consent!==undefined) return response!==undefined||fallback!==undefined
      ?{...original,message:{kind:'ignored',state:original.state}}:present(saved);
    if (fallback!==undefined) {
      const choice=fallback===published.choice.instance?prepareRenderedQuestion({...published.choice.continuation,channel:'needs-input'}, {native:null,canvas:null,reply:true},true):null;
      const receipt=choice!==null&&choice.kind!=='invalid'?{...saved,publication:{...published,choice}}:undefined;
      return receipt!==undefined&&store(receipt)!==undefined?present(receipt):recover('Restore the saved publication approval.');
    }
    if(response!==undefined){
      const answer=normalizeQuestionAnswer(published.choice.continuation,response);
      if(answer.kind!=='answer'||answer.consent===null)return {...present(saved),message:{kind:answer.kind,state:original.state}};
      const receipt={...saved,publication:{...published,consent:answer.consent}};
      return store(receipt)===undefined?recover('The publication approval could not be saved.'):present(receipt);
    }
    return present(saved);
  }
  if(saved.tasks!==undefined)return recover('A prior Task receipt lacks native draft and publication evidence; reconcile it instead of recreating Tasks.');
  if(object(event)&&event.kind==='refinement-publish')return recover('Finish native Agile draft artifacts before publication.');
  if (saved.selected !== undefined) return response !== undefined || fallback !== undefined
    ? { ...original, message: { kind: 'ignored', state: original.state } } : present(saved);
  if (fallback !== undefined) {
    const replacement = fallback === saved.choice.instance ? entryChoice(saved.choice.question, fallback, { native: null, canvas: null, reply: true }) : null;
    return replacement !== null && store({ ...saved, choice: replacement }) !== undefined
      ? present({ ...saved, choice: replacement }) : recover('Restore the recorded task selection.');
  }
  if (response !== undefined) {
    const answer = normalizeQuestionAnswer(saved.choice.continuation, response);
    if (answer.kind !== 'answer') return { ...present(saved), message: { kind: answer.kind, state: original.state } };
    if (answer.custom !== null) return recover('Resolve the custom Task request in native Agile and reconcile the saved Task proposal before continuing.');
    const selected = answer.keys.includes('all') ? saved.choice.displayedKeys.filter(key => key !== 'all') : answer.keys;
    const receipt = { ...saved, selected };
    return selected.length > 0 && store(receipt) !== undefined ? present(receipt) : recover('Select the required native Tasks before continuing.');
  }
  return present(saved);
};
