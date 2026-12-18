import { sha256 } from '@agent-plugins/compiler';
import { projectDiscoveryRequirementIds } from '@agent-plugins/workflows';

/** Make a reviewable view tied to the exact canonical source; publication is separate. */
export const readyRequirementsView = (source: string, ids: readonly string[]) => {
  const projected = projectDiscoveryRequirementIds(source, ids);
  return projected.ok ? { ...projected, sourceRevision: `sha256:${sha256(source)}` } : projected;
};
