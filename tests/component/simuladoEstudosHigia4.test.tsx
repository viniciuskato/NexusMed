import React, { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Question, QuestionReviewResult, SimuladoConfig } from '../../src/types';

// ============================================================================
// HIGIA-4 (defeito NexusMed#159): no Modo Estudos, a resposta confirmada no
// cartão com dedo ou mouse não entrava na sessão do simulado, que terminava
// vazia; e a letra digitada entrava sem ninguém ter confirmado.
//
// SimuladoSession e QuestionCard são os reais: o defeito morava entre os dois,
// e um cartão de mentira o esconderia.
// ============================================================================

type Outcome = { status: 'confirmed'; review: QuestionReviewResult } | { status: 'failed'; errorKind: 'validation' };

const recordAnswerMock = vi.fn();
const getAnswersMock = vi.fn();
const saveSimuladoSessionMock = vi.fn();
const subscribeToResultMock = vi.fn();
const correctionListeners = new Map<string, Set<(outcome: Outcome) => void>>();

vi.mock('../../src/repositories/AnswersRepository', () => ({
  answersRepository: {
    recordAnswer: (...args: unknown[]) => recordAnswerMock(...args),
    getAnswers: () => getAnswersMock(),
    subscribeToCorrection: (opId: string, listener: (outcome: Outcome) => void) => {
      const listeners = correctionListeners.get(opId) ?? new Set();
      listeners.add(listener);
      correctionListeners.set(opId, listeners);
      return () => listeners.delete(listener);
    },
  },
}));
vi.mock('../../src/repositories/SimuladosRepository', () => ({
  simuladosRepository: {
    saveSimuladoSession: (...args: unknown[]) => saveSimuladoSessionMock(...args),
    subscribeToResult: (...args: unknown[]) => subscribeToResultMock(...args),
  },
}));
vi.mock('../../src/repositories/QuestionsRepository', () => ({
  questionsRepository: {
    getQuestions: vi.fn().mockResolvedValue([]),
    getQuestionReview: (questionId: string) => Promise.resolve(review(questionId, true)),
  },
}));
vi.mock('../../src/repositories/BookmarksRepository', () => ({
  bookmarksRepository: {
    getBookmarks: vi.fn().mockResolvedValue({ questions: ['q2'], compendiums: [], flashcards: [] }),
    setBookmark: vi.fn().mockResolvedValue(false),
  },
}));
vi.mock('../../src/repositories/QuestionReactionsRepository', () => ({
  questionReactionsRepository: {
    getMyReaction: vi.fn().mockResolvedValue(null),
    setReaction: vi.fn().mockResolvedValue(undefined),
    removeReaction: vi.fn().mockResolvedValue(undefined),
  },
}));
vi.mock('../../src/components/feedback/ContextualFeedbackPopover', () => ({ ContextualFeedbackPopover: () => null }));
vi.mock('../../src/services/celebracao', () => ({ triggerCelebration: vi.fn(), CELEBRATION_STREAK_LENGTH: 5 }));
vi.mock('canvas-confetti', () => ({ default: vi.fn() }));
vi.mock('../../src/services/storage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/services/storage')>();
  return { ...actual, getStorageUser: () => 'user-test' };
});

const { SimuladoSession } = await import('../../src/components/questions/SimuladoSession');
const { QuestionCard } = await import('../../src/components/questions/QuestionCard');

const LETTERS = ['A', 'B', 'C', 'D'];
const DRAFT_KEY = 'synapse_user-test_simulado_draft_sim-h4';

function question(id: string): Question {
  return {
    id,
    disciplineId: 'd',
    themeId: 't',
    compendiumRefId: '',
    cycle: 'clinico',
    difficulty: 'medio',
    institution: 'Teste',
    year: 2026,
    clinicalVignette: '',
    questionStem: `Enunciado ${id}`,
    options: LETTERS.map((letter) => ({ letter, text: `Alternativa ${letter}`, explanation: '' })),
    generalCommentary: '',
    highYieldSummary: '',
    tags: [],
  } as unknown as Question;
}

function review(questionId: string, isCorrect: boolean): QuestionReviewResult {
  return {
    isCorrect,
    correctOptionId: 'A',
    generalCommentary: `Gabarito de ${questionId}`,
    highYieldSummary: '',
    options: [],
    references: [],
  };
}

const questions = [question('q1'), question('q2'), question('q3')];

function config(isExamMode: boolean): SimuladoConfig {
  return {
    id: 'sim-h4',
    name: 'Simulado de teste',
    disciplineIds: [],
    themeIds: [],
    difficulties: [],
    cycles: [],
    onlyMistakes: false,
    questionCount: 3,
    timeLimitMinutes: 30,
    isExamMode,
  };
}

