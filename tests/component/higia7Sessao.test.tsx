import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Question, QuestionReviewResult, SimuladoConfig } from '../../src/types';

// ============================================================================
// HIGIA-7 (NexusMed#160): simulado terminado não grava mais resposta, mostra a
// nota no topo, e a alternativa tocada no Modo Prova acende na hora.
//
// SimuladoSession e QuestionCard são os reais: o defeito morava entre os dois.
// As saídas do simulado estão em higia7App.test.tsx.
// ============================================================================

type Outcome = { status: 'confirmed'; review: QuestionReviewResult } | { status: 'failed'; errorKind: 'validation' };

const recordAnswerMock = vi.fn();
const getAnswersMock = vi.fn();
const setBookmarkMock = vi.fn();
const saveMock = vi.fn();
const celebrar = vi.fn();
const correctionListeners = new Map<string, Set<(outcome: Outcome) => void>>();
let resultListener: ((outcome: unknown) => void) | null = null;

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
    saveSimuladoSession: (...args: unknown[]) => saveMock(...args),
    subscribeToResult: (_opId: string, listener: (outcome: unknown) => void) => {
      resultListener = listener;
      return () => undefined;
    },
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
    getBookmarks: async () => ({ questions: [], compendiums: [], flashcards: [] }),
    setBookmark: (...args: unknown[]) => setBookmarkMock(...args),
  },
}));
vi.mock('../../src/repositories/QuestionReactionsRepository', () => ({
  questionReactionsRepository: { getMyReaction: async () => null },
}));
vi.mock('../../src/components/feedback/ContextualFeedbackPopover', () => ({ ContextualFeedbackPopover: () => null }));
vi.mock('../../src/services/celebracao', () => ({
  triggerCelebration: () => celebrar(),
  CELEBRATION_STREAK_LENGTH: 1,
}));
vi.mock('canvas-confetti', () => ({ default: vi.fn() }));
vi.mock('../../src/services/storage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/services/storage')>();
  return { ...actual, getStorageUser: () => 'user-test' };
});

const { SimuladoSession } = await import('../../src/components/questions/SimuladoSession');

const LETTERS = ['A', 'B', 'C', 'D'];
const SEM_RESPOSTA = 'Você não respondeu esta questão. O gabarito aparece quando você a responder em Questões.';
const NAO_CORRIGIDA = 'Esta resposta ainda não foi corrigida. Use “Tentar novamente” no indicador de sincronização.';
const PENDENTE = 'Resposta guardada. Aguardando o servidor confirmar o gabarito.';
const AVISO_DO_CARTAO = /Resposta correta! Excelente|Resposta incorreta\. Questão catalogada/;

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
const questoes = (n: number) => Array.from({ length: n }, (_, i) => question(`q${i + 1}`));

function review(questionId: string, isCorrect: boolean): QuestionReviewResult {
  return {
    isCorrect,
    correctOptionId: 'A',
    generalCommentary: `Gabarito de ${questionId}`,
    highYieldSummary: '',
    options: LETTERS.map((letter) => ({
      optionId: letter,
      letter,
      isCorrect: letter === 'A',
      explanation: `Explicação ${letter} de ${questionId}`,
    })),
    references: [],
  };
}

function config(isExamMode: boolean, extra: Partial<SimuladoConfig> = {}): SimuladoConfig {
  return {
    id: 'sim-h7',
    name: 'Simulado de teste',
    disciplineIds: [],
    themeIds: [],
    difficulties: [],
    cycles: [],
    onlyMistakes: false,
    questionCount: 3,
    timeLimitMinutes: 30,
    isExamMode,
    ...extra,
  };
}

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));

async function abrir(isExamMode: boolean, { total = 3, pedidas }: { total?: number; pedidas?: number } = {}) {
  const view = render(
    <SimuladoSession
      config={config(isExamMode)}
      questions={questoes(total)}
      requestedCount={pedidas}
      eligibleCount={total}
      disciplines={[]}
      themes={[]}
      onFinishSession={vi.fn()}
      onOpenCompendium={vi.fn()}
    />
  );
  await settle();
  return view;
}

