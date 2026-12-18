import { brainstormingDiscoveryAdapter, DISCOVERY_OPERATIONS, discoveryLayerKey, type DiscoveryOperation } from './discovery.js';
import { prepareRenderedQuestion, type QuestionCapabilities } from './question-channel.js';
import { brazilianPortuguese, type Question } from './questions.js';
import type { PendingChoice } from './presentation/blueprints/choice.js';

const approaches = Object.freeze({
  'discover-quick': { label: 'Quick Discovery', description: 'Resolve the open product choices and write a short design.', recommended: true },
  'discover-thorough': { label: 'Thorough Discovery', description: 'Challenge assumptions and review the design for gaps and edge cases.' },
  'discover-comprehensive': { label: 'Comprehensive Discovery', description: 'Explore several perspectives and produce a product brief or requirements.' },
  'discover-research': { label: 'Research first', description: 'Gather evidence for uncertain decisions before writing the design.' },
});

const approachesPtBr = {
  'discover-quick': { label: 'Exploração rápida', description: 'Resolva as decisões em aberto e escreva um esboço curto do produto.' },
  'discover-thorough': { label: 'Exploração detalhada', description: 'Questione as suposições e procure lacunas e casos extremos no projeto.' },
  'discover-comprehensive': { label: 'Exploração abrangente', description: 'Compare várias perspectivas e escreva um resumo do produto ou seus requisitos.' },
  'discover-research': { label: 'Pesquisar primeiro', description: 'Reúna evidências antes de decidir os pontos em aberto do projeto.' },
} as const;

export const isDiscoveryOperation = (value: unknown): value is DiscoveryOperation => DISCOVERY_OPERATIONS.some((mode) => value === mode);
const approachOption = (key: DiscoveryOperation, ptBr: boolean) => ({ key, ...approaches[key], ...(ptBr ? approachesPtBr[key] : {}) });
const sourceExcerpt = (description: string): string => description.replace(/\s+/gu, ' ').trim().slice(0, 400);
export const modeQuestion = (ref: string, title: string, language = 'en', source?: { readonly kind: string; readonly state: string; readonly description: string }): Question => {
  const ptBr = brazilianPortuguese(language);
  const [first, ...rest] = DISCOVERY_OPERATIONS;
  const prompt = ptBr ? 'Como você quer explorar este item?' : 'How would you like to explore this item?';
  return { kind: 'single', language: ptBr ? 'pt-BR' : 'en', explanation: `${ref} — ${title}. ${source === undefined ? '' : `${source.kind} / ${source.state}: ${sourceExcerpt(source.description)} `}${ptBr ? 'A exploração esclarece decisões e produz um projeto para revisão. Recomendo a exploração rápida para organizar as decisões em aberto em um projeto curto.' : 'Discovery resolves open decisions and produces a design for review. Quick Discovery is recommended to organize the open decisions into a short design.'} ${prompt}`, allowOther: true,
    options: [approachOption(first, ptBr), ...rest.map((key) => approachOption(key, ptBr))] };
};

const labels: Readonly<Record<string, string>> = Object.freeze({
  'bmad-brainstorming': 'Generate more ideas', 'bmad-spec': 'Write a short specification', 'bmad-ux': 'Explore the experience',
  'bmad-advanced-elicitation': 'Challenge a decision', 'bmad-party-mode': 'Compare several perspectives',
  'bmad-deep-recon': 'Research open questions', 'bmad-forge-idea': 'Pressure-test the idea',
  'bmad-prfaq': 'Work backwards from the customer', 'bmad-review:adversarial+edge-case-hunter': 'Review gaps and edge cases',
  'bmad-review:verification-gap': 'Check the evidence', 'bmad-product-brief': 'Write a product brief', 'bmad-prd': 'Write formal requirements',
});

const extrasPtBr: Readonly<Record<string, { readonly label: string; readonly description: string }>> = {
  'bmad-brainstorming': { label: 'Gerar mais ideias', description: 'Amplie as opções com técnicas de criação de ideias.' },
  'bmad-spec': { label: 'Escrever uma especificação curta', description: 'Resuma o projeto em uma especificação que oriente as próximas etapas.' },
  'bmad-ux': { label: 'Explorar a experiência', description: 'Descreva a aparência do produto e como ele se comporta.' },
  'bmad-advanced-elicitation': { label: 'Questionar uma decisão', description: 'Durante a conversa, examine as suposições e imagine o que pode dar errado antes de fechar uma decisão.' },
  'bmad-party-mode': { label: 'Comparar várias perspectivas', description: 'Durante a conversa, traga outros pontos de vista para a questão mais difícil.' },
  'bmad-deep-recon': { label: 'Pesquisar questões em aberto', description: 'Pesquise as decisões pendentes e mostre as fontes antes de pedir uma escolha.' },
  'bmad-forge-idea': { label: 'Testar a ideia', description: 'Antes de escrever o projeto, teste a ideia até ser possível decidir se vale a pena seguir.' },
  'bmad-prfaq': { label: 'Partir das necessidades do cliente', description: 'Antes de escrever o projeto, redija o anúncio e responda às perguntas difíceis do ponto de vista do cliente.' },
  'bmad-review:adversarial+edge-case-hunter': { label: 'Revisar lacunas e casos extremos', description: 'Depois de escrever o projeto, procure problemas e revise o documento junto com a pessoa responsável.' },
  'bmad-review:verification-gap': { label: 'Verificar as evidências', description: 'Depois de escrever o projeto, confira se cada afirmação importante cita uma fonte.' },
  'bmad-product-brief': { label: 'Escrever um resumo do produto', description: 'Depois de escrever o projeto, prepare um resumo se esse nível de detalhe for suficiente.' },
  'bmad-prd': { label: 'Escrever requisitos formais', description: 'Depois de escrever o projeto, prepare um documento de requisitos quando o trabalho precisar de mais detalhe.' },
};

export const extrasQuestion = (mode: DiscoveryOperation, language = 'en'): Question | null => {
  const ptBr = brazilianPortuguese(language);
  const [first, ...rest] = brainstormingDiscoveryAdapter.catalog.filter((ref) => !brainstormingDiscoveryAdapter.fulfil[mode].includes(ref))
    .map((ref) => {
      const key = discoveryLayerKey(ref);
      return { key, label: labels[key] ?? ref.skill, ...(ref.use === undefined ? {} : { description: ref.use }), ...(ptBr ? extrasPtBr[key] : {}) };
    });
  const prompt = ptBr ? 'Quer incluir alguma etapa de exploração?' : 'Add any discovery steps?';
  return first === undefined ? null : {
    kind: 'several', language: ptBr ? 'pt-BR' : 'en', explanation: `${approachOption(mode, ptBr).label}. ${prompt}`, allowOther: true,
    allowNone: true, continueLabel: ptBr ? 'Continuar sem etapas extras' : 'Continue without extra steps', options: [first, ...rest],
  };
};

export const entryChoice = (question: Question, instance: string, capabilities: QuestionCapabilities): PendingChoice | null => {
  const displayedKeys = question.kind === 'confirm' ? [] : question.options.flatMap(({ key }) => key === undefined ? [] : [key]);
  const prepared = prepareRenderedQuestion({ instance, question, displayedKeys, answered: false, channel: 'needs-input' }, capabilities, question.kind !== 'several');
  return prepared.kind === 'invalid' ? null : prepared;
};