async function renderSession({ isExamMode = false, strict = false } = {}) {
  const session = (
    <SimuladoSession
      config={config(isExamMode)}
      questions={questions}
      disciplines={[]}
      themes={[]}
      onFinishSession={vi.fn()}
      onOpenCompendium={vi.fn()}
    />
  );
  const view = render(strict ? <StrictMode>{session}</StrictMode> : session);
  await settle();
  return view;
}

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));

const option = (letter: string) => screen.getByText(`Alternativa ${letter}`).closest('[role="button"]') as HTMLElement;
const isMarked = (letter: string) => option(letter).getAttribute('aria-pressed') === 'true';
const isStruck = (letter: string) => option(letter).className.includes('line-through');
const matrix = (n: number) => screen.getByRole('button', { name: String(n) });
const confirmButton = () => screen.queryByRole('button', { name: 'Confirmar Resposta' }) as HTMLButtonElement | null;
const finishButton = () => screen.getByRole('button', { name: /Concluir Sessão|Finalizar Prova|Gravando/ }) as HTMLButtonElement;
const answered = (n: number) => expect(screen.getByText(new RegExp(`• ${n} respondidas`))).toBeTruthy();

async function goTo(n: number) {
  fireEvent.click(matrix(n));
  await settle();
  expect(screen.getByText(`Enunciado q${n}`)).toBeTruthy();
}
async function confirmByClick(letter: string) {
  fireEvent.click(option(letter));
  fireEvent.click(confirmButton()!);
  await settle();
}
async function finish() {
  fireEvent.click(finishButton());
  await settle();
}
async function deliver(opId: string, outcome: Outcome) {
  const listeners = [...(correctionListeners.get(opId) ?? [])];
  await act(async () => listeners.forEach((listener) => listener(outcome)));
  return listeners.length;
}
const savedAnswers = () => saveSimuladoSessionMock.mock.calls[0][0].answers;

const confirmed = (questionId: string, isCorrect = true) => ({
  status: 'confirmed' as const,
  clientOpId: `local-${questionId}`,
  serverClientOpId: `op-${questionId}`,
  review: review(questionId, isCorrect),
});
const pending = (questionId: string) => ({
  status: 'pending' as const,
  clientOpId: `local-${questionId}`,
  serverClientOpId: `op-${questionId}`,
});
const historyRecord = (questionId: string) => ({
  questionId,
  selectedOption: 'D',
  isCorrect: false,
  timestamp: '2026-01-01T00:00:00Z',
  timeSpentSeconds: 45,
});

beforeEach(() => {
  localStorage.clear();
  correctionListeners.clear();
  getAnswersMock.mockReset().mockResolvedValue({});
  recordAnswerMock.mockReset().mockImplementation(({ questionId }) => Promise.resolve(confirmed(questionId, questionId === 'q1')));
  saveSimuladoSessionMock.mockReset().mockResolvedValue({
    status: 'confirmed',
    clientOpId: 'sim-op',
    result: { score: 33, correctCount: 1, totalCount: 3 },
  });
  subscribeToResultMock.mockReset().mockReturnValue(vi.fn());
});

afterEach(() => {
  cleanup();
});

