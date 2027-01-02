import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import type { ErrorLogItem, Question, QuestionAttemptSummary, QuestionReviewResult } from '../../src/types';

// HIGIA-11b: a linha que diz quando a questão volta, no cartão avulso, e a limpeza do cartão que sai da tela.
// Cartão e agenda reais; repositórios falsos. Relógio: 10/01/2027, 12h, São Paulo.

const fusoOriginal = process.env.TZ;
process.env.TZ = 'America/Sao_Paulo';
afterAll(() => {
  if (fusoOriginal === undefined) delete process.env.TZ;
  else process.env.TZ = fusoOriginal;
});

const h = vi.hoisted(() => ({
  tentativas: [] as unknown[],
  caderno: [] as unknown[],
  repositorio: {} as Record<string, unknown>,
  ouvintes: new Map<string, (c: unknown) => void>(),
  confete: vi.fn(),
}));
vi.mock('../../src/repositories/AnswersRepository', () => ({ answersRepository: h.repositorio }));
vi.mock('../../src/repositories/ErrorNotebookRepository', () => ({
  errorNotebookRepository: { getErrorLogs: async () => h.caderno },
}));
vi.mock('../../src/repositories/BookmarksRepository', () => ({
  bookmarksRepository: { getBookmarks: async () => ({ questions: [], compendiums: [], flashcards: [] }) },
}));
vi.mock('../../src/repositories/QuestionReactionsRepository', () => ({
  questionReactionsRepository: { getMyReaction: async () => null },
}));
vi.mock('../../src/repositories/QuestionsRepository', () => ({ questionsRepository: { getQuestionReview: vi.fn() } }));
vi.mock('../../src/repositories/QuestionSealRepository', () => ({ questionSealsRepository: { getSeal: async () => null } }));
vi.mock('../../src/components/feedback/ContextualFeedbackPopover', () => ({ ContextualFeedbackPopover: () => null }));
vi.mock('canvas-confetti', () => ({ default: h.confete }));
const { QuestionCard } = await import('../../src/components/questions/QuestionCard');

const questao = {
  id: 'q', disciplineId: 'd', themeId: 't', compendiumRefId: '', institution: 'USP', year: 2024, clinicalVignette: '',
  questionStem: 'Enunciado', generalCommentary: '', highYieldSummary: '', tags: [],
  options: ['A', 'B'].map((letter) => ({ letter, text: `Alternativa ${letter}`, explanation: '' })),
} as unknown as Question;
const review = (isCorrect: boolean) =>
  ({
    isCorrect, correctOptionId: 'B', generalCommentary: 'Comentario', highYieldSummary: '', references: [],
    options: ['A', 'B'].map((letter) => ({ optionId: letter, letter, isCorrect: letter === 'B', explanation: '' })),
  }) as QuestionReviewResult;

