# TASK-0017 · Identify previously generated skill content

Parent BUG-0008, acceptance criterion 1. The installer must distinguish a
verified previous projection from an edit even when the dependency or rendering
rules changed. This task provides the evidence used for that decision.

| Requirement | Verification |
| --- | --- |
| Bind an installation to project, host, plugin, skill and path | F5 checks the selected host directory, owner, conflicting specifications, copied records and the supported Claude alias. |
| Recover generated content | F2 checks a verified installation digest or a retained wrapper against its release inventory. A local upgrade record alone cannot establish origin. |
| Compare all files | F4 checks additions, omissions, binary edits, changed line endings and unsupported links. The root ownership marker is checked separately. |
| Detect uncertainty | F5 checks missing proof and duplicate active copies, including identical copies. An unrelated global copy remains shadowed. |
| Support older rules and dependency versions | F2 exercises the previous Agile rendering, active and retired wrappers, and a historical renderer whose input the current rule rejects. |

The CLI currently reconstructs older content from retained dependencies.
A trusted installation reader can supply an exact inventory digest. Existing
normalized upgrade receipts remain compatible and do not grant that trust.

Run the compiled CLI tests in `tooling-skill-evidence.test.mjs`,
`tooling-skill-ownership.test.mjs`, `tooling-skill-upgrade.test.mjs` and
`tooling-backlog-projection.test.mjs`. TASK-0018 owns consistent decisions
and reporting across preview, installation and retry. Replacement recovery
and handoff recovery remain separate work under BUG-0008.
