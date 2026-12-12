import { writeFileSync } from "node:fs";
import { NODE_CLI_IO, run } from "./index.js";

const [, , destination, ...args] = process.argv;
const runId = process.env["UPF_INSTALL_PROGRESS_RUN"];
let sequence = 0;

// The installer owns the temporary directory and handles a missing report as a failed bootstrap.
process.exitCode = destination === undefined ? 1 : await run(args, {
  ...NODE_CLI_IO,
  ...(runId === undefined ? {} : {
    installerProgress: (event) => { process.stdout.write(JSON.stringify({ protocol:"upf-install-progress/1",runId,sequence:++sequence,...event })+"\n"); },
  }),
  out: (report) => writeFileSync(destination, report, { mode: 0o600, flag: "wx" }),
});
