import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { withProjectTrackerSession, fail, flatMap, nodeProjectIO, nativeLocalBinding, object, ok, operate, parseJson, parseRequest, setup, text, type ProjectIO, type Request, type Result } from "@agent-plugins/project";
import type { CliIo } from "./index.js";
import { serveLocalTrackerReads } from "./local-tracker-reader.js";
import { checkpointGrantEnv, parseCheckpointGrant } from "./checkpoint-capability.js";
import { activateNativeTicket, startNativeStory } from "./native-start.js";
import { closeoutDelivery, closeoutLocalDelivery, verifyDeliveryReceipt } from "./delivery-closeout.js";
import { recoverStoryStart, verifyStoryReadiness } from "./story-readiness.js";
import { checkpointDraftDelivery, discoveryChat, matchesPublicationInput, savePendingPublication } from "./discovery-continuity.js";
import { capturePublicationEvidence, compactPublicationPreview, draftPublication, verifyNativePublication } from "./draft-publication.js";
import { recordDraftTreeRequest } from "./question-command.js";
import { publicationApprovalEvent } from "./question-session.js";
import { runTooling } from "./tooling-command.js";
import { skillSource } from "./skill-source.js";
import { isHostName } from "./host-names.js";
import { readLastInstallLog } from "./install-log.js";
import { handoffReady, handoffStateRoot, isTaskKind, manageHandoffs, type HandoffAction } from "./tooling-handoffs.js";
import { registrationPreview } from "./tooling-registration-preview.js";

const USAGE = "agent-plugin project describe | serve-local-tracker-reads | status | skill-source <codex|claude> <absolute SKILL.md path> | handoffs | draft-tree --input <draft-proposal.json> | prepare-publication --input <review.json> | draft-publication --input <proposal.json> [--approve-digest <preview-digest>] | publication-receipt --input <proposal.json> --receipt <receipt.json> | story-readiness --input <ready.json> [--approve-digest <preview-digest>] | native-activate --input <activation.json> [--approve-digest <preview-digest>] | native-start --input <start.json> [--approve-digest <preview-digest>] | recover-story-start --input <start.json> | closeout-delivery --input <delivery.json> [--approve-digest <preview-digest>] | verify-delivery --id <story> | request --input <request.json> | setup --input <answers.json> [--resume <request.json>] [--project <directory>]";
const option = (args: readonly string[], name: string): string | undefined => args[args.indexOf(name) + 1];
const argument = (args: readonly string[], name: string): string | undefined => args.includes(name) ? option(args, name) : undefined;

// Input-file boundary keeps prose and JSON out of shell interpolation.
const readInput = (root: string, path: string | undefined): Promise<Result<unknown>> => path === undefined
  ? Promise.resolve(fail("missing-input", USAGE, "Provide --input with a JSON file containing the accepted choices or operation."))
  : readFile(resolve(root, path), "utf8").then(parseJson).catch(() => fail("unreadable-input", "The input file could not be read.", "Correct its path and repeat the command."));
const readResume = (root: string, path: string | undefined): Promise<Result<Request | null>> => path === undefined
  ? Promise.resolve(ok(null)) : readInput(root, path).then((raw) => flatMap(raw, parseRequest));

const respond = (io: CliIo, result: Result<unknown>): number => {
  io.out(JSON.stringify(result, null, 2)); // fp-allow: no-void-return -- external CLI output contract
  return result.ok ? 0 : 1;
};

/** CLI edge: both bootstrap and ordinary operations use the same project service. */
const requestCommand = (root: string, input: string | undefined, runtime: ProjectIO, io: CliIo): Promise<number> =>
  readInput(root, input).then((raw) => requestResult(flatMap(raw, parseRequest), runtime, io));
