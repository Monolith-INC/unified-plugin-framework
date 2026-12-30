import { trackerCapabilities } from "@agent-plugins/project";
import { readFile, readdir, realpath } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { deliverySha, fail, nodeProjectIO, route, routeDelivery, object, parseSettings, parseRequest, text, READY_CHECKPOINT_KIND, readyCheckpointKey, type DeliveryInput, type ProjectIO, type Request, type Settings, type Artifact, type WorkItem } from "@agent-plugins/project";
import { supportsNativeTracker } from "./story-readiness.js";
import { activationDestination, activationRow } from "./activation-approval.js";
import { authorizeCheckpoint, type CheckpointGrant } from "./checkpoint-capability.js";
import { parseSkillFrontmatter } from "./host-specs.js";
import { command } from "./tooling-process.js";

const tools = ["get_work_item", "list_children", "list_artifacts"] as const;
const toolList = tools.map((name) => ({
  name,
  description: "Read an existing item from the UPF tracker.",
  inputSchema: { type: "object" as const, properties: { ref: { type: "string" }, kind: { type: "string" } }, required: ["ref"] },
}));
// Transport only: CWP selects, reviews and publishes its own artifact.
const artifactWriteTool = {
  name: "publish_artifact", description: "Store a versioned artifact through the configured tracker.",
  inputSchema: { type: "object" as const, properties: { ref: {type:"string"}, kind:{type:"string"}, title:{type:"string"}, content:{type:"string"}, revision:{type:"string"} }, required: ["ref","kind","title","content","revision"] },
};
const publishArtifact = async (project:string,args:Readonly<Record<string,unknown>>) => {
  const request=parseRequest({operation:"publish_artifact",ref:args.ref,artifact:{kind:args.kind,title:args.title,content:args.content,revision:args.revision}});
  if (!request.ok) return reply(request.error,true);
  const io=nodeProjectIO(project);
  const configured=await io.readSettings().then(settings=>settings.ok?parseSettings(settings.value):settings);
  if (!configured.ok || configured.value.tracker.adapter!=="local") return reply({code:"invalid_config",message:"The local tracker binding is unavailable."},true);
  const result=await route(io,configured.value,request.value)();
  return result.ok?reply(result.value):reply(result.error,true);
};
const checkpointScopeTool = {
  name: "checkpoint_scope",
  description: "Read the configured tracker scope for a guarded checkpoint.",
  inputSchema: { type: "object" as const, properties: {} },
};
const deliveryReadTool = {
  name:"verify_delivery", description:"Verify the configured provider's delivery evidence without changing tracker state.",
  inputSchema:{type:"object" as const,properties:{input:{type:"object"}},required:["input"]},
};
const validDelivery = (value:unknown):value is DeliveryInput => object(value)&&text(value.id)&&text(value.review)&&text(value.verification)
  &&deliverySha(value.reviewedSha)&&deliverySha(value.landedSha)&&deliverySha(value.baseSha)&&text(value.destination)
  &&(value.pullRequest===undefined||object(value.pullRequest)&&text(value.pullRequest.id)&&text(value.pullRequest.sourceRef));
const checkpointWriteTool = {
  name:"commit_checkpoint", description:"Apply the exact scoped checkpoint capability.",
  inputSchema:{type:"object" as const,properties:{request:{type:"object"}},required:["request"]},
};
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

const localActivationRow = async(io:ProjectIO,keys:readonly {readonly id:string;readonly key:string}[],row:WorkItem) => {
  const bound=row.kind==="user_story"?await artifactKey(io,row.id):undefined;
  const candidates=new Set([...(bound===undefined?[]:[bound]),...keys.filter(({id})=>id===row.id).map(({key})=>key)]);
  if (candidates.size>1) throw new Error("One tracker item has multiple documented ticket keys.");
  return activationRow(row,[...candidates][0]??row.id);
};

export const bridgeActivationRow = async(io:ProjectIO,settings:Settings,project:string,row:WorkItem) =>
  settings.tracker.adapter==="local"
    ? localActivationRow(io,await ticketKeys(project,settings.artifactsPath),row)
    : activationRow(row);
const scopedDispatch=async(io:ProjectIO,settings:Settings,request:Request,kind:unknown)=>{
  const result=await route(io,settings,request)();
  if (!result.ok) return reply({...result.error,code:result.error.code==="not-found"?"work_item_not_found":result.error.code},true);
  const value=result.value;
  if ("id" in value) return reply(activationRow(value));
  if (!("items" in value)||value.hasMore) return reply({code:"invalid_reply",message:"The adapter read was incomplete."},true);
  return request.operation==="list_children"
    ? reply(value.items.filter((row):row is WorkItem=>"id" in row).map(row=>activationRow(row)))
    : reply(value.items.filter((row):row is Artifact=>"revision" in row).filter(row=>kind==null||kind===row.kind));
};

