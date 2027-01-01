import type { Result, VendorAdapter, VendorBundle } from "@agent-plugins/compiler";
import type { WorkflowName } from "@agent-plugins/core";
import { agentContinuityAdapter } from "./continuity.js";
import { knowledgeStoreAdapter } from "./knowledge.js";
import { superpowersImplementationAdapter } from "./implementation.js";
import { managedHandoff } from "./management-handoff.js";

import type { WorkflowAdapter } from "./adapter.js";
import type { OnboardedLock } from "./lock.js";
import { reviewToolkitAdapter } from "./code-review.js";
import { backlogTrackingAdapter } from "./project-tracking.js";

export { backlogTrackingAdapter, TRACKING_OPERATIONS, NATIVE_TRACKING_OPERATIONS, isNativeTrackingOperation, nativeAgileSkills, TRACKING_CONTRACT_VERSION, type TrackingAdapter, type TrackingOperation } from "./project-tracking.js";
export { resolveDraftTree } from "./tracking-draft-tree.js";
export { selectContent, providerLeak, type ContentSelection } from "./content-view.js";

export {
  chooseQuestionChannel,
  normalizeQuestionAnswer,
  prepareQuestion,
  prepareRenderedQuestion,
  type ChannelCapability,
  type DecisionContext,
  type NativeQuestionPort,
  type PreparedQuestion,
  type QuestionAnswer,
  type QuestionCapabilities,
  type QuestionChannel,
  type QuestionResponse,
} from "./question-channel.js";
export { questionRecoveryUnit, type QuestionInterruption, type QuestionRecoveryLookup, type QuestionRecoveryUnit } from "./question-recovery.js";

export {
  brainstormingDiscoveryAdapter,
  DISCOVERY_CONTRACT_VERSION,
  DISCOVERY_OPERATIONS,
  type DiscoveryAdapter,
  type DiscoveryOperation,
} from "./discovery.js";
import { brainstormingDiscoveryAdapter } from "./discovery.js";

export { DISCOVERY_STORYBOARD, resolveDiscoveryStep, validateDiscoveryStoryboard,
  type DiscoveryDirection, type DiscoveryNode, type DiscoveryStep, type DiscoveryStoryboard,
  type StoryboardIssue, type StoryboardValidation } from "./discovery-storyboard.js";
export { isDiscoveryChoiceScope, nextDiscovery, stageNativeDesign, reviewHeading, type DiscoveryActive, type DiscoveryChoiceScope, type DiscoveryEvent, type DiscoveryGuidance, type DiscoveryNext, type DiscoveryPaused, type DiscoveryState, type DiscoveryWaiting } from "./discovery-next.js";
export type { DiscoveryDelivery, DiscoveryMessage, DiscoveryRuntime } from "./discovery-host.js";
export { reduceElicitation, type ElicitationAction, type ElicitationResult, type ElicitationState } from "./elicitation.js";
export { resolveQuestion, type CatalogResult, type DirectionQuestionInput, type QuestionId, type QuestionWording } from "./question-catalog.js";

export {
  adapterPlugins,
  checkAdapterReadiness,
  checkCompanionReadiness,
  type BindingScope,
  checkPluginBinding,
  mappingDigest,
  firstFailure,
  projectSkillName,
  PROJECT_KNOWLEDGE_DISCOVER,
  PROJECT_KNOWLEDGE_SETUP,
  pinMatches,
  sourceMatches,
  type Monoid,
  type NonEmpty,
  type BindingFacts,
  type InstalledPlugin,
  type PluginKnowledgeStore,
  type PluginSkillRef,
  type Readiness,
  type ReadinessFacts,
  type Recovery,
  type ReadinessStep,
  type SkillComposition,
  type ContentView,
  type WorkflowAdapter,
} from "./adapter.js";

export { renderSkill, type Rendered } from "./render.js";

export {
  SHARED_INTERACTION_SECTION,
  checkQuestionWording,
  concatAll,
  groupOptions,
  renderNativeQuestionGuidance,
  renderNumberedFallback,
  wordingFindings,
  type ConfirmQuestion,
  type PublicationChoice,
  type OptionGroup,
  type Question,
  type QuestionOption,
  type SeveralQuestion,
  type SingleQuestion,
  type WordingFinding,
  type WordingFindingCode,
} from "./questions.js";

export {
  classifyReadinessFailure,
  formatRepairSummary,
  prepareRepairDecision,
  planRepair,
  repairActions,
  type FailureClassification,
  type FailureSeverity,
  type RepairAction,
  type RepairContext,
  type RepairPlan,
  type SevereFailureKind,
} from "./repair.js";

export {
  EMPTY_LOCK,
  LEGACY_LOCK_FILE,
  LOCK_FILE,
  lockText,
  parseLock,
  pinFor,
  bindingPins,
  pluginSourceChecksum,
  withPin,
  type OnboardedLock,
  type ParsedLock,
  type PluginPin,
  type ContentSource,
} from "./lock.js";

export { parseRange, parseVersion, satisfies, type Version, type VersionRange } from "./versions.js";

import { assemblePluginSource as assembleSource, assembleSkills as assembleWith, type Assembled } from "./assemble.js";

export type { Assembled } from "./assemble.js";

export {
  CODE_REVIEW_CONTRACT_VERSION,
  CODE_REVIEW_OPERATIONS,
  reviewToolkitAdapter,
  type CodeReviewAdapter,
  type CodeReviewOperation,
} from "./code-review.js";

