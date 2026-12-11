# UPF-13: Azure Boards browser sign-in

Aplicatudo's tracked Codex and Claude MCP declarations both use the same pinned Microsoft package, `@azure-devops/mcp@2.11.0`, with default interactive sign-in. UPF's installer and runtime must use this connector, not a separate PAT, browser-cookie extraction or a second authentication flow.

| Requirement | Implementation and acceptance |
| --- | --- |
| UPF-13-1: Browser sign-in | Launch the pinned connector in interactive mode for the accepted organization. No token prompt or persistence in UPF. Browser-based read of the same existing Azure item is the live check. |
| UPF-13-2: Keep scope and approvals | Use the existing adapter workflow; preserve exact item, project, phase, state mapping, approval, branch and revision checks. Synthetic MCP tests should show no write before approval or on stale evidence. |
| UPF-13-3: Recover without replay | Use scoped MCP revision reads and validate a Start marker at the actual state-transition revision. Verify recovery by read-back only. Do not qualify live writes on Aplicatudo. |
| UPF-13-4: Safe upgrade | Remove only the old installer-owned credential passthrough, leaving existing MCP registrations and project configuration alone. Test preservation of unrelated environment entries. |

Verification: the checksummed 0.14.1-qualification.2 distribution installed both hosts in the designated fixture and verified the selected tracker through a synthetic MCP implementing the pinned Microsoft schemas. The same Story reached Ready and Start with distinct approvals; a denied update and a revision rejection left it unchanged, and a committed write with a lost reply was recovered by reading revisions without replay. No real Azure write was made. The separate live browser read did not complete during qualification.
