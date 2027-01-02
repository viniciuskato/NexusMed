import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Question, QuestionAnswerRecord } from '../../src/types';

// HIGIA-6 (R1), regressão: a busca comparava a frase inteira, com acento. "gestacao pressao" não achava
// "Pressão arterial na gestação". A mesma regra vale na busca global, na lista de Questões e no caderno.

function questao(id: string, extra: Partial<Question>): Question {
  return {
    id,
    disciplineId: 'd1',
    themeId: 't1',
    compendiumRefId: '',
    cycle: 'clinico',
    difficulty: 'medio',
    institution: 'USP',
    year: 2024,
    clinicalVignette: '',
    questionStem: '',
    options: [],
    generalCommentary: '',
    highYieldSummary: '',
    tags: [],
    ...extra,
  } as Question;
}

const pressao = questao('q-pa', { questionStem: 'Pressão arterial na gestação' });
const sepse = questao('q-sepse', { questionStem: 'Sepse neonatal precoce' });
// Palavras espalhadas pelos campos: "puérpera" no caso clínico, "conduta" no comando, "eclâmpsia" na tag.
const puerpera = questao('q-puer', {
  clinicalVignette: 'Puérpera com cefaleia intensa',
  questionStem: 'Qual a conduta com o anti-hipertensivo?',
  tags: ['Eclâmpsia'],
});
const todas = [pressao, sepse, puerpera];

const errada = (id: string): QuestionAnswerRecord => ({
  questionId: id,
  selectedOption: 'A',
  isCorrect: false,
  timestamp: '2026-09-20T10:00:00.000Z',
  timeSpentSeconds: 10,
});

vi.mock('../../src/services/storage', () => ({
  StorageService: { getUIState: (_k: string, d: unknown) => d, setUIState: () => {} },
  getStorageUser: () => null,
}));
vi.mock('../../src/hooks/useScrollMemory', () => ({ useScrollMemory: vi.fn() }));
vi.mock('../../src/repositories/AnswersRepository', () => ({
  answersRepository: {
    getAnswers: async () => ({ 'q-pa': errada('q-pa'), 'q-sepse': errada('q-sepse'), 'q-puer': errada('q-puer') }),
    getAttempts: async () => todas.map((q) => errada(q.id)),
  },
}));
vi.mock('../../src/repositories/BookmarksRepository', () => ({
  bookmarksRepository: { getBookmarks: async () => ({ questions: [], compendiums: [], flashcards: [] }) },
}));
vi.mock('../../src/repositories/QuestionReactionsRepository', () => ({
  questionReactionsRepository: { getMyReactions: async () => ({}) },
}));
vi.mock('../../src/repositories/ErrorNotebookRepository', () => ({
  errorNotebookRepository: { getErrorLogs: async () => [], updateErrorLog: vi.fn() },
}));
vi.mock('../../src/repositories/QuestionsRepository', () => ({
  questionsRepository: { getQuestionReview: async (id: string) => ({ questionId: id, isCorrect: false, options: [] }) },
}));
vi.mock('../../src/components/questions/QuestionCard', () => ({
  QuestionCard: ({ question }: { question: Question }) => <div data-testid="card">{question.id}</div>,
}));

const { GlobalSearchModal } = await import('../../src/components/GlobalSearchModal');
const { QuestionsView } = await import('../../src/components/questions/QuestionsView');
const { IntegratedCadernoErros } = await import('../../src/components/dashboard/IntegratedCadernoErros');

afterEach(cleanup);

// [termo, ids esperados]
const CASOS: [string, string[]][] = [
  ['gestacao pressao', ['q-pa']],
  ['gestacao sepse', []],
  ['"arterial na gestacao"', ['q-pa']],
  ['"gestacao arterial"', []],
  ['gestação pressão', ['q-pa']],
  ['GESTAÇÃO  PRESSAO', ['q-pa']],
  ['puerpera conduta', ['q-puer']],
  ['conduta "cefaleia intensa"', ['q-puer']],
  // Aspas sem par são ignoradas.
  ['"pressao gestacao', ['q-pa']],
  // Aspas curvas, que o teclado do celular pode pôr.
  ['“gestacao arterial”', []],
];

const VAZIOS = ['""', '" "', '    ', '"'];

