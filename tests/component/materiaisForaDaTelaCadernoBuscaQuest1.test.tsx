import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Compendium, Discipline, Question, QuestionAnswerRecord } from '../../src/types';

// QUEST-1 (D-18) — o caderno de erros mostra só os erros (questão, resposta e comentário), sem trecho
// nem link para material, mesmo para questão ligada a material e a seção; e a busca global não procura
// nem mostra materiais, só questões.

const errada = (id: string): QuestionAnswerRecord => ({
  questionId: id,
  selectedOption: 'A',
  isCorrect: false,
  timestamp: '2026-09-20T10:00:00.000Z',
  timeSpentSeconds: 10,
});

vi.mock('../../src/services/storage', () => ({ getStorageUser: () => null }));
vi.mock('../../src/repositories/AnswersRepository', () => ({
  answersRepository: {
    getAnswers: vi.fn(async () => ({ 'q-sec': errada('q-sec'), 'q-mat': errada('q-mat') })),
    getAttempts: async () => [errada('q-sec'), errada('q-mat')],
  },
}));
vi.mock('../../src/repositories/ErrorNotebookRepository', () => ({
  errorNotebookRepository: {
    getErrorLogs: vi.fn(async () => [errada('q-sec'), errada('q-mat')].map((e) => ({ ...e, id: e.questionId, resolved: false }))),
    updateErrorLog: vi.fn(),
  },
}));
vi.mock('../../src/repositories/QuestionsRepository', () => ({
  questionsRepository: {
    getQuestionReview: vi.fn(async (id: string) => ({ questionId: id, isCorrect: false, options: [], highYieldSummary: 'Pérola' })),
  },
}));
vi.mock('../../src/components/dashboard/ExportCadernoModal', () => ({ ExportCadernoModal: () => null }));

const searchMaterialsMock = vi.fn();
vi.mock('../../src/repositories/MaterialSearchRepository', () => ({
  searchMaterials: (...args: unknown[]) => searchMaterialsMock(...args),
}));

const { IntegratedCadernoErros } = await import('../../src/components/dashboard/IntegratedCadernoErros');
const { GlobalSearchModal } = await import('../../src/components/GlobalSearchModal');

const material = {
  id: 'mat-1',
  disciplineId: 'd-1',
  themeId: 't-1',
  title: 'Espirometria',
  sections: [{ id: 'sec-obs', title: 'Padrão obstrutivo', content: 'Texto da seção do material.', keyTakeaways: [] }],
  references: [],
} as unknown as Compendium;

function questao(id: string, extra: Partial<Question>): Question {
  return {
    id,
    disciplineId: 'd-1',
    themeId: 't-1',
    questionStem: `Enunciado ${id}`,
    clinicalVignette: '',
    generalCommentary: `Comentário da questão ${id}`,
    highYieldSummary: '',
    difficulty: 'medio',
    institution: 'ENARE',
    year: 2024,
    tags: [],
    options: [{ letter: 'A', text: 'a' }, { letter: 'B', text: 'b' }],
    ...extra,
  } as unknown as Question;
}

beforeEach(() => {
  Object.defineProperty(globalThis.navigator, 'onLine', { value: true, configurable: true });
  searchMaterialsMock.mockReset();
  searchMaterialsMock.mockResolvedValue([
    {
      materialId: 'mat-1',
      title: 'Espirometria',
      titleMarked: 'Espirometria',
      status: 'published',
      disciplineId: 'd-1',
      disciplineName: 'Pneumologia',
      treePath: [],
      sectionId: null,
      sectionTitleMarked: null,
      snippet: 'espirometria',
      estimatedReadTimeMinutes: 5,
    },
  ]);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('QUEST-1 — caderno de erros só com os erros', () => {
  it('questão ligada a material (com e sem seção): sem trecho, sem "Abrir no material", sem Biblioteca', async () => {
    const onOpenCompendium = vi.fn();
    render(
      <IntegratedCadernoErros
        questions={[
          questao('q-sec', { compendiumRefId: 'mat-1', compendiumSectionId: 'sec-obs' }),
          questao('q-mat', { compendiumRefId: 'mat-1' }),
        ]}
        disciplines={[]}
        themes={[]}
        compendiums={[material]}
        onOpenCompendium={onOpenCompendium}
        onOpenQuestion={() => {}}
        onStartErrorSimulado={() => {}}
        onUpdate={() => {}}
      />,
    );
    // HIGIA-11b: a linha vem fechada, e abre um erro por vez.
    for (const id of ['q-mat', 'q-sec']) {
      const todos = within(await screen.findByRole('region', { name: /^Todos os erros/ }));
      fireEvent.click(todos.getByText(`Enunciado ${id}`).closest('button') as HTMLElement);
      await waitFor(() => expect(screen.getByText('Pérola')).toBeTruthy());
      expect(screen.queryAllByTestId(/^trecho-do-erro-/)).toHaveLength(0);
      expect(screen.queryByText(/Trecho do material/)).toBeNull();
      expect(screen.queryByText('Texto da seção do material.')).toBeNull();
      expect(screen.queryByRole('button', { name: /Abrir no material/ })).toBeNull();
      expect(screen.queryByRole('button', { name: /Estudar Teoria na Biblioteca/ })).toBeNull();
      expect(document.body.textContent).not.toMatch(/Biblioteca|Compêndio|Espirometria/);
      // O erro continua: questão, comentário e as ações do erro.
      expect(screen.getByText(`Comentário da questão ${id}`)).toBeTruthy();
      expect(screen.getAllByRole('button', { name: /Marcar como dominada/ })).toHaveLength(1);
    }
    expect(onOpenCompendium).not.toHaveBeenCalled();
  });
});

describe('QUEST-1 — a busca global não traz materiais', () => {
  it('não chama a busca de materiais, não tem o filtro "Conteúdos" e mostra só as questões', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const onNavigateToCompendium = vi.fn();
      render(
        <GlobalSearchModal
          isOpen
          onClose={vi.fn()}
          disciplines={[{ id: 'd-1', name: 'Pneumologia' } as Discipline]}
          questions={[questao('q-1', { questionStem: 'Espirometria no adulto' })]}
          onNavigateToCompendium={onNavigateToCompendium}
          onNavigateToQuestion={vi.fn()}
        />,
      );
      fireEvent.change(screen.getByRole('textbox', { name: /Pesquisar/ }), { target: { value: 'espirometria' } });
      await vi.advanceTimersByTimeAsync(2000);
      await waitFor(() => expect(screen.getByText(/Questões \(1\)/)).toBeTruthy());
      expect(searchMaterialsMock).not.toHaveBeenCalled();
      expect(screen.queryByRole('button', { name: /Conteúdos/ })).toBeNull();
      expect(screen.queryByLabelText('Filtrar por disciplina')).toBeNull();
      expect(screen.queryByText(/Só o que ainda não li/)).toBeNull();
      expect(screen.getByText(/Tudo \(1\)/)).toBeTruthy();
      expect(onNavigateToCompendium).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
