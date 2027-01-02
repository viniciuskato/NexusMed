import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Question, SimuladoConfig } from '../../src/types';
import type { QuestionAttemptOpPayload } from '../../src/services/syncHandlers';

// ============================================================================
// HIGIA-14 (NexusMed#166): a resposta de uma questão retirada do ar é recusa
// dada pelo servidor, não pendência sem fim.
//
// Defeito: a busca da alternativa volta vazia (`PGRST116`), o que era erro
// desconhecido, reenviado para sempre, com a questão presa em "Correção
// pendente".
//
// Reais: a fila, os handlers (`registerSyncHandlers`), o StorageService, os
// repositórios e a sessão de simulado. Falso: o cliente Supabase.
// ============================================================================

const servidor = vi.hoisted(() => ({
  uid: '',
  /** `getSession` de agora: sessão presente, nula, com erro ou que lança. */
  sessao: 'presente' as 'presente' | 'nula' | 'erro' | 'lanca',
  /** Em que `sessao` vira depois da próxima consulta (`busca` ou `rpc`). */
  aposBusca: null as null | 'nula' | 'erro' | 'lanca',
  aposRpc: null as null | 'nula' | 'erro' | 'lanca',
  /** Questões retiradas do ar: o RLS esconde as alternativas e a RPC recusa. */
  retiradas: new Set<string>(),
  erroBusca: null as unknown,
  erroRpc: null as unknown,
  erroNota: null as unknown,
  /** A tentativa já está gravada com este `client_op_id`: a RPC devolve a correção. */
  jaGravada: false,
  rpcs: [] as { nome: string; args: Record<string, unknown> }[],
}));

const correcao = vi.hoisted(() => ({
  is_correct: true,
  correct_option_id: 'A',
  general_commentary: 'Gabarito do servidor',
  high_yield_summary: '',
  options: [],
  references: [],
}));

vi.mock('../../src/lib/supabaseClient', () => {
  const getSession = async () => {
    if (servidor.sessao === 'lanca') throw new TypeError('Failed to fetch');
    if (servidor.sessao === 'erro') return { data: { session: null }, error: new TypeError('Failed to fetch') };
    return { data: { session: servidor.sessao === 'nula' ? null : { user: { id: servidor.uid } } }, error: null };
  };
  const from = (tabela: string) => {
    const filtros: Record<string, unknown> = {};
    const responder = (forma: 'lista' | 'single' | 'maybeSingle') => {
      if (tabela === 'simulations') return { data: null, error: servidor.erroNota };
      if (tabela !== 'question_options') return { data: forma === 'lista' ? [] : null, error: null };
      if (forma === 'lista') return { data: [], error: null };
      const erro = servidor.erroBusca;
      if (servidor.aposBusca) [servidor.sessao, servidor.aposBusca] = [servidor.aposBusca, null];
      if (erro) return { data: null, error: erro };
      if (servidor.retiradas.has(String(filtros.question_id))) {
        return forma === 'single'
          ? { data: null, error: { code: 'PGRST116', message: 'Cannot coerce the result to a single JSON object' } }
          : { data: null, error: null };
      }
      return { data: { id: `opcao-${filtros.question_id}-${filtros.letter}` }, error: null };
    };
    const consulta = {
      select: () => consulta,
      eq: (coluna: string, valor: unknown) => {
        filtros[coluna] = valor;
        return consulta;
      },
      in: () => consulta,
      single: async () => responder('single'),
      maybeSingle: async () => responder('maybeSingle'),
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
        Promise.resolve(responder('lista')).then(resolve, reject),
    };
    return consulta;
  };
  const rpc = async (nome: string, args: Record<string, unknown>) => {
    servidor.rpcs.push({ nome, args });
    if (servidor.aposRpc) [servidor.sessao, servidor.aposRpc] = [servidor.aposRpc, null];
    if (nome !== 'submit_question_attempt') return { data: null, error: null };
    if (servidor.erroRpc) return { data: null, error: servidor.erroRpc };
    if (!servidor.jaGravada && servidor.retiradas.has(String(args.p_question_id))) {
      return { data: null, error: { code: 'P0001', message: 'questão não está publicada' } };
    }
    return { data: correcao, error: null };
  };
  return { isSupabaseConfigured: true, supabase: { auth: { getSession }, from, rpc } };
});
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

