import React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Question, SimuladoConfig } from '../../src/types';
import type { SyncOp } from '../../src/services/syncQueue';

// ============================================================================
// HIGIA-17 (regressão): a nota de um simulado podia ir para a fila errada quando
// a conta do aparelho mudava durante a gravação.
//
// Reais: a sessão de simulado, a fila, os handlers, o StorageService e os
// repositórios. Falso: o cliente Supabase, que guarda o que aceita por conta.
// ============================================================================

const servidor = vi.hoisted(() => ({
  /** Conta da sessão no servidor; `null` é sem sessão. */
  conta: null as string | null,
  /** Segura o próximo envio de uma questão até o teste soltar. */
  presas: {} as Record<string, Promise<void> | undefined>,
  /** Tentativas aceitas: `client_op_id` → de quem é e se acertou. */
  tentativas: new Map<string, { conta: string; acertou: boolean }>(),
  /** Notas aceitas. */
  notas: [] as { conta: string; id: string; nota: number }[],
  /** Quantas vezes a gravação da nota foi pedida. */
  pedidosDeNota: 0,
}));

vi.mock('../../src/lib/supabaseClient', () => {
  const getSession = async () => ({
    data: { session: servidor.conta ? { user: { id: servidor.conta } } : null },
    error: null,
  });
  const from = (tabela: string) => {
    const filtros: Record<string, unknown> = {};
    let ids: string[] = [];
    const um = () => {
      if (tabela === 'simulations') {
        const gravada = servidor.notas.find((n) => n.id === filtros.id && n.conta === servidor.conta);
        return gravada
          ? { data: { score: gravada.nota }, error: null }
          : { data: null, error: { code: 'PGRST116', message: 'sem linha' } };
      }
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
    // A conta vale a do momento do envio, mesmo que mude antes da resposta.
    const conta = servidor.conta;
    const semSessao = { data: null, error: { code: 'PGRST301', message: 'JWT expired' } };
    if (nome === 'submit_question_attempt') {
      if (!conta) return semSessao;
      const questao = String(args.p_question_id);
      const presa = servidor.presas[questao];
      if (presa) {
        servidor.presas[questao] = undefined;
        await presa;
      }
      const acertou = String(args.p_selected_option_id).endsWith('-A');
      servidor.tentativas.set(String(args.p_client_op_id), { conta, acertou });
      return {
        data: {
          is_correct: acertou,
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
      servidor.pedidosDeNota += 1;
      if (!conta) return semSessao;
      const sessao = args.p_session as { id: string; questions: unknown[]; answers: { client_op_id: string }[] };
      // Como no banco: cada tentativa tem de existir e ser de quem envia a nota.
      if (sessao.answers.some((a) => servidor.tentativas.get(a.client_op_id)?.conta !== conta)) {
        return { data: null, error: { code: '40001', message: 'tentativa da resposta do simulado ainda não foi gravada' } };
      }
      const certas = sessao.answers.filter((a) => servidor.tentativas.get(a.client_op_id)?.acertou).length;
      servidor.notas.push({ conta, id: sessao.id, nota: Math.round((certas * 100) / sessao.questions.length) });
      return { data: null, error: null };
    }
    return { data: nome === 'upsert_note' ? { conflict: false } : null, error: null };
  };
  return { isSupabaseConfigured: true, supabase: { auth: { getSession }, from, rpc } };
});
vi.mock('../../src/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: servidor.conta }, logout: async () => {} }),
}));
vi.mock('../../src/services/legacyRecovery', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/services/legacyRecovery')>()),
  recoverLegacyLocalProgress: async () => {},
}));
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

let A = '';
let B = '';
let rodada = 0;

// A primeira carga dos módulos é lenta e não entra no prazo do primeiro teste.
beforeAll(async () => void (await import('../../src/components/questions/SimuladoSession')), 60_000);

beforeEach(() => {
  rodada += 1;
  A = `higia17-a${rodada}`;
  B = `higia17-b${rodada}`;
  localStorage.clear();
  Object.assign(servidor, { conta: A, presas: {}, notas: [], pedidosDeNota: 0 });
  servidor.tentativas.clear();
  vi.useFakeTimers();
  vi.setSystemTime(Date.UTC(2027, 0, 2, 12, 0, 0));
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
});

