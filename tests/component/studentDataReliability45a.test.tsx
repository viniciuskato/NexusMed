import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Question, QuestionReviewResult } from '../../src/types';

const recordAnswerMock = vi.fn();
const subscribeToCorrectionMock = vi.fn();
const createFlashcardMock = vi.fn();

vi.mock('../../src/components/feedback/ContextualFeedbackPopover', () => ({
  ContextualFeedbackPopover: () => null,
}));
vi.mock('../../src/repositories/AnswersRepository', () => ({
  answersRepository: {
    getAnswers: vi.fn().mockResolvedValue({}),
    recordAnswer: (...args: unknown[]) => recordAnswerMock(...args),
    subscribeToCorrection: (...args: unknown[]) => subscribeToCorrectionMock(...args),
  },
}));
vi.mock('../../src/repositories/QuestionsRepository', () => ({
  questionsRepository: {
    getQuestions: vi.fn().mockResolvedValue([]),
    getQuestionReview: vi.fn().mockResolvedValue(null),
  },
}));
vi.mock('../../src/repositories/BookmarksRepository', () => ({
  bookmarksRepository: {
    getBookmarks: vi.fn().mockResolvedValue({ questions: [], compendiums: [], flashcards: [] }),
    toggleBookmark: vi.fn().mockResolvedValue(false),
  },
}));
vi.mock('../../src/repositories/QuestionReactionsRepository', () => ({
  questionReactionsRepository: {
    getMyReaction: vi.fn().mockResolvedValue(null),
    setReaction: vi.fn().mockResolvedValue(undefined),
    removeReaction: vi.fn().mockResolvedValue(undefined),
  },
}));
vi.mock('../../src/repositories/FlashcardsRepository', () => ({
  flashcardsRepository: {
    createFlashcardFromQuestion: (...args: unknown[]) => createFlashcardMock(...args),
  },
}));
vi.mock('../../src/services/celebracao', () => ({
  triggerCelebration: vi.fn(),
  CELEBRATION_STREAK_LENGTH: 5,
}));
vi.mock('canvas-confetti', () => ({ default: vi.fn() }));

const { QuestionCard } = await import('../../src/components/questions/QuestionCard');

const question: Question = {
  id: 'q-45a',
  disciplineId: 'disc-1',
  themeId: 'theme-1',
  compendiumRefId: '',
  cycle: 'clinico',
  difficulty: 'medio',
  institution: 'NexusMed',
  year: 2026,
  clinicalVignette: '',
  questionStem: 'Enunciado 45-A',
  options: [
    { letter: 'A', text: 'Alternativa A', isCorrect: false, explanation: '' },
    { letter: 'B', text: 'Alternativa B', isCorrect: true, explanation: '' },
  ],
  generalCommentary: '',
  highYieldSummary: '',
  tags: [],
};