const option = (letter: string) => screen.getByText(`Alternativa ${letter}`).closest('[role="button"]') as HTMLElement;
const marcadas = () => LETTERS.filter((letter) => option(letter).getAttribute('aria-pressed') === 'true');
const matrix = (n: number) => screen.getByRole('button', { name: String(n) });
const confirmButton = () => screen.queryByRole('button', { name: 'Confirmar Resposta' });
const respondidas = (n: number) => expect(screen.getByText(new RegExp(`• ${n} respondidas`))).toBeTruthy();
const cartao = () => document.querySelector('[data-answer-origin]') as HTMLElement;
const tituloDoQuadro = () => screen.getByRole('heading', { name: 'Resultado do Simulado' });

async function irPara(n: number) {
  fireEvent.click(matrix(n));
  await settle();
  expect(screen.getByText(`Enunciado q${n}`)).toBeTruthy();
}
async function confirmar(letter: string) {
  fireEvent.click(option(letter));
  fireEvent.click(confirmButton()!);
  await settle();
}
async function terminar() {
  fireEvent.click(screen.getByRole('button', { name: /Concluir Sessão|Finalizar Prova/ }));
  await settle();
}
async function entregar(opId: string, outcome: Outcome) {
  const listeners = [...(correctionListeners.get(opId) ?? [])];
  expect(listeners).toHaveLength(1);
  await act(async () => listeners.forEach((listener) => listener(outcome)));
}

/** Toque, letra, número e Enter, com o mouse em cima: nada marca nem grava. */
async function tentarResponder() {
  const antes = marcadas();
  const gravadas = recordAnswerMock.mock.calls.length;
  fireEvent.mouseEnter(cartao());
  fireEvent.click(option('C'));
  fireEvent.keyDown(option('D'), { key: 'Enter' });
  fireEvent.keyDown(window, { key: 'b' });
  fireEvent.keyDown(window, { key: '2' });
  fireEvent.keyDown(window, { key: 'Enter' });
  await settle();
  expect(marcadas()).toEqual(antes);
  expect(recordAnswerMock).toHaveBeenCalledTimes(gravadas);
}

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
const nota = (correctCount: number, totalCount: number) => ({
  status: 'confirmed' as const,
  clientOpId: 'sim-op',
  result: { score: Math.round((correctCount / totalCount) * 100), correctCount, totalCount },
});

const scrollTo = vi.fn();

