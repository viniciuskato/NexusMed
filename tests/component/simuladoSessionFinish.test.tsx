import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Question, SimuladoConfig } from '../../src/types';

// ============================================================================
// Unidade 45-A, parte 1 (AUD-17 e o clique duplo em "Finalizar Prova" da
// AUD-18): o simulado não perde respostas.
//
// No Modo Prova, o cronômetro chamava a versão de `handleFinishExam` do
// primeiro render — com as respostas ainda vazias e o tempo inicial. Quando o
// tempo acabava, nenhuma resposta era gravada, a nota ficava 0 e o rascunho
// local era apagado. E "Finalizar Prova" só se desligava depois de gravar
// tudo: um segundo clique durante a gravação gravava tudo de novo.
// ============================================================================

const recordAnswerMock = vi.fn();
const saveSimuladoSessionMock = vi.fn();
const subscribeToCorrectionMock = vi.fn();
const subscribeToResultMock = vi.fn();

vi.mock('../../src/repositories/AnswersRepository', () => ({
  answersRepository: {
    recordAnswer: (...args: unknown[]) => recordAnswerMock(...args),
    getAnswers: vi.fn().mockResolvedValue({}),
    subscribeToCorrection: (...args: unknown[]) => subscribeToCorrectionMock(...args),
  },
}));
vi.mock('../../src/repositories/SimuladosRepository', () => ({
  simuladosRepository: {
    saveSimuladoSession: (...args: unknown[]) => saveSimuladoSessionMock(...args),
    subscribeToResult: (...args: unknown[]) => subscribeToResultMock(...args),
  },
}));
vi.mock('canvas-confetti', () => ({ default: vi.fn() }));
vi.mock('../../src/services/storage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/services/storage')>();
  return { ...actual, getStorageUser: () => 'user-test' };
});
// O cartão da questão não entra neste teste: a seleção é feita pelo atalho de
// teclado, que é tratado pelo próprio simulado.
vi.mock('../../src/components/questions/QuestionCard', () => ({
  QuestionCard: ({ question }: { question: { id: string } }) => <div data-testid={`card-${question.id}`} />,
}));

import { SimuladoSession } from '../../src/components/questions/SimuladoSession';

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
    clinicalVignette: `Vinheta ${id}`,
    questionStem: `Enunciado ${id}`,
    options: ['A', 'B', 'C', 'D'].map((letter) => ({ letter, text: `Alternativa ${letter}`, explanation: '' })),
    generalCommentary: '',
    highYieldSummary: '',
    tags: [],
  } as unknown as Question;
}

const questions = [question('q1'), question('q2')];

function config(overrides: Partial<SimuladoConfig> = {}): SimuladoConfig {
  return {
    id: 'sim-teste',
    name: 'Simulado de teste',
    disciplineIds: [],
    themeIds: [],
    difficulties: [],
    cycles: [],
    onlyMistakes: false,
    questionCount: 2,
    timeLimitMinutes: 1,
    isExamMode: true,
    ...overrides,
  };
}

function renderSession(cfg: SimuladoConfig) {
  return render(
    <SimuladoSession
      config={cfg}
      questions={questions}
      disciplines={[]}
      themes={[]}
      onFinishSession={vi.fn()}
      onOpenCompendium={vi.fn()}
    />
  );
}

const review = (isCorrect: boolean) => ({ isCorrect, correctOption: 'A', options: [], generalCommentary: '' });
const confirmed = (isCorrect: boolean, clientOpId = 'answer-op') => ({
  status: 'confirmed' as const,
  clientOpId,
  serverClientOpId: clientOpId,
  review: review(isCorrect),
});
const savedResult = (score = 50) => ({
  status: 'confirmed' as const,
  clientOpId: 'simulation-op',
  result: { score, correctCount: Math.round((score / 100) * questions.length), totalCount: questions.length },
});

beforeEach(() => {
  localStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
  saveSimuladoSessionMock.mockResolvedValue(savedResult());
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('45-A — tempo esgotado no Modo Prova', () => {
  it('grava as respostas marcadas, e a nota e o tempo correspondem a elas', async () => {
    vi.useFakeTimers();
    recordAnswerMock.mockResolvedValue(confirmed(true));
    renderSession(config());

    // Marca "A" na primeira questão (atalho de teclado do simulado).
    fireEvent.keyDown(window, { key: 'A' });
    expect(screen.getByText(/1 respondidas/)).toBeTruthy();

    // O tempo de 1 minuto acaba.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(61_000);
    });

    expect(recordAnswerMock).toHaveBeenCalledTimes(1);
    expect(recordAnswerMock).toHaveBeenCalledWith(expect.objectContaining({ questionId: 'q1', selectedOption: 'A' }));
    expect(saveSimuladoSessionMock).toHaveBeenCalledTimes(1);
    const saved = saveSimuladoSessionMock.mock.calls[0][0];
    expect(saved.answers).toEqual({ q1: expect.objectContaining({ selectedOption: 'A' }) });
    expect(saved.score).toBeUndefined(); // a nota não é mais aceita do cliente
    expect(saved.answers.q1.clientOpId).toBe('answer-op');
    expect(saved.totalTimeSeconds).toBe(60);
  });
});

