import { brainstormingDiscoveryAdapter, DISCOVERY_OPERATIONS, discoveryLayerKey, type DiscoveryOperation } from './discovery.js';
import { prepareRenderedQuestion, type QuestionCapabilities } from './question-channel.js';
import type { Question } from './questions.js';
import type { PendingChoice } from './presentation/blueprints/choice.js';

const approaches = Object.freeze({
  'discover-quick': { label: 'Quick Discovery', description: 'Resolve the open product choices and write a short design.', recommended: true },
  'discover-thorough': { label: 'Thorough Discovery', description: 'Challenge assumptions and review the design for gaps and edge cases.' },
  'discover-comprehensive': { label: 'Comprehensive Discovery', description: 'Explore several perspectives and produce a product brief or requirements.' },
  'discover-research': { label: 'Research first', description: 'Gather evidence for uncertain decisions before writing the design.' },
});

export const isDiscoveryOperation = (value: unknown): value is DiscoveryOperation => DISCOVERY_OPERATIONS.some((mode) => value === mode);
const approachOption = (key: DiscoveryOperation) => ({ key, ...approaches[key] });
export const modeQuestion = (ref: string, title: string): Question => {
  const [first, ...rest] = DISCOVERY_OPERATIONS;
  return { kind: 'single', explanation: `${ref} — ${title}. How would you like to explore this item?`, allowOther: true,
    options: [approachOption(first), ...rest.map(approachOption)] };
};

const labels: Readonly<Record<string, string>> = Object.freeze({
  'bmad-brainstorming': 'Generate more ideas', 'bmad-spec': 'Write a short specification', 'bmad-ux': 'Explore the experience',
  'bmad-advanced-elicitation': 'Challenge a decision', 'bmad-party-mode': 'Compare several perspectives',
  'bmad-deep-recon': 'Research open questions', 'bmad-forge-idea': 'Pressure-test the idea',
  'bmad-prfaq': 'Work backwards from the customer', 'bmad-review:adversarial+edge-case-hunter': 'Review gaps and edge cases',
  'bmad-review:verification-gap': 'Check the evidence', 'bmad-product-brief': 'Write a product brief', 'bmad-prd': 'Write formal requirements',
});

export const extrasQuestion = (mode: DiscoveryOperation): Question | null => {
  const [first, ...rest] = brainstormingDiscoveryAdapter.catalog.filter((ref) => !brainstormingDiscoveryAdapter.fulfil[mode].includes(ref))
    .map((ref) => ({ key: discoveryLayerKey(ref), label: labels[discoveryLayerKey(ref)] ?? ref.skill,
      ...(ref.use === undefined ? {} : { description: ref.use }) }));
  return first === undefined ? null : {
    kind: 'several', explanation: `${approaches[mode].label}. Add any discovery steps?`, allowOther: true,
    allowNone: true, continueLabel: 'Continue without extra steps', options: [first, ...rest],
  };
};

export const entryChoice = (question: Question, instance: string, capabilities: QuestionCapabilities): PendingChoice | null => {
  const displayedKeys = question.kind === 'confirm' ? [] : question.options.flatMap(({ key }) => key === undefined ? [] : [key]);
  const prepared = prepareRenderedQuestion({ instance, question, displayedKeys, answered: false, channel: 'needs-input' }, capabilities, question.kind !== 'several');
  return prepared.kind === 'invalid' ? null : prepared;
};
