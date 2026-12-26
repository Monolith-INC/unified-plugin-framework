import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve, relative } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { sha256 } from '@agent-plugins/compiler';
import { object, text, type ProjectIO } from '@agent-plugins/project';
import { entryChoice, normalizeQuestionAnswer, prepareRenderedQuestion, type DiscoveryDelivery, type QuestionCapabilities, type QuestionResponse } from '@agent-plugins/workflows';
import { question } from './question-command.js';
import { safePath } from './tooling-files.js';
import { readRefinementDrafts, draftReferences, refinementDigest, publishRefinement, localRefinementScope, reconcileNativeTaskStates } from './refinement-publication.js';
import { readSavedDiscovery } from './question-session.js';
import { discoveryState } from './question-command.js';
import { savePlanningSelection } from './discovery-continuity.js';
import { planningEvent, resumeImplementationPlan } from './implementation-planning.js';
import { NATIVE_CODEX_RELEASE } from './native-codex-pin.js';
import type { PublicationRef, RefinementReceipt } from './question-session.js';

export const refinementEvent = (event: unknown): boolean => object(event) &&
  (event.kind === 'refinement-task-selection' || event.kind === 'refinement-complete' || event.kind === 'refinement-publish' || planningEvent(event));

const planRevision = async (root: string, path: string, story: string): Promise<string | undefined> => {
  const file = resolve(root, path);
  const body = await safePath(root, file) ? await readFile(file, 'utf8').catch(() => undefined) : undefined;
  const frontmatter = body?.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u)?.[1];
  return body !== undefined && frontmatter?.split(/\r?\n/u).some(line => line.trim() === 'story: ' + story)
    ? 'sha256:' + sha256(body) : undefined;
};
type Rows = (story: string) => Promise<readonly unknown[] | null>;