const dispatch = async (project: string, name: string, args: Readonly<Record<string, unknown>>, checkpointGrant?:CheckpointGrant) => {
  if (name===artifactWriteTool.name && checkpointGrant===undefined) return publishArtifact(project,args);
  if (checkpointGrant!==undefined && name===checkpointWriteTool.name) {
    const io=nodeProjectIO(project);
    const configured=await io.readSettings().then((settings)=>settings.ok?parseSettings(settings.value):settings);
    if (!configured.ok) return reply(configured.error,true);
    const allowed=authorizeCheckpoint(project,configured.value,checkpointGrant,args.request);
    if (!allowed.ok) return reply(allowed.error,true);
    const written=await route(io,configured.value,allowed.value)();
    return written.ok ? reply(written.value) : reply(written.error,true);
  }
  if (name==="checkpoint_scope") {
    const settings=await nodeProjectIO(project).readSettings();
    const configured=settings.ok?parseSettings(settings.value):settings;
    if (!configured.ok) return reply(configured.error,true);
    const scope=trackerCapabilities(configured.value.tracker.adapter).checkpointScope?.(configured.value.tracker);
    return reply({adapter:configured.value.tracker.adapter,scope:scope??null,destination:activationDestination(project,configured.value),
      receipt:trackerCapabilities(configured.value.tracker.adapter).deliveryReceipt??null});
  }
  if (name==="verify_delivery") {
    if (!validDelivery(args.input)) return reply({code:"invalid_request",message:"Supply valid delivery verification input."},true);
    const io=nodeProjectIO(project);
    const configured=await io.readSettings().then((settings)=>settings.ok?parseSettings(settings.value):settings);
    if (!configured.ok) return reply(configured.error,true);
    const verified=await routeDelivery(io,configured.value,args.input,(values,timeout)=>command("git",values,project,timeout));
    return verified.ok ? reply(verified.value) : reply(verified.error,true);
  }
  if (!text(args.ref) || (args.kind != null && !text(args.kind))) {
    return reply({ code: "invalid_request", message: "Supply an existing tracker reference." }, true);
  }
  if (name !== "get_work_item" && name !== "list_children" && name !== "list_artifacts") {
    return reply({ code: "unsupported_capability", message: "The requested tracker operation is unavailable." }, true);
  }
  const io = nodeProjectIO(project);
  const settings = await io.readSettings();
  const configured = settings.ok ? parseSettings(settings.value) : settings;
  if (!configured.ok || !supportsNativeTracker(configured.value.tracker.adapter)) {
    return reply({ code: "invalid_config", message: "The configured tracker does not support this native binding." }, true);
  }
  const ref = args.ref;
  const operation = name;
  if (trackerCapabilities(configured.value.tracker.adapter).nativeStart==="scoped") {
    if (operation==="get_work_item" && ref==="upf-bootstrap-readiness-probe")
      return reply({code:"work_item_not_found",message:"Synthetic binding probe. No provider request was sent."},true);
    return scopedDispatch(io,configured.value,{operation,ref},args.kind);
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
  const item = (row:WorkItem) => localActivationRow(io,keys,row);
  if (!("items" in result.value)) {
    return "id" in result.value ? reply(await item(result.value)) : reply(fail("invalid-reply", "Expected a tracker item.", "Check the local store."), true);
  }
  return name === "list_children"
    ? reply(await Promise.all(result.value.items.filter((row): row is WorkItem => "id" in row).map(item)))
    : reply(result.value.items.filter((row): row is Artifact => "revision" in row)
      .filter((row) => args.kind == null || args.kind === row.kind));
};

export const serveLocalTrackerReads = async (project: string, checkpointGrant?:CheckpointGrant): Promise<number> => {
  const server = new Server({ name: "upf-local-tracker", version: "1.0.0" }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: [...toolList,checkpointScopeTool,deliveryReadTool,...(checkpointGrant===undefined?[artifactWriteTool]:[checkpointWriteTool])] }));
  server.setRequestHandler(CallToolRequestSchema, ({ params }) =>
    dispatch(project, params.name, params.arguments ?? {},checkpointGrant).catch((error: unknown) =>
      reply({ code: "provider_error", message: error instanceof Error ? error.message : "UPF tracker read failed." }, true)));
  await server.connect(new StdioServerTransport());
  return 0;
};
