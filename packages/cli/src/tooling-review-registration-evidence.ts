import { join } from "node:path";
import { stableJson } from "@agent-plugins/compiler";
import { object } from "@agent-plugins/project";
import { readConfinedText } from "./tooling-files.js";
import { parseStrictJson, parseToml } from "./tooling-registration-sources.js";

const record = (value: unknown): Record<string, unknown> => object(value) ? value : {};
const list = (value: unknown): readonly unknown[] => Array.isArray(value) ? value : [];
const key = (value: unknown): string => stableJson(value as Parameters<typeof stableJson>[0]);
type Group = { readonly event: string; readonly group: unknown; readonly definition: string };
const groups = (doc: unknown): readonly Group[] => Object.entries(record(record(doc).hooks)).flatMap(([event, values]) =>
  list(values).map((group) => ({ event, group, definition: key(group) })));
const same = (a: Group, b: Group): boolean => a.event === b.event && a.definition === b.definition;
export type ReviewEvidence = { readonly event: string; readonly definition: string; readonly group: string };
export const readReviewEvidence = async (project: string, python: string): Promise<{ readonly path: string; readonly status: string; readonly evidence: readonly ReviewEvidence[] }> => {
  const path = join(project, ".codex/mcrt-codex-review-adapter-install.json");
  const read = await readConfinedText(project, path, python);
  if (!read.ok) return { path, status: "unreadable", evidence: [] };
  if (read.value === null) return { path, status: "absent", evidence: [] };
  try {
    const receipt = record(await parseStrictJson(python,read.value));
    if(receipt.schema_version===2)return {path,status:"native-receipt",evidence:[]};
    const edit = record(receipt.config_edit);
    if (receipt.schema_version !== 1 || edit.action !== "append" || typeof edit.before !== "string" || typeof edit.after !== "string") return { path, status: "malformed", evidence: [] };
    const [before, after] = await Promise.all([parseToml(python, edit.before), parseToml(python, edit.after)]);
    const prior = groups(before);
    const next = groups(after);
    const added = next.filter((group) => !prior.some((item) => same(item, group)) && next.filter((item) => same(item, group)).length === 1);
    const evidence = added.flatMap(({ event, group }) => {
      const data = record(group);
      const handlers = list(data.hooks);
      return handlers.filter((handler) => handlers.filter((other) => key(other) === key(handler)).length === 1).map((handler) => ({ event, group: key(group), definition: key({ matcher: data.matcher ?? null, handler }) }));
    });
    return { path, status: "parsed", evidence };
  } catch {
    return { path, status: "malformed", evidence: [] };
  }
};
