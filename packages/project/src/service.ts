import { deliveryDenied, type DeliveryGit, type DeliveryInput, type DeliveryLanding } from "./delivery.js";
import { verifyLocalDelivery } from "./local.js";
import { knownTrackerAdapter, trackerCapabilities } from "./tracker-adapters.js";
import { fail, flatMap, isWrite, object, isKind, isState, ok, text, type DiscoverySubject, type Request, type Result, type Task, type TrackerReply } from "./model.js";
import { configure, parseSettings, setupPrompt, type Settings, type TrackerSettings } from "./settings.js";

/** Effects supplied once at the application edge. */
export interface ProjectIO {
  readonly readSettings: Task<unknown>;
  readonly hasManagedActivation?: Task<boolean>;
  readonly saveSettings: (settings: Settings, previous: unknown) => Task<null>;
  readonly local: (request: Request) => Task<TrackerReply>;
  readonly remote: (settings: TrackerSettings, request: Request) => Task<TrackerReply>;
  readonly remoteDelivery?: (settings:TrackerSettings,input:DeliveryInput,git:DeliveryGit)=>Promise<Result<DeliveryLanding>>;
  readonly discoverySubject?: (settings: TrackerSettings, ref: string) => Task<DiscoverySubject>;
}

export type ProjectReply =
  | { readonly status: "setup-needed"; readonly setup: ReturnType<typeof setupPrompt>; readonly request: Request | null }
  | { readonly status: "completed"; readonly language: string; readonly artifactsPath: string; readonly value: Settings | TrackerReply };

export const route = (io: ProjectIO, settings: Settings, request: Request): Task<TrackerReply> =>
  trackerCapabilities(settings.tracker.adapter).storage==="local" ? io.local(request) : io.remote(settings.tracker,request);
const toDiscoverySubject = (provider:TrackerSettings["adapter"], value:TrackerReply):Result<DiscoverySubject> =>
  object(value)&&text(value.id)&&text(value.title)&&typeof value.description==="string"&&isKind(value.kind)&&isState(value.state)
    ? ok({provider,id:value.id,title:value.title,description:value.description,sourceKind:value.kind,sourceState:value.state,
      deliveryKind:value.kind,state:value.state})
    : fail("invalid-reply","The project tracker did not return a readable subject.","Retry the same reference through the selected tracker.");
const selectedDiscoveryRead = (io:ProjectIO,settings:Settings,ref:string):Task<DiscoverySubject> =>
  trackerCapabilities(settings.tracker.adapter).discovery!==undefined&&io.discoverySubject!==undefined ? io.discoverySubject(settings.tracker,ref)
    : ()=>route(io,settings,{operation:"get_work_item",ref})().then(read=>flatMap(read,value=>toDiscoverySubject(settings.tracker.adapter,value)));
type SavedDiscoverySource = { readonly ref: string; readonly source?: { readonly provider: string; readonly requestedRef?: string; readonly trackerScope?: string } };
/** Existing scoped checkpoints require same selected provider and scope. A legacy link can prove scope; a bare ID cannot. */
export const matchesDiscoveryTracker = (saved: SavedDiscoverySource, tracker: TrackerSettings): boolean => {
  const source=saved.source;
  const adapter=trackerCapabilities(tracker.adapter);
  if (source === undefined) return adapter.checkpointScope === undefined;
  if (source.provider !== tracker.adapter) return false;
  if (adapter.checkpointScope === undefined) return true;
  if (source.trackerScope !== undefined) return source.trackerScope === adapter.checkpointScope(tracker);
  const previous=source.requestedRef;
  return previous?.includes('://') === true && adapter.canonicalRef?.(previous,tracker.values) === saved.ref;
};

/** Compare only within the existing saved source; never resolve a new item to resume. */
export const matchesDiscoveryReference = (requested: string, saved: SavedDiscoverySource, tracker?: TrackerSettings): boolean => {
  if (tracker !== undefined && !matchesDiscoveryTracker(saved,tracker)) return false;
  const provider = saved.source?.provider;
  const canonical = provider !== undefined && knownTrackerAdapter(provider)
    ? trackerCapabilities(provider).canonicalRef?.(requested,tracker?.values) : undefined;
  return requested.includes('://') ? tracker !== undefined && canonical === saved.ref
    : requested === saved.ref || requested === saved.source?.requestedRef || canonical === saved.ref;
};

