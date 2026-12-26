import { azureScopeKey, AZURE_DESKTOP_SIGN_IN } from "./adapters/azure/azure-evidence.js";
import { azureDesktopRegistration } from "./adapters/azure/azure-desktop.js";
import { azureHostReply, azureMcpEffects, probeAzureProjectRead, withAzureBrowserSession, withAzureInstallerProbe } from "./adapters/azure/azure-mcp.js";
import type { ProjectIO } from "./service.js";
import { azureSetup, canonicalAzureDiscoveryRef, validAzureItem } from "./adapters/azure/azure-scope.js";
import { fail, ok, text, type Result, type Request, type Artifact, type Task, type TrackerReply, type DiscoverySubject, type JsonObject } from "./model.js";
import type { DeliveryInput, DeliveryGit, DeliveryLanding } from "./delivery.js";
import type { TrackerSettings } from "./settings.js";
import { nativePublicationReceipt, nativePublicationInstruction, azureWorkItem, readAzureDiscoverySubject, verifyAzureDelivery } from "./adapters/azure/azure.js";

const withoutSession = <A>(run:()=>Promise<A>):Promise<A> => run();
export type PublicationDestination = {readonly adapter:string;readonly project:string;readonly scope?:string;readonly organization?:string;readonly nativeBoard?:unknown};
export type NativeStartMode = "gateway"|"scoped";
/** Adapter-owned description of an existing host server and its desktop helper files. */
export type HostDesktopRegistration = { readonly directory:readonly string[]; readonly launcher:string;
  readonly match:{readonly command:string;readonly args:readonly string[]}; readonly environment:readonly string[];
  readonly files:Readonly<Record<string,string>> };
/** Normalized facts supplied to a provider's native publication verifier. */
export type NativePublicationEvidence = {
  readonly id:string;readonly kind:string;readonly parent:string;readonly title:string;readonly body:string;
  readonly publicationRef:string;readonly artifact:Artifact;readonly recorded:boolean;
};
type SetupField = {readonly key:string;readonly label:string;readonly rule:string;readonly example:string;readonly valid:(value:unknown)=>boolean};
type SetupInterview = {readonly mode:"direct"|"resolved"|"scoped";readonly note?:string;readonly fields?:readonly SetupField[];
  readonly hint?:(names:readonly string[])=>boolean};
