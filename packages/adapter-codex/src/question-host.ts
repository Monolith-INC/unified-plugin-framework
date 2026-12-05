import type { ElicitRequestFormParams, ElicitResult } from '@modelcontextprotocol/sdk/types.js';
import type { DiscoveryWaiting, NativeQuestionPort, QuestionResponse } from '@agent-plugins/workflows';

type Elicit = (form: ElicitRequestFormParams, signal: AbortSignal) => Promise<ElicitResult>;
type Pending = DiscoveryWaiting['pending'];
type NativeResponse = Extract<QuestionResponse, { readonly keys: readonly string[] }>;
const toolName = 'upf_discovery_question';
const other = 'custom';
type FormLabels = Readonly<{ answer: string; other: string; customPrompt: string; customAnswer: string }>;
type Presentation = Readonly<{ language?: string; controls?: FormLabels }>;
const english: FormLabels = { answer: 'Answer', other: 'Other', customPrompt: 'Enter your answer.', customAnswer: 'Your answer' };
const portuguese: FormLabels = { answer: 'Resposta', other: 'Outra opção', customPrompt: 'Digite sua resposta.', customAnswer: 'Sua resposta' };
export const formLabels = ({ language = 'en', controls }: Presentation): FormLabels | undefined => {
  switch (language.trim().toLowerCase().split('-')[0]) {
    case 'en': return controls ?? english;
    case 'pt': return controls ?? portuguese;
    default: return controls;
  }
};

const optionId = (key: string): string => `choice:${key}`;
const selected = (pending: Pending, keys: readonly string[], custom?: string): NativeResponse => ({
  instance: pending.instance, channel: 'native', keys, ...(custom === undefined ? {} : { custom }),
});
const dismissed = (pending: Pending): QuestionResponse => ({ instance: pending.instance, channel: 'dismissed' });

const entryOptionTitle = (pending: Pending, option: { readonly label: string; readonly description?: string } | undefined, key: string): string =>
  pending.question.language !== undefined && option?.description !== undefined
    ? `${option.label} — ${option.description}` : option?.label ?? key;

const choiceForm = (pending: Pending, labels: FormLabels, options: readonly { readonly key?: string; readonly label: string; readonly description?: string }[]): ElicitRequestFormParams => ({
  mode: 'form', message: pending.question.explanation,
  requestedSchema: {
    type: 'object',
    properties: {
      choice: {
        type: 'string', title: labels.answer, oneOf: [
          ...pending.displayedKeys.map((key) => ({ const: optionId(key), title: entryOptionTitle(pending, options.find((option) => option.key === key), key) })),
          { const: other, title: labels.other },
        ],
      },
    },
    required: ['choice'],
  },
});
const customForm = (labels: FormLabels): ElicitRequestFormParams => ({
  mode: 'form', message: labels.customPrompt,
  requestedSchema: {
    type: 'object', properties: { answer: { type: 'string', title: labels.customAnswer } }, required: ['answer'],
  },
});
const customAnswer = (pending: Pending, response: ElicitResult): QuestionResponse | null => {
  const answer = response.content?.['answer'];
  return response.action !== 'accept' ? dismissed(pending)
    : typeof answer === 'string' && answer.trim() !== '' ? selected(pending, [], answer) : null;
};
const choiceAnswer = (pending: Pending, response: ElicitResult): QuestionResponse | null => {
  const key = pending.displayedKeys.find((item) => optionId(item) === response.content?.['choice']);
  return response.action !== 'accept' ? dismissed(pending) : key === undefined ? null : selected(pending, [key]);
};
const askSingle = async (elicit: Elicit, pending: Pending, signal: AbortSignal, labels: FormLabels): Promise<QuestionResponse | null> => {
  switch (pending.question.kind) {
    case 'single': {
      const reply = await elicit(choiceForm(pending, labels, pending.question.options), signal);
      return reply.action === 'accept' && reply.content?.['choice'] === other && !signal.aborted
        ? customAnswer(pending, await elicit(customForm(labels), signal)) : choiceAnswer(pending, reply);
    }
    default: return null;
  }
};

/** Codex receives the answer to the exact form requested by this server. */
export const codexQuestionPort = (elicit: Elicit, labels = english): NativeQuestionPort => ({
  ask: (pending, signal) => () => askSingle(elicit, pending, signal, labels).catch(() => null),
});

export const legacyQuestionTool = {
  name: toolName, description: 'Ask a pending UPF discovery question and return the resulting workflow state.',
  inputSchema: {
    type: 'object' as const, required: ['state'],
    properties: {
      state: { type: 'object' }, reply: { type: 'boolean' }, language: { type: 'string', description: 'Project language as a BCP 47 tag, for example en or pt-BR.' },
      wording: {
        type: 'object', required: ['explanation', 'labels'],
        properties: { explanation: { type: 'string' }, labels: { type: 'object', additionalProperties: { type: 'string' } } },
      },
      controls: {
        type: 'object', required: ['answer', 'other', 'customPrompt', 'customAnswer'],
        properties: { answer: { type: 'string' }, other: { type: 'string' }, customPrompt: { type: 'string' }, customAnswer: { type: 'string' } },
      },
    },
  },
};
const nonempty = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';
export const formControls = (value: unknown): value is FormLabels => typeof value === 'object' && value !== null
  && 'answer' in value && nonempty(value.answer) && 'other' in value && nonempty(value.other)
  && 'customPrompt' in value && nonempty(value.customPrompt) && 'customAnswer' in value && nonempty(value.customAnswer);
