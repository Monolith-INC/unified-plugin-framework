import { sha256 } from "@agent-plugins/compiler";
import type { Settings, WorkItem } from "@agent-plugins/project";

/** Bind a provider capability to the configured project and tracker. */
export const activationDestination = (project:string,settings:Settings):string =>
  `sha256:${sha256(JSON.stringify({project,tracker:settings.tracker}))}`;

/** Adapt the provider's parent field to the workflow gateway contract. */
export const activationRow = ({parent,...row}:WorkItem,key=row.id) => ({...row,key,parentId:parent||null});