type HostInvoke = (tool:{readonly name:string;readonly arguments:JsonObject},write:boolean)=>Task<unknown>;
type Capabilities = {
  readonly setup:SetupInterview;
  readonly storage:"local"|"remote";
  readonly nativeWritesOnly?:true;
  readonly request?:(tracker:TrackerSettings,request:Request)=>Task<TrackerReply>;
  readonly discovery?:(tracker:TrackerSettings,ref:string)=>Task<DiscoverySubject>;
  readonly hostDiscovery?: { readonly bind:(project:ProjectIO,tracker:TrackerSettings,invoke:HostInvoke)=>ProjectIO;
    readonly decode:(reply:unknown)=>Result<unknown> };
  readonly verifyDelivery?:(tracker:TrackerSettings,input:DeliveryInput,git:DeliveryGit)=>Promise<Result<DeliveryLanding>>;
  readonly session:typeof withoutSession;
  readonly probeProjectRead?:(tracker:TrackerSettings)=>Task<string>;
  readonly installerProbe?:<A>(project:string,run:()=>Promise<A>)=>Promise<A>;
  readonly hostDesktop?:(tracker:TrackerSettings)=>HostDesktopRegistration|undefined;
  readonly nativeStart?:NativeStartMode;
  readonly checkpointScope?:(tracker:TrackerSettings)=>string;
  readonly destination?:(tracker:TrackerSettings,root:string)=>PublicationDestination|undefined;
  readonly canonicalRef?:(ref:string,values?:Readonly<Record<string,string>>)=>string|undefined;
  readonly canonicalStartKey?:(id:string,key:string|undefined)=>Result<string>;
  readonly directPublication?:true;
  readonly deliveryReceipt?:{readonly digestKey:string;readonly label:string;readonly kind:string};
  readonly publicationReceipt?:(item:unknown,artifacts:unknown,expected:NativePublicationEvidence)=>Result<true>;
  readonly publicationInstruction?:string;
  readonly publicationId?:(id:unknown)=>id is string;
};
const adapters:Readonly<Record<TrackerSettings["adapter"],Capabilities>>=Object.freeze({
  local:Object.freeze({
    setup:{mode:"direct"} as const,storage:"local",session:withoutSession,nativeStart:"gateway",directPublication:true,
    deliveryReceipt:{digestKey:"binding",label:"Verified UPF local delivery",kind:"local"},
    destination:(_tracker:TrackerSettings,project:string)=>({adapter:"local",project}),
  }),
  linear:Object.freeze({
    storage:"remote",session:withoutSession,
    setup:{mode:"resolved",note:"Linear uses its configured environment variable. Do not enter a credential here.",fields:[
      {key:"team",label:"Linear team name or URL",rule:"a team name or URL",example:"Engineering",valid:text},
      {key:"project",label:"Linear project name or URL",rule:"a project name or URL",example:"Internal tools",valid:text},
    ]} as const,
  }),
  azure_devops:Object.freeze({
    setup:azureSetup,storage:"remote",nativeWritesOnly:true,
    request:(tracker:TrackerSettings,request:Request)=>()=>withAzureBrowserSession(azureWorkItem(tracker,request,azureMcpEffects(tracker))),
    discovery:(tracker:TrackerSettings,ref:string)=>()=>withAzureBrowserSession(readAzureDiscoverySubject(tracker,ref,azureMcpEffects(tracker).read)),
    hostDiscovery:{decode:azureHostReply,bind:(project:ProjectIO,tracker:TrackerSettings,invoke:HostInvoke)=>{
      const effects={...azureMcpEffects(tracker,invoke),requireCurrentRevision:true};
      return {...project, discoverySubject:(selected:TrackerSettings,ref:string)=>readAzureDiscoverySubject(selected,ref,effects.read,true),
        remote:(selected:TrackerSettings,request:Request)=>azureWorkItem(selected,request,effects)};
    }},
    verifyDelivery:(tracker:TrackerSettings,input:DeliveryInput,git:DeliveryGit)=>withAzureBrowserSession(()=>verifyAzureDelivery(tracker,input,git,azureMcpEffects(tracker).readPullRequest)),
    probeProjectRead:probeAzureProjectRead,
    session:withAzureBrowserSession,installerProbe:withAzureInstallerProbe,nativeStart:"scoped",checkpointScope:azureScopeKey,
    hostDesktop:(tracker:TrackerSettings)=>text(tracker.values.organization) ? azureDesktopRegistration(tracker.values.organization) : undefined,
    destination:(tracker:TrackerSettings)=>text(tracker.values.organization)&&text(tracker.values.project)
      ? {adapter:tracker.adapter,organization:tracker.values.organization,project:tracker.values.project,scope:azureScopeKey(tracker)} : undefined,
    // Existing approved receipts retain their wire labels and digest field.
    deliveryReceipt:{digestKey:"azure",label:"Verified UPF Azure delivery",kind:"azure"},
    canonicalRef:canonicalAzureDiscoveryRef,
    canonicalStartKey:(id:string,key:string|undefined)=>key===undefined||key===id
      ? ok(id):fail("invalid-request","Use the existing tracker ID as its canonical branch key.","Keep the same Story and verify its branch key."),
    publicationReceipt:nativePublicationReceipt,publicationId:validAzureItem,publicationInstruction:nativePublicationInstruction,
  }),
});
export const suggestedTrackerAdapter=(names:readonly string[]):TrackerSettings["adapter"]|undefined=>
  (Object.keys(adapters) as TrackerSettings["adapter"][]).find(adapter=>adapters[adapter].setup.hint?.(names)===true);
export const knownTrackerAdapter=(name:string):name is TrackerSettings["adapter"]=>Object.hasOwn(adapters,name);
export const trackerCapabilities=(adapter:TrackerSettings["adapter"]):Capabilities=>adapters[adapter];

const adapterRecoveries=Object.freeze({
  "azure-desktop-sign-in":{instruction:AZURE_DESKTOP_SIGN_IN,signIn:true},
  "azure-item-required":{instruction:"Rerun the current installer to verify the configured project without a sample work item.",signIn:false},
});
export const trackerRecoveryCodes=Object.keys(adapterRecoveries);
const adapterRecovery=(code:string)=>Object.hasOwn(adapterRecoveries,code)
  ? adapterRecoveries[code as keyof typeof adapterRecoveries] : undefined;
export const trackerRecovery=(code:string):string|undefined=>adapterRecovery(code)?.instruction;
export const trackerSignInNeeded=(code:string):boolean=>adapterRecovery(code)?.signIn===true;
