export const KNOWLEDGE_PLUGIN = "monolithic-agent-knowledge-store";
/** Shared UPF launcher. Both host adapters can serve the same physical skills folder. */
export const KNOWLEDGE_LAUNCHER = ".upf-tools/bin/maks";
export const KNOWLEDGE_COMMAND = `node ${KNOWLEDGE_LAUNCHER}`;

const standalone = /(?:python3\.12 (?:<plugin-root>\/|\.monolithic-agent-knowledge-store\/)?scripts\/query\.py|\.monolithic-agent-knowledge-store\/bin\/maks)(?=\s|`|$)/gu;
const scriptShorthand = /^(?:scripts\/)?query\.py(?=\s)/u;

/** An upstream command hint is data; replace only its known executable spelling. */
export const projectKnowledgeHint = (value: string): string => value.replace(standalone, KNOWLEDGE_COMMAND);

/** Render command examples for an installed UPF skill; retain pinned source and prose. */
export const projectKnowledgeSkill = (markdown: string): string =>
  markdown.replace(/`([^`\r\n]+)`/gu, (_example, segment: string) =>
    `\`${projectKnowledgeHint(segment).replace(scriptShorthand, KNOWLEDGE_COMMAND)}\``);
