# Decision record — Publish the architecture reference

The approved architecture consultation introduced a specification, decisions, diagrams and guides. A checked-in reference should describe the existing implementation at a named revision while retaining the approved future direction. The existing workflow adapter decision remains authoritative.

### FR-001

When the source architecture reference is published, the current-state account shall identify the checked revision and reflect the workspace manifests, dependency lock, workflow contracts, and the Discovery and review handoffs delivered in AGE-239.

### FR-002

When documenting native continuation and durability, the reference shall distinguish delivered behavior and recorded verification from proposed work, including the terminal evidence for AGE-196 and the remaining host qualification gaps.

### FR-003

When readers navigate the source architecture documentation, the approved specification, decision records, guides, and diagrams shall remain reachable and preserve the existing decision rationale.

### NFR-C-001

When the release documentation copier follows public navigation, every reachable reference shall resolve in the shipped document tree and the dependency inventory shall agree with the manifest and lock.

## Consequences

Retain the approved architecture and the existing workflow adapter decision. Publish a documentation-only change. Keep proposed enforcement, generation, and broader workflow durability on the implementation roadmap.
