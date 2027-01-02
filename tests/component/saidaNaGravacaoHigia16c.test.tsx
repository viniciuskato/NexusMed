import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import confetti from 'canvas-confetti';
import type { Question } from '../../src/types';

// ============================================================================
// HIGIA-16c: quem sai do simulado em "Gravando…" via o caderno e o Início sem os
// erros daquela prova até recarregar a página, porque a única recarga era a da
// saída, antes de a nota chegar.
//
// Reais: App, SimuladoSession, a fila, os handlers, o StorageService e os
// repositórios de respostas e de simulados. Falsos: o cliente Supabase, os
// outros repositórios, a conta e os dados do App (`refresh` contado).
// ============================================================================

configure({ asyncUtilTimeout: 15_000 });
vi.setConfig({ testTimeout: 60_000 });

(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const h = vi.hoisted(() => ({
  uid: '',
  refresh: vi.fn(),
  /** Como o servidor responde à gravação da nota; `null` é o aceite. */
  erroNota: null as unknown,
  /** Segura a gravação da nota até o teste soltar. */
  notaPresa: null as null | Promise<void>,
  score: 0,
}));

vi.mock('../../src/lib/supabaseClient', () => {
  const getSession = async () => ({ data: { session: { user: { id: h.uid } } }, error: null });
  const from = (tabela: string) => {
    const filtros: Record<string, unknown> = {};
    let ids: string[] = [];
    const um = () => {
      if (tabela === 'simulations') return { data: { score: h.score }, error: null };
      if (tabela === 'question_options') return { data: { id: `opcao-${filtros.question_id}-${filtros.letter}` }, error: null };
      return { data: { id: filtros.id }, error: null };
    };
    const lista = () => ({
      data: ids.flatMap((id) => ['A', 'B'].map((letter) => ({ id: `opcao-${id}-${letter}`, question_id: id, letter }))),
      error: null,
    });
    const consulta = {
      select: () => consulta,
      eq: (coluna: string, valor: unknown) => {
        filtros[coluna] = valor;
        return consulta;
      },
      in: (_coluna: string, valores: string[]) => {
        ids = valores;
        return consulta;
      },
      order: () => consulta,
      single: async () => um(),
      maybeSingle: async () => um(),
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
        Promise.resolve(lista()).then(resolve, reject),
    };
    return consulta;
  };
  const rpc = async (nome: string, args: Record<string, unknown>) => {
    if (nome === 'submit_question_attempt') {
      const questao = String(args.p_question_id);
      return {
        data: {
          is_correct: String(args.p_selected_option_id).endsWith('-A'),
          correct_option_id: `opcao-${questao}-A`,
          general_commentary: `Gabarito de ${questao}`,
          high_yield_summary: '',
          options: [],
          references: [],
        },
        error: null,
      };
    }
    if (nome === 'save_simulado_session') {
      if (h.notaPresa) await h.notaPresa;
      if (h.erroNota) return { data: null, error: h.erroNota };
      h.score = 100;
      return { data: null, error: null };
    }
    return { data: nome === 'upsert_note' ? { conflict: false } : null, error: null };
  };
  return { isSupabaseConfigured: true, supabase: { auth: { getSession }, from, rpc } };
});
vi.mock('../../src/contexts/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
  useAuth: () => ({
    user: { id: h.uid },
    profile: { uid: h.uid, role: 'student', status: 'active' },
    loading: false,
    loginError: null,
    isConfigured: true,
    isEmailVerified: true,
    logout: vi.fn(),
    clearError: vi.fn(),
  }),
}));
vi.mock('../../src/hooks/useAmbiguousRecoveries', () => ({ useAmbiguousRecoveries: () => [] }));
vi.mock('../../src/services/legacyRecovery', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/services/legacyRecovery')>()),
  recoverLegacyLocalProgress: async () => {},
}));

function questao(nome: string): Question {
  return {
    id: `q-${nome}`,
    disciplineId: 'd1',
    themeId: 't1',
    compendiumRefId: '',
    cycle: 'clinico',
    difficulty: 'medio',
    institution: 'USP',
    year: 2024,
    clinicalVignette: '',
    questionStem: `Enunciado ${nome}`,
    options: ['A', 'B'].map((letter) => ({ letter, text: `Alternativa ${letter}`, explanation: '' })),
    generalCommentary: '',
    highYieldSummary: '',
    tags: [],
  } as unknown as Question;
}
const questions = [questao('alfa'), questao('beta'), questao('gama')];
const disciplines = [{ id: 'd1', name: 'Clínica Médica' }];
const themes = [{ id: 't1', disciplineId: 'd1', name: 'Tema Um' }];
const vazio: never[] = [];
const semRespostas = {};

