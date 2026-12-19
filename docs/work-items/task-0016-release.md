# TASK-0016 · Prepare the next Discovery live trial

The local tracker records this release as TASK-0016. Ship the changes from
[STORY-0004](story-0004-discovery-continuity/story.md) with the published
[Codex Workflows v0.5.33](https://github.com/Monolith-INC/codex-workflows-plugin/releases/tag/v0.5.33)
archive in UPF v0.14.10.

## Dependency verification

- Release commit `ba67cf2fd8097eec2def8cdc8ee063eae8c2ddff`
- ZIP SHA-256 `f8491d632337ddcebf97e347c07e900c77d75356c9a76f33c253fa2b963654d2`

The downloaded ZIP matched the published digest. The manifest identifies
0.5.33 and the archive contains the local Story checkpoint implementation.

## Acceptance criteria

1. Upgrade managed Codex and Claude registrations from 0.5.32 and previously
   supported versions. Preserve unrelated configuration.
2. Publish UPF from merged main with the verified dependency. Keep the existing
   UPF writer for the fixture tracker.
3. Use the published installer on the designated local fixture branch. Verify
   the active runtime and tracker. Leave the first live request to the user
   and preserve the previous trial branch.
