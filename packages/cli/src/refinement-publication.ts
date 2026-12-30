/** Publication is a separate UPF transition. Native Agile supplies the artifacts; the
 * existing local project writer applies only the exact, separately approved batch. */
import { readFile } from 'node:fs/promises';
import { resolve, relative, isAbsolute, sep } from 'node:path';
import { sha256 } from '@agent-plugins/compiler';
import { object, text, flatMap, parseSettings, keyedCreationDigest, readLocalCreates, matchesLookupCreation, type Request, type ProjectIO } from '@agent-plugins/project';
import { callNativeWorkflow } from './native-workflow-client.js';
import { safePath } from './tooling-files.js';
import type { PublicationRef, RefinementReceipt } from './question-session.js';

type Draft = { readonly key: string; readonly path: string; readonly revision: string; readonly title: string; readonly body: string };
type Create = Extract<Request,{operation:'create_work_item'}>;
const field = (lines: readonly string[], key: string): string | undefined => {
  const matching = lines.filter(line => line.startsWith(key + ':'));
  return matching.length === 1 ? matching[0]?.slice(key.length+1).trim().replace(/^(['"])(.*)\1$/u,'$2') : undefined;
};
const contained = (root:string, path:string):boolean => {
  const child=relative(root,path);
  return child!=='' && child!=='..' && !child.startsWith('..'+sep) && !isAbsolute(child);
};

/** Boundary check only: identity, parent and bytes. Native Agile owns content and quality. */
export const readRefinementDrafts = async (root:string, artifacts:string, receipt:RefinementReceipt, paths:unknown, native=false):Promise<readonly Draft[]|undefined> => {
  const selected=receipt.selected;
  if (selected===undefined || selected.length===0 || !object(paths) || Object.keys(paths).length!==selected.length
    || !selected.every(key=>text(paths[key])) || new Set(Object.values(paths)).size!==selected.length) return undefined;
  const options=receipt.choice.question.kind==='several'?receipt.choice.question.options:[];
  const drafts=await Promise.all(selected.map(async key=>{
    const path=resolve(root,paths[key] as string);
    const body=contained(resolve(root,artifacts),path) && path.endsWith('.md') && await safePath(root,path)
      ? await readFile(path,'utf8').catch(()=>undefined):undefined;
    const front=body?.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u)?.[1]?.split(/\r?\n/u)??[];
    const heading=body?.split(/\r?\n/u).find(line=>line.startsWith('# '));
    const title=native?heading?.slice(2):options.find(option=>option.key===key)?.label;
    return body!==undefined && text(title) && (native || field(front,'type')==='ticket' && field(front,'work_item_type')==='Task'
      && field(front,'parent_id')===receipt.story && !front.some(line=>line.startsWith('provider_id:'))
      && heading==='# '+title)
      ? {key,path:relative(root,path),revision:'sha256:'+sha256(body),title,body}:undefined;
  }));
  return drafts.every((draft):draft is Draft=>draft!==undefined) && new Set(drafts.map(draft=>draft.path)).size===drafts.length && new Set(drafts.map(draft=>draft.title)).size===drafts.length?drafts:undefined;
};
export const draftReferences = (drafts:readonly Draft[])=>Object.fromEntries(drafts.map(({key,path,revision})=>[key,{path,revision}]));
export const refinementDigest = (root:string, marker:PublicationRef, receipt:RefinementReceipt, drafts:readonly Draft[]) =>
  'sha256:'+sha256(JSON.stringify([root,'local',marker.session,marker.digest,receipt.story,receipt.planRevision,draftReferences(drafts)]));
const requestFor=(root:string,marker:PublicationRef,receipt:RefinementReceipt,draft:Draft):Create=>({
  operation:'create_work_item',kind:'task',parent:receipt.story,title:draft.title,description:draft.body,
  requestKey:sha256(JSON.stringify([root,marker.session,receipt.story,draft.key])),
});

/** One writer: the same keyed local project operation used by draft-publication.
 * Reconcile by deterministic key, never replace uncertain or conflicting creates. */
export const publishRefinement = async(root:string, io:ProjectIO, marker:PublicationRef, receipt:RefinementReceipt, drafts:readonly Draft[],
  stillApproved:()=>Promise<boolean>, children:()=>Promise<readonly unknown[]|null>):Promise<Readonly<Record<string,string>>|undefined>=>{
  const requests=drafts.map(draft=>({key:draft.key,request:requestFor(root,marker,receipt,draft)}));
  const resolveMatches=async()=>{
    const found=await readLocalCreates(root,requests.map(({request})=>request.requestKey!));
    const rows=await children();
    if(!found.ok||rows===null)return undefined;
    const verified=requests.map(({key,request})=>{
      const matched=found.value.filter(item=>item.creation?.key===request.requestKey);
      const sameTitle=rows.filter(row=>object(row)&&row.title===request.title);
      const existing=matched[0];
      return matched.length===0&&sameTitle.length===0?{key}
        : matched.length===1&&existing!==undefined&&sameTitle.length===1&&object(sameTitle[0])&&sameTitle[0].id===existing.id
          &&matchesLookupCreation(existing,request,keyedCreationDigest(request)!)?{key,id:existing.id}:undefined;
    });
    return verified.every((item):item is {key:string;id?:string}=>item!==undefined)?verified:undefined;
  };
  if(!await stillApproved()||await resolveMatches()===undefined)return undefined;
  const applied=await requests.reduce<Promise<boolean>>((pending,{key,request})=>pending.then(async ok=>{
    if(!ok||!await stillApproved())return false;
    const matched=await resolveMatches();
    if(matched===undefined)return false;
    if(matched.some(item=>item.key===key&&item.id!==undefined))return true;
    const result=await io.local(request)();
    return result.ok;
  }),Promise.resolve(true));
  const final=applied&&await stillApproved()?await resolveMatches():undefined;
  return final!==undefined&&final.every(item=>text(item.id))
    ?Object.fromEntries(final.map(item=>[item.key,item.id!])):undefined;
};
export const localRefinementScope=async(io:ProjectIO,artifacts:string):Promise<boolean>=>{
  const settings=flatMap(await io.readSettings(),parseSettings);
  return settings.ok&&settings.value.tracker.adapter==='local'&&settings.value.artifactsPath===artifacts;
};


/** The native filesystem Task convention records an explicit lifecycle marker.
 * Never infer completion from a title, quoted text or a fenced example. */
export const nativeTaskDone = (body: string): boolean => {
  const lines = body.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/u, '').split(/\r?\n/u);
  return !lines.some(line => /^\s*(?:`{3,}|~{3,})/u.test(line))
    && lines.filter(line => /^State:/u.test(line)).length === 1
    && lines.includes('State: Done');
};

/** The native role is the contract, not the localized title or prose. */
const isBreakdown = (body: string): boolean => field(
  body.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u)?.[1]?.split(/\r?\n/u)??[], 'task_role'
)==='breakdown';

export const nativeBreakdownReady = (drafts: readonly Draft[]): boolean => {
  const breakdown = drafts.filter(draft=>isBreakdown(draft.body));
  return breakdown.length===1 && nativeTaskDone(breakdown[0]!.body);
};

/** Reconcile only the exact, approved Task output to its native state.
 * The same persisted Task ID remains authoritative after lost acknowledgement. */
export const reconcileNativeTaskStates = async (io: ProjectIO, receipt: RefinementReceipt, drafts: readonly Draft[],
    children: () => Promise<readonly unknown[] | null>, stillApproved: () => Promise<boolean>): Promise<boolean> => {
  const matches = (row: unknown, draft: Draft) => object(row) && row.id === receipt.tasks?.[draft.key]
    && row.kind === 'task' && row.parent === receipt.story && row.title === draft.title && row.description === draft.body;
  const completed = drafts.filter(draft => isBreakdown(draft.body) && nativeTaskDone(draft.body));
  if (!nativeBreakdownReady(drafts)) return false;
  if (receipt.publication?.consent !== 'accepted' || !await stillApproved()) return false;
  const applied = await completed.reduce<Promise<boolean>>(async (previous, draft) => {
    if (!await previous || !await stillApproved()) return false;
    const rows = await children();
    const row = rows?.find(entry => matches(entry, draft));
    if (!object(row) || !text(row.id)) return false;
    switch (row.state) {
      case 'done': return true;
      case 'backlog': return (await io.local({ operation: 'transition_work_item', ref: row.id, state: 'done',
        expectedState: 'backlog', expectedTask: { parent: receipt.story, title: draft.title, description: draft.body } })()).ok;
      default: return false;
    }
  }, Promise.resolve(true));
  const final = applied && await stillApproved() ? await children() : null;
  return final !== null && completed.every(draft => final.some(row => matches(row, draft) && object(row) && row.state === 'done'));
};

/** Native CWP is the publication owner for its configured board. UPF passes
 * the frozen native Task artifacts and retains only the returned references. */
export const nativeRefinementPublication=async(root:string,marker:PublicationRef,receipt:RefinementReceipt,drafts:readonly Draft[],approvalDigest?:string)=>{
  const items=drafts.map(draft=>({ref:draft.key,requestKey:requestFor(root,marker,receipt,draft).requestKey!,
    kind:"task",title:draft.title,description:draft.body,parentId:receipt.story}));
  return callNativeWorkflow(root,approvalDigest===undefined?"tracker_preview_work_item_publication":"tracker_commit_work_item_publication",
    {items,...(approvalDigest===undefined?{}:{approvalDigest})});
};