vi.mock('../../src/hooks/useAppData', () => ({
  useAppData: (userId: string | null) => ({
    disciplines,
    themes,
    compendiums: vazio,
    questions,
    answers: semRespostas,
    loading: false,
    ready: Boolean(userId),
    status: 'ok',
    refresh: h.refresh,
  }),
}));
// Só as leituras das outras telas; gravar e acompanhar são os de verdade.
vi.mock('../../src/repositories/AnswersRepository', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/repositories/AnswersRepository')>();
  Object.assign(real.answersRepository, { getAnswers: async () => ({}), getAttempts: async () => [] });
  return real;
});
vi.mock('../../src/repositories/SimuladosRepository', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/repositories/SimuladosRepository')>();
  Object.assign(real.simuladosRepository, { getSimulados: async () => [], getSimuladoHistory: async () => [] });
  return real;
});
vi.mock('../../src/repositories/LeiturasRepository', () => ({ leiturasRepository: { getLeituras: async () => [] } }));
vi.mock('../../src/repositories/BookmarksRepository', () => ({
  bookmarksRepository: { getBookmarks: async () => ({ questions: [], compendiums: [], flashcards: [] }) },
}));
vi.mock('../../src/repositories/QuestionReactionsRepository', () => ({
  questionReactionsRepository: { getMyReactions: async () => ({}), getMyReaction: async () => null },
}));
vi.mock('../../src/repositories/ErrorNotebookRepository', () => ({
  errorNotebookRepository: { getErrorLogs: async () => [], updateErrorLog: vi.fn() },
}));
vi.mock('../../src/repositories/ReadingProgressRepository', () => ({
  readingProgressRepository: { getReadingProgress: async () => ({}) },
}));
vi.mock('../../src/repositories/QuestionsRepository', () => ({
  questionsRepository: { getQuestions: async () => [], getQuestionReview: async () => null },
}));
vi.mock('../../src/repositories/QuestionSealRepository', () => ({ questionSealsRepository: { getSeal: async () => null } }));
vi.mock('canvas-confetti', () => ({ default: vi.fn() }));
// O limite de erro real lê `__APP_RELEASE__`, que só existe no build (mesmo atalho dos outros testes do App).
vi.mock('../../src/components/AppErrorBoundary', () => ({
  AppErrorBoundary: ({ children }: { children: React.ReactNode }) => children,
}));

const { setStorageUser } = await import('../../src/services/storage');
const sq = await import('../../src/services/syncQueue');
const { default: App } = await import('../../src/App');

const REDE = { message: 'TypeError: Failed to fetch', code: '' };
const NEGADO = { code: '42501', message: 'permission denied for table simulations' };

let usuario = 0;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  Object.assign(h, { uid: `higia16c-app-${(usuario += 1)}`, erroNota: null, notaPresa: null, score: 0 });
  h.refresh.mockReset().mockResolvedValue(undefined);
  vi.mocked(confetti).mockClear();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  setStorageUser(h.uid);
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  window.history.replaceState(null, '', '/');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// ── Gestos ──────────────────────────────────────────────────────────────────
const assentar = (ms = 30) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const clicar = (el: Element) => void fireEvent.click(el);
const porId = (id: string) => document.getElementById(id) as HTMLElement;
const seta = () => clicar(screen.getByTitle('Sair do simulado'));
const noSimulado = () => screen.queryByTitle('Sair do simulado') !== null;
const rascunhos = () => Object.keys(localStorage).filter((chave) => chave.includes('simulado_draft'));
const notaNaFila = async (estado: string) => {
  const nota = () => sq.getOps(h.uid).find((op) => op.category === 'simulado_save');
  await waitFor(() => expect(nota()?.state).toBe(estado));
};
/** Chega a `n` recargas e não passa disso. */
async function recargas(n: number) {
  await waitFor(() => expect(h.refresh).toHaveBeenCalledTimes(n));
  await assentar(60);
  expect(h.refresh).toHaveBeenCalledTimes(n);
}

/** Prende a gravação da nota; quem chama o devolvido escolhe a resposta. */
function prenderNota() {
  let soltar!: () => void;
  h.notaPresa = new Promise<void>((resolve) => (soltar = resolve));
  return async (erro: unknown = null) => {
    h.erroNota = erro;
    h.notaPresa = null;
    soltar();
    await assentar(120);
  };
}