/** Intake uses the configured adapter without granting any delivery operation. */
export const readDiscoverySubject = (io:ProjectIO,ref:string):Task<{readonly language:string;readonly subject:DiscoverySubject;readonly tracker:TrackerSettings}> =>
  async()=>{
    const settings=flatMap(await io.readSettings(),parseSettings);
    if (!settings.ok) return settings;
    return flatMap(await selectedDiscoveryRead(io,settings.value,ref)(),subject=>ok({language:settings.value.language,subject,tracker:settings.value.tracker}));
  };

const execute = (io: ProjectIO, settings: Settings, request: Request): Task<ProjectReply> => {
  if (trackerCapabilities(settings.tracker.adapter).nativeWritesOnly===true && isWrite(request))
    return async()=>fail("unsupported-operation","Writes through this adapter require the native, approved checkpoint command.",
      "Use story-readiness or native-start for the same work item.");
  const run=()=>route(io,settings,request)().then(result=>flatMap(result,value=>ok(completed(settings,value))));
  if (request.operation!=="transition_work_item" || request.state!=="in_progress") return run;
  return async()=>{
    const managed=await (io.hasManagedActivation?.()??Promise.resolve(ok(false)));
    if (!managed.ok) return managed;
    return managed.value || request.expectedReady!==undefined
      ? fail("unsupported-operation","This activation requires the approved workflow.",
        "Use native-activate for tracker activity or native-start for an approved Story Start.") : run();
  };
};
const completed = (settings: Settings, value: Settings | TrackerReply): ProjectReply => ({ status: "completed", language: settings.language, artifactsPath: settings.artifactsPath, value });

const configured = (io: ProjectIO, raw: unknown, request: Request | null): Task<ProjectReply> => () => {
  const settings = parseSettings(raw);
  switch (settings.ok) {
    case false: return Promise.resolve(settings.error.code === "setup-needed"
      ? ok({ status: "setup-needed", setup: setupPrompt(raw), request } as const) : settings);
    case true: return request === null
      ? Promise.resolve(ok(completed(settings.value, settings.value)))
      : execute(io, settings.value, request)();
  }
};

/** No preflight routine: resolve the project for this request, or return the bootstrap handoff. */
export const operate = (io: ProjectIO, request: Request | null): Task<ProjectReply> => () => io.readSettings().then((read) => {
  switch (read.ok) {
    case false: return read;
    case true: return configured(io, read.value, request)();
  }
});

const saveAndResume = (io: ProjectIO, settings: Settings, previous: unknown, request: Request | null): Task<ProjectReply> => () => io.saveSettings(settings, previous)().then((saved) => {
  switch (saved.ok) {
    case false: return saved;
    case true: return request === null ? Promise.resolve(ok(completed(settings, settings))) : execute(io, settings, request)();
  }
});

/** Apply accepted answers, preserving existing settings, then continue the suspended operation once. */
export const setup = (io: ProjectIO, answers: unknown, request: Request | null = null): Task<ProjectReply> => () => io.readSettings().then((read) => {
  const settings: Result<Settings> = flatMap(read, (existing) => configure(existing, answers));
  switch (settings.ok) {
    case false: return settings;
    case true: return saveAndResume(io, settings.value, read.ok ? read.value : null, request)();
  }
});

/** Verify the delivery through the selected adapter without granting a tracker write. */
export const routeDelivery = (io:ProjectIO,settings:Settings,input:DeliveryInput,git:DeliveryGit):Promise<Result<DeliveryLanding>> => {
  const capability=trackerCapabilities(settings.tracker.adapter);
  if (capability.storage==="local") return verifyLocalDelivery(input,git);
  if (capability.verifyDelivery!==undefined&&io.remoteDelivery!==undefined) return io.remoteDelivery(settings.tracker,input,git);
  return Promise.resolve(deliveryDenied("The configured tracker cannot verify this delivery."));
};