beforeEach(() => {
  localStorage.clear();
  correctionListeners.clear();
  resultListener = null;
  celebrar.mockReset();
  scrollTo.mockReset();
  window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
  setBookmarkMock.mockReset().mockResolvedValue(true);
  getAnswersMock.mockReset().mockResolvedValue({});
  recordAnswerMock
    .mockReset()
    .mockImplementation(({ questionId, selectedOption }) => Promise.resolve(confirmed(questionId, selectedOption === 'A')));
  saveMock.mockReset().mockResolvedValue(nota(1, 3));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('HIGIA-7 — terminado não aceita mais resposta', () => {
  it('1. regressão #160, Modo Prova: com o mouse em cima, nada marca nem grava depois do fim, e o resultado aparece sem navegar', async () => {
    await abrir(true);
    fireEvent.mouseEnter(cartao());
    fireEvent.click(option('A'));
    await terminar();

    expect(screen.getByText('Gabarito de q1')).toBeTruthy();
    expect(screen.getByText('Explicação A de q1')).toBeTruthy();
    expect(screen.queryByText(AVISO_DO_CARTAO)).toBeNull();
    expect(celebrar).not.toHaveBeenCalled();

    for (const n of [1, 2, 3]) {
      await irPara(n);
      expect(confirmButton()).toBeNull();
      expect(marcadas()).toEqual(n === 1 ? ['A'] : []);
      await tentarResponder();
    }
    expect(recordAnswerMock).toHaveBeenCalledTimes(1);
    expect(saveMock).toHaveBeenCalledTimes(1);
  });

  it('2. regressão #160, Modo Estudos: a só marcada e a em branco ficam sem resposta e sem botão', async () => {
    await abrir(false);
    await confirmar('A');
    await irPara(2);
    fireEvent.click(option('B'));
    await terminar();

    for (const n of [2, 3]) {
      await irPara(n);
      expect(screen.getByText(SEM_RESPOSTA)).toBeTruthy();
      expect(confirmButton()).toBeNull();
      expect(marcadas()).toEqual([]);
      await tentarResponder();
    }
    expect(recordAnswerMock).toHaveBeenCalledTimes(1);
    respondidas(1);
  });

  it('3. regressão #160, Modo Prova em andamento: a tocada acende na hora, só ela, e volta acesa', async () => {
    await abrir(true);
    fireEvent.click(option('B'));
    expect(marcadas()).toEqual(['B']);
    expect(option('B').className).toContain('ring-teal-600');
    fireEvent.click(option('C'));
    expect(marcadas()).toEqual(['C']);
    fireEvent.keyDown(window, { key: '1' });
    expect(marcadas()).toEqual(['A']);
    fireEvent.keyDown(window, { key: 'd' });
    expect(marcadas()).toEqual(['D']);
    fireEvent.keyDown(window, { key: '1' });

    await irPara(2);
    expect(marcadas()).toEqual([]);
    await irPara(1);
    expect(marcadas()).toEqual(['A']);
  });

  it.each([['Prova', true], ['Estudos', false]])(
    '4. Modo %s: a questão que só tem resposta no histórico termina sem resposta, na tela em que está',
    async (_nome, isExamMode) => {
      getAnswersMock.mockResolvedValue({
        q2: { questionId: 'q2', selectedOption: 'D', isCorrect: false, timestamp: '2026-01-01T00:00:00Z', timeSpentSeconds: 45 },
      });
      await abrir(isExamMode);
      if (isExamMode) fireEvent.click(option('A'));
      else await confirmar('A');
      await irPara(2);
      await terminar();

      // Antes de navegar e depois de ir e voltar.
      for (const volta of [false, true]) {
        if (volta) {
          await irPara(3);
          await irPara(2);
        }
        expect(screen.getByText(SEM_RESPOSTA)).toBeTruthy();
        expect(marcadas()).toEqual([]);
        expect(screen.queryByText(/Gabarito de|Explicação/)).toBeNull();
      }
    }
  );

  it('5. Modo Prova sem conexão: marcada e travada, com um só "Correção pendente" na tela; o resultado chega sem navegar', async () => {
    recordAnswerMock.mockImplementation(({ questionId }) => Promise.resolve(pending(questionId)));
    saveMock.mockResolvedValue({ status: 'pending', clientOpId: 'sim-op' });
    await abrir(true);
    fireEvent.click(option('B'));
    await terminar();

    expect(marcadas()).toEqual(['B']);
    expect(screen.getByText(PENDENTE)).toBeTruthy();
    expect(screen.getAllByText('Correção pendente')).toHaveLength(1);
    expect(confirmButton()).toBeNull();
    await tentarResponder();

    await entregar('local-q1', { status: 'confirmed', review: review('q1', false) });
    await settle();
    expect(screen.getByText('Explicação B de q1')).toBeTruthy();
    expect(screen.queryByText(PENDENTE)).toBeNull();
    expect(marcadas()).toEqual(['B']);
    expect(screen.queryByText(AVISO_DO_CARTAO)).toBeNull();
  });

  it.each([['Prova', true], ['Estudos', false]])(
    '6. Modo %s: a correção que falha depois do fim deixa a alternativa marcada, com a frase de falha e sem botão',
    async (_nome, isExamMode) => {
      recordAnswerMock.mockImplementation(({ questionId }) => Promise.resolve(pending(questionId)));
      saveMock.mockResolvedValue({ status: 'pending', clientOpId: 'sim-op' });
      await abrir(isExamMode);
      if (isExamMode) fireEvent.click(option('B'));
      else await confirmar('B');
      await terminar();
      await entregar('local-q1', { status: 'failed', errorKind: 'validation' });
      await settle();

      expect(marcadas()).toEqual(['B']);
      expect(screen.getByText(NAO_CORRIGIDA)).toBeTruthy();
      expect(confirmButton()).toBeNull();
      await tentarResponder();
      await irPara(2);
      expect(screen.getByText(SEM_RESPOSTA)).toBeTruthy();
    }
  );

  it('7. terminado: o favorito grava, riscar não existe, "Marcar:" sai e "Navegar:" fica e funciona', async () => {
    await abrir(false);
    expect(screen.getAllByTitle('Riscar alternativa')).toHaveLength(4);
    expect(screen.getByText('Marcar:')).toBeTruthy();
    await terminar();

    expect(screen.queryByTitle('Riscar alternativa')).toBeNull();
    expect(screen.queryByText('Marcar:')).toBeNull();
    expect(screen.queryByText('A-Z / 1-9')).toBeNull();
    expect(screen.getByText('Navegar:')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await settle();
    expect(screen.getByText('Enunciado q2')).toBeTruthy();
    // Alt+← é o voltar do navegador: o simulado não a segura.
    expect(fireEvent.keyDown(window, { key: 'ArrowLeft', altKey: true })).toBe(true);
    expect(screen.getByText('Enunciado q2')).toBeTruthy();

    fireEvent.click(screen.getByTitle('Favoritar questão'));
    await settle();
    expect(setBookmarkMock).toHaveBeenCalledWith('questions', 'q2', true);
  });

  it('8. falha ao gravar: o Modo Estudos fala em sessão; o Modo Prova diz o de hoje', async () => {
    saveMock.mockRejectedValue(new Error('rede caiu'));
    await abrir(false);
    await terminar();
    expect(screen.getByRole('alert').textContent).toBe(
      'Não foi possível gravar a sessão agora. O que você confirmou continua guardado neste aparelho — tente concluir de novo.'
    );
    cleanup();
    await abrir(true);
    await terminar();
    expect(screen.getByRole('alert').textContent).toBe(
      'Não foi possível gravar a prova agora. Suas respostas continuam guardadas neste aparelho — tente finalizar de novo.'
    );
  });

  it('8b. a prova que está sendo gravada não aceita troca: o que se vê depois é o que foi gravado', async () => {
    let gravar!: (value: unknown) => void;
    saveMock.mockReturnValue(new Promise((resolve) => { gravar = resolve; }));
    await abrir(true);
    fireEvent.click(option('A'));
    await terminar();
    expect(screen.getByRole('button', { name: 'Gravando…' })).toBeTruthy();
    fireEvent.click(option('C'));
    expect(marcadas()).toEqual(['A']);
    await irPara(2);
    fireEvent.click(option('C'));
    await act(async () => gravar(nota(1, 3)));
    await settle();
    expect(screen.getByText(SEM_RESPOSTA)).toBeTruthy();
    respondidas(1);
  });
});

describe('HIGIA-7 — a nota no topo', () => {
  const ERRADAS_2 = 'As 2 erradas foram para o caderno de erros.';
  const ERRADA_1 = 'A questão errada foi para o caderno de erros.';
  const BRANCO_1 = '1 sem resposta contou como erro na nota.';
  const BRANCO_2 = '2 sem resposta contaram como erro na nota.';
  const NENHUM = 'Nenhum erro para revisar.';
  const FRASES = [ERRADAS_2, ERRADA_1, BRANCO_1, BRANCO_2, NENHUM];

  const antesDe = (a: Node, b: Node) =>
    Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  function quadroVemPrimeiro() {
    const matriz = screen.getByRole('heading', { name: 'Matriz de Questões' });
    expect(antesDe(screen.getByRole('heading', { name: 'Simulado de teste' }), tituloDoQuadro())).toBe(true);
    expect(antesDe(tituloDoQuadro(), matriz)).toBe(true);
    expect(antesDe(tituloDoQuadro(), cartao())).toBe(true);
    // Fora da grade de matriz e questão: a largura toda.
    expect(tituloDoQuadro().closest('.grid')).toBeNull();
    expect(matriz.closest('.grid')).not.toBeNull();
  }

  it.each([
    ['1 certa, 2 erradas, 1 em branco', ['A', 'B', 'B', null], '25%', [ERRADAS_2, BRANCO_1]],
    ['2 certas, 1 errada, 1 em branco', ['A', 'A', 'B', null], '50%', [ERRADA_1, BRANCO_1]],
    ['2 certas, 2 em branco', ['A', 'A', null, null], '50%', [BRANCO_2]],
    ['3 certas, 1 errada', ['A', 'A', 'A', 'B'], '75%', [ERRADA_1]],
    ['todas certas', ['A', 'A', 'A', 'A'], '100%', [NENHUM]],
  ])('9. %s: nota, contas e frases', async (_nome, letras, porcento, frases) => {
    const certas = letras.filter((l) => l === 'A').length;
    saveMock.mockResolvedValue(nota(certas, 4));
    await abrir(true, { total: 4 });
    for (const [i, letra] of letras.entries()) {
      await irPara(i + 1);
      if (letra) fireEvent.click(option(letra));
    }
    await terminar();

    quadroVemPrimeiro();
    expect(screen.getByText(porcento)).toBeTruthy();
    expect(screen.getByText(`Você acertou ${certas} de 4 questões`)).toBeTruthy();
    for (const frase of FRASES) {
      if (frases.includes(frase)) expect(screen.getByText(frase)).toBeTruthy();
      else expect(screen.queryByText(frase)).toBeNull();
    }
    expect(screen.getByRole('button', { name: 'Voltar ao Início' })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/amanhã|Painel Geral/);
  });

  it('9b. em pendente e em falha o quadro também vem primeiro, com os textos de hoje', async () => {
    saveMock.mockResolvedValue({ status: 'pending', clientOpId: 'sim-op' });
    await abrir(true);
    await terminar();
    quadroVemPrimeiro();
    expect(screen.getByText('A nota aparecerá quando o servidor confirmar as respostas.')).toBeTruthy();
    expect(screen.getByText('Nenhuma resposta será tratada como erro antes da confirmação.')).toBeTruthy();

    await act(async () => resultListener!({ status: 'failed', errorKind: 'validation' }));
    quadroVemPrimeiro();
    expect(screen.getByText('Falha na correção')).toBeTruthy();
    expect(screen.getByText('A nota não será exibida até o servidor confirmar todas as tentativas.')).toBeTruthy();
    for (const frase of FRASES) expect(screen.queryByText(frase)).toBeNull();
  });

  it('10. finalizar pelo botão leva ao topo e ao título; a nota que chega depois não move nada', async () => {
    saveMock.mockResolvedValue({ status: 'pending', clientOpId: 'sim-op' });
    await abrir(true);
    fireEvent.click(option('A'));
    expect(scrollTo).not.toHaveBeenCalled();
    await terminar();
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    expect(document.activeElement).toBe(tituloDoQuadro());

    await irPara(3);
    matrix(3).focus();
    await act(async () => resultListener!({ status: 'confirmed', result: nota(1, 3).result }));
    expect(screen.getByText('33%')).toBeTruthy();
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(matrix(3));
    expect(screen.getByText('Enunciado q3')).toBeTruthy();
  });

  it('10b. o fim do tempo também leva ao topo e ao título', async () => {
    vi.useFakeTimers();
    render(
      <SimuladoSession
        config={config(true, { timeLimitMinutes: 1 })}
        questions={questoes(3)}
        disciplines={[]}
        themes={[]}
        onFinishSession={vi.fn()}
        onOpenCompendium={vi.fn()}
      />
    );
    fireEvent.click(option('A'));
    await act(async () => void (await vi.advanceTimersByTimeAsync(61_000)));
    expect(saveMock).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    expect(document.activeElement).toBe(tituloDoQuadro());
  });

  it('21b. a dica da matriz só aparece depois do fim, e o aviso de quantidade vem depois do quadro', async () => {
    const DICA = 'Toque num número para ver a questão.';
    await abrir(true, { pedidas: 5 });
    expect(screen.queryByText(DICA)).toBeNull();
    await terminar();
    const matriz = screen.getByRole('heading', { name: 'Matriz de Questões' });
    expect(within(matriz.parentElement!).getByText(DICA)).toBe(matriz.nextElementSibling);
    expect(screen.getAllByText(DICA)).toHaveLength(1);
    expect(antesDe(tituloDoQuadro(), screen.getByText(/Você pediu 5 questões/))).toBe(true);
  });
});
