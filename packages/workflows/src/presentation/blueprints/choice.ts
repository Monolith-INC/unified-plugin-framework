import { brazilianPortuguese } from '../../questions.js';
import type { PublicationChoice } from '../../questions.js';
import type { PreparedQuestion } from '../../question-channel.js';

export type PendingChoice = Extract<PreparedQuestion, { readonly continuation: unknown }>;
type ChoiceSlot = 'title' | 'options' | 'custom-label' | 'continue-label' | 'skip-label';
type Slot = `{${ChoiceSlot}}`;

export const choiceBlueprint = Object.freeze({
  id: 'upf.choice', version: 1,
  heading: '{title}', list: '{options}', custom: '{custom-label}', submit: '{continue-label}', skip: '{skip-label}',
} as const);

export interface ChoiceOption { readonly key: string; readonly label: string; readonly description?: string; readonly recommended?: boolean }
type ChoiceSlots = Readonly<Record<Exclude<ChoiceSlot, 'options'>, string | null> & { readonly options: readonly ChoiceOption[] }>;
const bind = <K extends Slot>(slots: ChoiceSlots, slot: K): ChoiceSlots[K extends `{${infer S extends ChoiceSlot}}` ? S : never] =>
  slots[slot.slice(1, -1) as K extends `{${infer S extends ChoiceSlot}}` ? S : never];

export interface ChoiceView {
  readonly blueprint: typeof choiceBlueprint.id;
  readonly version: typeof choiceBlueprint.version;
  readonly instance: string;
  readonly title: string;
  readonly options: readonly ChoiceOption[];
  readonly multiple: boolean;
  readonly customLabel: string | null;
  readonly continueLabel: string;
  readonly skipLabel: string | null;
  readonly recommendedLabel?: string;
  readonly publication?: PublicationChoice;
}

/** Rendering is a host effect. Answer normalization and persistence remain in the workflow. */
export interface ChoiceCanvasPort<A> {
  readonly present: (blueprint: typeof choiceBlueprint, view: ChoiceView) => A;
}

export const bindChoice = (decision: PendingChoice): ChoiceView | null => {
  const { question, continuation, instance, displayedKeys } = decision;
  const ptBr = brazilianPortuguese(question.language);
  const singleSubmit = ptBr ? 'Continuar' : 'Continue';
  const multipleSubmit = ptBr ? 'Continuar com as etapas selecionadas' : 'Continue with selected steps';
  const slots: ChoiceSlots = {
    title: question.kind === 'confirm' && question.publication !== undefined ? question.acceptLabel : question.explanation,
    options: question.kind === 'confirm' ? displayedKeys.map((key) => ({ key,
      label: key === continuation.acceptKey ? question.acceptLabel : question.declineLabel }))
      : displayedKeys.flatMap((key) => question.options.filter((option) => option.key === key)
      .map(({ label, description, recommended }) => ({ key, label, ...(description === undefined ? {} : { description }),
        ...(recommended === undefined ? {} : { recommended }) }))),
    'custom-label': question.kind === 'confirm' ? null : ptBr ? 'Descreva outra opção' : 'Describe another option',
    'continue-label': question.kind === 'several' ? multipleSubmit : singleSubmit,
    'skip-label': continuation.allowNone ? question.kind === 'several' && question.continueLabel || 'Continue without extra steps' : null,
  };
  return {
    blueprint: choiceBlueprint.id, version: choiceBlueprint.version, instance,
    title: bind(slots, choiceBlueprint.heading) ?? '', options: bind(slots, choiceBlueprint.list),
    multiple: question.kind === 'several', customLabel: bind(slots, choiceBlueprint.custom),
    continueLabel: bind(slots, choiceBlueprint.submit) ?? singleSubmit, skipLabel: bind(slots, choiceBlueprint.skip),
    ...(ptBr ? { recommendedLabel: 'Recomendado' } : {}),
    ...(question.kind === 'confirm' && question.publication !== undefined ? { publication: question.publication } : {}),
  };
};
