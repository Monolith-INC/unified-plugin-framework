# ADR — Verified UPF Discovery and choice delivery

## Context and decision

The Daybook DAY-002 refinement exposed Discovery routing and completion gaps in UPF. Deliver the recovered UPF fixes from the v0.6.0 baseline. Keep the original Daybook feature, team template lookup, and unrelated installer work outside this delivery. The unsupported-provider review setup fix already shipped through PR #47.

### FR-001

When an installed UPF workflow calls the CLI, the workflow shall use the project launcher path so the call works without a global agent-plugin executable.

### FR-002

Before requesting design approval, Discovery shall present the design or an accessible reference and identify the revision being reviewed.

### FR-003

When the user selects Forge Idea or a review lens, Discovery shall record its observed outcome or specific recovery before claiming completion.

### FR-004

When proceeding from Quick Discovery or resuming, the workflow shall preserve its required lead path, selected optional work, and approval state.

### FR-005

When diagnosing which skill ran, UPF shall distinguish a selected cached skill from the corresponding project-installed skill and report the evidence available for each.

### FR-006

When an optional multiple-choice prompt uses numbered text, the workflow shall accept an explicit none response without treating it as an unanswered prompt.

### FR-007

When a user opens the README shipped in the release archive, its local documentation links shall resolve inside that archive.

### FR-008

When a numbered optional question is prepared, the shared question contract shall return every displayed row and accept the selection for that same row. The row for continuing without extra steps shall record an empty selection and shall be exclusive. Continue to accept the literal `none` for existing clients.

### FR-009

When a Discovery session starts or resumes, the project CLI and native host shall use the same project-owned record. Only an accepted event applied to the current record may advance it. A stale or invented state shall return recovery with the recorded state when available.

### FR-010

When Discovery requests or records approval of a saved design, the approved revision shall identify the content of that project document. If the file changes or becomes unavailable, the outstanding approval shall require recovery before it can complete the workflow.

### FR-011

When a user asks to start a backlog item, UPF shall resolve the item and any linked approved design through the current project's configured tracker. An approval from another checkout or a matching item key in memory shall not route the current item into planning.

### FR-012

When the current backlog item requires discovery, UPF shall offer the fitting Discovery approaches and wait for an explicit selection, unless the user already chose a supported approach. Quick Discovery may be recommended. After the approach is selected, the user shall be able to choose any fitting extra steps, describe another step, or explicitly continue without extras.

### FR-013

Where a host offers a supported interactive UI, the UPF host boundary shall render a shared, versioned choice blueprint populated with typed slots. A UI answer shall carry the pending decision instance and selected stable keys into the same project record as a text answer. A stale or repeated answer shall not advance the workflow. If the host cannot present the full choice, UPF shall offer the available native controls or the numbered fallback.

The host adapter owns the Discovery message bus for entry, directions, delegated decisions and review. It handles tool selection and reply correlation. The workflow reducer and saved session apply each accepted event. A delegated skill supplies its question data through the same boundary. Keep channel diagnostics and routing identifiers in agent context.

### FR-014

When verifying the installed entry and picker, use the published installer and a disposable Daybook baseline captured by the reset tool. Keep the older approval available and use only the one-line backlog prompt. Preserve the actual Desktop result and verify a multi-select answer on a supported UI host.

## Evidence and gates

Review the recovered implementation independently before the live Codex desktop choice test. After that desktop test passes, verify a fresh installation. Keep the reported 0.5.1 tests and simulated tool responses as historical evidence.
