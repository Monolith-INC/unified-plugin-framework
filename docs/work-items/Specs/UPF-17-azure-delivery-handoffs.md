# UPF-17: Azure delivery handoffs and visible setup

Tracker ID: `02383f5f-a5b5-458f-8f39-a0ef8225c8aa`.

In the public v0.14.4 Aplicatudo fixture, the draft validated but publication
preview rejected Azure before contacting it. An independent closeout preview
also rejected Azure. The shipped Codex Workflows installer only bound reads;
the project's Microsoft MCP already supplies Azure create, attachment and
state operations. A green installer did not validate these workflow paths.

- **R1:** Approve the same design and exact draft tree and files against the
  configured Azure organization and project. Delegate writes to its existing
  Azure connector, never to a Local copy or a separate publisher.
- **R2:** Record publication intent before handing it off. Accept one exact
  numeric Azure ID per draft, verify kind, parent, title, description and
  attached spec, and preserve the same ID for Ready, Start and recovery.
  An interrupted or repeated approval must not issue another create.
- **R3:** Close the same Azure Story only after exact review, verification and
  actual authorized delivery are verified. Read back the transition and revision.
- **R4:** Setup reports the active operation, elapsed time and a meaningful
  estimate or explicit uncertainty. A long operation emits periodic status;
  failures, timeouts, retry and user-action states remain distinguishable.
  Machine-readable output must not change.
- **R5:** Run the normal installed path in the existing Aplicatudo fixture on
  a clearly labeled synthetic proposal, including an interrupted handoff.
  Record failures and verify the same Story through closeout before release.
  Do not claim parity from installs, readiness previews, mocks or a direct
  Azure create that bypasses the storyboard.
