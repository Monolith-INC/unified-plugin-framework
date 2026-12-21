import assert from "node:assert/strict";
import { appendFile, readFile, writeFile } from "node:fs/promises";

const hooks = entry => ({ SessionStart: [entry], Stop: [entry] });
const config = (entries, extra = {}) => JSON.stringify({ hooks: entries, unrelated: "preserve", ...extra }) + "\n";
export const bridge = config(hooks("bridge"));
export const retired = config({});
export const replacement = config(hooks("owner"));
export const edited = config({}, { userEdit: "retain exact bytes" });

const ok = value => ({ ok: true, value });
const failed = () => ({ ok: false, error: { code: "controlled-install-failure", message: "Injected failure." } });
const inspect = async path => {
  const file = JSON.parse(await readFile(path, "utf8"));
  const { SessionStart = [], Stop = [] } = file.hooks;
  const lifecycle = [...SessionStart, ...Stop];
  return SessionStart.length === 1 && Stop.length === 1 && lifecycle.every(hook => hook === "owner")
    ? "verified" : lifecycle.includes("owner") ? "conflict" : "absent";
};

export const controlledOwner = (path, log, trial) => ({
  id: "controlled-agent-continuity",
  verify: async () => appendFile(log, "verify\n").then(() => inspect(path)).then(ok),
  install: async () => {
    assert.equal(await readFile(path, "utf8"), retired);
    if (trial === "before-install") process.exit(42);
    await appendFile(log, "install\n");
    if (trial === "failure-edit") await writeFile(path, edited);
    if (trial.startsWith("failure") || trial.endsWith("-restore")) return failed();
    await writeFile(path, replacement);
    if (trial === "after-install") process.exit(42);
    return ok("installed");
  },
});