const ids = () => screen.queryAllByTestId('card').map((c) => c.textContent);

describe('HIGIA-6 — busca global: sem acento, palavras em qualquer ordem, aspas', () => {
  function montar() {
    const onNavigateToQuestion = vi.fn();
    render(
      <GlobalSearchModal
        isOpen
        onClose={vi.fn()}
        disciplines={[]}
        questions={todas}
        onNavigateToCompendium={vi.fn()}
        onNavigateToQuestion={onNavigateToQuestion}
      />,
    );
    const campo = screen.getByRole('textbox', { name: /Pesquisar/ });
    const digitar = (v: string) => fireEvent.change(campo, { target: { value: v } });
    const contagem = () => screen.getByRole('button', { name: /^Questões \(/ }).textContent;
    return { digitar, contagem, onNavigateToQuestion };
  }

  it.each(CASOS)('%s', (termo, esperado) => {
    const { digitar, contagem, onNavigateToQuestion } = montar();
    digitar(termo);
    expect(contagem()).toBe(`Questões (${esperado.length})`);
    if (esperado.length === 1) {
      const alvo = todas.find((q) => q.id === esperado[0])!;
      fireEvent.click(screen.getByText(alvo.questionStem).closest('button') as HTMLElement);
      expect(onNavigateToQuestion).toHaveBeenCalledWith(esperado[0]);
    }
  });

  it('palavra do caso clínico e palavra da tag acham juntas', () => {
    const { digitar, contagem } = montar();
    digitar('puerpera eclampsia');
    expect(contagem()).toBe('Questões (1)');
  });

  it.each(VAZIOS)('termo só com aspas ou espaços (%j) não lista resultado', (termo) => {
    const { digitar, contagem } = montar();
    digitar(termo);
    expect(contagem()).toBe('Questões (0)');
  });
});

describe('HIGIA-6 — campo de busca da lista de Questões: a mesma regra', () => {
  function montar() {
    render(
      <QuestionsView
        questions={todas}
        disciplines={[]}
        themes={[]}
        onOpenCompendium={vi.fn()}
        onOpenCreateSimulado={vi.fn()}
      />,
    );
    const campo = screen.getByPlaceholderText(/Buscar por banca ou palavra/);
    return (v: string) => fireEvent.change(campo, { target: { value: v } });
  }

  it.each(CASOS)('%s', (termo, esperado) => {
    montar()(termo);
    expect(ids()).toEqual(esperado);
  });

  it('palavra do caso clínico e palavra da tag acham juntas', () => {
    montar()('puerpera eclampsia');
    expect(ids()).toEqual(['q-puer']);
  });

  it.each(VAZIOS)('termo só com aspas ou espaços (%j) não esvazia a lista', (termo) => {
    montar()(termo);
    expect(ids()).toEqual(['q-pa', 'q-sepse', 'q-puer']);
  });
});

describe('HIGIA-6 — campo de busca do caderno: a mesma regra', () => {
  async function montar() {
    render(
      <IntegratedCadernoErros
        questions={todas}
        disciplines={[]}
        themes={[]}
        compendiums={[]}
        onOpenCompendium={() => {}}
        onOpenQuestion={() => {}}
        onStartErrorSimulado={() => {}}
        onUpdate={() => {}}
      />,
    );
    // HIGIA-11b: a busca fica atrás de "Filtrar" e vale para "Todos os erros".
    fireEvent.click(await screen.findByRole('button', { name: 'Filtrar' }));
    const campo = screen.getByPlaceholderText(/Buscar por caso clínico/);
    return (v: string) => fireEvent.change(campo, { target: { value: v } });
  }
  const noCaderno = () => {
    const lista = within(screen.getByRole('region', { name: /^Todos os erros/ }));
    return todas.filter((q) => lista.queryByText(q.questionStem)).map((q) => q.id);
  };

  it.each(CASOS)('%s', async (termo, esperado) => {
    (await montar())(termo);
    await waitFor(() => expect(noCaderno()).toEqual(esperado));
  });

  it.each(VAZIOS)('termo só com aspas ou espaços (%j) não esvazia o caderno', async (termo) => {
    (await montar())(termo);
    expect(noCaderno()).toEqual(['q-pa', 'q-sepse', 'q-puer']);
  });
});