const incorrectReview: QuestionReviewResult = {
  isCorrect: false,
  correctOptionId: 'B',
  generalCommentary: 'Comentário confirmado',
  highYieldSummary: 'Resumo',
  options: [
    { optionId: 'opt-a', letter: 'A', isCorrect: false, explanation: 'Distrator' },
    { optionId: 'opt-b', letter: 'B', isCorrect: true, explanation: 'Correta' },
  ],
  references: [],
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('45-A parte 2 — confirmação de resposta', () => {
  it('bloqueia clique duplo enquanto envia a mesma ação', async () => {
    let resolveSubmission!: (value: unknown) => void;
    recordAnswerMock.mockReturnValue(new Promise((resolve) => { resolveSubmission = resolve; }));

    render(
      <QuestionCard
        question={question}
        onOpenCompendium={vi.fn()}
        hydrated={{ answer: null, bookmarked: false, reaction: null }}
      />
    );
    fireEvent.click(screen.getByText('Alternativa A'));
    const confirm = screen.getByRole('button', { name: 'Confirmar Resposta' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);

    expect(recordAnswerMock).toHaveBeenCalledTimes(1);
    expect((screen.getByRole('button', { name: 'Corrigindo…' }) as HTMLButtonElement).disabled).toBe(true);

    await act(async () => {
      resolveSubmission({ status: 'confirmed', clientOpId: 'op-confirmada', review: incorrectReview });
    });
  });

  it('mostra correção pendente sem marcar erro; aplica o resultado quando a mesma operação sincroniza, sem criar cartão', async () => {
    let onCorrection!: (outcome: { status: 'confirmed'; review: QuestionReviewResult }) => void;
    subscribeToCorrectionMock.mockImplementation((_opId: string, callback: typeof onCorrection) => {
      onCorrection = callback;
      return vi.fn();
    });
    recordAnswerMock.mockResolvedValue({ status: 'pending', clientOpId: 'op-pendente' });
    createFlashcardMock.mockResolvedValue(undefined);
    const onAnswerRecorded = vi.fn();

    render(
      <QuestionCard
        question={question}
        onOpenCompendium={vi.fn()}
        onAnswerRecorded={onAnswerRecorded}
        hydrated={{ answer: null, bookmarked: false, reaction: null }}
      />
    );
    fireEvent.click(screen.getByText('Alternativa A'));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar Resposta' }));

    await waitFor(() => expect(screen.getByText(/correção pendente/i)).toBeTruthy());
    expect(createFlashcardMock).not.toHaveBeenCalled();
    expect(onAnswerRecorded).not.toHaveBeenCalled();
    // HIGIA-10b: o aviso de 3,5 s saiu; o que diz que errou é o título do quadro.
    expect(screen.queryByText(/Resposta incorreta|Por que a sua está errada/i)).toBeNull();
    expect(subscribeToCorrectionMock).toHaveBeenCalledWith('op-pendente', expect.any(Function));

    await act(async () => onCorrection({ status: 'confirmed', review: incorrectReview }));

    await waitFor(() => expect(screen.getByText(/Resposta incorreta|Por que a sua está errada/i)).toBeTruthy());
    // CORTE-1 (D-14): errar não gera mais cartão; o erro vai para o caderno e só. A questão respondida não oferece
    // "Criar cartão" nem fala de flashcards ou repetição espaçada.
    expect(createFlashcardMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /Criar cartão/ })).toBeNull();
    expect(screen.getAllByText(/Foi para o seu caderno\./).length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(/flashcard|cartão|SRS|repetição espaçada/i);
    expect(onAnswerRecorded).toHaveBeenCalledTimes(1);
  });

  it('falha definitiva libera a resposta para nova tentativa e nunca fica como correção pendente', async () => {
    recordAnswerMock.mockResolvedValue({
      status: 'failed',
      clientOpId: 'op-falhou',
      errorKind: 'validation',
    });

    render(
      <QuestionCard
        question={question}
        onOpenCompendium={vi.fn()}
        hydrated={{ answer: null, bookmarked: false, reaction: null }}
      />
    );
    fireEvent.click(screen.getByText('Alternativa A'));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar Resposta' }));

    await waitFor(() => {
      expect((screen.getByRole('button', { name: 'Confirmar Resposta' }) as HTMLButtonElement).disabled).toBe(false);
    });
    expect(screen.getByText(/não foi possível confirmar a resposta/i)).toBeTruthy();
    expect(screen.queryByText(/correção pendente/i)).toBeNull();
    expect(subscribeToCorrectionMock).not.toHaveBeenCalled();
    expect(createFlashcardMock).not.toHaveBeenCalled();
  });

  it('uma operação pendente que termina em falha também libera a resposta', async () => {
    let onCorrection!: (outcome: { status: 'failed'; errorKind: 'permission' }) => void;
    subscribeToCorrectionMock.mockImplementation((_opId: string, callback: typeof onCorrection) => {
      onCorrection = callback;
      return vi.fn();
    });
    recordAnswerMock.mockResolvedValue({ status: 'pending', clientOpId: 'op-pendente-falha' });

    render(
      <QuestionCard
        question={question}
        onOpenCompendium={vi.fn()}
        hydrated={{ answer: null, bookmarked: false, reaction: null }}
      />
    );
    fireEvent.click(screen.getByText('Alternativa A'));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar Resposta' }));
    await waitFor(() => expect(screen.getByText(/correção pendente/i)).toBeTruthy());

    await act(async () => onCorrection({ status: 'failed', errorKind: 'permission' }));

    await waitFor(() => {
      expect((screen.getByRole('button', { name: 'Confirmar Resposta' }) as HTMLButtonElement).disabled).toBe(false);
    });
    expect(screen.getByText(/não foi possível confirmar a resposta/i)).toBeTruthy();
  });
});