/** Responde as três certas, finaliza e fica em "Gravando…". */
async function gravando() {
  render(<App />);
  await screen.findByRole('heading', { name: 'Início', level: 1 });
  clicar(porId('nav-questions'));
  clicar(await screen.findByRole('button', { name: 'Criar Simulado Personalizado' }));
  const criador = await screen.findByRole('dialog', { name: /Criador de Simulados/ });
  clicar(within(criador).getByRole('button', { name: /^Iniciar Modo/ }));
  await screen.findByRole('button', { name: 'Finalizar Prova' });
  await assentar();
  for (let i = 0; i < 3; i++) {
    fireEvent.keyDown(window, { key: 'a' });
    fireEvent.keyDown(window, { key: 'ArrowRight' });
  }
  const soltar = prenderNota();
  clicar(screen.getByRole('button', { name: 'Finalizar Prova' }));
  expect(await screen.findByRole('button', { name: 'Gravando…' })).toBeTruthy();
  await notaNaFila('syncing');
  expect(rascunhos()).toHaveLength(1);
  h.refresh.mockClear();
  return soltar;
}
async function sairPor(gesto: () => void | Promise<void>) {
  await gesto();
  clicar(within(screen.getByRole('dialog', { name: 'Sair do simulado?' })).getByRole('button', { name: 'Sair' }));
  await waitFor(() => expect(noSimulado()).toBe(false));
  await recargas(1);
}
async function voltarDoNavegador() {
  await act(async () => {
    const chegou = new Promise((r) => window.addEventListener('popstate', r, { once: true }));
    window.history.back();
    await chegou;
    await new Promise((r) => setTimeout(r, 20));
  });
}
async function tocarNaBusca() {
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
  const busca = await screen.findByRole('dialog', { name: 'Busca global' });
  fireEvent.change(within(busca).getByRole('textbox', { name: /Pesquisar/ }), { target: { value: 'Enunciado gama' } });
  clicar(within(busca).getByText('Enunciado gama').closest('button') as HTMLElement);
  await assentar();
}
/** A rede volta: a fila reenvia o que estava na espera. */
async function reenviar() {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  h.erroNota = null;
  void sq.flush(h.uid, true);
  await assentar(120);
}
async function movimento(n: number) {
  sq.enqueue(h.uid, 'note_upsert', { targetId: `alvo-${n}`, noteText: 'anotação' });
  await assentar(60);
}

describe('HIGIA-16c — sair em "Gravando…" e a gravação chegar depois', () => {
  it.each<[string, () => void | Promise<void>]>([
    ['pela seta', seta],
    ['pelo menu', () => clicar(porId('nav-dashboard'))],
    ['pela busca', tocarNaBusca],
    ['pelo voltar do navegador', voltarDoNavegador],
  ])('8a (regressão). %s, com a nota confirmada na hora: recarrega na saída e na chegada', async (_nome, gesto) => {
    const soltar = await gravando();
    await sairPor(gesto);
    await soltar();

    await notaNaFila('synced');
    await recargas(2);
    expect(rascunhos()).toEqual([]);
    expect(confetti).not.toHaveBeenCalled();
  });

  /** Sai e a gravação fica pendente por falta de rede. */
  async function sairEFicarPendente() {
    const soltar = await gravando();
    await sairPor(seta);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await soltar(REDE);
    await notaNaFila('pending');
    await recargas(1);
  }

  it('8b e 8d. pendente por rede e confirmada depois: uma recarga na chegada, e nenhuma outra', async () => {
    await sairEFicarPendente();
    await reenviar();

    await notaNaFila('synced');
    await recargas(2);
    expect(rascunhos()).toEqual([]);
    expect(confetti).not.toHaveBeenCalled();

    await movimento(1);
    await movimento(2);
    await recargas(2);
  });

  it('8c. recusada com a tela já fechada, reenviada e aceita: uma recarga na chegada', async () => {
    const soltar = await gravando();
    await sairPor(seta);
    await soltar(NEGADO);
    await notaNaFila('failed');
    await recargas(1);

    h.erroNota = null;
    await act(async () => void (await sq.retryAllFailed(h.uid)));
    await assentar(120);

    await notaNaFila('synced');
    await recargas(2);
  });

  it('8e. a conta do aparelho troca com a nota em voo: nada é recarregado na outra', async () => {
    const soltar = await gravando();
    await sairPor(seta);
    setStorageUser('outra-conta');
    await soltar();

    await notaNaFila('synced');
    await recargas(1);
  });

  it('8e. a conta troca durante o reenvio da nota pendente: nada é recarregado na outra', async () => {
    await sairEFicarPendente();
    const soltar = prenderNota();
    await reenviar();
    await notaNaFila('syncing');
    setStorageUser('outra-conta');
    await soltar();

    await notaNaFila('synced');
    await recargas(1);
  });

  it('8f. sem sair, a nota que chega aparece na tela e não recarrega nada', async () => {
    const soltar = await gravando();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await soltar(REDE);
    expect(await screen.findByText('Correção pendente')).toBeTruthy();
    await reenviar();

    expect(await screen.findByText('Você acertou 3 de 3 questões')).toBeTruthy();
    await recargas(0);
  });
});
