import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, configure, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import type { Question } from '../../src/types';

// ============================================================================
// HIGIA-7 (NexusMed#160): "Sair" da conta no meio de um simulado, com coisa por
// enviar. A janela do simulado vem primeiro; a pergunta de envios, depois; e
// cancelar a segunda deixa o simulado como estava, com o rascunho no aparelho.
//
// Reais: AuthProvider, App, SimuladoSession e QuestionCard. Falsos: o Supabase,
// a contagem da fila e os dados.
// ============================================================================

configure({ asyncUtilTimeout: 15_000 });
vi.setConfig({ testTimeout: 60_000 });

(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const h = vi.hoisted(() => ({ signOut: vi.fn(), flush: vi.fn() }));

vi.mock('../../src/lib/supabaseClient', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: 'user-a', email: 'a@exemplo.test', email_confirmed_at: '2026-01-01T00:00:00Z' } } },
      }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
      signOut: h.signOut,
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () => ({
            data: { id: 'user-a', email: 'a@exemplo.test', display_name: 'Ana', avatar_url: null, role: 'student', status: 'active', created_at: '2026-01-01' },
            error: null,
            status: 200,
          }),
        }),
      }),
    }),
    rpc: vi.fn(),
  },
}));
vi.mock('../../src/services/syncQueue', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/services/syncQueue')>()),
  getSummary: () => ({ pending: 1, syncing: 0, failed: 0 }),
  flush: h.flush,
  onActiveUserChanged: () => undefined,
}));
vi.mock('../../src/hooks/useSyncQueueStatus', () => ({
  useSyncQueueStatus: () => ({ pending: 0, syncing: 0, failed: 0, failedNeedsLogin: false, failedNeedsSupport: 0, synced: 0, status: 'synced' }),
}));
vi.mock('../../src/hooks/useAmbiguousRecoveries', () => ({ useAmbiguousRecoveries: () => [] }));

const LETTERS = ['A', 'B', 'C'];
const questions = ['alfa', 'beta', 'gama'].map(
  (nome) =>
    ({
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
      options: LETTERS.map((letter) => ({ letter, text: `Alternativa ${letter}`, explanation: '' })),
      generalCommentary: '',
      highYieldSummary: '',
      tags: [],
    }) as unknown as Question
);
const disciplines = [{ id: 'd1', name: 'Clínica Médica' }];
const vazio: never[] = [];
const semRespostas = {};
const refresh = vi.fn(async () => undefined);
vi.mock('../../src/hooks/useAppData', () => ({
  useAppData: (userId: string | null) => ({
    disciplines,
    themes: vazio,
    compendiums: vazio,
    questions,
    answers: semRespostas,
    loading: false,
    ready: Boolean(userId),
    status: 'ok',
    refresh,
  }),
}));
vi.mock('../../src/repositories/AnswersRepository', () => ({
  answersRepository: { getAnswers: async () => ({}), getAttempts: async () => [], recordAnswer: vi.fn() },
}));
vi.mock('../../src/repositories/SimuladosRepository', () => ({
  simuladosRepository: { getSimuladoHistory: async () => [], saveSimuladoSession: vi.fn() },
}));
vi.mock('../../src/repositories/LeiturasRepository', () => ({ leiturasRepository: { getLeituras: async () => [] } }));
vi.mock('../../src/repositories/BookmarksRepository', () => ({
  bookmarksRepository: { getBookmarks: async () => ({ questions: [], compendiums: [], flashcards: [] }) },
}));
vi.mock('../../src/repositories/QuestionReactionsRepository', () => ({
  questionReactionsRepository: { getMyReactions: async () => ({}), getMyReaction: async () => null },
}));
vi.mock('../../src/repositories/ErrorNotebookRepository', () => ({
  errorNotebookRepository: { getErrorLogs: async () => [] },
}));
vi.mock('../../src/repositories/QuestionSealRepository', () => ({ questionSealsRepository: { getSeal: async () => null } }));
vi.mock('canvas-confetti', () => ({ default: vi.fn() }));
vi.mock('../../src/components/AppErrorBoundary', () => ({
  AppErrorBoundary: ({ children }: { children: React.ReactNode }) => children,
}));

const { default: App } = await import('../../src/App');

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  h.signOut.mockReset().mockResolvedValue({ error: null });
  h.flush.mockReset().mockResolvedValue(undefined);
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  window.history.replaceState(null, '', '/#/simulados');
});
afterEach(cleanup);

const assentar = () => act(async () => void (await new Promise((r) => setTimeout(r, 30))));
const option = (letter: string) => screen.getByText(`Alternativa ${letter}`).closest('[role="button"]') as HTMLElement;
const marcadas = () => LETTERS.filter((l) => option(l).getAttribute('aria-pressed') === 'true');
const janela = () => screen.queryByRole('dialog', { name: 'Sair do simulado?' });
const rascunho = () => {
  const chave = Object.keys(localStorage).find((k) => k.includes('simulado_draft'));
  return chave ? localStorage.getItem(chave) : null;
};

describe('HIGIA-7 — sair da conta com envio pendente', () => {
  it('15. a janela do simulado vem antes da pergunta de envios, e cancelar esta deixa a mesma questão e resposta', async () => {
    render(<App />);
    fireEvent.click(await screen.findByText('Simulado Express Misto'));
    await screen.findByRole('button', { name: 'Finalizar Prova' });
    await assentar();
    fireEvent.click(screen.getByRole('button', { name: '2' }));
    await assentar();
    fireEvent.click(option('B'));
    const antes = { questao: screen.getByText(/^Enunciado /).textContent, rascunho: rascunho() };
    expect(antes.rascunho).toContain('"B"');

    fireEvent.click(document.getElementById('btn-user-profile-menu')!);
    fireEvent.click(document.getElementById('btn-logout')!);
    await assentar();
    expect(janela()).toBeTruthy();
    expect(h.flush).not.toHaveBeenCalled();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);

    fireEvent.click(within(janela()!).getByRole('button', { name: 'Sair' }));
    await assentar();
    expect(janela()).toBeNull();
    const envios = screen.getByRole('dialog');
    fireEvent.click(within(envios).getByRole('button', { name: /^(Voltar|Cancelar)$/ }));
    await assentar();

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(h.signOut).not.toHaveBeenCalled();
    expect({ questao: screen.getByText(/^Enunciado /).textContent, rascunho: rascunho() }).toEqual(antes);
    expect(marcadas()).toEqual(['B']);
    expect(screen.getByRole('button', { name: 'Finalizar Prova' })).toBeTruthy();
  });
});
