# AGE-215 Codex Desktop verification

Tested the reviewed build from `f69aab2afee866a0526adb95902fcb6bf391e6ad` in a disposable Daybook project. The user made the choices in Codex Desktop.

| Requirement | Observed result |
| --- | --- |
| [FR-002](adr.md#fr-002) | The transcript shows the saved design link and its full SHA-256 revision before the approval prompt. The approval returned `complete` with that revision. The saved draft's file digest matches the returned revision. |
| [FR-003](adr.md#fr-003) | The session recorded completed brainstorming and Forge Idea results, including the Forge memlog and HTML report. The Adversarial and Edge-case Hunter lenses recorded 11 and 7 findings respectively for the same file and revision. |
| [FR-004](adr.md#fr-004) | `1, 2` selected both requested optional passes. An actual native direction choice returned `conversation`. A later prompt timed out. The user requested a retry, selected the written-design direction, and the tool returned `sizing`. The same session continued to review and approval. |
| [FR-006](adr.md#fr-006) | A separate Desktop session offered a numbered optional selection. The user's literal `none` returned an answer with zero keys. Discovery saved `selected: []`, activated the required lead pass, and continued to the project direction prompt. That prompt timed out and returned a pending text fallback. The `none` test stopped there. |

Approved test draft SHA-256

```
8691390e4f505e09ea42ffbc4236170b9f6d100d7590b88c479621e457f6ab6e
```

The disposable project retains the raw records under `desktop-evidence/`. These hashes identify the copies used for this verification.

| Record | SHA-256 |
| --- | --- |
| `DAY-002-discovery.json` | `9b05ca5292fb3643d1a4b24ffdf6bb9e9b4d3935933e8469ba4598d1e9d1f35d` |
| `DAY-002-none-discovery.json` | `ea65051369683076983b37625b3ec5afdda6f2df772af69d0d2055aa92bce1b4` |
| `DAY-002-review.json` | `7761e138f2e55c7493f328a12679d728ce0bc203f53391680508a2b5530012a3` |

## AGE-220 installed Discovery verification

Both Codex Desktop trials started with “I want to work on backlog item DAY-002” in disposable Daybook fixtures. The published v0.6.0 installer installed standalone candidate `0.6.0-pr49.b34d76a` from reviewed commit `b34d76a11e6a32937e560bd2f625143af67efe9a`. The candidate archive SHA-256 is `94dc8c33731a3d1f432b4ecdd044d5e8b5c108a388392b5017998299169ff026`.

- [FR-008](adr.md#fr-008), [FR-010](adr.md#fr-010) and [FR-011](adr.md#fr-011). In thread `01a22590-2a08-79a0-96c1-74775eeb7a26`, an older approval was present in memory. The current project opened Discovery. The user chose Quick Discovery and explicitly continued without extra steps. The session saved zero extras. After Codex showed the saved design and its revision, the user approved it. The recorded approval matched the design SHA-256 `2707313baf6027a94ad027a967e548e6ec59ee8b5ef268e3b61d6a06ab3c4217`.
- [FR-009](adr.md#fr-009), [FR-012](adr.md#fr-012) and [FR-013](adr.md#fr-013). In thread `01a225e4-e826-7e90-b3fb-1c54306642c1`, the project-local MCP configuration enabled the interactive chooser. Codex obtained `ui://upf/upf.choice/v1.html` with four approaches and Quick Discovery recommended. The user selected Research first, then Challenge a decision, Review gaps and edge cases, and Write formal requirements. UPF retained the mode, extras and accepted selection in session `b6c16104-4077-4ad3-8ef7-946c5fc0b70d`. One MCP App follow-up resumed that session with all three keys. Focused regression checks used two keys and exercised replay, stale-state rejection and replacement with a numbered decision.
- [FR-014](adr.md#fr-014). The reset tool archived the numbered run and restored its fixture to the captured baseline. All 26 artifact hashes matched, including nine session records, the saved design and the transcript. The interactive fixture had its own clean baseline. Its three chooser records and transcript were copied and verified by SHA-256, preserving the running fixture. The local evidence also contains a screenshot of the later Advanced Elicitation menu, which used numbered replies. Cursor rendering remains unqualified. The connected Cursor trial fell back to text and an Agent usage limit blocked its reference-app check. Codex live verification covers the interactive path for this delivery.

| Interactive record | SHA-256 |
| --- | --- |
| Mode decision | `600b1cdd370edb5249940be3c5510189c39fbed6e52b22210227257a7d28391d` |
| Extras decision | `44de794433f5c328d866d0635be526a850af79a81197a5f6966d85b80331c807` |
| Accepted selection | `62ab8e0dd82230c0416c03fb0b528ac1e7780c3862af86d386d90ab89550fdfc` |
| Transcript at evidence capture | `1d3cd8c78c2dc7bf56a757edb929e1b8d2af283579317689008fe5509658cf9e` |
| Numbered reset manifest | `ef40b231eb333f39ce4a60cc2d93e7cba69525082e931f860f570050e246523f` |

### Codex adapter routing trial

The installed `0.6.0-pr49.age220-verified` candidate ran in the separate `daybook-age220-live.lg1l7wu8` fixture. Codex Desktop thread `01a226d0-80ff-7713-acd8-27ee759ac05e` began with the same one-line backlog request. Session `4aaacf6a-e36e-4171-ae29-8377a3abdb3b` recorded Research first and Advanced Elicitation, then continued through the same chooser for storyboard directions, delegated decisions, the method menu, and design approval. The user continued in the same chat after each submission.

- Records 11–12 and 18–19 show two method selections from canvas prompts, first two methods and then three. Records 14–15 and 21–22 show both sets of refinements accepted through the canvas. The final session records the completed elicitation work.
- Records 35–36 show the canvas review decision and transition to `complete`. The approved revision `sha256:ab173495a0107cfd7e6bc27745d8a866fca3eee5287a162bbe145d297b1283dd` matches the saved design file.
- This trial covers continuation through the MCP App in the same chat. The automated routing checks exercise recovery when the host cannot deliver an interactive choice.
- The trial found that the method menu could put the submit label on the skip action. It also showed raw Markdown and a repeated long revision in the approval view. The candidate after review gives submit and skip separate labels and presents review material and its revision separately.
