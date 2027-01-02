import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, configure, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import type { Question, SimuladoConfig, SimuladoSessionData } from '../../src/types';

// ============================================================================
// HIGIA-7 (NexusMed#160): "Refazer" repetia o id do simulado terminado. O
// servidor recusava a gravação (sessao_ja_finalizada) e a nota nunca chegava.
//
// Reais: App, SimuladosView, SimuladoSession, QuestionCard, repositórios de
// resposta e de simulado e a fila. Falsos: o servidor (handlers da fila), a
// conta, os dados e a leitura do histórico.
// ============================================================================

configure({ asyncUtilTimeout: 15_000 });
vi.setConfig({ testTimeout: 60_000 });

(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const UID = 'user-a';
const h = vi.hoisted(() => ({ historico: [] as unknown[] }));

vi.mock('../../src/lib/supabaseClient', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'user-a' } } }, error: null }) },
    from: vi.fn(),
    rpc: vi.fn(),
  },
}));
vi.mock('../../src/contexts/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
  useAuth: () => ({
    user: { id: 'user-a' },
    profile: { uid: 'user-a', role: 'student', status: 'active' },
    loading: false,
    isEmailVerified: true,
    logout: vi.fn(),
  }),
}));
vi.mock('../../src/services/legacyRecovery', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/services/legacyRecovery')>()),
  recoverLegacyLocalProgress: async () => {},
}));
vi.mock('../../src/repositories/SupabaseSimuladosRepository', () => ({
  SupabaseSimuladosRepository: class {
    getSimuladoHistory = async () => h.historico;
  },
}));
vi.mock('../../src/repositories/SupabaseAnswersRepository', () => ({
  SupabaseAnswersRepository: class {
    getAnswers = async () => ({});
    getAttempts = async () => [];
  },
}));
vi.mock('../../src/repositories/QuestionsRepository', () => ({
  questionsRepository: { getQuestions: async () => [], getQuestionReview: async () => null },
}));
vi.mock('../../src/repositories/BookmarksRepository', () => ({
  bookmarksRepository: { getBookmarks: async () => ({ questions: [], compendiums: [], flashcards: [] }) },
}));
vi.mock('../../src/repositories/QuestionReactionsRepository', () => ({
  questionReactionsRepository: { getMyReactions: async () => ({}), getMyReaction: async () => null },
}));
vi.mock('../../src/repositories/ErrorNotebookRepository', () => ({
  errorNotebookRepository: { getErrorLogs: async () => [] },
}));
vi.mock('../../src/repositories/LeiturasRepository', () => ({ leiturasRepository: { getLeituras: async () => [] } }));
vi.mock('../../src/repositories/QuestionSealRepository', () => ({ questionSealsRepository: { getSeal: async () => null } }));
vi.mock('canvas-confetti', () => ({ default: vi.fn() }));
vi.mock('../../src/components/AppErrorBoundary', () => ({
  AppErrorBoundary: ({ children }: { children: React.ReactNode }) => children,
}));

const LETTERS = ['A', 'B'];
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
  useAppData: () => ({
    disciplines,
    themes: vazio,
    compendiums: vazio,
    questions,
    answers: semRespostas,
    loading: false,
    ready: true,
    status: 'ok',
    refresh,
  }),
}));

const { setStorageUser } = await import('../../src/services/storage');
const { default: App } = await import('../../src/App');
const { SimuladosView } = await import('../../src/components/simulados/SimuladosView');
const { registerHandler, getOps } = await import('../../src/services/syncQueue');

const antigo = (isExamMode: boolean): SimuladoConfig => ({
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Prova antiga',
  disciplineIds: ['d1'],
  themeIds: [],
  difficulties: ['medio'],
  cycles: ['clinico'],
  onlyMistakes: false,
  questionCount: 3,
  timeLimitMinutes: 30,
  isExamMode,
});
const sessaoAntiga = (config: SimuladoConfig): SimuladoSessionData =>
  ({
    id: config.id,
    config,
    questionIds: questions.map((q) => q.id),
    answers: {},
    startedAt: '2026-12-01T10:00:00Z',
    completedAt: '2026-12-01T10:10:00Z',
    score: 67,
    totalTimeSeconds: 600,
  }) as SimuladoSessionData;

let semRede = false;
let gravadas: SimuladoSessionData[] = [];
const falhaDeRede = () => {
  if (semRede) throw new TypeError('Failed to fetch');
};
registerHandler('question_attempt', async () => {
  falhaDeRede();
  return { is_correct: true, correct_option_id: 'A', general_commentary: '', high_yield_summary: '', options: [], references: [] };
});
registerHandler('simulado_save', async (payload: { session: SimuladoSessionData }) => {
  falhaDeRede();
  // O servidor de verdade recusa regravar um simulado já terminado.
  if (payload.session.id === antigo(true).id || gravadas.some((s) => s.id === payload.session.id)) {
    throw Object.assign(new Error('sessao_ja_finalizada'), { code: 'P0001' });
  }
  gravadas.push(payload.session);
  return { score: 33, correctCount: 1, totalCount: 3 };
});

