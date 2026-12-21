import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { acquireProjectLock, releaseProjectLock } from "../dist/tooling-installation-lock.js";
import { ownerMigrationIntent, recoverOwnerMigration } from "../dist/tooling-owner-migration.js";
import { openUpgradeJournal, releaseIdentity } from "../dist/tooling-upgrade-journal.js";
import { bridge, controlledOwner, retired } from "./controlled-owner.mjs";

const [project, state, log, trial] = process.argv.slice(2);
const lock = await acquireProjectLock(project);
try {
  const plan = {
    hosts: ["codex"], steps: ["dependencies"], workflows: ["code-review"], pluginRoots: [], python: "python3",
    knowledge: { knowledgeRoot: "knowledge", documentMode: "shared", docsRoot: "docs", vaultRoot: "docs" },
    consent: { privatePython: false, installHostClis: false, headlessDiscovery: false, codexQuestions: false },
  };
  const adapter = controlledOwner(join(project, "hooks.json"), log, trial);
  const intent = ownerMigrationIntent({ path: "hooks.json", bridge, retired, owner: adapter.id });
  const journal = await openUpgradeJournal(project, state, plan, releaseIdentity("owner-migration"), true,
    trial === "without-owner" ? undefined : intent);
  const finish = async () => {
    if (!journal.ok) return journal;
    if (trial === "without-verification") return journal.value.complete();
    const effect = await recoverOwnerMigration({
      project, intent, python: "python3", adapter,
      journal: {
        ...journal.value,
        advanceOwner: async (next, previous) => {
          if (trial === "before-record" && next.phase === "complete") process.exit(42);
          if (trial === "before-restore" && next.phase === "restoring") {
            const saved = await journal.value.advanceOwner(next, previous);
            if (saved.ok) process.exit(42);
            return saved;
          }
          if (trial === "after-restore" && next.phase === "restored" && await readFile(join(project, "hooks.json"), "utf8") === bridge) process.exit(42);
          return journal.value.advanceOwner(next, previous);
        },
      },
    });
    if (effect.ok && trial === "after-record") process.exit(42);
    return effect.ok ? journal.value.complete(undefined, effect.value) : effect;
  };
  console.log(JSON.stringify(await finish()));
} finally {
  await releaseProjectLock(lock);
}
