import { trackerCapabilities } from "@agent-plugins/project";
import { readFile, readdir, realpath } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { fail, nodeProjectIO, route, object, parseSettings, text, READY_CHECKPOINT_KIND, readyCheckpointKey, type ProjectIO, type Request, type Settings, type Artifact, type WorkItem } from "@agent-plugins/project";
import { applyScopedStoryStart, supportsNativeTracker } from "./story-readiness.js";
import { activationBlocked, writeActivationCheckpoint, type ActivationGrant } from "./activation-approval.js";
import { parseSkillFrontmatter } from "./host-specs.js";

const tools = ["get_work_item", "list_children", "list_artifacts"] as const;
const startTool = {
  name: "transition_work_item",
  description: "Start the approved existing UPF ticket.",
  inputSchema: { type: "object" as const, properties: { ref: { type: "string" }, state: { enum: ["in_progress"] } }, required: ["ref", "state"] },
};
const toolList = tools.map((name) => ({
  name,
  description: "Read an existing item from the UPF tracker.",
  inputSchema: { type: "object" as const, properties: { ref: { type: "string" }, kind: { type: "string" } }, required: ["ref"] },
}));
const reply = (value: unknown, isError = false) => ({ content: [{ type: "text" as const, text: JSON.stringify(value) }], isError });

const ticketKeys = async (project: string, artifactsPath: string) => {
  const directory = resolve(project, artifactsPath, "Tickets", "Ready");
  const path = await realpath(directory).catch((error: unknown) => {
    if (object(error) && error.code === "ENOENT") return null;
    throw error;
  });
  if (path === null) return [];
  const fromProject = relative(await realpath(project), path);
  if (isAbsolute(fromProject) || fromProject === ".." || fromProject.startsWith(`..${sep}`)) {
    throw new Error("Ticket documents must be inside the project.");
  }
  const files = await readdir(path, { withFileTypes: true });
  const docs = await Promise.all(files.filter((file) => file.isFile() && file.name.endsWith(".md"))
    .map(async (file) => parseSkillFrontmatter(await readFile(join(path, file.name), "utf8"))));
  return docs.flatMap((doc) => doc?.provider === "local" && text(doc.provider_id) && text(doc.key)
    ? [{ id: doc.provider_id, key: doc.key }] : []);
};

const artifactKey = async(io:ProjectIO,id:string):Promise<string|undefined>=>{
  const listed=await io.local({operation:"list_artifacts",ref:id})();
  if (!listed.ok || !("items" in listed.value)) return undefined;
  const active=listed.value.items.filter((entry):entry is Artifact=>"revision" in entry && entry.kind===READY_CHECKPOINT_KIND).at(-1);
  return readyCheckpointKey(active);
};
const trackerAliases = async(io:ProjectIO,requested:string):Promise<readonly string[]>=>{
  const all=await io.local({operation:"search_work_items",query:""})();
  if (!all.ok || !("items" in all.value)) return [];
  const rows=all.value.items.filter((row):row is WorkItem=>"id" in row && row.kind==="user_story");
  const matching=await Promise.all(rows.map(async({id})=>(await artifactKey(io,id))?.toLowerCase()===requested.toLowerCase()?id:undefined));
  return matching.flatMap((id)=>id===undefined?[]:[id]);
};

const nativeItem=({parent,...row}:WorkItem)=>({...row,key:row.id,parentId:parent||null});
const scopedDispatch=async(io:ProjectIO,settings:Settings,request:Request,kind:unknown)=>{
  const result=await route(io,settings,request)();
  if (!result.ok) return reply({...result.error,code:result.error.code==="not-found"?"work_item_not_found":result.error.code},true);
  const value=result.value;
  if ("id" in value) return reply(nativeItem(value));
  if (!("items" in value)||value.hasMore) return reply({code:"invalid_reply",message:"The adapter read was incomplete."},true);
  return request.operation==="list_children"
    ? reply(value.items.filter((row):row is WorkItem=>"id" in row).map(row=>nativeItem(row)))
    : reply(value.items.filter((row):row is Artifact=>"revision" in row).filter(row=>kind==null||kind===row.kind));
};

const writeActivation = async (project:string,grant:ActivationGrant,args:Readonly<Record<string,unknown>>) => {
  if (!text(args.ref) || args.state!=="in_progress") return reply(activationBlocked("Supply the approved activation target."),true);
  const io=nodeProjectIO(project);
  const settings=await io.readSettings();
  const configured=settings.ok?parseSettings(settings.value):settings;
  if (!configured.ok) return reply(configured.error,true);
  const found=await route(io,configured.value,{operation:"get_work_item",ref:args.ref})();
  if (!found.ok) return reply(found.error,true);
  if (!("id" in found.value) || found.value.id!==args.ref) return reply(activationBlocked("The read did not confirm the approved tracker ID."),true);
  const written=await writeActivationCheckpoint(io,configured.value,project,grant,found.value);
  return written.ok && "id" in written.value ? reply(nativeItem(written.value))
    : reply(written.ok?activationBlocked("The tracker did not confirm activation."):written.error,true);
};