const requestResult = (request: Result<Request>, runtime: ProjectIO, io: CliIo): number | Promise<number> => {
  switch (request.ok) {
    case false: return respond(io, request);
    case true: return operate(runtime, request.value)().then((reply) => respond(io, reply));
  }
};
const setupResult = (answers: Result<unknown>, request: Result<Request | null>, runtime: ProjectIO, io: CliIo): number | Promise<number> => {
  switch (answers.ok) {
    case false: return respond(io, answers);
    case true: return acceptedSetup(answers.value, request, runtime, io);
  }
};
const acceptedSetup = (answers: unknown, request: Result<Request | null>, runtime: ProjectIO, io: CliIo): number | Promise<number> => {
  switch (request.ok) {
    case false: return respond(io, request);
    case true: return setup(runtime, answers, request.value)().then((reply) => respond(io, reply));
  }
};
const setupCommand = (root: string, args: readonly string[], runtime: ProjectIO, io: CliIo): Promise<number> =>
  Promise.all([readInput(root, argument(args, "--input")), readResume(root, argument(args, "--resume"))])
    .then(([answers, request]) => setupResult(answers, request, runtime, io));

const validArgs = (args: readonly string[]): boolean => args.slice(1).length % 2 === 0
  && args.slice(1).every((entry, index) => index % 2 === 0 ? ["--input", "--resume", "--project", "--approve-digest", "--receipt", "--id"].includes(entry) : entry !== "" && !entry.startsWith("--"))
  && new Set(args.slice(1).filter((_, index) => index % 2 === 0)).size === args.slice(1).length / 2
  && (["draft-publication","story-readiness","closeout-delivery","closeout-local-delivery","native-start","native-activate"].includes(args[0] ?? "") || !args.includes("--approve-digest"))
  && (args.includes("--receipt") === (args[0] === "publication-receipt"))
  && (args.includes("--id") === (args[0] === "verify-delivery"))
  && (args[0] === "setup" || !args.includes("--resume")) && (args[0] !== "describe" || !args.includes("--input"));

export const runProject = (args: readonly string[], io: CliIo): Promise<number> => args[0] === "bootstrap" ? runTooling(args.slice(1), io)
  : args[0] === "registration-preview" ? runRegistrationPreview(args.slice(1), io)
  : args[0] === "skill-source" ? runSkillSource(args.slice(1), io)
  : args[0] === "handoffs" ? runHandoff(args.slice(1), io)
  : validArgs(args) ? withProjectTrackerSession(resolve(io.cwd(),argument(args,"--project")??"."),()=>runAction(args,io)) : Promise.resolve(respond(io, fail("usage", USAGE, "Correct the option names and provide one value for each option.")));

const runRegistrationPreview = async (args: readonly string[], io: CliIo): Promise<number> => {
  const flags = args.filter((_, index) => index % 2 === 0);
  const valid = args.length % 2 === 0 && new Set(flags).size === flags.length && flags.includes("--python")
    && args.every((value, index) => index % 2 === 0 ? ["--python", "--project"].includes(value) : value.length > 0 && !value.startsWith("--"));
  return valid ? respond(io, ok(await registrationPreview(resolve(io.cwd(), argument(args, "--project") ?? "."), argument(args, "--python")!)))
    : respond(io, fail("usage", "Invalid registration preview arguments.", "Use registration-preview --python <3.12+ executable> [--project <directory>]."));
};

const runSkillSource = async (args: readonly string[], io: CliIo): Promise<number> => {
  const [host, selected] = args;
  return args.length === 2 && isHostName(host) && selected !== undefined
    ? respond(io, await skillSource(io.cwd(), host, selected))
    : respond(io, fail("usage", USAGE, "Provide the host and the absolute path of the selected SKILL.md from the project root."));
};

