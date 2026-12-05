import { writeFileSync } from "node:fs";
import { NODE_CLI_IO, run } from "./index.js";

const [, , destination, ...args] = process.argv;

// The installer owns the temporary directory and handles a missing report as a failed bootstrap.
process.exitCode = destination === undefined ? 1 : await run(args, {
  ...NODE_CLI_IO,
  out: (report) => writeFileSync(destination, report, { mode: 0o600, flag: "wx" }),
});