const payload: QuestionAttemptOpPayload = {
  questionId: 'q1',
  selectedOption: 'A' as QuestionAttemptOpPayload['selectedOption'],
  timeSpentSeconds: 30,
  timestamp: '2027-01-01T12:00:00.000Z',
};

/** Carrega os módulos de novo (o batimento nasce na carga, já no relógio do teste). */
async function abrir() {
  vi.resetModules();
  const sq = await import('../../src/services/syncQueue');
  const { StorageService, setStorageUser } = await import('../../src/services/storage');
  const { registerSyncHandlers } = await import('../../src/services/syncHandlers');
  registerSyncHandlers();
  setStorageUser(servidor.uid);
  return { sq, StorageService, setStorageUser };
}

const assentar = () => vi.advanceTimersByTimeAsync(0);
const tentativas = () => servidor.rpcs.filter((r) => r.nome === 'submit_question_attempt');

let usuario = 0;

beforeEach(() => {
  localStorage.clear();
  Object.assign(servidor, {
    uid: `higia14-recusa-${(usuario += 1)}`,
    sessao: 'presente',
    aposBusca: null,
    aposRpc: null,
    erroBusca: null,
    erroRpc: null,
    erroNota: null,
    jaGravada: false,
    rpcs: [],
  });
  servidor.retiradas.clear();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('HIGIA-14 — o handler `question_attempt` deixa o servidor decidir', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2027, 0, 1, 12, 0, 0));
  });

  async function responder() {
    const app = await abrir();
    const op = app.sq.enqueue(servidor.uid, 'question_attempt', payload);
    await assentar();
    const atual = () => app.sq.getOps(servidor.uid).find((o) => o.id === op.id)!;
    return { ...app, op, atual };
  }

  it('10 (regressão, #166). questão retirada do ar: a RPC recusa, uma vez, e o reenvio à mão confirma quando ela volta', async () => {
    servidor.retiradas.add('q1');
    const { sq, op, atual } = await responder();

    expect(tentativas()).toHaveLength(1);
    expect(tentativas()[0].args).toMatchObject({ p_selected_option_id: null, p_client_op_id: op.clientOpId });
    expect(atual()).toMatchObject({ state: 'failed', lastError: { kind: 'validation' }, payload });
    expect(sq.failedForGood(atual())).toBe(true);

    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(tentativas()).toHaveLength(1);
    expect(atual().nextRetryAt).toBeUndefined();

    servidor.retiradas.clear();
    await sq.retryAllFailed(servidor.uid);
    await assentar();
    expect(atual().state).toBe('synced');
    expect(tentativas()).toHaveLength(2);
    expect(tentativas()[1].args).toMatchObject({ p_selected_option_id: 'opcao-q1-A', p_client_op_id: op.clientOpId });
  });

  it('11. busca vazia com a tentativa já gravada: a correção é entregue e gravada', async () => {
    servidor.retiradas.add('q1');
    servidor.jaGravada = true;
    const { atual, StorageService } = await responder();

    expect(atual()).toMatchObject({ state: 'synced', result: correcao });
    expect(StorageService.getAnswers().q1).toMatchObject({ selectedOption: 'A', isCorrect: true });
  });

  it.each<[string, Record<string, unknown>]>([
    ['Failed to fetch', { message: 'TypeError: Failed to fetch', code: '' }],
    ['429', { status: 429, message: 'Too Many Requests' }],
    ['500', { status: 500, message: 'Internal Server Error' }],
    ['503', { status: 503, message: 'Service Unavailable' }],
    ['57014', { code: '57014', message: 'canceling statement due to statement timeout' }],
    ['PGRST000', { code: 'PGRST000', message: 'Could not connect with the database due to an incorrect db-uri.' }],
    ['PGRST001', { code: 'PGRST001', message: 'Database client error. Retrying the connection.' }],
    ['PGRST002', { code: 'PGRST002', message: 'Could not query the database for the schema cache. Retrying.' }],
    ['PGRST003', { code: 'PGRST003', message: 'Timed out acquiring connection from connection pool.' }],
  ])('12. erro %s na busca da alternativa não é recusa', async (_nome, erro) => {
    servidor.erroBusca = erro;
    const { sq, op, atual } = await responder();

    expect(atual().state).toBe('pending');
    expect(sq.failedForGood(atual())).toBe(false);
    expect(tentativas()).toHaveLength(0);

    servidor.erroBusca = null;
    window.dispatchEvent(new Event('online'));
    await assentar();
    expect(atual().state).toBe('synced');
    expect(tentativas()).toHaveLength(1);
    expect(tentativas()[0].args.p_client_op_id).toBe(op.clientOpId);
  });

  /** Depois de falha de sessão: novo login e a mesma operação sobe. */
  async function entrarDeNovo(app: Awaited<ReturnType<typeof responder>>) {
    servidor.sessao = 'presente';
    servidor.erroBusca = null;
    servidor.erroRpc = null;
    servidor.retiradas.clear();
    app.setStorageUser(null);
    app.setStorageUser(servidor.uid);
    await assentar();
    expect(app.atual().state).toBe('synced');
    expect(tentativas().at(-1)!.args.p_client_op_id).toBe(app.op.clientOpId);
  }

  it('12. busca vazia sem sessão: é falha de sessão, sem chamar a RPC, e o login seguinte confirma', async () => {
    servidor.retiradas.add('q1');
    servidor.aposBusca = 'nula';
    const app = await responder();

    expect(app.atual()).toMatchObject({ state: 'failed', lastError: { kind: 'auth' } });
    expect(app.sq.failedForGood(app.atual())).toBe(false);
    expect(tentativas()).toHaveLength(0);

    await entrarDeNovo(app);
    expect(tentativas()).toHaveLength(1);
  });

  const negado = { code: '42501', message: 'permission denied for table question_options' };

  it.each<[string, 'busca' | 'rpc']>([
    ['na busca da alternativa', 'busca'],
    ['na RPC', 'rpc'],
  ])('12b (i). 42501 %s sem sessão: é falha de sessão, e o login seguinte confirma', async (_nome, onde) => {
    if (onde === 'busca') {
      servidor.erroBusca = negado;
      servidor.aposBusca = 'nula';
    } else {
      servidor.erroRpc = negado;
      servidor.aposRpc = 'nula';
    }
    const app = await responder();

    expect(app.atual()).toMatchObject({ state: 'failed', lastError: { kind: 'auth' } });
    expect(app.sq.failedForGood(app.atual())).toBe(false);
    await entrarDeNovo(app);
  });

  it.each<[string, 'erro' | 'lanca', 'busca' | 'rpc']>([
    ['devolve erro de rede, 42501 na busca', 'erro', 'busca'],
    ['lança erro de rede, 42501 na busca', 'lanca', 'busca'],
    ['devolve erro de rede, 42501 na RPC', 'erro', 'rpc'],
  ])('12b (ii). a conferência da sessão %s: pendente por rede, e `online` confirma', async (_nome, sessao, onde) => {
    if (onde === 'busca') {
      servidor.erroBusca = negado;
      servidor.aposBusca = sessao;
    } else {
      servidor.erroRpc = negado;
      servidor.aposRpc = sessao;
    }
    const { sq, op, atual } = await responder();

    expect(atual()).toMatchObject({ state: 'pending', lastError: { kind: 'network' } });
    expect(sq.failedForGood(atual())).toBe(false);

    Object.assign(servidor, { sessao: 'presente', erroBusca: null, erroRpc: null });
    window.dispatchEvent(new Event('online'));
    await assentar();
    expect(atual().state).toBe('synced');
    expect(tentativas().at(-1)!.args.p_client_op_id).toBe(op.clientOpId);
  });

  it.each<[string, 'busca' | 'rpc']>([
    ['na busca da alternativa', 'busca'],
    ['na RPC', 'rpc'],
  ])('12b (iii). 42501 %s com a sessão presente: segue recusa de permissão', async (_nome, onde) => {
    if (onde === 'busca') servidor.erroBusca = negado;
    else servidor.erroRpc = negado;
    const { sq, atual } = await responder();

    expect(atual()).toMatchObject({ state: 'failed', lastError: { kind: 'permission' } });
    expect(sq.failedForGood(atual())).toBe(true);
    expect(tentativas()).toHaveLength(onde === 'busca' ? 0 : 1);
  });

  it('13. `simulado_save`: PGRST116 na leitura da nota não é recusa', async () => {
    servidor.erroNota = { code: 'PGRST116', message: 'Cannot coerce the result to a single JSON object' };
    const { sq } = await abrir();
    sq.enqueue(servidor.uid, 'simulado_save', {
      session: { id: 's1', config: { name: 'x' }, startedAt: '2027-01-01T12:00:00.000Z', totalTimeSeconds: 1, questionIds: ['q1'], answers: {} },
    });
    await assentar();

    const [op] = sq.getOps(servidor.uid);
    expect(op).toMatchObject({ state: 'pending', attempts: 1, lastError: { kind: 'unknown' } });
    expect(sq.failedForGood(op)).toBe(false);
  });
});

