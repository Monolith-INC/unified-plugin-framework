const requirements = [
  ["| `parent` | when type ≠ epic | Parent id or Azure URL (Epic→Feature, Feature→Story) |",
    "| `parent` | only for Task | Optional for Epic, Feature, and User Story; validate supplied links |"],
  ["| `feature` | Feature | Epic id |", "| `feature` | Feature | Optional Epic id |"],
  ["| `user-story` | User Story | Feature id |", "| `user-story` | User Story | Optional Feature id |"],
  ["If `parent` is missing when required: STOP and ask once. If parent type mismatches hierarchy: STOP",
    "Only stop for a missing parent when drafting a Task. For other types, draft without a parent unless one is supplied. If parent type mismatches hierarchy: STOP"],
] as const;

/** Project the pinned generator into the project skill directory; never edit the staged dependency. */
export const projectBacklogDraftSkill = (markdown: string): string | null =>
  requirements.every(([from]) => markdown.includes(from))
    ? requirements.reduce((content, [from, to]) => content.replace(from, to), markdown)
      .replace("# Generate Work Item", [
        "# Generate Work Item",
        "",
        "In an approved UPF Discovery handoff, keep the saved tracker and approved design. Only Task requires a parent; when supplied, validate any parent against its expected type. This project policy takes precedence over stricter standalone hierarchy guidance in references.",
        "Use this skill to draft, then return the local proposal for UPF enrichment and validation. Do not run native create phases or request a separate tracker during this handoff. UPF previews and separately approves publication to the already configured tracker.",
      ].join("\n"))
      .replaceAll("../../", ".upf-tools/plugins/agile-backlog-toolkit/source/")
      .replaceAll("../generate-plain-language-documentation/", ".upf-tools/plugins/agile-backlog-toolkit/source/skills/generate-plain-language-documentation/")
      .replace("with `bin/agile-backlog-toolkit config --show`", "with `.upf-tools/plugins/agile-backlog-toolkit/source/bin/agile-backlog-toolkit config --show`")
    : null;
