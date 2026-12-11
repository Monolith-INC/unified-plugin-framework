import ts from 'typescript';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const shared = Object.freeze([
  ...['delivery-closeout', 'discovery-entry', 'discovery-runtime', 'draft-publication', 'local-tracker-reader',
    'native-start', 'project', 'story-readiness'].map(name=>`packages/cli/src/${name}.ts`),
  'packages/cli/scripts/installer-wizard.mjs',
]);
const providerName = /azure|linear|wit_work_item|repo_pull_request/i;

/** Provider keys and calls belong to adapter bindings, not shared workflow source. */
export const trackerDiagnostics = (path, text) => {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const visit = node => {
    const findings = [];
    if ((ts.isIdentifier(node) || ts.isStringLiteralLike(node)) && providerName.test(node.text)) {
      const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source));
      findings.push({ ruleId: 'FIT-003', path, line: line + 1, column: character + 1,
        message: 'Shared workflow references a provider. Use the selected tracker adapter capability instead.' });
    }
    ts.forEachChild(node, child => { findings.push(...visit(child)); });
    return findings;
  };
  return visit(source);
};

export const checkTrackerBoundary = async root => (await Promise.all(shared.map(async path =>
  trackerDiagnostics(path, await readFile(join(root, path), 'utf8'))))).flat();