const dispatch = async (project: string, name: string, args: Readonly<Record<string, unknown>>, approvedId?: string, readyDigest?: string, expectedBranch?:string, grant?:ActivationGrant) => {
  if (grant!==undefined && name===startTool.name) return writeActivation(project,grant,args);
  const starting = name === startTool.name && approvedId !== undefined && readyDigest !== undefined && expectedBranch !== undefined && args.state === "in_progress";
  if (!text(args.ref) || (args.kind != null && !text(args.kind))) {
    return reply({ code: "invalid_request", message: "Supply an existing tracker reference." }, true);
  }
  if (name !== "get_work_item" && name !== "list_children" && name !== "list_artifacts" && !starting) {
    return reply({ code: "unsupported_capability", message: "The requested tracker operation is unavailable." }, true);
  }
  const io = nodeProjectIO(project);
  const settings = await io.readSettings();
  const configured = settings.ok ? parseSettings(settings.value) : settings;
  if (!configured.ok || !supportsNativeTracker(configured.value.tracker.adapter)) {
    return reply({ code: "invalid_config", message: "The configured tracker does not support this native binding." }, true);
  }
  const ref = args.ref;
  const operation = starting ? "get_work_item" : name;
  if (operation !== "get_work_item" && operation !== "list_children" && operation !== "list_artifacts") return reply({ code: "unsupported_capability" }, true);
  if (trackerCapabilities(configured.value.tracker.adapter).nativeStart==="scoped") {
    if (!starting && operation==="get_work_item" && ref==="upf-bootstrap-readiness-probe")
      return reply({code:"work_item_not_found",message:"Synthetic binding probe. No provider request was sent."},true);
    if (!starting) return scopedDispatch(io,configured.value,{operation,ref},args.kind);
    return reply({code:"approval_required",message:"Use the approved native-start command for the same tracker item."},true);
  }
  const keys = await ticketKeys(project, configured.value.artifactsPath);
  const byId = await io.local({ operation, ref })();
  const stored = !byId.ok && byId.error.code==="not-found" ? await trackerAliases(io,ref) : [];
  const matches = new Set([...stored,...keys.filter((row) => row.key.toLowerCase() === ref.toLowerCase()).map(({ id }) => id)]);
  if (matches.size > 1) return reply({ code: "ambiguous_ref", message: "This ticket key maps to multiple tracker IDs." }, true);
  const alias = [...matches][0];
  if (byId.ok && alias !== undefined && alias !== ref) {
    return reply({ code: "ambiguous_ref", message: "This reference is both a tracker ID and another ticket's key." }, true);
  }
  const result = !byId.ok && byId.error.code === "not-found" && alias !== undefined && alias !== ref
    ? await io.local({ operation, ref: alias })() : byId;
  if (!result.ok) return reply({ ...result.error, code: result.error.code === "not-found" ? "work_item_not_found" : result.error.code }, true);
  const item = async (row: WorkItem) => {
    const bound=row.kind==="user_story"?await artifactKey(io,row.id):undefined;
    const candidates = new Set([...(bound===undefined?[]:[bound]),...keys.filter(({ id }) => id === row.id).map(({ key }) => key)]);
    if (candidates.size > 1) throw new Error("One tracker item has multiple documented ticket keys.");
    return { ...nativeItem(row), key: [...candidates][0] ?? row.id };
  };
  if (starting) {
    if (!("id" in result.value) || result.value.id !== approvedId) {
      return reply({ code: "approval_required", message: "Only the approved ticket can be started." }, true);
    }
    const started=await applyScopedStoryStart(io,configured.value,project,approvedId,readyDigest,expectedBranch);
    return started.ok && "id" in started.value
      ? reply(await item(started.value))
      : reply(started.ok ? { code: "provider_error", message: "Expected the started ticket." } : started.error, true);
  }
  if (!("items" in result.value)) {
    return "id" in result.value ? reply(await item(result.value)) : reply(fail("invalid-reply", "Expected a tracker item.", "Check the local store."), true);
  }
  return name === "list_children"
    ? reply(await Promise.all(result.value.items.filter((row): row is WorkItem => "id" in row).map(item)))
    : reply(result.value.items.filter((row): row is Artifact => "revision" in row)
      .filter((row) => args.kind == null || args.kind === row.kind));
};

export const serveLocalTrackerReads = async (project: string, approvedId?: string, readyDigest?: string, expectedBranch?:string,grant?:ActivationGrant): Promise<number> => {
  const server = new Server({ name: "upf-local-tracker", version: "1.0.0" }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: grant!==undefined || approvedId!==undefined && readyDigest!==undefined && expectedBranch!==undefined ? [...toolList,startTool] : toolList }));
  server.setRequestHandler(CallToolRequestSchema, ({ params }) =>
    dispatch(project, params.name, params.arguments ?? {}, approvedId, readyDigest, expectedBranch,grant).catch((error: unknown) =>
      reply({ code: "provider_error", message: error instanceof Error ? error.message : "UPF tracker read failed." }, true)));
  await server.connect(new StdioServerTransport());
  return 0;
};
