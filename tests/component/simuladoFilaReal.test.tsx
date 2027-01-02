import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Question, SimuladoConfig, SimuladoSessionData } from '../../src/types';

// ============================================================================
// HIGIA-4, rodada 2 (defeito NexusMed#159): sem rede por muito tempo, a 8ª
// falha marca a operação como `failed`, mas a fila segue reenviando sozinha. A
// sessão lia isso como recusa: soltava a questão, e confirmar de novo gravava
// duas tentativas; concluir deixava a sessão vazia com a tentativa gravada.
//
// Reais: a fila, os repositórios de respostas e de simulados, a sessão e o
// cartão. Falsos: só o servidor (handlers da fila) e o cliente Supabase.
// ============================================================================

const UID = 'user-test';

vi.mock('../../src/lib/supabaseClient', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'user-test' } } }, error: null }) },
    from: vi.fn(),
    rpc: vi.fn(),
  },
}));
vi.mock('../../src/services/legacyRecovery', () => ({ recoverLegacyLocalProgress: async () => {} }));
vi.mock('../../src/repositories/QuestionsRepository', () => ({
  questionsRepository: { getQuestions: async () => [], getQuestionReview: async () => null },
}));
vi.mock('../../src/repositories/BookmarksRepository', () => ({
  bookmarksRepository: { getBookmarks: async () => ({ questions: [], compendiums: [], flashcards: [] }) },
}));
vi.mock('../../src/repositories/QuestionReactionsRepository', () => ({
  questionReactionsRepository: { getMyReaction: async () => null },
}));
vi.mock('../../src/components/feedback/ContextualFeedbackPopover', () => ({ ContextualFeedbackPopover: () => null }));
vi.mock('canvas-confetti', () => ({ default: vi.fn() }));

const { registerHandler, getOps } = await import('../../src/services/syncQueue');
const { setStorageUser } = await import('../../src/services/storage');
const { SimuladoSession } = await import('../../src/components/questions/SimuladoSession');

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
    options: ['A', 'B'].map((letter) => ({ letter, text: `Alternativa ${letter}`, explanation: '' })),
    generalCommentary: '',
    highYieldSummary: '',
    tags: [],
  } as unknown as Question;
}
const questions = [question('q1'), question('q2')];

const config = (isExamMode: boolean): SimuladoConfig => ({
  id: 'sim-fila',
  name: 'Simulado de teste',
  disciplineIds: [],
  themeIds: [],
  difficulties: [],
  cycles: [],
  onlyMistakes: false,
  questionCount: 2,
  timeLimitMinutes: 30,
  isExamMode,
});

/** O que o servidor responde agora: aceita, ou o erro que devolve. */
let serverError: unknown;
/** Erro só da gravação do simulado: as tentativas passam. */
let saveError: unknown;
let attempts: { clientOpId: string; letter: string }[];
let sessions: SimuladoSessionData[];
let onLineSpy: ReturnType<typeof vi.spyOn>;

const offline = () => new TypeError('Failed to fetch');
const isOffline = () => serverError instanceof TypeError;

registerHandler('question_attempt', async (payload: { selectedOption: string }, clientOpId) => {
  if (serverError) throw serverError;
  attempts.push({ clientOpId, letter: payload.selectedOption });
  return {
    is_correct: true,
    correct_option_id: 'A',
    general_commentary: 'Gabarito do servidor',
    high_yield_summary: '',
    options: [],
    references: [],
  };
});
registerHandler('simulado_save', async (payload: { session: SimuladoSessionData }) => {
  if (serverError || saveError) throw serverError || saveError;
  sessions.push(payload.session);
  return { score: 50, correctCount: 1, totalCount: 2 };
});

const settle = (ms = 30) => act(async () => void (await new Promise((resolve) => setTimeout(resolve, ms))));