describe('HIGIA-4 — Modo Estudos: a resposta confirmada entra na sessão', () => {
  it('1. regressão #159: A na 1ª e B na 3ª, por clique, entram na matriz e na sessão sem gravar de novo', async () => {
    await renderSession();
    await confirmByClick('A');
    await goTo(3);
    await confirmByClick('B');
    await goTo(2);

    answered(2);
    expect(matrix(1).className).toContain('bg-teal-100');
    expect(matrix(3).className).toContain('bg-teal-100');

    await finish();

    expect(saveSimuladoSessionMock).toHaveBeenCalledTimes(1);
    expect(savedAnswers()).toEqual({
      q1: expect.objectContaining({ selectedOption: 'A', clientOpId: 'op-q1' }),
      q3: expect.objectContaining({ selectedOption: 'B', clientOpId: 'op-q3' }),
    });
    expect(recordAnswerMock).toHaveBeenCalledTimes(2);
    expect(matrix(1).className).toContain('bg-emerald-600');
    expect(matrix(2).className).not.toMatch(/emerald|rose/);
    expect(matrix(3).className).toContain('bg-rose-600');
  });

  it('2. histórico com as 3 respondidas: chegam destravadas, com o favorito, e só a confirmada agora entra', async () => {
    getAnswersMock.mockResolvedValue({ q1: historyRecord('q1'), q2: historyRecord('q2'), q3: historyRecord('q3') });
    await renderSession();
    for (const n of [1, 2, 3]) {
      await goTo(n);
      expect(confirmButton()).not.toBeNull();
      expect(LETTERS.some(isMarked)).toBe(false);
      expect(screen.queryByText(/Gabarito de/)).toBeNull();
      const bookmark = screen.getByTitle('Favoritar questão') as HTMLButtonElement;
      expect(bookmark.disabled).toBe(false);
      expect(bookmark.className.includes('text-rose-600')).toBe(n === 2);
    }
    answered(0);

    await goTo(2);
    await confirmByClick('C');
    await finish();
    expect(Object.keys(savedAnswers())).toEqual(['q2']);
    expect(recordAnswerMock).toHaveBeenCalledTimes(1);
  });

  it('3. só marcar, por clique ou tecla, fica fora; letra + Enter e número + Enter, sem mouse em cima, entram', async () => {
    await renderSession();
    fireEvent.click(option('A'));
    await goTo(2);
    fireEvent.keyDown(window, { key: 'b' });
    expect(isMarked('B')).toBe(true);
    answered(0);

    await finish();
    expect(savedAnswers()).toEqual({});
    expect(recordAnswerMock).not.toHaveBeenCalled();

    cleanup();
    saveSimuladoSessionMock.mockClear();
    await renderSession();
    fireEvent.keyDown(window, { key: 'c' });
    fireEvent.keyDown(window, { key: 'Enter' });
    await settle();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await settle();
    fireEvent.keyDown(window, { key: '2' });
    expect(isMarked('B')).toBe(true);
    fireEvent.keyDown(window, { key: 'Enter' });
    await settle();
    answered(2);
    await finish();
    expect(savedAnswers()).toEqual({
      q1: expect.objectContaining({ selectedOption: 'C', clientOpId: 'op-q1' }),
      q2: expect.objectContaining({ selectedOption: 'B', clientOpId: 'op-q2' }),
    });
    expect(recordAnswerMock).toHaveBeenCalledTimes(2);
  });

  it('3b. o Enter age uma vez só: confirma a letra digitada mesmo com o foco em outro lugar, e não aciona a seguinte', async () => {
    await renderSession();
    // O dedo ou o mouse deixou o foco na alternativa A; a pessoa digita B.
    fireEvent.click(option('A'));
    option('A').focus();
    fireEvent.keyDown(document.activeElement!, { key: 'b' });
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' });
    await settle();
    expect(recordAnswerMock).toHaveBeenCalledTimes(1);
    expect(recordAnswerMock).toHaveBeenCalledWith(expect.objectContaining({ questionId: 'q1', selectedOption: 'B' }));

    // Enter num botão é do botão: não confirma a alternativa marcada.
    await goTo(2);
    fireEvent.click(option('D'));
    const next = screen.getByRole('button', { name: 'Próxima Questão' });
    next.focus();
    expect(fireEvent.keyDown(next, { key: 'Enter' })).toBe(true);
    expect(recordAnswerMock).toHaveBeenCalledTimes(1);

    // Com o foco na alternativa já marcada, Enter confirma; tecla presa, não.
    option('D').focus();
    fireEvent.keyDown(option('D'), { key: 'Enter', repeat: true });
    expect(recordAnswerMock).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(option('D'), { key: 'Enter' });
    await settle();
    expect(recordAnswerMock).toHaveBeenCalledTimes(2);
  });

  it('4. sem conexão: pendente fica travada ao voltar, não grava de novo e entra com a tentativa pendente', async () => {
    getAnswersMock.mockRejectedValue(new Error('Failed to fetch'));
    recordAnswerMock.mockImplementation(({ questionId }) => Promise.resolve(pending(questionId)));
    saveSimuladoSessionMock.mockResolvedValue({ status: 'pending', clientOpId: 'sim-op' });
    await renderSession();
    await confirmByClick('A');
    await goTo(2);
    expect(confirmButton()).not.toBeNull();
    await goTo(1);

    const locked = screen.getByRole('button', { name: 'Correção pendente' }) as HTMLButtonElement;
    expect(locked.disabled).toBe(true);
    expect(screen.getByText(/Resposta guardada\. Aguardando o servidor/)).toBeTruthy();
    fireEvent.click(option('B'));
    fireEvent.click(locked);
    fireEvent.keyDown(window, { key: 'Enter' });
    await settle();
    expect(isMarked('A')).toBe(true);
    expect(recordAnswerMock).toHaveBeenCalledTimes(1);

    await finish();
    expect(savedAnswers()).toEqual({ q1: expect.objectContaining({ selectedOption: 'A', clientOpId: 'op-q1' }) });
    expect(recordAnswerMock).toHaveBeenCalledTimes(1);
  });

  it('4b. o gabarito que chega com o cartão em outra questão aparece ao voltar', async () => {
    recordAnswerMock.mockImplementation(({ questionId }) => Promise.resolve(pending(questionId)));
    await renderSession();
    await confirmByClick('A');
    await goTo(2);
    expect(await deliver('local-q1', { status: 'confirmed', review: review('q1', true) })).toBe(1);
    expect(screen.queryByText('Gabarito de q1')).toBeNull();
    await goTo(1);
    expect(screen.getByText('Gabarito de q1')).toBeTruthy();
    expect(confirmButton()).toBeNull();
    answered(1);
  });

  it('5. recusa que chega com o cartão em outra questão: sai da contagem e pode confirmar de novo', async () => {
    recordAnswerMock.mockResolvedValueOnce(pending('q1'));
    await renderSession();
    await confirmByClick('A');
    answered(1);
    await goTo(2);
    fireEvent.click(option('C'));
    expect(await deliver('local-q1', { status: 'failed', errorKind: 'validation' })).toBe(1);

    answered(0);
    expect(matrix(1).className).not.toContain('bg-teal-100');
    expect(isMarked('C')).toBe(true);
    expect(confirmButton()!.disabled).toBe(false);
    expect(screen.queryByText(/Gabarito de/)).toBeNull();

    await goTo(1);
    recordAnswerMock.mockResolvedValueOnce({ ...confirmed('q1'), clientOpId: 'local-q1-2', serverClientOpId: 'op-q1-2' });
    await confirmByClick('B');
    answered(1);
    await finish();
    expect(savedAnswers()).toEqual({ q1: expect.objectContaining({ selectedOption: 'B', clientOpId: 'op-q1-2' }) });
  });

  it('6. recusa depois de finalizar: o resultado vira falha e a resposta não some da sessão', async () => {
    recordAnswerMock.mockResolvedValue(pending('q1'));
    saveSimuladoSessionMock.mockResolvedValue({ status: 'pending', clientOpId: 'sim-op' });
    await renderSession();
    await confirmByClick('A');
    await finish();
    expect(screen.getByText('A nota aparecerá quando o servidor confirmar as respostas.')).toBeTruthy();

    await deliver('local-q1', { status: 'failed', errorKind: 'validation' });
    await settle();
    expect(screen.getByText('Falha na correção')).toBeTruthy();
    expect(screen.queryByText('A nota aparecerá quando o servidor confirmar as respostas.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Correção pendente' })).toBeNull();
    answered(1);
  });

  it('7. finalizar com a confirmação em voo espera o envio, com o botão desabilitado, e grava uma sessão só', async () => {
    let resolveSend!: (value: unknown) => void;
    recordAnswerMock.mockReturnValue(new Promise((resolve) => { resolveSend = resolve; }));
    await renderSession();
    fireEvent.click(option('A'));
    const confirm = confirmButton()!;
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(screen.getByRole('button', { name: 'Corrigindo…' })).toBeTruthy();

    const button = finishButton();
    fireEvent.click(button);
    fireEvent.click(button);
    await settle();
    expect(finishButton().disabled).toBe(true);
    expect(saveSimuladoSessionMock).not.toHaveBeenCalled();

    await act(async () => resolveSend(confirmed('q1')));
    await settle();
    expect(saveSimuladoSessionMock).toHaveBeenCalledTimes(1);
    expect(savedAnswers()).toEqual({ q1: expect.objectContaining({ selectedOption: 'A', clientOpId: 'op-q1' }) });
    expect(recordAnswerMock).toHaveBeenCalledTimes(1);
  });

  it('7b. o envio em voo que é recusado não vira erro calado: a sessão não fecha e dá para confirmar de novo', async () => {
    let resolveSend!: (value: unknown) => void;
    recordAnswerMock.mockReturnValueOnce(new Promise((resolve) => { resolveSend = resolve; }));
    await renderSession();
    fireEvent.click(option('A'));
    fireEvent.click(confirmButton()!);
    fireEvent.click(finishButton());
    await act(async () => resolveSend({ ...pending('q1'), status: 'failed', errorKind: 'validation' }));
    await settle();
    expect(saveSimuladoSessionMock).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toBeTruthy();
    answered(0);

    fireEvent.click(confirmButton()!);
    await settle();
    await finish();
    expect(Object.keys(savedAnswers())).toEqual(['q1']);
  });

  it('7c. se gravar a sessão falhar, finalizar de novo usa a mesma tentativa', async () => {
    saveSimuladoSessionMock.mockRejectedValueOnce(new Error('rede caiu'));
    await renderSession();
    await confirmByClick('A');
    await finish();
    expect(screen.getByRole('alert')).toBeTruthy();
    await finish();
    expect(saveSimuladoSessionMock).toHaveBeenCalledTimes(2);
    expect(saveSimuladoSessionMock.mock.calls[1][0].answers.q1.clientOpId).toBe('op-q1');
    expect(recordAnswerMock).toHaveBeenCalledTimes(1);
  });

  it('9. o risco é de cada questão e continua ao voltar', async () => {
    await renderSession();
    fireEvent.click(option('C').querySelector('button')!);
    expect(isStruck('C')).toBe(true);
    await goTo(2);
    expect(LETTERS.some(isStruck)).toBe(false);
    await goTo(1);
    expect(LETTERS.filter(isStruck)).toEqual(['C']);
  });
});

