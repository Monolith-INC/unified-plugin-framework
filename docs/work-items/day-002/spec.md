# Spec — Verified UPF Discovery and choice delivery

See the [ADR](adr.md). The delivery target is the UPF workflow behavior, preserving Daybook as a fictional verification project.

| Criterion | Given | When | Then |
| --- | --- | --- | --- |
| [AC-FR-001-1](adr.md#fr-001) | An installation has a project launcher and agent-plugin is absent from PATH | Discovery or setup invokes the CLI | The invocation uses the project-local launcher. |
| [AC-FR-002-1](adr.md#fr-002) | A draft is ready for review | A host presents approval | The draft or accessible reference and its exact revision are visible before the user decides. |
| [AC-FR-003-1](adr.md#fr-003) | The user chooses Forge Idea or Review | The workflow runs or resumes | Every required step has its own result or specific recovery, and any completed review matches the current revision. |
| [AC-FR-004-1](adr.md#fr-004) | Quick Discovery begins from a request, or a host returns a choice | The workflow proceeds | It runs the required lead workflow and follows the actual selection and design-approval sequence. |
| [AC-FR-005-1](adr.md#fr-005) | The project skill and a cached skill differ | The selected skill is inspected | Their reported sources and version evidence are distinguishable, with unknown versions reported honestly. |
| [AC-FR-006-1](adr.md#fr-006) | Numbered fallback presents an optional multi-select | The user replies none | The workflow records a deliberate empty choice and continues. |
| [AC-FR-007-1](adr.md#fr-007) | A fresh archive is installed | A user opens each relative README destination | Each document or section is present in the distribution. |
| [AC-FR-008-1](adr.md#fr-008) | An optional fixed-choice menu is prepared in text | The user chooses Continue without extra steps | Its returned number maps to an empty selection. Other has a distinct number. Combining Continue with a pass or Other is invalid. |
| [AC-FR-009-1](adr.md#fr-009) | A saved session waits for a conversation decision | A caller supplies a manually reconstructed sizing node or a stale state | Discovery returns recovery with the saved conversation decision. A valid selection can advance it, and another process can resume it. |
| [AC-FR-009-2](adr.md#fr-009) | CLI and native host share a project | One accepts an event while the other handles an older state | The older state cannot replace the recorded transition. |
| [AC-FR-010-1](adr.md#fr-010) | The user sees a saved design and its content revision | The file changes before the answer arrives | The old answer cannot complete Discovery. Present the new revision and obtain a new approval. |
| [AC-FR-011-1](adr.md#fr-011) | Another checkout has approved DAY-002 and the active project has no linked approval | The user says they want to work on DAY-002 | The active project's backlog item enters Discovery and no cross-checkout design routes it into planning. |
| [AC-FR-012-1](adr.md#fr-012) | Discovery is required and no approach was requested | The chooser opens | Quick is recommended, four approaches and a custom option are available, and no approach starts without a user choice. |
| [AC-FR-012-2](adr.md#fr-012) | The user names an approach or chooses one | The next decision opens | Its required steps are preserved and extra steps support multiple selections, a custom answer and explicit Continue without extra steps. |
| [AC-FR-013-1](adr.md#fr-013) | The host advertises interactive UI | The user submits two keys from the rendered blueprint | The project records the answer once and resumes from it. A repeat or stale instance does not change the record. |
| [AC-FR-013-2](adr.md#fr-013) | The UI is unavailable or dismissed | The workflow resumes the pending question | A replacement uses the same choices with an available channel, and an answer to the replaced instance is rejected. |
| [AC-FR-013-3](adr.md#fr-013) | A Codex project has the installed Discovery adapter | The user starts Discovery and makes a storyboard or delegated choice | Entry, directions, delegated choices and review use the same adapter. Its recorded answer resumes the saved session, and the workflow records the selected work and its result. |
| [AC-FR-013-4](adr.md#fr-013) | The host tool is unavailable | The caller forwards the Discovery request through the launcher | The same adapter handles the request and produces an available presentation or recovery. Channel diagnostics stay in the agent response. |
| [AC-FR-014-1](adr.md#fr-014) | A resettable installed candidate and conflicting older approval exist | The tester starts DAY-002 with the one-line prompt | The installed workflow offers the choices and records approval tied to the saved revision. A separate UI trial and reset archive retain the observed selections. |

For desktop evidence, capture the rendered prompt, the actual selected answer, what resumes, and the design material displayed before approval. For fresh-install evidence, keep the artifact digest, installation output, and installed workflow and link checks.
