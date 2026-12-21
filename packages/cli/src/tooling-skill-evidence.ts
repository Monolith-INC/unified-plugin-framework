import { join } from "node:path";
import { rewriteSkillFrontmatterName } from "./host-specs.js";
import { readExactSkillSnapshot, readExactSkillTree, sortedNames } from "./plugin-reader.js";
import { readText } from "./tooling-files.js";
import type { MaterializedSkillSpec } from "./tooling-host.js";
import { inspectOwnership, type OwnershipProblem, type SkillInspection } from "./tooling-skill-ownership.js";

export interface SkillRendering {
  readonly previous: readonly (ReadonlyMap<string, string> | undefined)[];
  readonly current: ReadonlyMap<string, string> | undefined;
  readonly migration: { readonly before: readonly string[]; readonly after: string } | null;
}
const markdownOverride = (source: string, target: string): ReadonlyMap<string, string> | undefined =>
  target === source ? undefined : new Map([["SKILL.md", target]]);
export const skillRendering = async (source: string, spec: MaterializedSkillSpec, mode: "incoming" | "retained" = "incoming"): Promise<SkillRendering | null> => {
  const read = await readText(join(source, "SKILL.md"));
  if (!read.ok || read.value === null) return null;
  const original = read.value;
  const before = spec.sourceSkill === spec.targetName ? read.value : rewriteSkillFrontmatterName(read.value, spec.targetName);
  const after = spec.projection === undefined ? before : spec.projection.render(before);
  const previous = [before, ...(spec.projection?.prior ?? []).map(render => render(before)).filter((value): value is string => value !== null)];
  if (after === null) return mode === "incoming" ? null : {
    previous: previous.map(value => markdownOverride(original, value)), current: markdownOverride(original, before), migration: null,
  };
  const migratable = previous.filter(value => value !== after);
  return { previous: previous.map(value => markdownOverride(original, value)), current: markdownOverride(read.value, after),
    migration: migratable.length === 0 ? null : { before: migratable, after } };
};
type Override = ReadonlyMap<string, string> | undefined;
type SkillTreeSnapshot = Extract<ReturnType<typeof readExactSkillSnapshot>, { readonly ok: true }>["value"];
export const skillSnapshots = (root: string, variants: readonly Override[]): readonly SkillTreeSnapshot[] =>
  [...new Map(variants.map(override => [override?.get("SKILL.md"), override])).values()].flatMap(override => {
    const tree = readExactSkillSnapshot(root, override);
    return tree.ok ? [tree.value] : [];
  });

/** Report a file only when it differs from every possible verified predecessor rendering. */
export const changedSkillPaths = (target: string, live: SkillTreeSnapshot,
  predecessors: readonly SkillTreeSnapshot[]): readonly string[] => {
  const entries = sortedNames([...new Set([...live.entries.keys(), ...predecessors.flatMap(tree => [...tree.entries.keys()])])]);
  const changed = entries.filter(path => predecessors.length > 0
    && predecessors.every(tree => tree.entries.get(path) !== live.entries.get(path)));
  return changed.length === 0 ? [target] : changed.map(path => join(target, path));
};

export const matchesRendering = (source: string, target: string, variants: readonly Override[]): boolean => {
  const live = readExactSkillTree(target);
  return live.ok && skillSnapshots(source, variants).some(tree => tree.digest === live.value);
};

export const sameSkillTree = (target: string, digest: string): boolean => {
  const current = readExactSkillTree(target);
  return current.ok && current.value === digest;
};

interface Installation {
  readonly project: string;
  readonly host: SkillInspection["host"];
  readonly plugin: string;
  readonly skill: string;
  readonly target: string;
  readonly version: string;
}

type VerifiedInstallation = Installation & {
  readonly digest: string;
  readonly entries?: SkillTreeSnapshot["entries"];
};

export interface EvidenceInput extends SkillInspection {
  /** A trusted reader vouches for the exact digest and, when available, its complete entry inventory. */
  readonly readVerifiedInstallation?: (key: Installation) => Promise<VerifiedInstallation | undefined>;
}
type RetainedSource = (input: EvidenceInput, version: string) => Promise<string | undefined>;
type Evidence = OwnershipProblem | ({ readonly paths: readonly string[] } & (
  | { readonly kind: "incoming" }
  | { readonly kind: "insufficient"; readonly blocker: "incoming-evidence" }
  | { readonly kind: "insufficient"; readonly blocker: "predecessor-evidence"; readonly version: string }
  | { readonly kind: "previous" | "different"; readonly version: string; readonly digest: string }
));

