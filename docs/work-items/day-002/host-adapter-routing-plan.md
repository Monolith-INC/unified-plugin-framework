# AGE-220 host adapter routing correction

Approved for implementation. Applies the host adapter ownership decision to the Discovery workflow in PR #49.

## Decision

The host adapter owns the message bus between the host model and the product runtime. The runtime provides the requested operation, its data and the versioned presentation contract. The adapter knows the host tool and protocol. It selects the available presentation channel, sends the request, correlates the reply and delivers the corresponding event to the runtime.

Each process has one dispatch path through its host adapter. The runtime keeps its existing reducers and project session records as the authority for applying events. A renderer presents data and returns input through the adapter. Delegated skills supply question content, research and method results through the same route. CLI compatibility commands forward to that route.

```mermaid
flowchart LR
  Model["Host model"] <--> Adapter["Host adapter message bus"]
  Adapter <--> Runtime["Product runtime and project session"]
  Adapter <--> Renderer["Host tool and canvas"]
  Skill["Delegated skill content"] --> Adapter
```

## Current ownership gaps

- The former CLI entry server at `b805a26` negotiates MCP Apps support, chooses the entry channel and accepts view submissions.
- The [Codex direction server](../../../packages/adapter-codex/src/question-host.ts) separately negotiates and presents storyboard questions. The installed fixture registers only the entry server.
- The [generated skill guidance](../../../packages/workflows/src/render.ts) tells the model to select the native tool or the CLI for directions. The [shared question guidance](../../../packages/workflows/src/questions.ts) also gives the model a separate general question path and asks it to supply observed capabilities.
- The live run saved the mode and extras, then invoked BMad directly. The date rule entered the BMad log while UPF still showed `context` with no results. UPF already has [an elicitation reducer and event type](../../../packages/workflows/src/discovery-next.ts) for the later decisions.

## Implementation sequence

1. Define one runtime request and response contract at the existing host adapter boundary. Use the saved project, session, pending instance and presentation type to correlate each decision. Reuse the existing adapter selection and project scope validation.
2. Move host capability detection, tool and renderer selection, request delivery and response correlation behind the adapter. Serve the existing [choice blueprint](../../../packages/workflows/src/presentation/blueprints/choice.ts) through the same adapter for entry, storyboard directions and delegated fixed choices. Let the adapter select native controls or numbered text when the host cannot present the requested view.
3. Route entry, direction and delegated choices through the existing decision normalization and session store. Use the storyboard and elicitation reducers for transitions. Keep design approvals bound to the displayed revision. Preserve in-flight sessions and request recovery through the same adapter.
4. Update project setup and generated skills to use one adapter dispatch route. Keep supported CLI entry points as forwarding interfaces. Update the contract documentation and navigation to point to that route. Keep dependency source files intact.
5. Qualify Codex using the published installer and a clean Daybook fixture. Start with the original one-line request and continue past entry. Preserve the live and automated evidence under AGE-220.

## Acceptance additions

- Given a Codex project with the adapter installed, when a user starts DAY-002 and picks Research first and optional steps, the ensuing fixed-choice directions and BMad method menu use the same adapter route. The project ledger records the mode, extras, subsequent decisions and the resulting workflow progress.
- Given a pending delegated choice, when the host disconnects or the renderer fails, the adapter resumes or replaces that decision using an available channel. A stale or repeated answer cannot advance the ledger.
- Given a handoff or an existing CLI caller, when it requests entry, a direction or a delegated choice, it reaches the same adapter dispatcher and session transitions. A boundary test checks that the CLI and generated skills do not implement another dispatch path or call a vendor UI directly.
- Given a saved design, when the displayed revision changes before approval, the same adapter route requests a fresh decision and the runtime rejects the previous answer.

Keep routing diagnostics, tool names and session identifiers in the agent-facing response. User-facing copy contains the choice and the next action.

The existing chooser trial remains evidence for entry. End-to-end verification now includes the first delegated fixed choice and a resume. Cursor remains deferred. The separate macOS and Windows path assertion is a release check failure and does not account for the routing discrepancy.