describe('HIGIA-14 — Modo Estudos com uma questão retirada do ar', () => {
  const AVISO = 'Não foi possível confirmar a resposta. Revise a alternativa e tente novamente.';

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

  const config: SimuladoConfig = {
    id: 'sim-higia14',
    name: 'Simulado de teste',
    disciplineIds: [],
    themeIds: [],
    difficulties: [],
    cycles: [],
    onlyMistakes: false,
    questionCount: 2,
    timeLimitMinutes: 30,
    isExamMode: false,
  };

  const settle = (ms = 30) => act(async () => void (await new Promise((resolve) => setTimeout(resolve, ms))));
  const option = (letter: string) => screen.getByText(`Alternativa ${letter}`).closest('[role="button"]') as HTMLElement;
  const confirmButton = () => screen.queryByRole('button', { name: 'Confirmar Resposta' }) as HTMLButtonElement | null;
  const pendingButton = () => screen.queryByRole('button', { name: 'Correção pendente' });
  const answered = (n: number) => expect(screen.getByText(new RegExp(`• ${n} respondidas`))).toBeTruthy();

  async function renderSession() {
    await abrir();
    const { SimuladoSession } = await import('../../src/components/questions/SimuladoSession');
    render(
      <SimuladoSession
        config={config}
        questions={[question('q1'), question('q2')]}
        disciplines={[]}
        themes={[]}
        onFinishSession={vi.fn()}
        onOpenCompendium={vi.fn()}
      />
    );
    await settle();
  }

  async function confirmA() {
    fireEvent.click(option('A'));
    fireEvent.click(confirmButton()!);
    // `recordAnswer` confere a fila a cada 50 ms antes de devolver a tentativa.
    await settle(150);
  }

  function recusada() {
    expect(screen.getByText(AVISO)).toBeTruthy();
    answered(0);
    expect(confirmButton()!.disabled).toBe(false);
    expect(pendingButton()).toBeNull();
  }

  async function q2Corrigida() {
    fireEvent.click(screen.getByRole('button', { name: '2' }));
    await settle();
    await confirmA();
    expect(screen.getByText('Gabarito do servidor')).toBeTruthy();
    answered(1);
  }

  it('14. a recusa no primeiro envio solta a questão, com o aviso de sempre', async () => {
    servidor.retiradas.add('q1');
    await renderSession();
    await confirmA();

    recusada();
    await q2Corrigida();
  });

  it('14. pendente sem rede e recusada na volta da conexão: a tela solta a questão', async () => {
    servidor.retiradas.add('q1');
    servidor.erroBusca = { message: 'TypeError: Failed to fetch', code: '' };
    // Sem rede, `recordAnswer` não espera os 20 s: a tentativa já volta pendente.
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await renderSession();
    await confirmA();
    answered(1);
    expect(pendingButton()).not.toBeNull();

    servidor.erroBusca = null;
    onLine.mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
    await settle(150);

    recusada();
    await q2Corrigida();
  });
});