describe('45-A — "Finalizar Prova" grava uma vez só', () => {
  it('clicar duas vezes durante a gravação não grava de novo, e o botão fica desativado enquanto grava', async () => {
    let resolveRecord: (v: ReturnType<typeof review>) => void = () => undefined;
    recordAnswerMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRecord = (value) => resolve(confirmed(value.isCorrect));
        })
    );
    renderSession(config({ timeLimitMinutes: 30 }));
    fireEvent.keyDown(window, { key: 'B' });

    const finish = screen.getByRole('button', { name: /Finalizar Prova/ }) as HTMLButtonElement;
    fireEvent.click(finish);
    fireEvent.click(finish);

    const busy = screen.getByRole('button', { name: /Gravando|Finalizar Prova/ }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    expect(recordAnswerMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveRecord(review(false));
    });

    expect(saveSimuladoSessionMock).toHaveBeenCalledTimes(1);
    expect(recordAnswerMock).toHaveBeenCalledTimes(1);
  });

  it('se a gravação falhar, o rascunho fica e dá para tentar de novo', async () => {
    recordAnswerMock.mockRejectedValueOnce(new Error('rede caiu')).mockResolvedValue(confirmed(true));
    renderSession(config({ timeLimitMinutes: 30 }));
    fireEvent.keyDown(window, { key: 'C' });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Finalizar Prova/ }));
    });
    expect(saveSimuladoSessionMock).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toMatch(/Não foi possível gravar a prova/);

    const retry = screen.getByRole('button', { name: /Finalizar Prova/ }) as HTMLButtonElement;
    expect(retry.disabled).toBe(false);
    await act(async () => {
      fireEvent.click(retry);
    });
    expect(saveSimuladoSessionMock).toHaveBeenCalledTimes(1);
    expect(saveSimuladoSessionMock.mock.calls[0][0].answers).toEqual({ q1: expect.objectContaining({ selectedOption: 'C' }) });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('sem resposta do servidor, mostra correção pendente e nunca exibe nota zero', async () => {
    recordAnswerMock.mockResolvedValue({
      status: 'pending',
      clientOpId: 'answer-pending',
      serverClientOpId: 'answer-pending',
    });
    saveSimuladoSessionMock.mockResolvedValue({ status: 'pending', clientOpId: 'simulation-pending' });
    subscribeToCorrectionMock.mockReturnValue(vi.fn());
    subscribeToResultMock.mockReturnValue(vi.fn());
    renderSession(config({ timeLimitMinutes: 30 }));
    fireEvent.keyDown(window, { key: 'A' });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Finalizar Prova/ }));
    });

    expect(screen.getByText(/correção pendente/i)).toBeTruthy();
    expect(screen.queryByText('0%')).toBeNull();
    expect(subscribeToCorrectionMock).toHaveBeenCalledWith('answer-pending', expect.any(Function));
    expect(subscribeToResultMock).toHaveBeenCalledWith('simulation-pending', expect.any(Function));
  });

  it('falha definitiva do simulado é informada como falha e preserva o rascunho', async () => {
    recordAnswerMock.mockResolvedValue(confirmed(true));
    saveSimuladoSessionMock.mockResolvedValue({
      status: 'failed',
      clientOpId: 'simulation-failed',
      errorKind: 'validation',
    });
    subscribeToResultMock.mockReturnValue(vi.fn());
    renderSession(config({ timeLimitMinutes: 30 }));
    fireEvent.keyDown(window, { key: 'A' });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Finalizar Prova/ }));
    });

    expect(screen.getByText(/falha na correção/i)).toBeTruthy();
    expect(screen.queryByText(/correção pendente/i)).toBeNull();
    expect(localStorage.getItem('synapse_user-test_simulado_draft_sim-teste')).toContain('"q1":"A"');
    expect(subscribeToResultMock).toHaveBeenCalledWith('simulation-failed', expect.any(Function));
  });

  it('resultado pendente que termina em falha troca o estado visível sem apagar o rascunho', async () => {
    let onResult!: (outcome: { status: 'failed'; errorKind: 'schema' }) => void;
    recordAnswerMock.mockResolvedValue(confirmed(true));
    saveSimuladoSessionMock.mockResolvedValue({ status: 'pending', clientOpId: 'simulation-pending-failed' });
    subscribeToResultMock.mockImplementation((_opId: string, callback: typeof onResult) => {
      onResult = callback;
      return vi.fn();
    });
    renderSession(config({ timeLimitMinutes: 30 }));
    fireEvent.keyDown(window, { key: 'A' });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Finalizar Prova/ }));
    });
    expect(screen.getByText(/correção pendente/i)).toBeTruthy();

    await act(async () => onResult({ status: 'failed', errorKind: 'schema' }));

    expect(screen.getByText(/falha na correção/i)).toBeTruthy();
    expect(localStorage.getItem('synapse_user-test_simulado_draft_sim-teste')).toContain('"q1":"A"');
  });
});