let onLine: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  window.history.replaceState(null, '', '/#/simulados');
  semRede = false;
  gravadas = [];
  h.historico = [];
  onLine = vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => !semRede);
  setStorageUser(UID);
});
afterEach(() => {
  cleanup();
  onLine.mockRestore();
});

const assentar = (ms = 30) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const option = (letter: string) => screen.getByText(`Alternativa ${letter}`).closest('[role="button"]') as HTMLElement;
const marcadas = () => LETTERS.filter((l) => option(l).getAttribute('aria-pressed') === 'true');
const terminar = async () => {
  fireEvent.click(screen.getByRole('button', { name: /Finalizar Prova|Concluir Sessão/ }));
  await assentar(300);
};

describe('HIGIA-7 — "Refazer" começa um simulado novo', () => {
  it('21c. regressão #160: id novo, o resto igual, e o antigo não é alterado', async () => {
    const config = antigo(true);
    h.historico = [sessaoAntiga(config)];
    const iniciar = vi.fn();
    render(
      <SimuladosView
        disciplines={disciplines as never}
        themes={[]}
        questions={questions}
        answers={{}}
        onOpenCreateModal={vi.fn()}
        onStartCustomSimulado={iniciar}
        onUpdate={vi.fn()}
      />
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Refazer' }));
    const nova = iniciar.mock.calls[0][0] as SimuladoConfig;
    expect(nova.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(nova.id).not.toBe(config.id);
    expect({ ...nova, id: config.id }).toEqual(config);
    expect(config).toEqual(antigo(true));
  });

  it('21c. regressão #160: 2 toques seguidos abrem um simulado, a nota chega e é gravada com o id novo', async () => {
    h.historico = [sessaoAntiga(antigo(true))];
    render(<App />);
    const refazer = await screen.findByRole('button', { name: 'Refazer' });
    act(() => {
      refazer.click();
      refazer.click();
    });
    await screen.findByRole('button', { name: 'Finalizar Prova' });
    await assentar();
    expect(screen.getAllByRole('button', { name: 'Finalizar Prova' })).toHaveLength(1);
    fireEvent.click(option('A'));
    await terminar();

    expect(screen.getByText('33%')).toBeTruthy();
    expect(screen.queryByText('Falha na correção')).toBeNull();
    expect(gravadas).toHaveLength(1);
    expect(gravadas[0].id).not.toBe(antigo(true).id);
    expect(gravadas[0].config.id).toBe(gravadas[0].id);
  });

  it.each([['Prova', true], ['Estudos', false]])(
    '21c. regressão #160, Modo %s: concluído sem conexão e refeito, o novo abre em branco e a fila antiga continua',
    async (_nome, isExamMode) => {
      h.historico = [sessaoAntiga(antigo(isExamMode))];
      // O simulado terminado sem conexão deixa o rascunho no aparelho e as respostas na fila.
      semRede = true;
      const { SimuladoSession } = await import('../../src/components/questions/SimuladoSession');
      const feito = render(
        <SimuladoSession
          config={antigo(isExamMode)}
          questions={questions}
          disciplines={[]}
          themes={[]}
          onFinishSession={vi.fn()}
          onOpenCompendium={vi.fn()}
        />
      );
      await assentar();
      for (const n of [1, 2, 3]) {
        fireEvent.click(screen.getByRole('button', { name: String(n) }));
        await assentar();
        fireEvent.click(option('B'));
        if (!isExamMode) {
          fireEvent.click(screen.getByRole('button', { name: 'Confirmar Resposta' }));
          await assentar(150);
        }
      }
      await terminar();
      expect(screen.getAllByText('Correção pendente').length).toBeGreaterThan(0);
      feito.unmount();
      const fila = getOps(UID).map((op) => op.id);
      expect(fila).toHaveLength(4);

      render(<App />);
      fireEvent.click(await screen.findByRole('button', { name: 'Refazer' }));
      await screen.findByRole('button', { name: /Finalizar Prova|Concluir Sessão/ });
      await assentar();
      expect(screen.getByText(/• 0 respondidas/)).toBeTruthy();
      for (const n of [1, 2, 3]) {
        fireEvent.click(screen.getByRole('button', { name: String(n) }));
        await assentar();
        expect(marcadas()).toEqual([]);
      }
      expect(getOps(UID).map((op) => op.id)).toEqual(fila);
      expect(getOps(UID).every((op) => op.state !== 'synced')).toBe(true);
    }
  );
});
