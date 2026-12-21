import { readFileSync, writeFileSync } from "node:fs";
import { NODE_CLI_IO, run } from "./index.js";
import { runTooling } from "./tooling-command.js";
import { releaseIdentity } from "./tooling-upgrade-journal.js";

const [, , destination, ...args] = process.argv;
const runId = process.env["UPF_INSTALL_PROGRESS_RUN"];
let sequence = 0;

// The installer owns the temporary directory and handles a missing report as a failed bootstrap.
const io: typeof NODE_CLI_IO = {
  ...NODE_CLI_IO,
  ...(runId === undefined ? {} : {
    installerProgress: (event) => { process.stdout.write(JSON.stringify({ protocol:"upf-install-progress/1",runId,sequence:++sequence,...event })+"\n"); },
  }),
  out: (report) => { if (destination !== undefined) writeFileSync(destination, report, { mode: 0o600, flag: "wx" }); },
};
const distribution = new URL("../../../distribution.json", import.meta.url);
const bootstrap = args[0] === "project" && args[1] === "bootstrap";
process.exitCode = destination === undefined ? 1 : bootstrap
  ? await runTooling(args.slice(2), io, releaseIdentity(readFileSync(distribution, "utf8")), process.env["UPF_INSTALL_LOCK_ID"])
  : await run(args, io);