const em = (dia: number) => `2027-01-${String(dia).padStart(2, '0')}T12:00:00.000Z`;
type Passado = [dia: number, certa: boolean][];
function preparar(passado: Passado, aMao = false) {
  h.tentativas = passado.map(([dia, isCorrect]) => ({ questionId: 'q', isCorrect, timestamp: em(dia) }) as QuestionAttemptSummary);
  h.caderno = passado.filter(([, certa]) => !certa).map(([dia]) => ({ questionId: 'q', timestamp: em(dia), resolved: aMao }) as ErrorLogItem);
}
const servidor = async ({ selectedOption, answerStrategy }: { selectedOption: string; answerStrategy?: 'guess' }) => {
  const isCorrect = selectedOption === 'B';
  const timestamp = new Date().toISOString();
  h.tentativas = [...h.tentativas, { questionId: 'q', isCorrect, timestamp, answerStrategy }];
  if (!isCorrect) h.caderno = [{ questionId: 'q', timestamp, resolved: false }, ...h.caderno];
  return { status: 'confirmed', clientOpId: 'op', review: review(isCorrect) };
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-10T15:00:00.000Z') });
  h.ouvintes.clear();
  h.confete.mockClear();
  preparar([]);
  for (const k of Object.keys(h.repositorio)) delete h.repositorio[k];
  Object.assign(h.repositorio, {
    getAnswers: async () => ({}),
    getAttempts: async () => h.tentativas,
    recordAnswer: servidor,
    subscribeToCorrection: (id: string, f: (c: unknown) => void) => {
      h.ouvintes.set(id, f);
      return () => h.ouvintes.delete(id);
    },
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const assentar = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
const cartao = (extra: Partial<React.ComponentProps<typeof QuestionCard>> = {}) =>
  render(<QuestionCard question={questao} onOpenCompendium={() => {}} blind {...extra} />);
async function responder(certa: boolean, chute = false) {
  await assentar();
  fireEvent.click(screen.getByText(`Alternativa ${certa ? 'B' : 'A'}`));
  if (chute) fireEvent.click(screen.getByRole('checkbox', { name: 'Foi no chute' }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar Resposta' }));
  await assentar();
}
const LINHA = /Ela volta|Ainda não era o dia|saiu da fila/;
const linha = () => screen.queryByText(LINHA)?.textContent ?? null;
const resultado = () => screen.queryByText('Comentario') !== null;

const AMANHA = 'Ela volta a partir de amanhã.';
const G: Passado = [[10, false]];
const E: Passado = [[9, false], [10, true]];
const Z: Passado = [[1, false], [2, true], [4, true]];
const Y: Passado = [...Z, [9, true]];
const X: Passado = [[1, false]];

describe('HIGIA-11b — quando ela volta', () => {
  it.each<[string, Passado, { aMao?: boolean; certa: boolean; chute?: boolean }, string | null]>([
    ['G certa', G, { certa: true }, 'Ainda não era o dia dela: continua marcada para 11/01.'],
    ['E certa', E, { certa: true }, 'Ainda não era o dia dela: continua marcada para 12/01.'],
    ['Z certa', Z, { certa: true }, 'Dominada: saiu da fila.'],
    ['Y certa', Y, { certa: true }, null],
    ['Y certa no chute', Y, { certa: true, chute: true }, AMANHA],
    ['G certa no chute', G, { certa: true, chute: true }, AMANHA],
    ['X certa', X, { aMao: true, certa: true }, null],
    ['X certa no chute', X, { aMao: true, certa: true, chute: true }, null],
    ['X errada', X, { aMao: true, certa: false }, AMANHA],
    ['nunca respondida, certa', [], { certa: true }, null],
    ['errada com chute', [], { certa: false, chute: true }, AMANHA],
    ['na vez, 1º acerto', [[8, false]], { certa: true }, 'Ela volta a partir de 12/01, daqui a 2 dias.'],
    ['na vez, 2º acerto', [[5, false], [6, true]], { certa: true }, 'Ela volta a partir de 15/01, daqui a 5 dias.'],
  ])('7. %s', async (_n, passado, { aMao, certa, chute }, esperada) => {
    preparar(passado, aMao);
    cartao();
    await responder(certa, chute);
    expect(resultado()).toBe(true);
    expect(linha()).toBe(esperada);
  });

  it.each([
    ['rejeita', () => Object.assign(h.repositorio, { getAttempts: async () => Promise.reject(new Error('x')) })],
    ['não existe', () => delete h.repositorio.getAttempts],
  ])('9. a releitura que %s não derruba o acerto, e o erro tem a linha', async (_n, quebrar) => {
    const soltos: unknown[] = [];
    const ouvir = (e: unknown) => void soltos.push(e);
    process.on('unhandledRejection', ouvir);
    for (const certa of [true, false]) {
      preparar([[8, false]]);
      quebrar();
      cartao();
      await responder(certa);
      expect(resultado()).toBe(true);
      expect(linha()).toBe(certa ? null : AMANHA);
      cleanup();
    }
    process.off('unhandledRejection', ouvir);
    expect(soltos).toEqual([]);
  });

  it.each([['Prova'], ['Estudos']])('9b. no simulado, Modo %s, nunca há linha', async (modo) => {
    preparar([[8, false]]);
    for (const certa of [true, false]) {
      cartao({
        blind: false,
        isExamMode: modo === 'Prova',
        studySession: {
          selectedOption: certa ? 'B' : 'A', status: 'confirmed', review: review(certa), isClosed: modo === 'Prova',
          announces: modo === 'Estudos', isFinishing: false, onSelect: () => {}, onConfirm: () => {},
        },
      });
      await assentar();
      expect(linha()).toBeNull();
      cleanup();
    }
  });

  it('a correção pendente não tem linha; quando ela chega, tem', async () => {
    preparar([[8, false]]);
    Object.assign(h.repositorio, { recordAnswer: async () => ({ status: 'pending', clientOpId: 'op' }) });
    cartao();
    await responder(true);
    expect(linha()).toBeNull();
    await servidor({ selectedOption: 'B' });
    act(() => h.ouvintes.get('op')!({ status: 'confirmed', review: review(true) }));
    await assentar();
    expect(linha()).toBe('Ela volta a partir de 12/01, daqui a 2 dias.');
  });
});

describe('HIGIA-11b — a dificuldade no cartão', () => {
  const depoisDaBanca = () => screen.getByText(/^USP/).nextElementSibling;

  it('C4. "medio" aparece como "Médio"', async () => {
    cartao({ question: { ...questao, difficulty: 'medio' } });
    await assentar();
    expect(depoisDaBanca()?.textContent).toBe('Médio');
  });

  it.each([[''], [undefined]])('C4. sem valor (%j), não há rótulo', async (difficulty) => {
    cartao({ question: { ...questao, difficulty } as unknown as Question });
    await assentar();
    expect(depoisDaBanca()).toBeNull();
  });
});

describe('HIGIA-11b — o cartão que saiu da tela não faz mais nada', () => {
  it.each([['correção na hora', 'confirmed'], ['correção pendente', 'pending']])('sai durante o envio, %s: sem assinatura, confete nem aviso', async (_n, status) => {
    let chegar = (_v: unknown) => {};
    Object.assign(h.repositorio, {
      recordAnswer: () => new Promise((r) => (chegar = r)),
      getAnswers: async () => ({ q: { questionId: 'q', isCorrect: true, timestamp: em(10) } }),
    });
    const onAnswerRecorded = vi.fn();
    cartao({ onAnswerRecorded });
    await responder(true);
    cleanup();
    chegar({ status, clientOpId: 'op', review: review(true) });
    await assentar();
    expect([h.ouvintes.size, h.confete.mock.calls.length, onAnswerRecorded.mock.calls.length]).toEqual([0, 0, 0]);
  });

  it('o cronômetro do aviso é desfeito ao sair', async () => {
    Object.assign(h.repositorio, { recordAnswer: async () => ({ status: 'failed', clientOpId: 'op', errorKind: 'validation' }) });
    const criar = vi.spyOn(globalThis, 'setTimeout');
    const desfazer = vi.spyOn(globalThis, 'clearTimeout');
    cartao();
    await responder(true);
    const i = criar.mock.calls.findIndex(([, ms]) => ms === 3500);
    expect(i).toBeGreaterThanOrEqual(0);
    const cronometro = criar.mock.results[i].value;
    cleanup();
    expect(desfazer.mock.calls.some(([t]) => t === cronometro)).toBe(true);
    criar.mockRestore();
    desfazer.mockRestore();
  });
});
