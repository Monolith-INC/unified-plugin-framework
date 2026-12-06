import { open, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { object } from '@agent-plugins/project';
import type { CliIo } from './index.js';
import { previewReconciliation, type PreviewRequest } from './reconciliation-preview.js';
import { applyReconciliation } from './reconciliation-apply.js';
import { checkpointReconciliation, nodePreviewRuntime, readReconciliationReplay } from './reconciliation-runtime.js';

const request = (value: unknown): PreviewRequest | null => object(value) && typeof value.chat === 'string' && value.chat.trim() !== ''
  && (value.python === undefined || typeof value.python === 'string' && value.python.trim() !== '')
  && (value.notes === undefined || Array.isArray(value.notes) && value.notes.every((note: unknown) => typeof note === 'string'))
  ? value as unknown as PreviewRequest : null;
export const runReconciliation = async (args: readonly string[], io: CliIo): Promise<number> => {
  if (args[0] === 'apply') {
    if ((args.length !== 7 && args.length !== 9) || (args.length === 9 && (args[7] !== '--python' || !args[8]?.trim())) || args[1] !== '--input' || args[3] !== '--approve' || args[5] !== '--chat' || !args[2] || !args[4] || !args[6]) { io.err('Usage: agent-plugin reconcile apply --input <proposal.json> --approve <approval-id> --chat <chat-id>'); return 2; }
    try {
      const handle = await open(resolve(io.cwd(), args[2]), 'r');
      const bytes = Buffer.alloc(1024 * 1024 + 1);
      const size = await handle.read(bytes, 0, bytes.length, 0).finally(() => handle.close());
      if (size.bytesRead > 1024 * 1024) { io.err('Proposal is too large.'); return 2; }
      const result = await applyReconciliation(JSON.parse(bytes.subarray(0, size.bytesRead).toString('utf8')), args[4], args[6], { ...nodePreviewRuntime(io.cwd()), checkpoint: checkpointReconciliation, replay: readReconciliationReplay }, args[8] ?? 'python3');
      io.out(JSON.stringify(result));
      return result.ok ? 0 : 1;
    } catch { io.err('Could not read reconciliation proposal.'); return 2; }
  }
  if (args.length !== 3 || args[0] !== 'preview' || args[1] !== '--input' || args[2] === undefined) { io.err('Usage: agent-plugin reconcile preview --input <request.json>'); return 2; }
  try {
    const input = request(JSON.parse(await readFile(resolve(io.cwd(), args[2]), 'utf8')));
    if (input === null) { io.err('Invalid reconciliation request.'); return 2; }
    const result = await previewReconciliation(input, nodePreviewRuntime(io.cwd()));
    io.out(JSON.stringify(result));
    return result.ok ? 0 : 1;
  } catch { io.err('Could not read reconciliation request.'); return 2; }
};
