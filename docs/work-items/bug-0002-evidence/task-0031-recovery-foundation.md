# TASK-0031 — Owner migration recovery foundation

24 December 2026. Independent resubmission accepted exact HEAD 92ece32d31228f57f14fa9e08e529a09c5297a2d and tracked diff SHA-256 e68c4e546013bf3254cefe478da435dc1c7051c4a8ec7c6f1dfdff913e7f07f9.

BUG-0008 and its children TASK-0017–0027 are Done in the authoritative local tracker. This confirms tracking status, not qualification of the target installation. Existing-installation migration stays disabled until target-specific recovery verification; the native owner adapter tasks must establish that prerequisite before actual migration.

The existing private upgrade journal/recovery engine persists explicitly bound owner plans (including empty plans), multiple independent owner records, exact approved registry/receipt fingerprints, historical completed receipts and typed owner phase progression. An unapproved resume cannot attach new ownership effects to an existing plan; a completed record cannot be silently dropped. Capture is confined to project-relative paths and read-only; restore only exact safe prior values and preserve concurrent receipt edits. Unknown or conflicting state blocks, and completed owner effects require scoped readback before final completion.

The 27 owner/upgrade recovery tests passed before final receipt guard. Additional focused tests covered multiple approved owners, receipt backup and concurrent modification, approved capture fingerprints, legacy authorization and repeat after install. Four final authorization/receipt regressions passed, CLI build and diff check passed. Review initially found an unapproved legacy plan binding; corrected and independently accepted its exact snapshot. These are deterministic shared foundation checks, not evidence of a live migration or target-specific recovery pass.

Separate outstanding dependency: published Review Toolkit 0.6.1 creates TOML on fresh Codex project; MAKS 0.4.2 refuses that format and Continuity 0.15.0 creates competing JSON. Seen in isolated exact owner-driver case. Do not synthesize upstream registration fixes in UPF.