/** Explain the blocker from the same evidence used to decide whether installation is safe. */
export const skillEvidenceRecovery = (evidence: Evidence, spec: MaterializedSkillSpec): string | undefined => {
  const paths = evidence.paths.join(", ");
  switch (evidence.kind) {
    case "conflict": return evidence.blocker === "duplicate-copies"
      ? `Preserve the competing copies at ${paths}. Identify the intended active copy and reconcile host discovery so it reports a single active copy.`
      : `Preserve the copy at ${paths}. Reconcile the conflicting ownership claims against the verified source for ${spec.plugin}/${spec.sourceSkill} and confirm which plugin owns the active copy.`;
    case "insufficient": {
      switch (evidence.blocker) {
        case "ownership-evidence": return `Preserve the copy at ${paths}. Verify its owner and installed version against a trusted installation record.`;
        case "incoming-evidence": return `Preserve the copy at ${paths}. Restore the verified incoming source for ${spec.plugin}/${spec.sourceSkill}.`;
        case "predecessor-evidence": return `Preserve the copy at ${paths}. Supply verified prior source for ${spec.plugin}/${spec.sourceSkill}@${evidence.version} or a verified installation record for this copy.`;
      }
    }
    default: return undefined;
  }
};

const verifiedInstallation = async (input: EvidenceInput, target: string, version: string) => {
  const key = { project: input.project, host: input.host, plugin: input.spec.plugin, skill: input.spec.sourceSkill, target, version };
  const proof = await input.readVerifiedInstallation?.(key);
  return proof !== undefined && /^[a-f0-9]{64}$/u.test(proof.digest)
    && Object.entries(key).every(([field, value]) => proof[field as keyof Installation] === value)
    ? proof : undefined;
};

const reconstruct = async (input: EvidenceInput, source: string | undefined): Promise<readonly SkillTreeSnapshot[]> => {
  if (source === undefined) return [];
  const rendering = await skillRendering(source, input.spec, "retained");
  return rendering === null ? [] : skillSnapshots(source, [rendering.current, ...rendering.previous]);
};

export const collectSkillEvidence = async (input: EvidenceInput, pin: string, retained: RetainedSource,
  verifiedIncoming: (project: string, source: string, spec: MaterializedSkillSpec) => Promise<boolean>): Promise<Evidence> => {
  const owner = await inspectOwnership(input);
  if (owner.kind !== "owned") return owner;
  const { target, paths, version } = owner;
  const live = readExactSkillSnapshot(target);
  if (!live.ok) return { kind: "unsafe", paths };
  if (!await verifiedIncoming(input.project, input.source, input.spec)) return { kind: "insufficient", blocker: "incoming-evidence", paths };
  const rendering = await skillRendering(input.source, input.spec);
  const incoming = rendering === null ? undefined : readExactSkillSnapshot(input.source, rendering.current);
  if (!incoming?.ok) return { kind: "insufficient", blocker: "incoming-evidence", paths };
  const { digest } = live.value;
  if (version === pin && digest === incoming.value.digest) return { kind: "incoming", paths };
  const proof = await verifiedInstallation(input, target, version);
  if (proof?.digest === digest) return { kind: "previous", paths, version, digest };
  if (proof?.entries !== undefined) return {
    kind: "different", paths: changedSkillPaths(target, live.value, [{ digest: proof.digest, entries: proof.entries }]), version, digest,
  };
  const previous = pin === version ? [incoming.value, ...skillSnapshots(input.source, rendering?.previous ?? [])]
    : await reconstruct(input, await retained(input, version));
  if (proof === undefined && previous.length === 0) return { kind: "insufficient", blocker: "predecessor-evidence", paths, version };
  if (proof === undefined && previous.some(tree => tree.digest === digest)) return { kind: "previous", paths, version, digest };
  const predecessors = proof === undefined ? previous : previous.filter(tree => tree.digest === proof.digest);
  return { kind: "different", paths: changedSkillPaths(target, live.value, predecessors), version, digest };
};