describe('HIGIA-4 — atalhos com Ctrl, Cmd e Alt', () => {
  it.each([
    ['Estudos', false],
    ['Prova', true],
  ])('8. Modo %s: o atalho do navegador passa intacto e C sozinha marca C', async (_name, isExamMode) => {
    await renderSession({ isExamMode });
    // Mouse em cima: liga também o ouvinte do cartão no Modo Prova.
    fireEvent.mouseEnter(document.querySelector('#question-q1')!);
    for (const modifier of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
      expect(fireEvent.keyDown(window, { key: 'c', ...modifier })).toBe(true);
      expect(fireEvent.keyDown(window, { key: '3', ...modifier })).toBe(true);
    }
    answered(0);
    expect(LETTERS.some(isMarked)).toBe(false);

    fireEvent.keyDown(window, { key: 'c' });
    if (!isExamMode) {
      expect(LETTERS.filter(isMarked)).toEqual(['C']);
      fireEvent.keyDown(window, { key: 'Enter' });
      await settle();
    }
    answered(1);
    await finish();
    expect(savedAnswers()).toEqual({ q1: expect.objectContaining({ selectedOption: 'C' }) });
  });
});

describe('HIGIA-4 — rascunho', () => {
  it('a tentativa confirmada e a pendente voltam do rascunho, e a correção ainda chega', async () => {
    recordAnswerMock.mockResolvedValueOnce(confirmed('q1')).mockResolvedValueOnce(pending('q2'));
    const view = await renderSession();
    await confirmByClick('A');
    await goTo(2);
    await confirmByClick('B');
    view.unmount();
    expect(correctionListeners.get('local-q2')!.size).toBe(0);

    await renderSession({ strict: true });
    answered(2);
    expect(screen.getByText('Gabarito de q1')).toBeTruthy();
    await goTo(2);
    expect(screen.getByRole('button', { name: 'Correção pendente' })).toBeTruthy();
    expect(await deliver('local-q2', { status: 'confirmed', review: review('q2', false) })).toBe(1);
    expect(screen.getAllByText('Gabarito de q2').length).toBeGreaterThan(0);

    await finish();
    expect(savedAnswers().q1.clientOpId).toBe('op-q1');
    expect(savedAnswers().q2.clientOpId).toBe('op-q2');
    expect(recordAnswerMock).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
  });

  it('rascunho antigo, só com a letra: no Modo Estudos volta sem resposta; no Modo Prova é lido como antes', async () => {
    localStorage.setItem(DRAFT_KEY, '{"q1":"A"}');
    const view = await renderSession();
    answered(0);
    expect(LETTERS.some(isMarked)).toBe(false);
    view.unmount();

    await renderSession({ isExamMode: true });
    answered(1);
    await finish();
    expect(savedAnswers()).toEqual({ q1: expect.objectContaining({ selectedOption: 'A', clientOpId: 'op-q1' }) });
  });
});

describe('HIGIA-4 — cartão fora do simulado', () => {
  it('10. com resposta no histórico segue travado e com o gabarito', async () => {
    getAnswersMock.mockResolvedValue({ q1: historyRecord('q1') });
    render(<QuestionCard question={questions[0]} onOpenCompendium={vi.fn()} />);
    await waitFor(() => expect(screen.getByText('Gabarito de q1')).toBeTruthy());
    expect(LETTERS.filter(isMarked)).toEqual(['D']);
    expect(confirmButton()).toBeNull();
    fireEvent.click(option('A'));
    expect(LETTERS.filter(isMarked)).toEqual(['D']);
  });
});
