import { cp, rename } from "node:fs/promises";
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";

const [project, state, trial, side, command = "accept"] = process.argv.slice(2);
const around = (event, operation) => async (...args) => {
  const stop = event(...args);
  if (stop && side === "before") process.exit(42);
  const value = await operation(...args);
  if (stop && side === "after") process.exit(42);
  return value;
};
const journalWrite = (path, target) => target.startsWith(state) && path.endsWith(`.${trial}`);
fs.rename = around(journalWrite, rename);
fs.cp = around((_source, target) => trial === "stage" && target.endsWith("/candidate"), cp);
syncBuiltinESMExports();

const { openUpgradeJournal, releaseIdentity } = await import("../dist/tooling-upgrade-journal.js");
const { readSkillUpgrade, updateSkill } = await import("../dist/tooling-skill-upgrade.js");
const plan = {
  hosts: ["codex"], steps: ["dependencies"], workflows: ["code-review"], pluginRoots: [], python: "python3",
  knowledge: { knowledgeRoot: "knowledge", documentMode: "shared", docsRoot: "docs", vaultRoot: "docs" },
  consent: { privatePython: false, installHostClis: false, headlessDiscovery: command === "changed", codexQuestions: false },
};
const opened = await openUpgradeJournal(project, state, plan, releaseIdentity("fixture-v2"), command !== "resume");
const run = async () => {
  if (!opened.ok) return opened;
  const { value: journal } = opened;
  if (journal.phase === "complete") return journal.verify();
  const request = {
    project, target: project + "/.agents/skills/sample", source: project + "/v2", spec: {
      plugin: "sample", sourceSkill: "sample", targetName: "sample",
    }, python: "python3", pin: "2.0.0", retained: async () => project + "/v1", verifiedIncoming: async () => true,
    journal, host: "codex",
  };
  const record = await readSkillUpgrade(request);
  if (!record.ok) return record;
  const { readExactSkillTree } = await import("../dist/plugin-reader.js");
  const before = readExactSkillTree(request.source.replace(/v2$/, "v1")).value;
  const live = readExactSkillTree(request.target);
  const decision = !live.ok ? { kind: "missing" } : live.value === before
    ? { kind: "previous", version: "1.0.0", digest: before }
    : live.value === readExactSkillTree(request.source).value ? { kind: "incoming" } : { kind: "insufficient" };
  const updated = await updateSkill(request, record.value, decision);
  return updated.ok ? journal.complete() : updated;
};
const result = await run();
console.log(JSON.stringify(result));
