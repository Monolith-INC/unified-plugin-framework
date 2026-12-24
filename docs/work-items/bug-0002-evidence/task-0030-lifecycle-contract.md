# TASK-0030 — Shared owner lifecycle contract

Accepted independently on 24 December 2026 at HEAD 710b7c5c8ca737d1136ba9e3de0c5a461ef22739. Reviewed tracked working diff SHA-256 6ac3cd595a2eaced93a9df85bc384b8d14467ca4ce4ac4910c22c7b983b1e245; lifecycle source c189325e6076e50dbbd390180b02ef5871b6fdc806084f1f920de37fca66ef98 and test 0ac835a7b1ed6a306aca998ad7dc788089b9d02332d09f150225211a9fb4835e.

- One shared typed owner interface and pure lifecycle decision; explicitly native, readback, guarded-reinstall or unsupported capability for each owner.
- No mutating action without current scope, authorization and suitable observed owner state; native output requires independent scoped readback before ready.
- Same exact accepted project choices supplied to adapter; existing migration journal uses narrow shared port.
- Workflows working candidate now consumes the contract; its uncommitted integration remains T7 and is not accepted by T3.
- CLI build and five focused tests passed: capability difference, pure decision, adapter context/readback, Workflows fresh/repeat and blocked incomplete registration. The deterministic T3 checks establish interface behavior, not complete native installation or lifecycle qualification.

Reviewer verdict: all six T3 criteria accepted. Full release, migration, actual owner integrations and transferred native restart matrix remain pending.