afterEach(() => {
  cleanup();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ── Aparelho e sessão na tela ───────────────────────────────────────────────

const passar = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const QUESTOES = ['q1', 'q2', 'q3'];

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

const idDoSimulado = () => `sim-${A}`;

/** Recarrega os módulos, como ao abrir a página, e abre a sessão com A. */
async function abrirSessao(isExamMode: boolean, minutos = 60) {
  vi.resetModules();
  const { StorageService, setStorageUser } = await import('../../src/services/storage');
  const { registerSyncHandlers } = await import('../../src/services/syncHandlers');
  const { SimuladoSession } = await import('../../src/components/questions/SimuladoSession');
  registerSyncHandlers();
  setStorageUser(A);
  const config: SimuladoConfig = {
    id: idDoSimulado(),
    name: 'Simulado de teste',
    disciplineIds: [],
    themeIds: [],
    difficulties: [],
    cycles: [],
    onlyMistakes: false,
    questionCount: QUESTOES.length,
    timeLimitMinutes: minutos,
    isExamMode,
  };
  render(
    <SimuladoSession
      config={config}
      questions={QUESTOES.map(question)}
      disciplines={[]}
      themes={[]}
      onFinishSession={vi.fn()}
      onOpenCompendium={vi.fn()}
    />
  );
  await passar(100);
  return { StorageService, setStorageUser };
}
type Aparelho = Awaited<ReturnType<typeof abrirSessao>>;

/** A conta do aparelho e a da sessão no servidor passam a ser `conta`. */
async function entrar(aparelho: Aparelho, conta: string | null) {
  servidor.conta = conta;
  await act(async () => aparelho.setStorageUser(conta));
}
/** Sai a tela e entra `conta`. */
async function trocar(aparelho: Aparelho, conta: string | null) {
  cleanup();
  await entrar(aparelho, conta);
}
/** Quem respondeu volta; passa o envio periódico da fila. */
async function voltarA(aparelho: Aparelho) {
  await entrar(aparelho, A);
  await passar(61_000);
}

function prender(questionId: string) {
  let soltar!: () => void;
  servidor.presas[questionId] = new Promise<void>((resolve) => (soltar = resolve));
  return soltar;
}

async function irPara(n: number) {
  const matriz = screen.getByText('Matriz de Questões').parentElement!.querySelector('.grid')!;
  fireEvent.click(matriz.children[n - 1]);
  await passar(10);
}
const marcar = () => fireEvent.click(screen.getByText('Alternativa A').closest('[role="button"]') as HTMLElement);
async function confirmar() {
  fireEvent.click(screen.getByText('Confirmar Resposta'));
  await passar(100);
}
async function responderProva() {
  for (let n = 1; n <= QUESTOES.length; n++) {
    await irPara(n);
    marcar();
  }
}
async function finalizar() {
  fireEvent.click(screen.getByText(/^(Concluir Sessão|Finalizar Prova)$/));
  await passar(100);
}

// ── O que ficou ─────────────────────────────────────────────────────────────

type Op = SyncOp<Record<string, unknown>>;
const fila = (conta: string) => JSON.parse(localStorage.getItem(`synapse_${conta}_sync_queue_v1`) ?? '[]') as Op[];
const resumo = (conta: string) =>
  fila(conta).map((op) => `${op.category === 'simulado_save' ? 'nota' : String(op.payload.questionId)}:${op.state}`);
const notasNaFila = (conta: string) => fila(conta).filter((op) => op.category === 'simulado_save');
const rascunhos = (conta: string) => Object.keys(localStorage).filter((k) => k.startsWith(`synapse_${conta}_simulado_draft_`));
const rascunho = (conta: string) =>
  JSON.parse(localStorage.getItem(`synapse_${conta}_simulado_draft_${idDoSimulado()}`) ?? 'null') as unknown;
const semDono = () => localStorage.getItem('synapse_simulados_v1');
const contasDasTentativas = () => [...servidor.tentativas.values()].map((t) => t.conta);
const notasAceitas = () => servidor.notas.map(({ conta, nota }) => ({ conta, nota }));

/** Tudo de A subiu: 3 tentativas e 1 nota, 100%, nada pendente. */
function tudoSubiuComA() {
  expect(contasDasTentativas()).toEqual([A, A, A]);
  expect(notasAceitas()).toEqual([{ conta: A, nota: 100 }]);
  expect(resumo(A)).toEqual(['q1:synced', 'q2:synced', 'q3:synced', 'nota:synced']);
}

/** Modo Prova finalizado com o envio de q1 preso. */
async function provaGravando() {
  const soltar = prender('q1');
  const aparelho = await abrirSessao(true);
  await responderProva();
  await finalizar();
  return { aparelho, soltar };
}

describe('HIGIA-17 — a nota de um simulado podia ir para a fila errada quando a conta do aparelho mudava durante a gravação', () => {
  it('caso 1 (regressão), Modo Prova', async () => {
    const { aparelho, soltar } = await provaGravando();
    await trocar(aparelho, B);
    soltar();
    await passar(21_000);

    expect.soft(resumo(B)).toEqual([]);
    expect.soft(resumo(A)).toEqual(['q1:synced', 'q2:pending', 'q3:pending', 'nota:pending']);
    expect.soft(notasAceitas()).toEqual([]);
    expect.soft(contasDasTentativas()).toEqual([A]);

    await voltarA(aparelho);
    tudoSubiuComA();
    expect.soft(resumo(B)).toEqual([]);
  });

  it('caso 2 (regressão), Modo Prova', async () => {
    const { aparelho, soltar } = await provaGravando();
    await trocar(aparelho, null);
    soltar();
    await passar(21_000);

    expect.soft(semDono()).toBeNull();
    expect.soft(notasNaFila(A).map((op) => op.state)).toEqual(['pending']);

    await voltarA(aparelho);
    tudoSubiuComA();
  });

  it('caso 3 (regressão), Modo Estudos', async () => {
    const aparelho = await abrirSessao(false);
    for (const n of [1, 2]) {
      await irPara(n);
      marcar();
      await confirmar();
    }
    const soltar = prender('q3');
    await irPara(3);
    marcar();
    await confirmar();
    await finalizar();
    await trocar(aparelho, B);
    soltar();
    await passar(21_000);

    expect.soft(resumo(B)).toEqual([]);
    expect.soft(notasNaFila(A)).toHaveLength(1);
    expect.soft(rascunhos(B)).toEqual([]);

    await voltarA(aparelho);
    tudoSubiuComA();
  });

  it('caso 4 (regressão), Modo Prova', async () => {
    const { aparelho, soltar } = await provaGravando();
    await trocar(aparelho, null);
    aparelho.StorageService.clearLocalDataOnLogout(A, { discardUnsynced: true });
    await entrar(aparelho, B);
    soltar();
    await passar(21_000);

    expect.soft(notasNaFila(A)).toEqual([]);
    expect.soft(notasNaFila(B)).toEqual([]);
    expect.soft(semDono()).toBeNull();

    await voltarA(aparelho);
    expect.soft(servidor.pedidosDeNota).toBe(0);
    expect.soft(notasNaFila(A)).toEqual([]);
  });

  it.each(['botão', 'fim do tempo'])(
    'caso 5 (regressão), Modo Prova: %s',
    async (como) => {
      const aparelho = await abrirSessao(true, como === 'botão' ? 60 : 1);
      await responderProva();
      await entrar(aparelho, B);
      if (como === 'botão') await finalizar();
      else await passar(61_000);
      await passar(21_000);

      expect.soft(resumo(A)).toEqual([]);
      expect.soft(resumo(B)).toEqual([]);
      expect.soft(rascunho(A)).toEqual({ q1: 'A', q2: 'A', q3: 'A' });
    }
  );

  it('caso 5 (regressão), Modo Estudos', async () => {
    const aparelho = await abrirSessao(false);
    marcar();
    await entrar(aparelho, B);
    await confirmar();
    await passar(1_000);

    expect.soft(resumo(A)).toEqual([]);
    expect.soft(resumo(B)).toEqual([]);
    expect.soft(rascunhos(B)).toEqual([]);
  });

  it('caso 6', async () => {
    const presa = (conta: string, id: string, category: string, payload: Record<string, unknown>): Op => ({
      id,
      clientOpId: id,
      userId: conta,
      category,
      payload,
      createdAt: '2027-01-01T12:00:00.000Z',
      updatedAt: '2027-01-01T12:00:00.000Z',
      state: 'pending',
      attempts: 1,
      nextRetryAt: '2027-01-03T12:00:00.000Z',
    });
    const deA = ['a1', 'a2'].map((id) => presa(A, id, 'note_upsert', { targetId: id, noteText: 'anotação' }));
    const deB = [
      presa(B, 'b1', 'note_upsert', { targetId: 'b1', noteText: 'anotação' }),
      presa(B, 'b2', 'simulado_save', { session: { id: 'sim-alheio', questionIds: ['x'], answers: {} } }),
    ];
    localStorage.setItem(`synapse_${A}_sync_queue_v1`, JSON.stringify(deA));
    localStorage.setItem(`synapse_${B}_sync_queue_v1`, JSON.stringify(deB));

    const { aparelho, soltar } = await provaGravando();
    await trocar(aparelho, B);
    soltar();
    await passar(21_000);
    await voltarA(aparelho);

    const ids = (ops: Op[]) => ops.map((op) => op.id);
    expect(fila(A).filter((op) => ids(deA).includes(op.id))).toEqual(deA);
    expect(fila(B).filter((op) => ids(deB).includes(op.id))).toEqual(deB);
  });

  it('caso 7', async () => {
    const { aparelho, soltar } = await provaGravando();
    await trocar(aparelho, null);
    await entrar(aparelho, A);
    soltar();
    await passar(21_000);
    await passar(61_000);

    expect(notasNaFila(A)).toHaveLength(1);
    expect(servidor.pedidosDeNota).toBe(1);
    tudoSubiuComA();
  });
});