async function renderSession(isExamMode = false) {
  const view = render(
    <SimuladoSession
      config={config(isExamMode)}
      questions={questions}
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
const confirmButton = () => screen.queryByRole('button', { name: 'Confirmar Resposta' }) as HTMLButtonElement | null;
const pendingButton = () => screen.queryByRole('button', { name: 'Correção pendente' }) as HTMLButtonElement | null;
const answered = (n: number) => expect(screen.getByText(new RegExp(`• ${n} respondidas`))).toBeTruthy();

async function confirmA() {
  fireEvent.click(option('A'));
  fireEvent.click(confirmButton()!);
  // `recordAnswer` confere a fila a cada 50 ms antes de devolver a tentativa.
  await settle(150);
}
async function goTo(n: number) {
  fireEvent.click(screen.getByRole('button', { name: String(n) }));
  await settle();
}
async function finish() {
  fireEvent.click(screen.getByRole('button', { name: /Concluir Sessão|Finalizar Prova/ }));
  await settle(300);
}
/** Cada volta à aba tenta de novo, sem esperar o intervalo entre tentativas. */
async function failUntilTheQueueGivesUp() {
  for (let i = 0; i < 8; i++) {
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
  }
  // Sem isto o teste passaria sem ter chegado ao caso do defeito.
  for (const op of getOps(UID)) {
    expect(op).toMatchObject({ state: 'failed', lastError: { kind: 'network' } });
    expect(op.attempts).toBeGreaterThanOrEqual(8);
  }
}
async function networkReturns() {
  serverError = null;
  window.dispatchEvent(new Event('online'));
  await settle(100);
}

beforeEach(() => {
  localStorage.clear();
  serverError = offline();
  saveError = null;
  attempts = [];
  sessions = [];
  onLineSpy = vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => !isOffline());
  setStorageUser(UID);
});
afterEach(() => {
  cleanup();
  onLineSpy.mockRestore();
});

describe('HIGIA-4 — o que a fila ainda reenvia é pendente, não recusa', () => {
  it('A. rede caída além da 8ª tentativa, com o cartão aberto: segue pendente, e o gabarito chega sozinho', async () => {
    await renderSession();
    await confirmA();
    await failUntilTheQueueGivesUp();

    answered(1);
    expect(pendingButton()!.disabled).toBe(true);
    expect(confirmButton()).toBeNull();

    await networkReturns();
    expect(screen.getByText('Gabarito do servidor')).toBeTruthy();
    expect(pendingButton()).toBeNull();
    expect(confirmButton()).toBeNull();
    answered(1);
    expect(attempts).toHaveLength(1);
  });

  it('B. o mesmo com o cartão em outra questão: ao concluir, a sessão leva a única tentativa', async () => {
    await renderSession();
    await confirmA();
    await goTo(2);
    await failUntilTheQueueGivesUp();
    answered(1);
    await networkReturns();
    await finish();

    expect(attempts).toHaveLength(1);
    expect(sessions).toHaveLength(1);
    expect(sessions[0].answers).toEqual({
      q1: expect.objectContaining({ selectedOption: 'A', clientOpId: attempts[0].clientOpId }),
    });
    expect(screen.getByText('50%')).toBeTruthy();
  });

  it.each([
    ['com a tela aberta', false],
    ['com a tela reaberta depois do login', true],
  ])('C. sessão expirada e novo login, %s: a mesma tentativa sobe e o gabarito aparece', async (_name, reopen) => {
    serverError = Object.assign(new Error('JWT expired'), { code: 'PGRST301' });
    const view = await renderSession();
    await confirmA();
    expect(getOps(UID)[0]).toMatchObject({ state: 'failed', lastError: { kind: 'auth' } });
    answered(1);
    expect(pendingButton()!.disabled).toBe(true);

    if (reopen) view.unmount();
    setStorageUser(null);
    serverError = null;
    setStorageUser(UID);
    if (reopen) await renderSession();
    await settle(100);

    expect(screen.getByText('Gabarito do servidor')).toBeTruthy();
    answered(1);
    expect(attempts).toHaveLength(1);
  });

  it.each([
    ['D', 'validação', 'validation', Object.assign(new Error('questão não está publicada'), { code: 'P0001' })],
    ['E', 'permissão', 'permission', Object.assign(new Error('permission denied'), { code: '42501' })],
  ])('%s. falha de %s continua recusada e solta a questão, na hora ou depois de pendente', async (_id, _name, kind, error) => {
    // Na hora: o servidor recusa o primeiro envio.
    serverError = error;
    const view = await renderSession();
    await confirmA();
    expect(getOps(UID)[0]).toMatchObject({ state: 'failed', lastError: { kind } });
    answered(0);
    expect(confirmButton()!.disabled).toBe(false);
    view.unmount();

    // Depois: ficou pendente sem rede, e a recusa veio quando ela voltou.
    localStorage.clear();
    serverError = offline();
    await renderSession();
    await confirmA();
    answered(1);
    expect(pendingButton()).not.toBeNull();
    serverError = error;
    window.dispatchEvent(new Event('online'));
    await settle(100);
    expect(getOps(UID)[0]).toMatchObject({ state: 'failed', lastError: { kind } });
    answered(0);
    expect(pendingButton()).toBeNull();
    expect(confirmButton()!.disabled).toBe(false);
    expect(attempts).toHaveLength(0);
  });

  it('F. Modo Prova, rede caída além da 8ª tentativa depois de finalizar: segue "Correção pendente" e corrige quando a rede volta', async () => {
    await renderSession(true);
    fireEvent.click(option('A'));
    await finish();
    expect(screen.getByText('Correção pendente')).toBeTruthy();
    expect(getOps(UID)).toHaveLength(2);
    await failUntilTheQueueGivesUp();
    expect(screen.queryByText('Falha na correção')).toBeNull();
    expect(screen.getByText('Correção pendente')).toBeTruthy();

    await networkReturns();
    expect(screen.getByText('50%')).toBeTruthy();
    expect(screen.queryByText('Correção pendente')).toBeNull();
    expect(attempts).toHaveLength(1);
    expect(sessions).toHaveLength(1);
    expect(sessions[0].answers.q1.clientOpId).toBe(attempts[0].clientOpId);
  });

  it.each([
    ['no primeiro envio', false],
    ['depois de pendente sem rede', true],
  ])('G. gravação do simulado recusada por validação, %s: é falha final na tela', async (_name, startsOffline) => {
    saveError = Object.assign(new Error('sessão de simulado não pertence ao usuário autenticado'), { code: 'P0001' });
    if (!startsOffline) serverError = null;
    await renderSession(true);
    fireEvent.click(option('A'));
    await finish();
    if (startsOffline) {
      expect(screen.getByText('Correção pendente')).toBeTruthy();
      await networkReturns();
    }

    expect(getOps(UID).find((op) => op.category === 'simulado_save')).toMatchObject({
      state: 'failed',
      lastError: { kind: 'validation' },
    });
    expect(screen.getByText('Falha na correção')).toBeTruthy();
    expect(screen.queryByText('Correção pendente')).toBeNull();
    expect(attempts).toHaveLength(1);
    expect(sessions).toHaveLength(0);
  });
});