const handoffAction = (args: readonly string[]): HandoffAction | null => {
  const task = argument(args, "--task");
  const token = argument(args, "--finish");
  const claim = argument(args, "--claim");
  const options = args.filter((_, index) => index % 2 === 0);
  const valid = args.length % 2 === 0 && new Set(options).size === options.length
    && args.every((entry, index) => index % 2 === 0 ? ["--project", "--claim", "--task", "--finish"].includes(entry) : entry.length > 0 && !entry.startsWith("--"));
  if (!valid) return null;
  if (isTaskKind(claim) && task === undefined && token === undefined) return { kind: "claim", task: claim };
  if (isTaskKind(task) && token !== undefined && claim === undefined) return { kind: "finish", task, token };
  return claim === undefined && task === undefined && token === undefined ? { kind: "list" } : null;
};
const runHandoff = async (args: readonly string[], io: CliIo): Promise<number> => {
  const action = handoffAction(args);
  const project = resolve(io.cwd(), argument(args, "--project") ?? ".");
  return action === null ? respond(io, fail("usage", "Invalid handoff arguments.",
    "Use agent-plugin project handoffs [--project <directory>] [--claim <task> | --task <task> --finish <token>]."))
    : respond(io, await manageHandoffs(project, handoffStateRoot(), action, handoffReady(project, { claudeState: io.claudeState() })));
};
/** Both the new receipt producer and existing resume/apply use the same publication boundary. */
const publicationCommand = async (root: string, input: unknown, file: string, accepted: string | undefined, io: CliIo, compact = false): Promise<number> => {
  const result = await draftPublication(root, input, accepted,
    (digest, proof, trackerScope) => savePendingPublication(root, input, file, digest, proof, trackerScope),
    () => matchesPublicationInput(root, file, input));
  const chat = discoveryChat(object(input) ? input.chat : undefined) ?? discoveryChat(process.env["CODEX_THREAD_ID"]);
  if (!result.ok || !object(result.value) || (result.value.kind !== "publication-preview" && result.value.kind !== "publication-read-back"))
    return respond(io, result);
  if (result.value.kind === "publication-preview" && !await matchesPublicationInput(root, file, input))
    return respond(io, fail("create-request-conflict", "The preview input changed during verification.", "Restore the exact original proposal before previewing again."));
  const saved = await checkpointDraftDelivery(root, chat, input, file, result.value);
  if (!saved.recorded) return respond(io, fail("create-request-conflict",
    "Reconcile the original publication attempt and existing tracker records before retrying.",
    "Use next for the same saved Discovery session; preserve the proposal and its approval digest.", result.value));
  const value = compact && result.value.kind === "publication-preview" ? {
    ...compactPublicationPreview(result.value), proposal: file,
    ...(text(result.value.approvalDigest) ? { approvalEvent: publicationApprovalEvent(result.value.approvalDigest) } : {}),
    instruction: "Show the exact draft and spec files linked here then pass the returned approvalEvent to Discovery next for the same session (localize labels if needed). Preserve this proposal. After consent, call Discovery next and follow the exact apply-publication transport. Do not edit the proposal or ask again.",
  } : result.value;
  return respond(io, chat === undefined ? ok(value) : ok({ ...value, continuity: saved.continuity }));
};