/** Record native Agile's decision and verified output; never generate or persist a Task here. */
export const resumeBacklogRefinement = async (root: string, original: DiscoveryDelivery, marker: PublicationRef,
    capabilities: QuestionCapabilities, pages: Rows, io:ProjectIO, artifacts:string, artifactRows:Rows, event?: unknown, response?: QuestionResponse, fallback?: string): Promise<DiscoveryDelivery> => {
  const recover = (instruction: string): DiscoveryDelivery => ({ ...original, message: { kind: 'recovery', state: original.state, instruction } });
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
          instruction: receipt.tasks !== undefined ? 'Pass the verified existing Story and Tasks to native Codex Workflows write-spec for implementation planning, using the saved native draft plan as input. This does not authorize implementation.'
            : receipt.drafts !== undefined ? publication?.consent === 'accepted' ? 'Publication consent is saved. Send the returned event to next; UPF publishes through the existing configured local tracker. Do not call native tracker creation or construct keys.'
              : publication?.consent === 'declined' ? 'Publication declined; preserve the ready-to-publish artifacts.' : 'Agile refinement is complete. Review the exact Task draft paths, titles, parent Story and configured local destination, then ask once for batch publication using the returned decision.'
            : receipt.selected === undefined ? 'Present the saved native Agile task selection; wait for the user. Discovery is complete.'
            : 'Resume native Agile breakdown in filesystem mode. Write the selected Task artifacts using its original skill and return their paths, keyed by selected option, in event {kind:"refinement-complete",story,drafts}. Do not publish, create tracker items, or ask for another planning approval. UPF handles publication only after receiving the finished artifacts.',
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
  if (planningEvent(event) && saved.tasks === undefined) return recover('Complete the approved native Task publication before implementation planning.');
  if (saved.implementationPlan === undefined && await planRevision(root, saved.planPath, saved.story) !== saved.planRevision)
    return recover('The saved native plan changed. Reconcile this exact plan and task selection before proceeding.');
  if (object(event) && event.kind === 'refinement-task-selection' && (event.story !== saved.story
    || typeof event.planPath !== 'string' || relative(root, resolve(root, event.planPath)) !== saved.planPath
    || !isDeepStrictEqual(event.question, saved.choice.question))) return recover('The native Task proposal changed. Reconcile the recorded plan and choice before selecting again.');
  if (object(event) && event.kind === 'refinement-complete') {
    if (event.story !== saved.story || saved.tasks !== undefined || !await localRefinementScope(io,artifacts))
      return recover('Use the real selected Story and configured local tracker for this refinement output.');
    const drafts = await readRefinementDrafts(root,artifacts,saved,event.drafts);
    if (drafts === undefined) return recover('Return the exact selected native Task draft paths with their original title and parent. Do not create tracker IDs in Agile.');
    const refs = draftReferences(drafts);
    if (saved.drafts !== undefined) return isDeepStrictEqual(saved.drafts,refs) ? present(saved) : recover('The saved native artifacts changed; reconcile the original publication.');
    const digest = refinementDigest(root,marker,saved,drafts);
    const choice = prepareRenderedQuestion({instance:randomUUID(),question:{kind:'confirm',explanation:'Publish the reviewed Task drafts under Story '+saved.story+'?\n'+digest,acceptLabel:'Publish Tasks',declineLabel:'Keep drafts locally',safeDefault:'decline'},displayedKeys:['apply','reject'],acceptKey:'apply',answered:false,channel:'needs-input'},capabilities,true);
    if (choice.kind === 'invalid') return recover('The Task publication decision could not be prepared.');
    const receipt={...saved,drafts:refs,publication:{digest,choice}};
    return store(receipt) === undefined ? recover('The saved refinement changed; read the current stage.') : present(receipt);
  }
  if (saved.drafts !== undefined && saved.publication !== undefined) {
    const paths=Object.fromEntries(Object.entries(saved.drafts).map(([key,draft])=>[key,draft.path]));
    const drafts=await readRefinementDrafts(root,artifacts,saved,paths);
    const published=saved.publication;
    if (drafts===undefined || !isDeepStrictEqual(draftReferences(drafts),saved.drafts)
      || refinementDigest(root,marker,saved,drafts)!==published.digest || !await localRefinementScope(io,artifacts))
      return recover('The ready-to-publish Task artifacts or destination changed. Preserve the original batch and reconcile.');
    if (object(event) && event.kind==='refinement-publish' && (event.story!==saved.story || event.digest!==published.digest || published.consent!=='accepted'))
      return recover('The exact Task batch needs its saved publication approval before any write.');
    if (saved.tasks !== undefined) {
      const rows=await pages(saved.story);
      const verified = (rows: readonly unknown[] | null) => rows !== null && rows.length === drafts.length
        && drafts.every(draft=>rows.some(row=>object(row)&&row.id===saved.tasks?.[draft.key]&&row.kind==='task'&&row.parent===saved.story&&row.title===draft.title&&row.description===draft.body));
      if (!verified(rows)) return recover('The verified Task receipt no longer matches the tracker. Reconcile the existing IDs.');
      const current = async () => isDeepStrictEqual(readSavedDiscovery(root,marker.session,discoveryState)?.record.publication, marker)
        && await localRefinementScope(io,artifacts);
      if (!await reconcileNativeTaskStates(io, saved, drafts, () => pages(saved.story), current))
        return recover('The explicit native Task Done state could not be confirmed. Reconcile the same approved Task; do not recreate it.');
      const outcome = await resumeImplementationPlan(root, io, saved, async () => {
        const children = await pages(saved.story);
        return verified(children) ? children : null;
      }, () => artifactRows(saved.story), current, receipt => store(receipt) !== undefined, planningEvent(event) ? event : undefined);
      if (outcome.kind === 'recovery') return recover(outcome.instruction);
      const plan = outcome.receipt.implementationPlan;
      const final = plan?.complete === true;
      const prior = present(outcome.receipt);
      const workflow = object(prior.message.workflow) ? prior.message.workflow : {};
      return { ...prior, message: { ...prior.message, workflow: { ...workflow,
        step: final ? 'implementation' : 'implementation-planning',
        next: final ? 'story-readiness' : plan === undefined ? 'plan-implementation' : 'persist-implementation-plan',
        planRevision: plan?.revision ?? saved.planRevision,
        linkedArtifacts: outcome.artifacts.map(({kind,title,revision})=>({kind,title,revision})),
        ...(plan === undefined ? {} : { nativeReview: { task:plan.nativeTask, version:plan.nativeVersion }, originalPlanRevision:saved.planRevision }),
        ...(final ? { nextAction:{plugin:'codex-workflows-plugin',skill:'start-ticket'}, skillPath:'.upf-tools/native-codex-workflows/'+NATIVE_CODEX_RELEASE.version+'/skills/start-ticket/SKILL.md', authorization:'readiness-and-start-required' } : {}),
        instruction: final ? 'The accepted implementation plan is saved at the same path and verified on the Story. Continue native Story readiness using the exact linked requirements and tech-spec; missing prerequisites must be resolved. Do not start or write code without Start authorization.'
          : plan === undefined ? 'Load the returned pinned write-spec skill and its implementation-plan template. Read the exact Story, Tasks and linked artifacts using workflow-integrations.tracker_get_work_item, tracker_list_children and tracker_list_artifacts. Refine the existing Agile plan into an execution plan; retain the scope and map the published Tasks and requirements. Submit next with event {kind:"implementation-plan-review",story:"'+saved.story+'",content:"<complete refined Markdown>"}. UPF submits these exact bytes to native write-spec for review. Do not change the canonical plan or publish directly. Address native critiques if returned.'
          : 'Native write-spec accepted the exact plan; its revision and original draft are saved. Call next without an event to persist and verify the same revision. Do not replan or ask for another approval.',
      } } };
    }
    if (object(event) && event.kind==='refinement-publish') {
      const stillApproved=async()=>{
        const latest=readSavedDiscovery(root,marker.session,discoveryState)?.record.publication;
        const current=await readRefinementDrafts(root,artifacts,saved,paths);
        return isDeepStrictEqual(latest,marker)&&await localRefinementScope(io,artifacts)&&await planRevision(root,saved.planPath,saved.story)===saved.planRevision
          &&current!==undefined&&isDeepStrictEqual(draftReferences(current),saved.drafts);
      };
      const tasks=await publishRefinement(root,io,marker,saved,drafts,stillApproved,()=>pages(saved.story));
      if(tasks===undefined)return recover('Task publication stopped. Reconcile exact saved keys and artifacts, then resume the same approved batch; never create replacements.');
      const receipt={...saved,tasks};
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
