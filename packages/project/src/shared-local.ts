import { isAbsolute } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { getDefaultEnvironment, StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { collect, fail, flatMap, isKind, isState, object, ok, page, parseJson, text,
  type Artifact, type Request, type Result, type Task, type TrackerReply, type WorkItem } from "./model.js";

const invalid = () => fail("invalid-reply", "The local provider returned an unreadable reply.", "Check the Codex Workflows local provider version.");
const unavailable = () => fail("provider-unavailable", "The shared local provider or its existing store is unavailable.",
  "Check UPF_CODEX_WORKFLOWS_ROOT and the initialized native layout under .unified-plugin-framework.");

const workItem = (raw: unknown): Result<WorkItem> => object(raw) && text(raw.id) && text(raw.title)
  && isKind(raw.kind) && isState(raw.state) && typeof raw.description === "string" && typeof raw.url === "string"
  && (raw.parent_id === null || text(raw.parent_id))
  ? ok({ id: raw.id, kind: raw.kind, title: raw.title, state: raw.state, parent: raw.parent_id ?? "", description: raw.description, url: raw.url }) : invalid();

const artifact = (raw: unknown): Result<Artifact> => {
  if (!object(raw) || !object(raw.provider_data)) return invalid();
  const { kind, title, revision } = raw;
  const { content } = raw.provider_data;
  return text(kind) && text(title) && text(revision) && typeof content === "string"
    ? ok({ kind, title, revision, content }) : invalid();
};
const list = <T>(raw: unknown, decode: (value: unknown) => Result<T>) =>
  Array.isArray(raw) ? flatMap(collect(raw.map(decode)), (items) => ok(page(items))) : invalid();

const decode = (request: Request, raw: unknown): Result<TrackerReply> => {
  switch (request.operation) {
    case "get_work_item": return workItem(raw);
    case "list_artifacts": return list(raw, artifact);
    case "list_children": return list(raw, workItem);
    case "search_work_items": return object(raw) && (raw.nextCursor === null || text(raw.nextCursor))
      ? flatMap(list(raw.items, workItem), (result) => ok({ ...result, hasMore: raw.nextCursor !== null, cursor: raw.nextCursor as string | null })) : invalid();
    default: return readOnly();
  }
};
const readOnly = () => fail("read-only", "This local provider binding supports shared reads only.", "Keep the proposed change for review.");

const plan = (request: Request) => {
  switch (request.operation) {
    case "get_work_item": return { name: "get_work_item", arguments: { ref: request.ref } };
    case "list_artifacts": return { name: "list_artifacts", arguments: { ref: request.ref } };
    case "list_children": return { name: "list_children", arguments: { ref: request.ref } };
    case "search_work_items": return { name: "search_work_items", arguments: { query: request.query, cursor: request.cursor } };
    default: return undefined;
  }
};

// Use the native config resolver and MCP handler. Replace only startup layout creation.
const nativeReadServer = `
from pathlib import Path
import sys

runtime, repo, operation = sys.argv[1:]
sys.path.insert(0, runtime)
from scripts.integrations.config import load_config
from scripts.integrations.contracts import LogicalState
from scripts.integrations.local_tracker import LocalTrackerStore
from scripts.integrations.run_local_tracker import process_message

config = load_config(Path(repo))
tracker = config.tracker
root = ".unified-plugin-framework"
expected = [str(Path(runtime) / "scripts/integrations/run_local_tracker.py"), "--project-root", str(config.project_root), "--root", root]
connection = tracker.get("connection", {})
if (not config.tracking_enabled or tracker.get("adapter") != "local_tracker"
    or tracker.get("root") != root or tracker.get("bindings", {}).get(operation) != operation
    or connection.get("command") != "python3" or connection.get("args") != expected):
    sys.exit("The active Codex Workflows binding does not match UPF's shared local store.")

layout = config.project_root / root
class ReadOnlyLocalTracker(LocalTrackerStore):
    def _ensure_layout(self):
        directories = [layout, *(layout / state.value for state in LogicalState), layout / "artifacts"]
        if any(path.is_symlink() or not path.is_dir() for path in directories) or (layout / "items.json").exists():
            raise ValueError("The existing native tracker layout is unavailable.")

store = ReadOnlyLocalTracker({"projectRoot": str(config.project_root), "root": root})
for line in sys.stdin:
    response = process_message(line, store)
    if response:
        print(response, flush=True)
`;

const readProvider = async (repo: string, toolRoot: string, request: Request, call: NonNullable<ReturnType<typeof plan>>): Promise<Result<TrackerReply>> => {
  const client = new Client({ name: "upf-shared-local", version: "1" });
  const configOverride = process.env.CODEX_WORKFLOWS_CONFIG;
  const transport = new StdioClientTransport({ command: "python3",
    args: ["-I", "-B", "-c", nativeReadServer, toolRoot, repo, call.name], cwd: repo,
    env: { ...getDefaultEnvironment(), ...(configOverride ? { CODEX_WORKFLOWS_CONFIG: configOverride } : {}) } });
  try {
    await client.connect(transport);
    const reply = await client.callTool(call, undefined, { timeout: 30_000 });
    const block = Array.isArray(reply.content) ? reply.content[0] : undefined;
    return block?.type !== "text" ? invalid() : flatMap(parseJson(block.text), (value) => reply.isError
      ? fail(object(value) && value.code === "work_item_not_found" ? "not-found" : "provider-error",
        object(value) && text(value.message) ? value.message : "Local provider read failed.", "Verify the item and local provider binding.")
      : decode(request, value));
  } finally { await client.close(); }
};

/** Delegate reads to the operator-installed native server. Never initialize or write a tracker here. */
export const sharedLocalRead = (repo: string, request: Request): Task<TrackerReply> => async () => {
  const root = process.env.UPF_CODEX_WORKFLOWS_ROOT;
  const call = plan(request);
  if (call === undefined) return readOnly();
  if (!root || !isAbsolute(root)) return unavailable();
  return readProvider(repo, root, request, call).catch(unavailable);
};
