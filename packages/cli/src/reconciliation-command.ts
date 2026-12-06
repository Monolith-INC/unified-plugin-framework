import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { object } from '@agent-plugins/project';
import type { CliIo } from './index.js';
import { previewReconciliation, type PreviewRequest } from './reconciliation-preview.js';
import { nodePreviewRuntime } from './reconciliation-runtime.js';

const request = (value: unknown): PreviewRequest | null => object(value) && typeof value.chat === 'string' && value.chat.trim() !== ''
  && (value.python === undefined || typeof value.python === 'string' && value.python.trim() !== '')
  && (value.notes === undefined || Array.isArray(value.notes) && value.notes.every((note: unknown) => typeof note === 'string'))
  ? value as unknown as PreviewRequest : null;
export const runReconciliation = async (args: readonly string[], io: CliIo): Promise<number> => {
  if (args.length !== 3 || args[0] !== 'preview' || args[1] !== '--input' || args[2] === undefined) { io.err('Usage: agent-plugin reconcile preview --input <request.json>'); return 2; }
  try {
    const input = request(JSON.parse(await readFile(resolve(io.cwd(), args[2]), 'utf8')));
    if (input === null) { io.err('Invalid reconciliation request.'); return 2; }
    const result = await previewReconciliation(input, nodePreviewRuntime(io.cwd()));
    io.out(JSON.stringify(result));
    return result.ok ? 0 : 1;
  } catch { io.err('Could not read reconciliation request.'); return 2; }
};
