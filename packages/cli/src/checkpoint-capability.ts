import { sha256, stableJson, type JsonValue } from "@agent-plugins/compiler";
import { fail, isArtifact, isKind, isState, object, ok, text, type CheckpointTransition, type Request, type Result, type Settings } from "@agent-plugins/project";
import { activationDestination } from "./activation-approval.js";

export const checkpointGrantEnv = "UPF_CWP_CHECKPOINT_GRANT";
type GuardedTransition = Extract<Request,{operation:"transition_work_item"}>;
type GuardedWrite = CheckpointTransition | GuardedTransition;
export type CheckpointGrant = { readonly destination:string; readonly requestDigest:string };
const denied = ():Result<never> => fail("checkpoint-conflict", "The scoped checkpoint capability is invalid or changed.", "Preview the selected ticket again before applying its approved checkpoint.");
const optionalText = (value:unknown):boolean => value===undefined || text(value);
const checkpoint = (value:unknown):value is CheckpointTransition => object(value) && value.operation==="commit_checkpoint"
  && text(value.ref) && isState(value.from) && (value.to==="ready" || value.to==="in_progress" || value.to==="done")
  && isArtifact(value.checkpoint) && Array.isArray(value.evidence) && value.evidence.every(isArtifact)
  && (value.expectedKind===undefined || isKind(value.expectedKind))
  && (value.expectedProviderRevision===undefined || Number.isSafeInteger(value.expectedProviderRevision) && Number(value.expectedProviderRevision)>0)
  && [value.expectedScope,value.activeKind,value.activeRevision,value.title,value.descriptionRevision].every(optionalText)
  && (value.parent===undefined || typeof value.parent==="string")
  && (value.childIds===undefined || Array.isArray(value.childIds) && value.childIds.every(text) && new Set(value.childIds).size===value.childIds.length)
  && (value.childStates===undefined || Array.isArray(value.childStates) && value.childStates.every((item)=>object(item)&&text(item.id)&&isState(item.state))
    && new Set(value.childStates.map((item)=>item.id)).size===value.childStates.length)
  && (value.artifactSets===undefined || Array.isArray(value.artifactSets) && value.artifactSets.every((group)=>object(group)&&text(group.kind)
    && Array.isArray(group.artifacts)&&group.artifacts.every((item)=>isArtifact(item)&&item.kind===group.kind))
    && new Set(value.artifactSets.map((group)=>group.kind)).size===value.artifactSets.length);
const transition = (value:unknown):value is GuardedTransition => object(value) && value.operation==="transition_work_item"
  && text(value.ref) && value.state==="in_progress" && (value.expectedState==="ready" || value.expectedState==="in_progress")
  && object(value.expectedReady) && isArtifact(value.expectedReady.receipt)
  && (value.expectedReady.expectedKind===undefined||isKind(value.expectedReady.expectedKind))
  && isArtifact(value.expectedReady.marker)
  && Array.isArray(value.expectedReady.artifacts) && value.expectedReady.artifacts.every(isArtifact)
  && Array.isArray(value.expectedReady.artifactSets) && value.expectedReady.artifactSets.every((group)=>object(group)&&text(group.kind)
    &&Array.isArray(group.artifacts)&&group.artifacts.every((item)=>isArtifact(item)&&item.kind===group.kind))
  && new Set(value.expectedReady.artifactSets.map((group)=>group.kind)).size===value.expectedReady.artifactSets.length
  && Array.isArray(value.expectedReady.taskIds) && value.expectedReady.taskIds.every(text)
  && new Set(value.expectedReady.taskIds).size===value.expectedReady.taskIds.length
  && text(value.expectedReady.title) && typeof value.expectedReady.parent==="string" && text(value.expectedReady.descriptionRevision)
  && text(value.expectedReady.branch) && optionalText(value.expectedReady.expectedScope)
  && (value.expectedReady.expectedState===undefined || value.expectedReady.expectedState==="ready" || value.expectedReady.expectedState==="in_progress");

/** Same sorted compact JSON digest as the native CWP grant; request bytes travel over MCP. */
export const checkpointRequestDigest = (request:unknown):string => 'sha256:'+sha256(JSON.stringify(JSON.parse(stableJson(request as JsonValue))));
export const parseCheckpointGrant = (value:unknown):Result<CheckpointGrant> => object(value) && Object.keys(value).length===2 && text(value.destination)
  && typeof value.requestDigest==='string' && /^sha256:[a-f0-9]{64}$/u.test(value.requestDigest)
  ? ok({destination:value.destination,requestDigest:value.requestDigest}) : denied();

export const authorizeCheckpoint = (project:string,settings:Settings,grant:CheckpointGrant,request:unknown):Result<GuardedWrite> =>
  grant.destination===activationDestination(project,settings) && (checkpoint(request)||transition(request))
  && checkpointRequestDigest(request)===grant.requestDigest ? ok(request) : denied();
