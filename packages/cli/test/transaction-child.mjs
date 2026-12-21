import { writeSync } from "node:fs";
import { cp, readFile, readdir, rename } from "node:fs/promises";
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { basename, join } from "node:path";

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
const stage = (_source, target) => basename(target) === "candidate";
const copyTree = cp;
const partialCopy = (source, target, options) => copyTree(source, target, {
  ...options,
  filter: async (_file, destination) => {
    if (destination === target) return true;
    const copied = await readdir(target);
    if (copied.length === 0) return true;
    const bytes = await readFile(join(target, copied[0]), "utf8");
    writeSync(1, JSON.stringify({ copied, bytes }));
    process.exit(42);
  },
});
const interruptedCopy = around((...args) => trial === "stage" && stage(...args), copyTree);
fs.cp = (source, target, options) => trial === "stage" && side === "during" && stage(source, target)
  ? partialCopy(source, target, options)
  : interruptedCopy(source, target, options);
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
  const retained = join(project, "v1");
  const request = {
    project, target: join(project, ".agents", "skills", "sample"), source: join(project, "v2"), spec: {
      plugin: "sample", sourceSkill: "sample", targetName: "sample",
    }, python: "python3", pin: "2.0.0", retained: async () => retained, verifiedIncoming: async () => true,
    journal, host: "codex",
  };
  const record = await readSkillUpgrade(request);
  if (!record.ok) return record;
  const { readExactSkillTree } = await import("../dist/plugin-reader.js");
  const before = readExactSkillTree(retained).value;
  const live = readExactSkillTree(request.target);
  const decision = !live.ok ? { kind: "missing" } : live.value === before
    ? { kind: "previous", version: "1.0.0", digest: before }
    : live.value === readExactSkillTree(request.source).value ? { kind: "incoming" } : { kind: "insufficient" };
  const updated = await updateSkill(request, record.value, decision);
  return updated.ok ? journal.complete() : updated;
};
const result = await run();
console.log(JSON.stringify(result));
