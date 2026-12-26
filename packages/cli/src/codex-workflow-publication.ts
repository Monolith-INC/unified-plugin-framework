import { isAbsolute, resolve } from 'node:path';
import { object, parseJson, nativeLocalBinding } from '@agent-plugins/project';
import { NATIVE_CODEX_RELEASE } from './native-codex-pin.js';
import { nativeCodexInvocation } from './tooling-native-codex.js';
import { readConfinedText } from './tooling-files.js';

export type CodexPublicationQualification = {
  readonly status: 'not-qualified' | 'native-owner-selected'; readonly operation: 'keyed-publication'; readonly package: 'codex-workflows-plugin';
  readonly version: string; readonly host: 'codex'; readonly project: string; readonly trackerAdapter: string; readonly store?: string;
  readonly configuration: 'verified' | 'unavailable' | 'mismatch';
  readonly bindings: Readonly<{ create: boolean; findCreate: boolean; read: boolean; listArtifacts: boolean; publishArtifact: boolean }>;
  readonly missingEvidence: readonly string[]; readonly writer: 'existing-upf-route' | 'codex-workflows';
};
const empty = { create: false, findCreate: false, read: false, listArtifacts: false, publishArtifact: false } as const;
const checks = [
  'fresh installation and identity', 'upgrade preservation', 'destination and scope mismatch',
  'one writer and keyed create', 'item, hierarchy and artifact read-back', 'interrupted save recovery',
  'guarded lifecycle operations', 'selected-host setup and recovery',
] as const;
/** A configuration describes bindings; it is never a qualification or a grant to write. */
export const assessCodexPublication = (project: string, trackerAdapter: string, value: unknown): CodexPublicationQualification => {
  const tracker = object(value) && object(value.tracker) ? value.tracker : undefined;
  const bindings = tracker !== undefined && object(tracker.bindings) ? tracker.bindings : {};
  const connection = tracker !== undefined && object(tracker.connection) ? tracker.connection : undefined;
  const match = isAbsolute(project) && trackerAdapter === 'local' && tracker?.adapter === 'local_tracker'
    && tracker.root === '.unified-plugin-framework' && connection?.command === resolve(project, '.upf-tools/bin/agent-plugin')
    && Array.isArray(connection.args) && connection.args.length === 4 && connection.args[0] === 'project'
    && connection.args[1] === 'serve-local-tracker-reads' && connection.args[2] === '--project' && connection.args[3] === project;
  const has = (name: string): boolean => typeof bindings[name] === 'string' && bindings[name].trim() !== '';
  return { status: 'not-qualified', operation: 'keyed-publication', package: 'codex-workflows-plugin',
    version: NATIVE_CODEX_RELEASE.version, host: 'codex', project, trackerAdapter,
    ...(match ? { store: resolve(project, '.unified-plugin-framework') } : {}),
    configuration: value === undefined ? 'unavailable' : match ? 'verified' : 'mismatch',
    bindings: match ? { create: has('create_work_item'), findCreate: has('find_create_request'), read: has('get_work_item'),
      listArtifacts: has('list_artifacts'), publishArtifact: has('publish_artifact') } : empty,
    missingEvidence: checks, writer: 'existing-upf-route' };
};
/** Read only the verified installed runtime and confined configuration; never invoke a write tool. */
export const inspectCodexWorkflowPublication = async (project: string, trackerAdapter: string): Promise<CodexPublicationQualification> => {
  const selected=await nativeLocalBinding(project);
  if(selected.ok&&selected.value!==null&&trackerAdapter==="local"){
    return {...assessCodexPublication(project,trackerAdapter,undefined),status:"native-owner-selected",
      configuration:"verified",store:resolve(project,selected.value.root),writer:"codex-workflows",
      bindings:{create:true,findCreate:true,read:true,listArtifacts:true,publishArtifact:true},
      missingEvidence:["live publication readback for the selected proposal"]};
  }
  const invocation = await nativeCodexInvocation(project);
  if (!invocation.ok) return assessCodexPublication(project, trackerAdapter, undefined);
  const config = await readConfinedText(project, invocation.value.config, invocation.value.python);
  if (!config.ok || config.value === null) return assessCodexPublication(project, trackerAdapter, undefined);
  const decoded = parseJson(config.value);
  return assessCodexPublication(project, trackerAdapter, decoded.ok ? decoded.value : null);
};
