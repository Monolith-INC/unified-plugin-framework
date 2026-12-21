import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { materializeSkill } from '../dist/tooling-host.js';

const project = process.argv[2];
const spec = { plugin: 'fixture', sourceSkill: 'skill', targetName: 'skill' };
const result = await materializeSkill(project, join(project, '.codex/skills'), spec, 'python3.12');
await writeFile(process.argv[3], JSON.stringify(result), { flag: 'wx' });
