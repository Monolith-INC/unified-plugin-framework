import { readFile } from "node:fs/promises";
import { sha256 } from "@agent-plugins/compiler";
import { fail, ok } from "@agent-plugins/project";
import { NATIVE_CODEX_RELEASE } from "../dist/native-codex-pin.js";

const unavailable = (message) => fail("native-release-unavailable", message,
  "Check the pinned Codex Workflows release and retry.");

const download = async () => {
  const response = await fetch(NATIVE_CODEX_RELEASE.url, { signal: AbortSignal.timeout(60_000) });
  return response.ok ? Buffer.from(await response.arrayBuffer()) : null;
};

export const readNativeCodexRelease = async (localArchive) => {
  const bytes = await (localArchive ? readFile(localArchive) : download()).catch(() => null);
  return bytes === null
    ? unavailable("Could not read the pinned Codex Workflows archive.")
    : sha256(bytes) === NATIVE_CODEX_RELEASE.sha256
      ? ok(bytes)
      : unavailable("The Codex Workflows archive digest does not match the project pin.");
};