const runAction = (args: readonly string[], io: CliIo): Promise<number> => {
  const root = resolve(io.cwd(), argument(args, "--project") ?? ".");
  const runtime = nodeProjectIO(root);
  switch (args[0]) {
    case "serve-local-tracker-reads": return nativeLocalBinding(root).then(binding=>binding.ok&&binding.value===null
      ?serveLocalTrackerReads(root):respond(io,binding.ok?fail("retired-tracker","CWP owns the selected tracker.","Use the native workflow-integrations gateway."):binding));
    case "serve-native-checkpoint": {
      const raw=process.env[checkpointGrantEnv];
      const grant=raw===undefined ? fail("checkpoint-conflict","The scoped checkpoint capability is missing.","Preview the selected ticket again.")
        : flatMap(parseJson(raw),parseCheckpointGrant);
      return grant.ok ? nativeLocalBinding(root).then(binding=>binding.ok&&binding.value===null
        ?serveLocalTrackerReads(root,grant.value):respond(io,binding.ok?fail("retired-tracker","CWP owns the selected checkpoints.","Use the native CWP approval and checkpoint operation."):binding))
        : Promise.resolve(respond(io,grant));
    }
    case "describe": return operate(runtime, null)().then((reply) => respond(io, reply));
    case "status": return readLastInstallLog(root).then((log) => {
      io.out(JSON.stringify({ ok: true, value: { log } }, null, 2)); // fp-allow: no-void-return -- CLI output boundary
      return 0;
    });
    case "draft-tree": return readInput(root, argument(args, "--input")).then((raw) => {
      if (!raw.ok) return respond(io, raw);
      const result = recordDraftTreeRequest(root, raw.value, argument(args, "--input") ?? "");
      if (result.kind==="draft-tree-checked") return respond(io,ok(result));
      return respond(io,fail("invalid-request","The draft proposal or approval could not be checked.",
        "Reconcile the exact approved design and local parent references.",result));
    });
    case "prepare-publication": return readInput(root, argument(args, "--input")).then(async raw => {
      if (!raw.ok) return respond(io, raw);
      if (!await matchesPublicationInput(root, argument(args, "--input") ?? "", raw.value))
        return respond(io, fail("invalid-request", "Use a project-confined review request.", "Restore the exact native draft paths."));
      const captured = await capturePublicationEvidence(root, raw.value);
      return captured.ok ? publicationCommand(root, captured.value.input, captured.value.file, undefined, io, true) : respond(io, captured);
    });
    case "draft-publication": return readInput(root, argument(args, "--input")).then(raw =>
      raw.ok ? publicationCommand(root, raw.value, argument(args, "--input") ?? "", argument(args, "--approve-digest"), io) : respond(io, raw));
    case "publication-receipt": return readInput(root, argument(args,"--input")).then(async (raw) => {
      if (!raw.ok) return respond(io,raw);
      const receipt = await readInput(root,argument(args,"--receipt"));
      if (!receipt.ok) return respond(io,receipt);
      const file = argument(args,"--input") ?? "";
      if (!await matchesPublicationInput(root,file,raw.value)) return respond(io,fail("invalid-request","Use the same project-confined approved proposal.","Recover the existing tracker IDs before continuing."));
      const checked = await verifyNativePublication(root,raw.value,receipt.value);
      if (!checked.ok || !object(checked.value)) return respond(io,checked);
      const chat = discoveryChat(object(raw.value) ? raw.value.chat : undefined) ?? discoveryChat(process.env["CODEX_THREAD_ID"]);
      const saved = await matchesPublicationInput(root,file,raw.value) && (await checkpointDraftDelivery(root,chat,raw.value,file,checked.value)).recorded;
      return respond(io,saved ? checked : fail("create-request-conflict","Could not save verification of those exact tracker IDs.","Reconcile the same saved publication; do not create new items."));
    });
    case "story-readiness": return readInput(root, argument(args, "--input")).then(async (raw) =>
      respond(io, raw.ok ? await verifyStoryReadiness(root, raw.value, argument(args, "--approve-digest")) : raw));
    case "native-activate": return readInput(root,argument(args,"--input")).then(async(raw)=>
      respond(io,raw.ok?await activateNativeTicket(root,raw.value,argument(args,"--approve-digest")):raw));
    case "native-start": return readInput(root, argument(args, "--input")).then(async (raw) =>
      respond(io, raw.ok ? await startNativeStory(root,raw.value,argument(args,"--approve-digest")) : raw));
    case "recover-story-start": return readInput(root, argument(args, "--input")).then(async (raw) =>
      respond(io, raw.ok ? await recoverStoryStart(root,raw.value) : raw));
    case "closeout-delivery": return readInput(root,argument(args,"--input")).then(async (raw) =>
      respond(io,raw.ok ? await closeoutDelivery(root,raw.value,argument(args,"--approve-digest")) : raw));
    case "closeout-local-delivery": return readInput(root, argument(args, "--input")).then(async (raw) =>
      respond(io, raw.ok ? await closeoutLocalDelivery(root,raw.value,argument(args,"--approve-digest")) : raw));
    case "verify-delivery": return verifyDeliveryReceipt(root,argument(args,"--id") ?? "").then((result) => respond(io,result));
    case "request": return requestCommand(root, argument(args, "--input"), runtime, io);
    case "setup": return setupCommand(root, args, runtime, io);
    default: return Promise.resolve(respond(io, fail("usage", USAGE, "Choose describe, status, handoffs, request or setup.")));
  }
};
