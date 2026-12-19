import { readFileSync, writeFileSync } from 'node:fs';
import { MANAGEMENT_POLICY, extensionRoleDefaults } from '../../packages/workflows/dist/index.js';

const manifestPath = new URL('../../plugin.json', import.meta.url);
const policyPath = new URL('../../io.github.monolith-inc.agents/policy.json', import.meta.url);
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const updated = { ...manifest, extensions: { ...manifest.extensions, 'io.github.monolith-inc.agents': { ...manifest.extensions['io.github.monolith-inc.agents'], agents: extensionRoleDefaults() } } };
writeFileSync(manifestPath, `${JSON.stringify(updated, null, 2)}\n`);
writeFileSync(policyPath, `${JSON.stringify(MANAGEMENT_POLICY, null, 2)}\n`);
