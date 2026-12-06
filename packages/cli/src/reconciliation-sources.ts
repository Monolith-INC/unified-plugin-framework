import { spawn } from "node:child_process";
import { realpath } from "node:fs/promises";
import { fileURLToPath } from "node:url";

export interface SourceRequest {
  readonly checkout: string;
  readonly journalRoot: string;
  readonly sourceRoots?: readonly string[];
  readonly notes?: readonly string[];
  readonly python?: string;
}
export interface SourceFile { readonly path: string; readonly kind: "markdown" | "journal"; readonly sha256: string; readonly content: string }
export interface SourceNote { readonly path: string; readonly reason: string }
export interface SourceCollection { readonly files: readonly SourceFile[]; readonly notes: readonly SourceNote[] }
const script = fileURLToPath(new URL("../scripts/reconcile-read.py", import.meta.url));
const failed = (): SourceCollection => ({ files: [], notes: [{ path: ".", reason: "secure reading unavailable" }] });

/** An isolated read-only interpreter keeps directory handles open during traversal. */
export const collectReconciliationSources = async (request: SourceRequest): Promise<SourceCollection> => {
  const checkout = await realpath(request.checkout).catch(() => null);
  if (checkout === null) return failed();
  return new Promise((settle) => {
    const child = spawn(request.python ?? "python3", ["-I", script], { stdio: ["pipe", "pipe", "ignore"] });
    const chunks: Buffer[] = [];
    let size = 0;
    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 8 * 1024 * 1024) child.kill();
      else chunks.push(chunk);
    });
    child.on("error", () => settle(failed()));
    child.stdin.on("error", () => settle(failed()));
    child.on("close", (code) => {
      try {
        if (code !== 0) { settle(failed()); return; }
        const result = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { files: readonly { path: string; kind: "markdown" | "journal"; sha256: string; bytes: string }[]; notes: readonly SourceNote[] };
        settle({ files: result.files.map(({ bytes, ...file }) => ({ ...file, content: Buffer.from(bytes, "base64").toString("utf8") })), notes: result.notes });
      } catch { settle(failed()); }
    });
    child.stdin.end(JSON.stringify({ ...request, checkout, sourceRoots: request.sourceRoots ?? [], notes: request.notes ?? [] }));
  });
};
