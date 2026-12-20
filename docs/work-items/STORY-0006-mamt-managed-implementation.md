# STORY-0006: Managed implementation of an approved plan

- **Tracker ID:** STORY-0006
- **Parent:** FEATURE-0005
- **Delivery:** 2 of 3; depends on STORY-0005
- **Design:** [MAMT](../architecture/mamt.md)

## Outcome and acceptance

Keep inline implementation as the default and offer managed implementation when explicitly requested or authorized by the project workflow. The manager briefs and supervises fresh agents, preserves scoped approvals and exclusive ownership, and consolidates evidence. Independent review and owner-verified acceptance evidence precede the existing checkpoint. Recovery reconciles effects before retrying and retains the recorded mode.

The local tracker item is the source of the acceptance criteria. Host qualification, fixture installation and the remaining workflow handoffs belong to the later delivery; a simulated handoff does not establish actual host support.

## Operating the handoff

The installed launcher selects one instruction set per request. The inline mode is the default and remains usable without this launcher:

```sh
node .upf-tools/bin/agent-plugin management mode
node .upf-tools/bin/agent-plugin management mode managed
```

The managed skill prepares an assignment using observed profiles, operations, permissions and the bounded brief. It supplies those same fields to `management next` with an `execution` object, for example `{"action":"dispatch","id":"task-1","revision":"approved-revision","authorization":{"revision":"approved-revision","grants":[{"operation":"write","resource":"src/example.ts"}]},"active":[],"concurrencyLimit":1}`. The host adapter returns a native handoff and settings; the manager invokes the indicated host capability and collects the structured report. The CLI makes a decision and does not itself start an agent or advance a checkpoint.

Use `clarify` only for the same unfinished assignment and permissions; use `resume` with a fresh retry assignment ID, active ownership, concurrency limit, effect IDs and owner-verified observations after interruption. The retry is restricted to missing authorized effects. Verify authorization and observations with their owners; JSON inputs do not establish approval or evidence. Submit the independent review and evidence for every criterion with `assess`, bound to the actual `changeRevision`. Preserve the original prepared assignment for assessment and recovery; qualify any new retry before dispatch. Only the existing checkpoint owner advances progress. See the assembled `agent-management` skill for the complete preparation and recovery contract.
