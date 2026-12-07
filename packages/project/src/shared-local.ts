import { lstat, readdir, readFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { collect, fail, flatMap, isArtifact, isKind, isState, isWrite, object, ok, page, parseJson, STATES, text,
  type Artifact, type Request, type Result, type Task, type TrackerReply, type WorkItem } from "./model.js";

const invalid = () => fail("invalid-reply", "The local provider returned an unreadable reply.", "Check the Codex Workflows local provider version.");
const unavailable = () => fail("provider-unavailable", "The shared local provider or its existing store is unavailable.",
  "Check UPF_CODEX_WORKFLOWS_ROOT and the initialized native layout under .unified-plugin-framework.");

const workItem = (raw: unknown): Result<WorkItem> => object(raw) && text(raw.id) && text(raw.title)
  && isKind(raw.kind) && isState(raw.state) && typeof raw.description === "string" && typeof raw.url === "string"
  && (raw.parent_id === null || text(raw.parent_id))
  ? ok({ id: raw.id, kind: raw.kind, title: raw.title, state: raw.state, parent: raw.parent_id ?? "", description: raw.description, url: raw.url }) : invalid();

const artifact = (raw: unknown): Result<Artifact> => {
  const value = object(raw) && object(raw.provider_data)
    ? { kind: raw.kind, title: raw.title, revision: raw.revision, content: raw.provider_data.content } : null;
  return isArtifact(value) ? ok(value) : invalid();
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

// The upstream server creates missing layout directories on startup. Open only a fully initialized native store.
const ready = async (store: string): Promise<boolean> => (await lstat(store)).isDirectory()
  && !((await readdir(store)).includes("items.json"))
  && (await Promise.all([...STATES, "artifacts"].map(async (dir) => (await lstat(join(store, dir))).isDirectory()))).every(Boolean);

const nativeArgs = (repo: string, root: string) => [join(root, "scripts/integrations/run_local_tracker.py"), "--project-root", repo, "--root", ".unified-plugin-framework"];
const activeBinding = (raw: unknown, repo: string, root: string, operation: string): boolean => {
  if (!object(raw) || raw.schemaVersion !== 1 || !object(raw.tracker)) return false;
  const { tracker, tracking } = raw;
  return tracker.adapter === "local_tracker" && tracker.root === ".unified-plugin-framework"
    && (object(tracking) ? tracking.mode : tracker.trackingMode ?? "enforced") === "enforced"
    && object(tracker.bindings) && tracker.bindings[operation] === operation
    && object(tracker.connection) && tracker.connection.command === "python3"
    && JSON.stringify(tracker.connection.args) === JSON.stringify(nativeArgs(repo, root));
};

const readProvider = async (repo: string, toolRoot: string, request: Request): Promise<Result<TrackerReply>> => {
  const client = new Client({ name: "upf-shared-local", version: "1" });
  const transport = new StdioClientTransport({ command: "python3", args: ["-I", "-B", ...nativeArgs(repo, toolRoot)], cwd: repo });
  const { operation, ...args } = request;
  try {
    await client.connect(transport);
    const reply = await client.callTool({ name: operation, arguments: args });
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
  if (isWrite(request)) return readOnly();
  if (!root || !isAbsolute(root)) return unavailable();
  const configPath = join(repo, ".codex-workflows/integrations.json");
  if (process.env.CODEX_WORKFLOWS_CONFIG && process.env.CODEX_WORKFLOWS_CONFIG !== configPath) return unavailable();
  return readFile(configPath, "utf8").then(parseJson).then(async (config) =>
    config.ok && activeBinding(config.value, repo, root, request.operation) && await ready(join(repo, ".unified-plugin-framework"))
      ? readProvider(repo, root, request) : unavailable()).catch(unavailable);
};
