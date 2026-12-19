import { cp } from 'node:fs/promises';
import { join } from 'node:path';

// The source assembler has already validated and selected the extension directories.
export const copyAssembledAgentResources = async (source, destination) => Promise.all(
  ['skills', 'io.github.monolith-inc.agents'].map((path) =>
    cp(join(source, path), join(destination, path), { recursive: true })),
);
