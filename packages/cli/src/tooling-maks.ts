import { existsSync, realpathSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { object } from "@agent-plugins/project";

import { KNOWLEDGE_COMMAND, projectKnowledgeHint } from "./tooling-knowledge-command.js";
const hookCommands = new Set(["orient", "inject", "gate"]);
const hintFields = new Set(["query_command", "reminder", "suggested_command"]);
const parseReply = (stdout: string): unknown => {
  try { return JSON.parse(stdout); }
  catch { return null; } // Preserve CLI output when it is not a structured hook reply.
};

// The native owner reports sys.executable and its resolved query.py when no
// standalone launcher exists. Recognize that exact script, not arbitrary commands.
const shellQuote=(value:string)=>/^[A-Za-z0-9_@%+=:,./-]+$/u.test(value)?value:"'"+value.replaceAll("'","'\"'\"'")+"'";
const nativeKnowledgeHint=(value:string,script:string):string=>{
  const native=" "+shellQuote(script)+" ";
  const offset=value.indexOf(native);
  const interpreter=offset<0?"":value.slice(0,offset);
  const python=/^(?:[^\s'"]*[/\\])?python(?:3(?:\.[0-9]+)?)?(?:\.exe)?$/iu;
  const quotedPython=/^'(?:[^']*[/\\])?python(?:3(?:\.[0-9]+)?)?(?:\.exe)?'$/iu;
  return offset>0&&(python.test(interpreter)||quotedPython.test(interpreter))
    ?KNOWLEDGE_COMMAND+" "+value.slice(offset+native.length)
    :projectKnowledgeHint(value);
};
const hookOutput = (stdout: string, stderr: string, script:string): readonly [string, string] => {
  const reply = parseReply(stdout);
  if (!object(reply)) return [stdout, stderr];
  const fields = Object.fromEntries(Object.entries(reply).map(([key, value]) =>
    [key, typeof value === "string" && hintFields.has(key) ? nativeKnowledgeHint(value,script) : value]));
  const suggestion = reply.suggested_command;
  const block = typeof suggestion === "string" && stderr.startsWith("Blocked: ")
    ? stderr.replace(suggestion, () => nativeKnowledgeHint(suggestion,script)) : stderr;
  return [`${JSON.stringify(fields, null, 2)}\n`, block];
};

/** Run the staged knowledge CLI without writing Python bytecode into plugin source trees. */
export const runMaks = (python: string, script: string, args: readonly string[]): number => {
  if (!existsSync(script)) {
    process.stderr.write("UPF project knowledge runtime is missing. Run project-bootstrap or rerun the verified UPF installer for this project.\n");
    return 1;
  }
  const subcommand = args[0] ?? "";
  const pythonArgs = ["-B", script, ...args];
  if (!hookCommands.has(subcommand)) return spawnSync(python, pythonArgs, { stdio: "inherit" }).status ?? 1;

  // Adapt only the hook's command hints. Leave snippets, decisions, and exit status intact.
  const result = spawnSync(python, pythonArgs, { encoding: "utf8", stdio: ["inherit", "pipe", "pipe"] });
  const [stdout, stderr] = hookOutput(result.stdout ?? "", result.stderr ?? "",realpathSync(script));
  process.stdout.write(stdout);
  process.stderr.write(stderr);
  return result.status ?? 1;
};
