import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, realpath, stat } from "node:fs/promises";
import { userInfo } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fail, object, ok, parseJson, type Result } from "@agent-plugins/project";

export const digest = (text: string): string => createHash("sha256").update(text).digest("hex");
export const PENDING = ".upf-tools/pending-tasks.json";
export const MAX_RECORD_BYTES = 256 * 1024;
const defaultStateRoot = (env: Readonly<NodeJS.ProcessEnv>): string => {
  const home = process.platform === "win32" ? env["USERPROFILE"] : env["HOME"];
  return join(home || userInfo().homedir, ".local/state");
};
export const handoffStateRoot = (env: Readonly<NodeJS.ProcessEnv> = process.env): string => {
  const state = env["XDG_STATE_HOME"] ?? "";
  return join(isAbsolute(state) ? state : defaultStateRoot(env), "unified-plugin-framework", "handoffs");
};
export const inside = (root: string, candidate: string): boolean => {
  const path = relative(root, candidate);
  return path === "" || (path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path));
};
// Windows does not expose access-control entries through Node's Unix mode bits.
const windowsReceiptPermissions = `
$ErrorActionPreference = 'Stop'
$trusted = @([System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value, 'S-1-5-18', 'S-1-5-32-544')
$path = $env:UPF_RECEIPT_ACL_PATH
$acl = if ([System.IO.Directory]::Exists($path)) {
  [System.IO.Directory]::GetAccessControl($path)
} else {
  [System.IO.File]::GetAccessControl($path)
}
$descriptor = [System.Security.AccessControl.RawSecurityDescriptor]::new($acl.GetSecurityDescriptorBinaryForm(), 0)
if ($trusted -notcontains $descriptor.Owner.Value -or $null -eq $descriptor.DiscretionaryAcl) { exit 1 }
# Generic write/all, delete, ACL/owner changes, and file or directory writes.
$changes = 0x500D0156
foreach ($rule in $descriptor.DiscretionaryAcl) {
  if ($rule.AceQualifier -eq 'AccessAllowed' -and ($rule.AccessMask -band $changes) -ne 0 -and
      $trusted -notcontains $rule.SecurityIdentifier.Value) { exit 1 }
}
exit 0
`;
const windowsPrivate = (path: string): Promise<boolean> => {
  const system = process.env.SystemRoot;
  if (system === undefined || !isAbsolute(system)) return Promise.resolve(false);
  const powershell = join(system, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const command = Buffer.from(windowsReceiptPermissions, "utf16le").toString("base64");
  return new Promise((settle) => execFile(powershell, ["-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand", command],
    { env: { ...process.env, UPF_RECEIPT_ACL_PATH: path }, timeout: 45_000, windowsHide: true }, (error) => settle(error === null)));
};
export const privateEntry = async (path: string, directory: boolean): Promise<boolean> => lstat(path).then((info) => {
  if (!(directory ? info.isDirectory() : info.isFile())) return false;
  return process.platform === "win32" ? windowsPrivate(path)
    : (info.mode & 0o077) === 0 && (process.getuid === undefined || info.uid === process.getuid());
}).catch(() => false);

export const handoffAccess = (path: string): Result<never> => fail("handoff-state-access",
  `The installer could not safely access private handoff state at ${path}.`,
  "Restore access to the user-owned private handoff state outside the project. Preserve the files and rerun the accepted installer.");
export const handoffConflict = (path: string): Result<never> => fail("handoff-evidence-conflict",
  `The handoff file at ${path} does not match the last verified manifest or receipt.`,
  "Preserve the manifest, private receipt and upgrade journal. Reconcile the conflicting evidence before rerunning the accepted installer.");
export const handoffMissing = (path: string): Result<never> => fail("handoff-evidence-missing",
  `The required handoff manifest or private receipt is missing at ${path}.`,
  "Restore the verified installer evidence if available, then rerun the accepted installer.");

const absent = (error: unknown): boolean => object(error) && error.code === "ENOENT";
const existing = (path: string): Promise<string | null> =>
  realpath(path).catch((error: unknown) => absent(error) ? null : Promise.reject(error));
const nearest = async (path: string): Promise<string> =>
  await existing(path) ?? (dirname(path) === path ? path : await nearest(dirname(path)));

export const receiptPath = async (project: string, state: string, create = false): Promise<Result<string>> => {
  try {
    const found = await existing(state);
    if (inside(project, state) || inside(project, found ?? await nearest(dirname(resolve(state))))) return handoffAccess(state);
    if (found === null && !create) return handoffMissing(state);
    if (found === null) await mkdir(state, { recursive: true, mode: 0o700 });
    const root = await realpath(state);
    return !inside(project, root) && await privateEntry(state, true) ? ok(join(root, digest(project))) : handoffAccess(state);
  } catch {
    return handoffAccess(state);
  }
};

export const readReceipt = async (path: string, maxBytes = MAX_RECORD_BYTES): Promise<Result<string | null>> => {
  try {
    const entry = await lstat(path);
    if (!await privateEntry(path, false)) return handoffAccess(path);
    return entry.size > maxBytes ? handoffConflict(path) : ok(await readFile(path, "utf8"));
  } catch (error) {
    return absent(error) ? ok(null) : handoffAccess(path);
  }
};

export type ProjectBinding = { readonly project: string; readonly identity: string };
export type HandoffPair = { readonly manifest: string; readonly receipt: string };
export type HandoffIntent = {
  readonly previous: HandoffPair | null;
  readonly incoming: HandoffPair;
  readonly disputed?: HandoffPair;
  readonly direction: "publish" | "restore";
};
const pair = (value: unknown): value is HandoffPair => object(value)
  && typeof value.manifest === "string" && Buffer.byteLength(value.manifest) <= MAX_RECORD_BYTES
  && typeof value.receipt === "string" && Buffer.byteLength(value.receipt) <= MAX_RECORD_BYTES;
export const validHandoffIntent = (value: unknown): value is HandoffIntent => object(value) && pair(value.incoming)
  && (value.previous === null || pair(value.previous))
  && (value.disputed === undefined || value.previous === null && pair(value.disputed))
  && (value.direction === "publish" || value.direction === "restore" && value.previous !== null);
export const projectBinding = async (project: string): Promise<ProjectBinding> => {
  const info = await stat(project, { bigint: true });
  return { project, identity: `${info.dev}:${info.ino}` };
};
export const encodeReceipt = (binding: ProjectBinding, manifest: string): string =>
  JSON.stringify({ version: 2, ...binding, manifest: digest(manifest) });
export const receiptMatches = (binding: ProjectBinding, manifest: string, receipt: string | null): boolean => {
  const parsed = parseJson(receipt ?? "");
  return parsed.ok && object(parsed.value) && parsed.value.version === 2 && parsed.value.project === binding.project
    && parsed.value.identity === binding.identity && parsed.value.manifest === digest(manifest);
};
