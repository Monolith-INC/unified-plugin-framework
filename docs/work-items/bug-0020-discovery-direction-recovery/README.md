# BUG-0020 — Discovery direction event contract and recovery

## Demonstrated failure
Two actual UPF 0.15.4 desktop sessions on unpublished DAY-001 reached the same saved context state with distinct Quick Discovery selections (product brief + PRD, no extras). Both issued `event: {kind:"ask",language:"en",wording:"..."}`, following ambiguous generated instructions. The parser rejected the plain string and supplied only generic invalid-input. Neither session received an actionable recovery. Choices were preserved.

Owner: UPF. Neither CWP, Agile, BMad nor the application was involved in this failure.

## Narrow implementation
- Generate an exact executable English direction example and explain the localized wording object in the shared Discovery skill. Document the same input and retry in the MCP event description.
- Keep the existing event validator and recorded state. For malformed direction wording return invalid-input with reason invalid-direction-wording, exact English retryEvent and usage guidance; for localized input instruct the caller how to supply the required labels. No silent coercion, inferred approval, or state changes.
- Exercise the actual rendered example through the MCP entry server for both Quick branches. Inject the actual malformed payload, assert unchanged saved state, consume the returned retryEvent and verify conversation plus unchanged extras. Also verify localized error guidance and correct localized input.

## Qualification
The two new test groups failed on untouched stable runtime (missing reason/retry and missing executable skill example); both passed after the narrow fix. Existing installed replay did not qualify agent-generated event construction. A rejected input is not equivalent to successful recovery. Source-only and local package qualification are distinct from a new live desktop trial. No upstream tag or release is changed by this local candidate.

## Local follow-up: canvas display action
A later clean live trial correctly entered Discovery but rendered its canvas options as chat text. UPF returned the canvas decision and a display action only in structuredContent; the agent's initial skill read was blocked by the knowledge gate and it never invoked the display tool. The canvas resource and its recorded selection are correct. The adapter now emits the executable action with full context and explicit instruction in both the tool's text and structured content, not just buried in the structured envelope. The display callback and in-app submission do not request a second display. The orientation and intake guidance direct display before a text reply and require recovery of a blocked skill read. This does not change the UI, MAKS guard, CWP, or tracker.

## Native artifact handoff (local candidate, not released)

The dev.2 live run demonstrated that canvas and direction fixes worked, then failed on the separate brainstorming `skill-result` exchange after a real design had already been saved. The owner is UPF. The user described the ordinary journey again and accepted the design in `AI_Codex/Agent_Reports/2026-12-30-UPF-delivery-acceptance-contract.md`.

The selected mode now emits one native Discovery briefing. The existing `design` operation with session and path verifies the actual file and opens its existing review decision. It does not require a direction event or an asserted brainstorming receipt. Additional selected native work and revision-specific reviews still gate approval; accepted designs still require finalized native requirements before Agile. Old recorded-session compatibility routes remain; this candidate does not claim every historical caller has been retired. Native plugins, CWP tracker, current fixture and prior artifacts remain unchanged until local qualification.