/** The active adapter for each workflow; a missing or unknown workflow name does not compile. */
export const WORKFLOWS: Readonly<Record<WorkflowName, WorkflowAdapter<string>>> = Object.freeze({
  "code-review": reviewToolkitAdapter,
  discovery: brainstormingDiscoveryAdapter,
  "project-tracking": backlogTrackingAdapter,
  continuity: agentContinuityAdapter,
  implementation: superpowersImplementationAdapter,
  knowledge: knowledgeStoreAdapter,
});

export { KNOWLEDGE_OPERATIONS, KNOWLEDGE_CONTRACT_VERSION, knowledgeStoreAdapter, type KnowledgeAdapter, type KnowledgeOperation } from "./knowledge.js";

export { IMPLEMENTATION_OPERATIONS, IMPLEMENTATION_CONTRACT_VERSION, superpowersImplementationAdapter, renderImplementationMode, isNativeImplementationOperation, nativeImplementationSkillPath, type ImplementationMode, type ImplementationAdapter, type ImplementationOperation } from "./implementation.js";

export { CONTINUITY_OPERATIONS, CONTINUITY_CONTRACT_VERSION, agentContinuityAdapter, type ContinuityAdapter, type ContinuityOperation } from "./continuity.js";

const WORKFLOW_LOOKUP: ReadonlyMap<string, WorkflowAdapter<string>> = new Map(Object.entries(WORKFLOWS));

/** The adapter for a workflow name from untrusted input, or `undefined`. */
export const findWorkflow = (name: string): WorkflowAdapter<string> | undefined => WORKFLOW_LOOKUP.get(name);

const ACTIVE_ADAPTERS: readonly WorkflowAdapter<string>[] = Object.freeze(Object.values(WORKFLOWS));

export type { ManagedHandoff } from "./management-handoff.js";
/** Select only the managed guidance for one active operation. */
export const renderManagedHandoff = (operation: string) => managedHandoff(operation, ACTIVE_ADAPTERS);

/** Renders template skills from the active adapters (or the given ones) and the framework's lock; others pass through. Pure. */
export const assembleSkills = (
  skills: ReadonlyMap<string, string>,
  lock: OnboardedLock,
  adapters: readonly WorkflowAdapter<string>[] = ACTIVE_ADAPTERS,
): Assembled => assembleWith(skills, adapters, lock);

/** Copies a plugin source into a fresh staging directory with its template skills assembled. Release-time only. */
export const assemblePluginSource = (sourceRoot: string, stagingRoot: string): Assembled =>
  assembleSource(sourceRoot, stagingRoot, ACTIVE_ADAPTERS);

import {
  buildVendorBundle as buildWith,
  releasePayloads as releaseWith,
  withAssembledSource as stageWith,
  type PayloadReport,
  type ReleaseLayout,
  type Staged,
} from "./release.js";

export {
  SHIPPED_PLUGINS,
  repositoryShippedSources,
  withPayloadsRoot,
  type PayloadReport,
  type ReleaseLayout,
  type ShippedSource,
  type Staged,
} from "./release.js";

/** Runs `use` on a temporary, assembled copy of the plugin at `sourceRoot`, then removes the copy. */
export const withAssembledSource = <A>(sourceRoot: string, use: (assembledRoot: string) => A): Staged<A> =>
  stageWith(sourceRoot, ACTIVE_ADAPTERS, use);

/** Builds or verifies one host's payloads for every shipped plugin, assembled with the active adapters. */
export const releasePayloads = (operation: string, adapter: VendorAdapter, layout: ReleaseLayout): readonly PayloadReport[] =>
  releaseWith(operation, adapter, layout, ACTIVE_ADAPTERS);

/** Builds one host's bundle in memory from a plugin source checkout, assembled with the active adapters. */
export const buildVendorBundle = (sourceRoot: string, adapter: VendorAdapter): Result<VendorBundle> =>
  buildWith(sourceRoot, adapter, ACTIVE_ADAPTERS);

export { isDiscoveryWork, isSelection, isSkillEvidence } from './discovery-work.js';
export { entryChoice, extrasQuestion, isDiscoveryOperation, modeQuestion } from './discovery-entry.js';
export { bindChoice, choiceBlueprint, type ChoiceCanvasPort, type ChoiceView, type PendingChoice } from './presentation/blueprints/choice.js';
export { projectDiscoveryRequirementIds, type RequirementProjection } from './discovery-requirement-ids.js';

export { DESIGN_DRAFT_HANDOFF, AGILE_STAGE_HANDOFF, agileSkillPath } from "./tracking-protocol.js";
export { recordDecision, type DiscoveryDecision } from './discovery-decisions.js';

export { MANAGEMENT_POLICY, extensionRoleDefaults, type ExtensionRole, type ManagementAccess, type ManagementEffort, type ManagementOperation, type ManagementRoleId, type ManagementRolePolicy, type ManagementTier } from "./management-policy.js";
export { resolveManagementAssignment, type ManagementAssignment, type ManagementProfile, type ManagementProfileAdapter, type ManagementResolution } from "./management-resolution.js";
export { prepareManagementAssignment, type ManagementBrief, type ManagementPreparation, type ManagementPreparationAdapter, type ManagementPreparationRequest } from "./management-preparation.js";
export { decideManagementExecution, type PreparedManagementAssignment, type ManagementExecutionAssignment, type ManagementActiveAssignment, type ManagementReport, type ManagementAcceptanceEvidence, type ManagementEffect, type ManagementEffectObservation, type ManagementExecutionInput, type ManagementExecutionDecision } from "./management-execution.js";
