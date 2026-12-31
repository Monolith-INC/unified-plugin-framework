import type { PluginSkillRef, WorkflowAdapter } from "./adapter.js";
import { TRACKING_CONTENT, TRACKING_LICENSE } from "./tracking-content.js";
import { agileSkillPath, TRACKING_PROTOCOL } from "./tracking-protocol.js";

/** Project-tracking contract v1: approved designs become traceable, implementable work. */
export const TRACKING_OPERATIONS = Object.freeze([
  "track-from-design", "track-enrich", "track-validate", "track-decompose",
  "track-split", "track-breakdown", "track-amend",
] as const);
/** Stable transport binding IDs; these operations have no framework skill or content-view entry. */
export const NATIVE_TRACKING_OPERATIONS = Object.freeze([
  "track-enrich", "track-validate", "track-decompose", "track-breakdown",
] as const);
export const isNativeTrackingOperation = (operation: string): boolean =>
  NATIVE_TRACKING_OPERATIONS.some((native) => native === operation);
export type TrackingOperation = (typeof TRACKING_OPERATIONS)[number];
export type TrackingAdapter = WorkflowAdapter<TrackingOperation>;
export const TRACKING_CONTRACT_VERSION = "1.0.0";

const ref = (skill: string): PluginSkillRef => Object.freeze({ plugin: "agile-backlog-toolkit", skill });

/** Content views for existing-item planning. The approved-design entry hands drafting to the pinned generator. */
export const backlogTrackingAdapter: TrackingAdapter = Object.freeze({
  workflow: "project-tracking",
  contractVersion: TRACKING_CONTRACT_VERSION,
  composition: "content-view",
  fulfil: Object.freeze({
    "track-from-design": Object.freeze([ref("refine-backlog")] as const),
    "track-enrich": Object.freeze([ref("enrich-work-item")] as const),
    "track-validate": Object.freeze([ref("validate-artifact"), ref("auto-fix-artifact")] as const),
    "track-decompose": Object.freeze([ref("decompose-backlog")] as const),
    "track-split": Object.freeze([ref("split-story")] as const),
    "track-breakdown": Object.freeze([ref("generate-breakdown-work-items")] as const),
    "track-amend": Object.freeze([ref("amend-workitems")] as const),
  }),
  // Historical sessions still refer to the standalone native generator.
  supportSkills: Object.freeze([ref("generate-work-item")]),
  catalog: Object.freeze([]),
  bareSkillPlugins: Object.freeze([]),
  knowledgeStores: Object.freeze([]),
  contentViews: Object.freeze([...TRACKING_CONTENT, TRACKING_LICENSE]),
  protocol: TRACKING_PROTOCOL,
});

/** Exact original skill paths, derived from the existing pinned binding rather than another registry. */
export const nativeAgileSkills = () => Object.fromEntries([...Object.values(backlogTrackingAdapter.fulfil).flat(), ...(backlogTrackingAdapter.supportSkills ?? [])].map(({ skill }) => [skill, agileSkillPath(skill)]));
