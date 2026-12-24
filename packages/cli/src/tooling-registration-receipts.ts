import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { realpath } from "node:fs/promises";
import { dirname, join } from "node:path";
import { object, type Result } from "@agent-plugins/project";
import { stableJson } from "@agent-plugins/compiler";
import { HOSTS } from "./host-table.js";
import { parseToml } from "./tooling-registration-sources.js";
import type { HostName } from "./host-names.js";
import type { HookWriteObservation, ManagedGroup } from "./tooling-hook-registry.js";
import { directory, readConfinedText, setupFailure, writeText } from "./tooling-files.js";

const record = (value: unknown): Record<string, unknown> => object(value) ? value : {};
const list = (value: unknown): readonly unknown[] => Array.isArray(value) ? value : [];
const canonical = (value: unknown): string => stableJson(value as Parameters<typeof stableJson>[0]);
const digest = (value: string): string => createHash("sha256").update(value).digest("hex");
const receiptPath = (project: string, host: HostName): string => join(project, `.upf-tools/orientation-receipt-${host}.json`);
type Format = "json" | "toml";
const registryPath = (project: string, host: HostName, format: Format): string | null => format === "json"
  ? join(project, HOSTS[host].hooksFile) : host === "codex" ? join(project, ".codex", "config.toml") : null;
const parseRegistry = async (raw: string | null, format: Format, python: string): Promise<unknown> =>
  raw === null ? {} : format === "json" ? JSON.parse(raw) : parseToml(python, raw);
const rows = (parsed: unknown, event: string): readonly unknown[] => list(record(record(parsed).hooks)[event]);

type Entry = { readonly event: string; readonly groupIndex: number; readonly handlerIndex: number; readonly definitionDigest: string };
const inserted = (previous: unknown, current: unknown, groups: readonly ManagedGroup[]): readonly Entry[] => groups.flatMap(({ event, desired }) => {
  const before = rows(previous, event);
  const after = rows(current, event);
  const key = canonical(desired);
  const positions = after.flatMap((entry, index) => canonical(entry) === key ? [index] : []);
  const handlers = list(record(desired).hooks);
  return before.some((entry) => canonical(entry) === key) || positions.length !== 1 || handlers.length !== 1 || !isDeepStrictEqual(after, [...before, desired]) ? []
    : [{ event, groupIndex: positions[0] as number, handlerIndex: 0, definitionDigest: digest(canonical({ matcher: record(desired).matcher ?? null, handler: handlers[0] })) }];
});

export const writeOrientationReceipt = async (project: string, host: HostName, python: string, groups: readonly ManagedGroup[], observation: HookWriteObservation, format: Format = "json"): Promise<Result<string>> => {
  const root = await realpath(project);
  const registry = registryPath(root, host, format);
  if (registry === null || observation.path !== registryPath(project, host, format)) return setupFailure("Orientation registry scope changed.");
  const [before, after] = await Promise.all([parseRegistry(observation.before, format, python), parseRegistry(observation.after, format, python)]);
  const entries = inserted(before, after, groups);
  const current = await readConfinedText(project, observation.path, python);
  if (!current.ok || current.value !== observation.after) return setupFailure("Orientation registry changed before its receipt was saved.");
  const path = receiptPath(project, host);
  const prior = await readConfinedText(project, path, python);
  if (!prior.ok) return prior;
  const parent = await directory(project, dirname(path));
  if (!parent.ok) return parent;
  const content = JSON.stringify({ schema: 1, writer: "upf-orientation-v1", project: root, host, registry, format, beforeDigest: observation.before === null ? null : digest(observation.before), afterDigest: digest(observation.after), entries }, null, 2) + "\n";
  return writeText(project, path, content, prior.value, python, true);
};

type ScopedEntry = Entry & { readonly format: Format; readonly registry: string };
export const readOrientationReceipt = async (project: string, host: HostName, python: string): Promise<readonly ScopedEntry[]> => {
  const read = await readConfinedText(project, receiptPath(project, host), python);
  if (!read.ok || read.value === null) return [];
  try {
    const receipt = record(JSON.parse(read.value));
    const root = await realpath(project);
    const format = receipt.format;
    if (format !== "json" && format !== "toml") return [];
    const registry = registryPath(project, host, format);
    if (registry === null) return [];
    const current = await readConfinedText(project, registry, python);
    if (receipt.schema !== 1 || receipt.writer !== "upf-orientation-v1" || receipt.project !== root || receipt.host !== host || receipt.registry !== registryPath(root, host, format) || !(receipt.beforeDigest === null || typeof receipt.beforeDigest === "string" && /^[a-f0-9]{64}$/u.test(receipt.beforeDigest)) || !current.ok || current.value === null || receipt.afterDigest !== digest(current.value)) return [];
    const entries = list(receipt.entries).map(record);
    const valid = (entry: Record<string, unknown>): entry is Record<string, unknown> & Entry =>
      (entry.event === "SessionStart" || entry.event === "UserPromptSubmit")
        && typeof entry.groupIndex === "number" && Number.isSafeInteger(entry.groupIndex) && entry.groupIndex >= 0
        && entry.handlerIndex === 0 && typeof entry.definitionDigest === "string" && /^[a-f0-9]{64}$/u.test(entry.definitionDigest);
    return entries.every(valid) && new Set(entries.map((entry) => entry.event)).size === entries.length
      ? entries.map((entry) => ({ ...entry, registry, format })) : [];
  } catch { return []; }
};
export const orientationDefinitionDigest = digest;
