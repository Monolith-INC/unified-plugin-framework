# Acceptance Spec: UPF-19

**Status:** Draft. [Normative requirements](../../adr/ADR-011-discovery-through-the-selected-host-adapter.md#requirements) · [Existing Story](../Tickets/Backlog/UPF-19-host-azure-discovery.md) · [Verification record](UPF-19-verification.md)

## Scope and evidence

These acceptance scenarios refine the existing AC1–AC5; they do not move or renumber the Story. Source tests use synthetic values and injected capabilities. The live run checks the actual installed path, not the remote provider as a product. A live item without a linked approval proves that outcome only; use controlled scenarios to cover the alternatives.

## Scenarios

### AC-FR-001-1: Reference normalization

[FR-001](../../adr/ADR-011-discovery-through-the-selected-host-adapter.md#fr-001) · Story AC1

- **Given** A tracker scope and the same fixture item in valid URL, numeric, and display forms.
- **When** each form enters or resumes Discovery.
- **Then** the same canonical item is used and the original reference is retained. A malformed or foreign-scope URL with the same ID produces zero provider calls; typed delivery still rejects a URL.

### AC-FR-001-2: Open first input

- **Given** a fresh Discovery request that starts with a word, a sentence, a draft, a Markdown path, or an existing item of any type.
- **When** the user starts Discovery.
- **Then** preserve the input and begin from it. Ask a focused question only when needed; require no ticket, type, template, or conversion. Untracked requests make no tracker calls. Validate scope only before an actual tracker read. A valid scoped item with an unmapped delivery type or state still opens Discovery using its original source metadata. Do not imply it is deliverable or in a mapped state.

### AC-FR-002-1: Same host tool and result correlation

[FR-002](../../adr/ADR-011-discovery-through-the-selected-host-adapter.md#fr-002) · Story AC2

- **Given** an installed host with its project tool and a pending read.
- **When** the adapter requests the read and the host supplies the matching complete reply.
- **Then** only that item advances, and no private connector starts. Reuse the result token, switch chats, change item/project, or omit required fields; none may advance.

### AC-FR-003-1: Linked-design evidence and delivery isolation

[FR-003](../../adr/ADR-011-discovery-through-the-selected-host-adapter.md#fr-003) · Story AC3

- **Given** a verified item with either a local decision, no approved design, one matching approval, or competing approvals.
- **When** Discovery resolves the evidence.
- **Then** local precedence is unchanged; otherwise complete history returns the mode choice, a review candidate, or the existing ambiguity choice as applicable. A self-consistent history marker alone cannot enable drafting. Missing revisions, a failed recognized attachment read, or a bad digest cannot return no approval. Existing delivery evidence interpretation is unchanged.

### AC-FR-004-1: In-place recovery

[FR-004](../../adr/ADR-011-discovery-through-the-selected-host-adapter.md#fr-004) · Story AC4

- **Given** a pending host read.
- **When** the tool is missing, times out, reports explicit auth or permission failure, or returns an invalid reply.
- **Then** the observed condition is reported, the request remains bound to the same item, and no substitute connector launches. Unknown errors do not become sign-in instructions.

### AC-FR-005-1: Supported installer and preserved state

[FR-005](../../adr/ADR-011-discovery-through-the-selected-host-adapter.md#fr-005) · Story AC5

- **Given** an unmodified supported registration, an already-managed registration, and a custom or ambiguous registration.
- **When** normal setup and preview run.
- **Then** preview writes nothing; supported setup is repeatable; custom and ambiguous settings are preserved; native hook trust is unchanged. System-default browser sign-in, when needed, completes the same live read. A standalone probe alone cannot mark it live-verified.

### AC-FR-005-2: Setup does not depend on a work item

- **Given** an accessible configured tracker scope with no work items or only custom types.
- **When** the user follows the normal installer without providing a sample item.
- **Then** the adapter verifies a read in that scope without creating or retrieving a specific ticket. Permission errors and malformed replies do not pass. Existing delivery rules remain unchanged.

### AC-FR-006-1: Exact release gate

[FR-006](../../adr/ADR-011-discovery-through-the-selected-host-adapter.md#fr-006) · Story AC5

- **Given** a clean existing consumer fixture and an approved published prerelease.
- **When** the documented interactive installer and exact first Desktop request are run without shortcuts.
- **Then** the same item reaches the correct Discovery outcome and a complete candidate-bound receipt exists. Swap the candidate, use a manual repair, omit evidence, or use a stub: promotion and Story closure stay blocked.

### AC-NFR-SAFETY-001-1: Read-only and sanitized proof

[NFR-SAFETY-001](../../adr/ADR-011-discovery-through-the-selected-host-adapter.md#nfr-safety-001) · Story AC2/AC5

- **Given** qualification invokes the selected host connector and captures evidence.
- **When** the source trace and release receipt are reviewed.
- **Then** no mutations, extra connector launches, raw private descriptions, credentials, or callback data appear. A planted dummy secret causes evidence validation to fail.
