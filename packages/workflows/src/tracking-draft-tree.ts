type DraftKind = "epic" | "feature" | "story" | "task";
type DraftRef = `draft:${string}`;
type DraftItem = {
  readonly ref: DraftRef;
  readonly kind: DraftKind;
  readonly title: string;
  readonly parent: DraftRef | null;
};
type DraftNode = Omit<DraftItem, "parent"> & {
  readonly parent: { readonly ref: DraftRef; readonly kind: DraftKind; readonly title: string } | null;
};
type Failure = "invalid-draft-tree" | "duplicate-draft-ref" | "missing-draft-parent" | "wrong-draft-parent";
type Result = { readonly ok: true; readonly nodes: readonly DraftNode[] }
  | { readonly ok: false; readonly reason: Failure; readonly ref?: DraftRef };

const record = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const ref = (value: unknown): value is DraftRef => typeof value === "string" && /^draft:[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(value);
const kind = (value: unknown): value is DraftKind => value === "epic" || value === "feature" || value === "story" || value === "task";
const item = (value: unknown): value is DraftItem => record(value)
  && Object.keys(value).length === 4 && ref(value.ref) && kind(value.kind)
  && typeof value.title === "string" && value.title.trim().length > 0
  && (value.parent === null || ref(value.parent));
const validParentKind = { epic: null, feature: "epic", story: "feature", task: "story" } as const;
const order = ["epic", "feature", "story", "task"] as const;

const failure = (reason: Failure, ref?: DraftRef): Extract<Result, { readonly ok: false }> =>
  ref === undefined ? { ok: false, reason } : { ok: false, reason, ref };

const resolveNode = (node: DraftItem, items: ReadonlyMap<DraftRef, DraftItem>): DraftNode | Extract<Result, { readonly ok: false }> => {
  const parent = node.parent === null ? null : items.get(node.parent);
  switch (parent) {
    case null: return node.kind === "task" ? failure("missing-draft-parent", node.ref) : { ...node, parent: null };
    case undefined: return failure("missing-draft-parent", node.ref);
    default: return parent.kind === validParentKind[node.kind]
      ? { ...node, parent: { ref: parent.ref, kind: parent.kind, title: parent.title } }
      : failure("wrong-draft-parent", node.ref);
  }
};

/** Resolve provisional links only. A valid shape is not native validation, tracker identity, or publication approval. */
export const resolveDraftTree = (items: unknown): Result => {
  if (!Array.isArray(items) || items.length === 0 || items.length > 256 || !items.every(item)) return failure("invalid-draft-tree");
  const index = new Map(items.map((node) => [node.ref, node]));
  if (index.size !== items.length) return failure("duplicate-draft-ref");
  const nodes = items.map((node) => resolveNode(node, index));
  const problem = nodes.find((node): node is Extract<Result, { readonly ok: false }> => "ok" in node);
  return problem ?? { ok: true, nodes: order.flatMap((kind) => nodes.flatMap((node) => "ok" in node || node.kind !== kind ? [] : [node])) };
};
