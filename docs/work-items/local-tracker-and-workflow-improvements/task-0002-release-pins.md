# TASK-0002: Update workflow dependency pins

Tracker ID: `TASK-0002`. Parent: `STORY-0002`.

Pin Codex Workflows Plugin v0.5.29 and Agile Backlog Toolkit v0.13.0 so the
installed tracker can use the verified Markdown board, controlled import, and
linked-provider synchronization together.

- Codex Workflows Plugin release commit: `1566f782496e1ea763b8b3797ef93c84c8a62d24`.
- Release archive SHA-256: `3ed3d79911bc82aed67ba57f56a979679b298af0bc4bd8c35b5d8d4571a28523`.
- Agile Backlog Toolkit commit: `cc29da071fc0cac5277de9cc9ed0d7ed0cb10667`.

A candidate distribution with the previous v0.5.28 plugin pin passed installation in the existing
UPF fixture. The installed gateway performed a scoped read, created and read a
Markdown item, rejected Done without evidence, accepted Done with evidence,
and performed a controlled import. Linear refresh and local queueing produced
zero provider writes. A fresh Codex Desktop activation was not part of that
check. A v0.5.29 candidate separately passed the installed ticket-flow, story
association, configuration recovery, and hook checks with `develop` as its
source branch. A UPF distribution with the exact released v0.5.29 and v0.13.0
pins then passed the same joint tracker, completion, import, and Linear queue
checks. A fresh Codex Desktop activation was not part of either check. The
fixture returned to clean `develop`.

The source checkout's `pnpm setup:developer-workflows` command and UPF release
packaging use the same pinned archive and digest check. The source command
passed a fresh install, a retry, and rejection of an invalid archive. The
installed plugin's ticket-flow tests verified that closeout completes the
selected story and preserves its parent feature. UPF retains its own
single-checkout safeguard.
