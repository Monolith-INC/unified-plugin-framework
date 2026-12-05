# Maintaining the architecture reference

> Source baseline: `d844975a1c20ff6a6842a0c4159c0d4c84b799d3` (main after AGE-239).

Keep the [approved specification](../work-items/SPEC-001-unified-plugin-framework.md), architecture decisions, and guides under version control. Update the [current-state reference](as-is.md) and [inventory](generated/baseline-inventory.md) when source facts change. Record changes to approved decisions in the relevant decision record.

## Source and release navigation

The source reference includes PlantUML and JSON files. The existing architecture guide points to the full reference on GitHub. The release copier follows relative Markdown links from the README and changelog and expects other local link targets to be present in the distribution. Use that copier to verify changes to release navigation.

## Integration checks

- The package manifests, lock, operation catalog and skill paths were checked against main after AGE-239.
- Local Markdown references were checked and all eight PlantUML diagrams were rendered locally.
- The release document copier verified the distributed Markdown closure.
- The feature and host claims use [AGE-239 source and verification](../work-items/2026-12-05-workflow-handoffs/spec.md) and the [recorded Codex terminal evidence](../work-items/bug-196-connect-codex-native-question-responses-to-workflow-decision/age-202-live-handoff-evidence.md).
