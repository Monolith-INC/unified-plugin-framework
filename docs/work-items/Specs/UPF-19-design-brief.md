# Design Brief: Start shaping a tracker item from its link

| Field | Value |
| -- | -- |
| Purpose | Define the first-request experience and the feedback shown at each decision. |
| Agent Workflow | Read before editing prompt, setup, or Discovery copy; check again in exact-head review and in the fresh Desktop run. |
| Status | Exploration; proposed direction |
| Design Owner | Not assigned |
| Product / Eng Partners | Product owner and UPF maintainer |
| Figma / Prototype | Not applicable; existing native setup and chat surfaces |
| Related PRD / UI Spec | [PRD](UPF-19-product-requirements.md), [acceptance scenarios](UPF-19-acceptance-spec.md#scenarios) |

> **Design Objective:** A developer can paste the link they already have and start shaping the real item, without learning how UPF connects to the tracker.

## 1. Context & User Problem

A developer is starting ordinary work in a fresh Linux Desktop chat. They can start with a work item, a Markdown path, a sentence, a word, or any other input; they don’t need a ticket to begin. A recovery screen on the first valid input, or a green setup followed by silence, leaves them guessing which tool or account needs attention.

## 2. Design Principles & Constraints

Use the host’s normal trust review and the system-default browser. Keep the original request across either interruption. Use native text or the existing decision surface; no new modal, status card, or visual redesign. Convey state in text, not color; keep actions understandable by keyboard and in translation.

## 3. Explorations & Concepts

| Concept | Direction Summary | Pros | Cons / Trade-Offs | Status |
| -- | -- | -- | -- | -- |
| Continue in the same chat | Normal setup actions, then the original item-specific outcome | No copy/paste workflow or skill routing burden | Host trust/sign-in may require user action | Proposed |
| Ask for an ID or terminal retry | Shift connector recovery to the user | May help ad hoc diagnosis | Hides the defect and invalidates qualification | Rejected |
| Show a generic Recovery or Continue card | Reuse a single visual path | Easy to render | No meaningful choice; obscures the actual failure | Rejected |

## 4. Key User Flows

```mermaid
flowchart TD
    A[Normal interactive install] --> B[Native hook approval if prompted]
    B --> C[Fresh chat: start with any input]
    C -->|Explicit tracker reference| D[Validate configured project scope]
    C -->|No tracker reference| K[Start untracked Discovery or ask one focused question]
    D -->|In scope| E[Read through registered host tool]
    D -->|Out of scope| F[Explain scope without making a call]
    E -->|Sign-in needed| G[Sign in with default browser]
    G --> E
    E -->|Verified item| H[Resolve local and linked design evidence]
    E -->|Unavailable or timeout| I[Name the blocker; retain the request]
    H -->|Complete| J[Show the applicable choice or continuation]
    H -->|Incomplete| I
```

For fresh work without an approved design, show the Discovery mode choice for the actual item. Resume when a verified checkpoint or genuinely matching approval exists. Show a linked candidate for review without treating the tracker history marker as approval. Progress, hook pending, or a read retry is not a design decision, so none needs a Discovery picker.

## 5. Content, Copy & Tone

| State | Proposed wording |
| -- | -- |
| Hook trust pending, when observed | “Review the UPF hooks in Codex. Then start a fresh chat for this project.” |
| Sign-in required, when confirmed | “Sign in in your default browser. This request will continue with the same item.” |
| Read timeout | “The project’s tracker didn’t return this item in time. Retry the same request.” |
| Scope mismatch | “This link is outside the tracker scope configured for this project.” |
| Evidence incomplete | “I found the item but couldn’t verify its design history. I haven’t started a new design.” |
| No applicable design, after complete reads | Name the actual item, then ask which existing Discovery mode to use. |

## 6. Feedback & Critique Log

| Date | Reviewer | Feedback / Question | Resolution |
| -- | -- | -- | -- |
| 2026-12-12 | Transcript evidence; formal review pending | First request should not need recovery. No fixture repair or direct skill call. | Test through the documented installed Desktop route and check the visible outcome. |

## 7. Handoff Readiness

- [ ] Product/design sign-off on the visible states and copy.
- [ ] Normal setup, native trust, existing sign-in, success, error, and pending states are distinguishable.
- [ ] No generic question card and no additional screen or UI framework work.
