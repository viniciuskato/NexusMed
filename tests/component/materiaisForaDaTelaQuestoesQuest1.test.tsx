import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { Compendium, Question } from '../../src/types';

// QUEST-1 (D-18) — com o interruptor desligado, o recorte que a lista de questões ainda recebe
// ("Abrir as questões publicadas" de um envio) não fala em "Testar o que li" nem em materiais lidos.

const uiState: Record<string, unknown> = {};
vi.mock('../../src/services/storage', () => ({
  StorageService: {
    getUIState: (k: string, d: unknown) => (k in uiState ? uiState[k] : d),
    setUIState: (k: string, v: unknown) => {
      uiState[k] = v;
    },
  },
}));
vi.mock('../../src/hooks/useScrollMemory', () => ({ useScrollMemory: vi.fn() }));
vi.mock('../../src/repositories/AnswersRepository', () => ({ answersRepository: { getAnswers: vi.fn().mockResolvedValue({}) } }));
vi.mock('../../src/repositories/BookmarksRepository', () => ({
  bookmarksRepository: { getBookmarks: vi.fn().mockResolvedValue({ questions: [], compendiums: [], flashcards: [] }) },
}));
vi.mock('../../src/repositories/QuestionReactionsRepository', () => ({
  questionReactionsRepository: { getMyReactions: vi.fn().mockResolvedValue({}) },
}));
vi.mock('../../src/components/questions/QuestionCard', () => ({
  QuestionCard: ({ question }: { question: Question }) => <div data-testid="card">{question.questionStem}</div>,
}));

const { QuestionsView } = await import('../../src/components/questions/QuestionsView');

const material: Compendium = {
  id: 'mat-a', disciplineId: 'd', themeId: 't', title: 'Ceftriaxona', subtitle: '', estimatedReadTimeMinutes: 10,
  lastUpdated: '', author: '', sections: [], references: [],
};
const q = (id: string, links: string[], themeId = 't'): Question => ({
  id, disciplineId: 'd', themeId, compendiumRefId: links[0] ?? '', materialLinks: links.map((m) => ({ materialId: m })),
  cycle: 'clinico', difficulty: 'medio', institution: '', year: 2026, clinicalVignette: '', questionStem: `Questão ${id}`,
  options: [], generalCommentary: '', highYieldSummary: '', tags: [],
});
const questions = [q('1', ['mat-a']), q('2', ['mat-b'], 'outro-tema')];

function renderView(props: Partial<React.ComponentProps<typeof QuestionsView>> = {}) {
  return render(
    <QuestionsView
      questions={questions}
      disciplines={[]}
      themes={[]}
      compendiums={[material]}
      onOpenCompendium={vi.fn()}
      onOpenCreateSimulado={vi.fn()}
      {...props}
    />
  );
}

afterEach(() => {
  cleanup();
  for (const k of Object.keys(uiState)) delete uiState[k];
});

describe('QuestionsView sem materiais na tela (QUEST-1)', () => {
  it('o recorte de um envio diz "Questões do envio", sem "Testar o que li" nem "materiais lidos"', async () => {
    const { MATERIAIS_NA_TELA } = await import('../../src/config/materiaisNaTela');
    expect(MATERIAIS_NA_TELA).toBe(false);
    renderView({ scopeQuestionIds: ['1'], onClearScope: vi.fn() });
    const recorte = document.getElementById('questions-testar-scope');
    expect(recorte?.textContent).toBe('Questões do envio: 1 questão.Ver todas as questões');
    expect(screen.queryByText(/Testar o que li/)).toBeNull();
    expect(screen.queryByText(/materiais lidos/)).toBeNull();
    expect(screen.getAllByTestId('card').map((c) => c.textContent)).toEqual(['Questão 1']);
  });
});
