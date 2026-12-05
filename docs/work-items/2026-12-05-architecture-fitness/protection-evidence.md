# AGE-257 verification — Architecture fitness on protected main

[FR-006](adr.md#fr-006) · [AC-FR-006-1](spec.md#ac-fr-006-1) · [AGE-259](https://linear.app/agentical-monolithics/issue/AGE-259)

## Required check

Repository ruleset 28835715, **Architecture fitness on main**, is active for `refs/heads/main`. Its required check is **Architecture fitness** from GitHub Actions (app ID 15368). The effective rules for main confirm that exact pairing. Existing pull request, administrator, deletion and force-push protections stayed in place.

## Hosted evidence

| Case | Evidence | Observed result |
| --- | --- | --- |
| Conforming change | [PR #61](https://github.com/Monolith-INC/unified-plugin-framework/pull/61) and [passing check](https://github.com/Monolith-INC/unified-plugin-framework/actions/runs/47574716844/job/145845307446) | The named check passed. All six GitHub checks passed and the CI job landed on main. |
| Conforming main revision | [Main check](https://github.com/Monolith-INC/unified-plugin-framework/actions/runs/47575041358/job/145846317140) at `63e0980d536ed44bb7fab75509af0a2cab2b475a` | GitHub Actions reported a successful result from the integration named in the rule. |
| Deliberate violation with the rule active | [Proof PR #62](https://github.com/Monolith-INC/unified-plugin-framework/pull/62) and [failed check](https://github.com/Monolith-INC/unified-plugin-framework/actions/runs/47575208382/job/145846843715) | The check reported `FIT-004` for ambient `Math.random` in a designated pure module. GitHub reported the open, non-draft pull request as `BLOCKED` and listed Architecture fitness as the failed required check. The proof was closed. Its merge timestamp is empty. |

The proof head was `556a2189d4ac6e28ab004513e2ede2f48be4b0d5`. The change stayed on its verification branch.
