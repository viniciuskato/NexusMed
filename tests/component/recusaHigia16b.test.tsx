import React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Question, SimuladoConfig } from '../../src/types';
import type { QuestionAttemptOpPayload } from '../../src/services/syncHandlers';

// ============================================================================
// HIGIA-16b (NexusMed#169): resposta recusada de vez é dita na tela e na nota,
// e o aviso pode ser dispensado sem apagar nada nem esconder outra falha.
//
// Defeitos: o "Falha ao sincronizar" de uma recusa sem conserto ficava para
// sempre, e a nota saía sem dizer que uma resposta não contou.
//
// Reais: a fila, os handlers (`registerSyncHandlers`), o StorageService, os
// repositórios, o indicador e a sessão de simulado. Falso: o cliente Supabase.
// ============================================================================

const ALVO_DA_NOTA = 'alvo-da-nota';

const servidor = vi.hoisted(() => ({
  uid: '',
  /** Questões retiradas do ar: sem alternativas e a RPC recusa. */
  retiradas: new Set<string>(),
  /** Erro da RPC de tentativa, por questão (vence a retirada). */
  erroRpc: {} as Record<string, unknown>,
  /** Como o servidor responde à gravação da nota escrita pela pessoa. */
  anotacao: 'aceita' as 'aceita' | 'conflito' | 'rede',
  /** Segura a gravação da anotação até o teste soltar. */
  segurar: null as null | Promise<void>,
  /** Tentativas gravadas: `client_op_id` → acertou. */
  aceitas: new Map<string, boolean>(),
  score: 0,
  rpcs: [] as { nome: string; args: Record<string, unknown> }[],
}));

vi.mock('../../src/lib/supabaseClient', () => {
  const getSession = async () => ({ data: { session: { user: { id: servidor.uid } } }, error: null });
  const from = (tabela: string) => {
    const filtros: Record<string, unknown> = {};
    let ids: string[] = [];
    const responder = (forma: 'lista' | 'um') => {
      if (tabela === 'simulations' && forma === 'um') return { data: { score: servidor.score }, error: null };
      if (tabela === 'question_options') {
        // A busca em lote do `simulado_save` não devolve as retiradas.
        if (forma === 'lista') {
          const data = ids
            .filter((id) => !servidor.retiradas.has(id))
            .flatMap((id) => ['A', 'B'].map((letter) => ({ id: `opcao-${id}-${letter}`, question_id: id, letter })));
          return { data, error: null };
        }
        if (servidor.retiradas.has(String(filtros.question_id))) return { data: null, error: null };
        return { data: { id: `opcao-${filtros.question_id}-${filtros.letter}` }, error: null };
      }
      if (filtros.id === 'alvo-da-nota') return { data: { id: filtros.id }, error: null };
      return { data: forma === 'lista' ? [] : null, error: null };
    };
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
      single: async () => responder('um'),
      maybeSingle: async () => responder('um'),
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
        Promise.resolve(responder('lista')).then(resolve, reject),
    };
    return consulta;
  };
  const rpc = async (nome: string, args: Record<string, unknown>) => {
    servidor.rpcs.push({ nome, args });
    if (nome === 'submit_question_attempt') {
      const questao = String(args.p_question_id);
      if (servidor.erroRpc[questao]) return { data: null, error: servidor.erroRpc[questao] };
      if (servidor.retiradas.has(questao)) {
        return { data: null, error: { code: 'P0001', message: 'questão não está publicada' } };
      }
      const acertou = String(args.p_selected_option_id).endsWith('-A');
      servidor.aceitas.set(String(args.p_client_op_id), acertou);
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
      const sessao = args.p_session as { questions: unknown[]; answers: { client_op_id: string }[] };
      // Como no banco: resposta sem a sua tentativa segura a sessão inteira.
      if (sessao.answers.some((a) => !servidor.aceitas.has(a.client_op_id))) {
        return { data: null, error: { code: '40001', message: 'tentativa da resposta do simulado ainda não foi gravada' } };
      }
      const certas = sessao.answers.filter((a) => servidor.aceitas.get(a.client_op_id)).length;
      // Sobre o total da sessão, não sobre as respostas gravadas.
      servidor.score = Math.round((certas * 10000) / sessao.questions.length) / 100;
      return { data: null, error: null };
    }
    if (nome === 'upsert_note') {
      if (servidor.segurar) await servidor.segurar;
      if (servidor.anotacao === 'rede') return { data: null, error: { message: 'TypeError: Failed to fetch', code: '' } };
      if (servidor.anotacao === 'conflito') {
        return { data: { conflict: true, server_text: 'outro texto', server_updated_at: '2027-01-01T00:00:00Z' }, error: null };
      }
      return { data: { conflict: false }, error: null };
    }
    return { data: null, error: null };
  };
  return { isSupabaseConfigured: true, supabase: { auth: { getSession }, from, rpc } };
});
vi.mock('../../src/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: servidor.uid }, logout: async () => {} }),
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

const FRASE_1 = '1 resposta não foi aceita pelo servidor e não contou. Ela continua guardada neste aparelho.';
const FRASE_2 = '2 respostas não foram aceitas pelo servidor e não contaram. Elas continuam guardadas neste aparelho.';
const NOTA_1 = '1 resposta não foi aceita pelo servidor e não contou como acerto.';
const NOTA_2 = '2 respostas não foram aceitas pelo servidor e não contaram como acerto.';
const NA_QUESTAO = 'Esta resposta não foi aceita pelo servidor e não contou.';
const PENDENTE = 'Resposta guardada. Aguardando o servidor confirmar o gabarito.';
const COM_FALHA = 'Falha ao sincronizar — toque para tentar de novo';
const ALGUNS_ITENS = /Alguns itens não puderam ser enviados/;
const REDE = { message: 'TypeError: Failed to fetch', code: '' };
const SESSAO = { message: 'JWT expired', code: 'PGRST301' };
const NEGADO = { code: '42501', message: 'permission denied for table question_attempts' };

const resposta = (questionId: string): QuestionAttemptOpPayload => ({
  questionId,
  selectedOption: 'A' as QuestionAttemptOpPayload['selectedOption'],
  timeSpentSeconds: 30,
  timestamp: '2027-01-01T12:00:00.000Z',
});

/** Carrega os módulos de novo, como ao recarregar a página. */
async function abrir() {
  vi.resetModules();
  const sq = await import('../../src/services/syncQueue');
  const { StorageService, setStorageUser } = await import('../../src/services/storage');
  const { registerSyncHandlers } = await import('../../src/services/syncHandlers');
  const { SyncStatusIndicator } = await import('../../src/components/common/SyncStatusIndicator');
  const { SimuladoSession } = await import('../../src/components/questions/SimuladoSession');
  registerSyncHandlers();
  setStorageUser(servidor.uid);
  return { sq, StorageService, SyncStatusIndicator, SimuladoSession };
}
type App = Awaited<ReturnType<typeof abrir>>;

const passar = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const tentativas = (questionId: string) =>
  servidor.rpcs.filter((r) => r.nome === 'submit_question_attempt' && r.args.p_question_id === questionId);
const guardadas = () =>
  JSON.parse(localStorage.getItem(`synapse_${servidor.uid}_sync_queue_v1`) ?? '[]') as Record<string, unknown>[];

const botao = (nome: string) => screen.queryByRole('button', { name: nome });
async function tocar(nome: string) {
  fireEvent.click(screen.getByRole('button', { name: nome }));
  await passar(100);
}
const tem = (texto: string | RegExp) => screen.queryByText(texto) !== null;
const painelAberto = () => tem('Sincronização');

let usuario = 0;

// A primeira carga dos módulos é lenta e não entra no prazo do primeiro teste.
beforeAll(async () => void (await import('../../src/components/questions/SimuladoSession')), 60_000);

beforeEach(() => {
  localStorage.clear();
  Object.assign(servidor, {
    uid: `higia16b-${(usuario += 1)}`,
    erroRpc: {},
    anotacao: 'aceita',
    segurar: null,
    score: 0,
    rpcs: [],
  });
  servidor.retiradas.clear();
  servidor.aceitas.clear();
  vi.useFakeTimers();
  vi.setSystemTime(Date.UTC(2027, 0, 1, 12, 0, 0));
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

// ---------------------------------------------------------------------------
// Aviso
// ---------------------------------------------------------------------------

/** Enfileira respostas de questões retiradas do ar: o servidor recusa de vez. */
async function recusar(app: App, ...questoes: string[]) {
  for (const q of questoes) {
    servidor.retiradas.add(q);
    app.sq.enqueue(servidor.uid, 'question_attempt', resposta(q));
    await passar(100);
  }
}
async function anotar(app: App) {
  app.sq.enqueue(servidor.uid, 'note_upsert', { targetId: ALVO_DA_NOTA, noteText: 'minha anotação' });
  await passar(100);
}
async function mostrar(app: App) {
  render(<app.SyncStatusIndicator />);
  await passar(100);
}

describe('HIGIA-16b — o aviso da resposta recusada', () => {
  it('1 (regressão, NexusMed#169). "Dispensar aviso" some com o indicador sem apagar nem enviar nada', async () => {
    const app = await abrir();
    await recusar(app, 'q1');
    await mostrar(app);
    await tocar(COM_FALHA);

    expect(tem(FRASE_1)).toBe(true);
    expect(botao('Tentar novamente')).not.toBeNull();
    const antes = guardadas();
    const envios = servidor.rpcs.length;
    expect(antes).toHaveLength(1);
    expect(antes[0]).toMatchObject({ state: 'failed', attempts: 1, lastError: { kind: 'validation' } });

    await tocar('Dispensar aviso');

    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(servidor.rpcs).toHaveLength(envios);
    // Só ganha a marca: todo o resto, inclusive o estado, fica igual.
    expect(guardadas()).toEqual([{ ...antes[0], recusaDispensada: true }]);

    cleanup();
    const depois = await abrir();
    await mostrar(depois);
    await passar(60_000);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(servidor.rpcs).toHaveLength(envios);
    expect(depois.sq.getSummary(servidor.uid).failed).toBe(1);
    expect(depois.StorageService.clearLocalDataOnLogout(servidor.uid)).toBe(false);
    expect(guardadas()).toHaveLength(1);
  });

  it('C2. recusada junto de falha de sessão: rótulo de login, mais a frase e o botão', async () => {
    const app = await abrir();
    await recusar(app, 'q1');
    servidor.erroRpc = { q2: SESSAO };
    app.sq.enqueue(servidor.uid, 'question_attempt', resposta('q2'));
    await passar(100);
    await mostrar(app);
    await tocar('Faça login novamente para sincronizar');

    expect(tem(FRASE_1)).toBe(true);
    expect(tem('2 item(ns) com falha')).toBe(true);
    await tocar('Dispensar aviso');

    expect(botao('Faça login novamente para sincronizar')).not.toBeNull();
    expect(tem('1 item(ns) com falha')).toBe(true);
    expect(tem(/não foi aceita|não foram aceitas/)).toBe(false);
    expect(botao('Dispensar aviso')).toBeNull();
    expect(guardadas().map((op) => op.recusaDispensada)).toEqual([true, undefined]);
  });

  it('2. duas recusadas e uma anotação em conflito: só as respostas são dispensadas', async () => {
    servidor.anotacao = 'conflito';
    const app = await abrir();
    await recusar(app, 'q1', 'q2');
    await anotar(app);
    await mostrar(app);
    await tocar(COM_FALHA);

    expect(tem(FRASE_2)).toBe(true);
    expect(tem('3 item(ns) com falha')).toBe(true);
    await tocar('Dispensar aviso');

    expect(tem('1 item(ns) com falha')).toBe(true);
    expect(botao(COM_FALHA)).not.toBeNull();
    expect(tem(/não foi aceita|não foram aceitas/)).toBe(false);
    expect(botao('Dispensar aviso')).toBeNull();
    expect(guardadas().map((op) => op.recusaDispensada)).toEqual([true, true, undefined]);
  });

  it('3. falha de sessão numa resposta não é recusa: nada a dispensar', async () => {
    servidor.erroRpc = { q1: SESSAO };
    const app = await abrir();
    app.sq.enqueue(servidor.uid, 'question_attempt', resposta('q1'));
    await passar(100);
    await mostrar(app);
    await tocar('Faça login novamente para sincronizar');

    expect(tem('1 item(ns) com falha')).toBe(true);
    expect(tem(/não foi aceita|não foram aceitas/)).toBe(false);
    expect(botao('Dispensar aviso')).toBeNull();
  });

  it('3. resposta `failed` por rede, que a fila ainda reenvia, não é recusa', async () => {
    servidor.erroRpc = { q1: REDE };
    const app = await abrir();
    app.sq.__setTestBackoffOverride(1, 1); // a 1ª falha já é a última tentativa agendada
    app.sq.enqueue(servidor.uid, 'question_attempt', resposta('q1'));
    await passar(100);
    await mostrar(app);
    await tocar(COM_FALHA);

    expect(guardadas()[0]).toMatchObject({ state: 'failed', lastError: { kind: 'network' } });
    expect(tem(/não foi aceita|não foram aceitas/)).toBe(false);
    expect(botao('Dispensar aviso')).toBeNull();
  });

  it('4 e 5d. outra recusa depois de dispensar: volta fechado, contando só a nova', async () => {
    const app = await abrir();
    await recusar(app, 'q1');
    await mostrar(app);
    await tocar(COM_FALHA);
    await tocar('Dispensar aviso');
    expect(screen.queryAllByRole('button')).toHaveLength(0);

    await recusar(app, 'q2');

    expect(botao(COM_FALHA)).not.toBeNull();
    expect(painelAberto()).toBe(false);
    await tocar(COM_FALHA);
    expect(tem(FRASE_1)).toBe(true);
    expect(tem('1 item(ns) com falha')).toBe(true);
  });

  /** Uma dispensada e uma anotação em falha, que mantém o "Tentar novamente" na tela. */
  async function dispensadaEAnotacaoEmFalha() {
    servidor.anotacao = 'conflito';
    const app = await abrir();
    await recusar(app, 'q1');
    await anotar(app);
    await mostrar(app);
    await tocar(COM_FALHA);
    await tocar('Dispensar aviso');
    expect(tem('1 item(ns) com falha')).toBe(true);
    return app;
  }

  it.each<[string, () => void, () => void]>([
    [
      'recusada de novo: segue fora do aviso',
      () => {},
      () => {
        expect(guardadas()[0]).toMatchObject({ state: 'failed', recusaDispensada: true });
        expect(tem('1 item(ns) com falha')).toBe(true);
        expect(tem(/não foi aceita|não foram aceitas/)).toBe(false);
        expect(botao('Dispensar aviso')).toBeNull();
      },
    ],
    [
      'aceita: vira `synced`',
      () => servidor.retiradas.clear(),
      () => {
        expect(guardadas()[0]).toMatchObject({ state: 'synced' });
        expect(tem('1 item(ns) com falha')).toBe(true);
      },
    ],
    [
      'volta com falha de sessão: "Faça login novamente"',
      () => (servidor.erroRpc = { q1: SESSAO }),
      () => {
        expect(botao('Faça login novamente para sincronizar')).not.toBeNull();
        expect(guardadas()[0]).toMatchObject({ state: 'failed', lastError: { kind: 'auth' } });
      },
    ],
    [
      'volta com falha de rede: "aguardando envio"',
      () => (servidor.erroRpc = { q1: REDE }),
      () => {
        expect(guardadas()[0]).toMatchObject({ state: 'pending', lastError: { kind: 'network' } });
        expect(tem('1 item(ns) aguardando envio')).toBe(true);
        expect(tem('1 item(ns) com falha')).toBe(true);
      },
    ],
  ])('5 e 5b. "Tentar novamente" envia a dispensada uma vez; %s', async (_nome, preparar, conferir) => {
    await dispensadaEAnotacaoEmFalha();
    expect(tentativas('q1')).toHaveLength(1);
    preparar();

    await tocar('Tentar novamente');

    expect(tentativas('q1')).toHaveLength(2);
    conferir();
  });

  it('5c. dispensada mais 1 pendente: "Aguardando sincronização", sem "com falha"', async () => {
    servidor.anotacao = 'rede';
    const app = await abrir();
    await recusar(app, 'q1');
    await anotar(app);
    await mostrar(app);
    await tocar(COM_FALHA);
    await tocar('Dispensar aviso');

    expect(botao('Aguardando sincronização')).not.toBeNull();
    expect(tem('1 item(ns) aguardando envio')).toBe(true);
    expect(tem(/com falha/)).toBe(false);
    expect(botao('Tentar novamente')).toBeNull();
  });

  it('5c. dispensada mais progresso antigo: "Há progresso antigo para revisar"', async () => {
    const app = await abrir();
    localStorage.setItem(
      `synapse_${servidor.uid}_sync_legacy_recovered_v1`,
      JSON.stringify({ ambiguous: { q9: { questionId: 'q9', detectedAt: '2027-01-01T00:00:00Z' } } })
    );
    await recusar(app, 'q1');
    await mostrar(app);
    await tocar(COM_FALHA);
    await tocar('Dispensar aviso');

    expect(botao('Há progresso antigo para revisar')).not.toBeNull();
    expect(tem(/com falha/)).toBe(false);
    expect(botao('Revisar')).not.toBeNull();
  });

  it('5c. dispensada por permissão mais anotação em falha de rede: sem "Alguns itens…"', async () => {
    servidor.erroRpc = { q1: NEGADO };
    servidor.anotacao = 'rede';
    const app = await abrir();
    app.sq.__setTestBackoffOverride(1, 1);
    app.sq.enqueue(servidor.uid, 'question_attempt', resposta('q1'));
    await passar(100);
    await anotar(app);
    await mostrar(app);
    await tocar(COM_FALHA);
    expect(tem(ALGUNS_ITENS)).toBe(true);

    await tocar('Dispensar aviso');

    expect(tem('1 item(ns) com falha')).toBe(true);
    expect(tem(ALGUNS_ITENS)).toBe(false);
  });

  it('5e. dispensar com outro envio em curso: a marca não se perde quando ele termina', async () => {
    const app = await abrir();
    await recusar(app, 'q1');
    let soltar!: () => void;
    servidor.segurar = new Promise<void>((resolve) => (soltar = resolve));
    await anotar(app);
    expect(guardadas()[1]).toMatchObject({ state: 'syncing' });
    await mostrar(app);
    await tocar('Sincronizando…');
    await tocar('Dispensar aviso');

    soltar();
    await passar(100);

    expect(guardadas()[1]).toMatchObject({ state: 'synced' });
    expect(guardadas()[0]).toMatchObject({ state: 'failed', recusaDispensada: true });
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Nota
// ---------------------------------------------------------------------------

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
const questoes = [question('q1'), question('q2'), question('q3')];

async function simulado(isExamMode: boolean, lista = questoes) {
  const app = await abrir();
  const config: SimuladoConfig = {
    id: `sim-${servidor.uid}`,
    name: 'Simulado de teste',
    disciplineIds: [],
    themeIds: [],
    difficulties: [],
    cycles: [],
    onlyMistakes: false,
    questionCount: lista.length,
    timeLimitMinutes: 30,
    isExamMode,
  };
  render(
    <>
      <app.SyncStatusIndicator />
      <app.SimuladoSession
        config={config}
        questions={lista}
        disciplines={[]}
        themes={[]}
        onFinishSession={vi.fn()}
        onOpenCompendium={vi.fn()}
      />
    </>
  );
  await passar(100);
  return app;
}

const opcao = (letter: string) => screen.getByText(`Alternativa ${letter}`).closest('[role="button"]') as HTMLElement;
const cartao = () => document.querySelector('[data-answer-origin]') as HTMLElement;
const irPara = async (n: number) => {
  fireEvent.click(screen.getByRole('button', { name: String(n) }));
  await passar(100);
};
/** Marca as questões 1, 2 e 3 (e confirma, no Modo Estudos). */
async function responder(isExamMode: boolean, letras: string[] = ['A', 'A', 'A'], espera = 500) {
  for (const [i, letra] of letras.entries()) {
    await irPara(i + 1);
    fireEvent.click(opcao(letra));
    if (!isExamMode) {
      fireEvent.click(screen.getByRole('button', { name: 'Confirmar Resposta' }));
      await passar(espera);
    }
  }
}
async function terminar(espera = 500) {
  fireEvent.click(screen.getByRole('button', { name: /Concluir Sessão|Finalizar Prova/ }));
  await passar(espera);
}
async function redeVolta() {
  servidor.erroRpc = {};
  window.dispatchEvent(new Event('online'));
  await passar(500);
}
const notaNaTela = (porcento: string, certas: number, total = 3) => {
  expect(tem(porcento)).toBe(true);
  expect(tem(`Você acertou ${certas} de ${total} questões`)).toBe(true);
};
/** A frase do que não contou, como está no quadro. */
const fraseDaNota = () => screen.queryByText(/como acerto\.$/)?.textContent ?? null;

describe('HIGIA-16b — o que não contou, na nota', () => {
  it('6a (regressão, NexusMed#169). Modo Prova com q1 retirada do ar: a nota diz que 1 não contou', async () => {
    servidor.retiradas.add('q1');
    await simulado(true);
    await responder(true);
    await terminar();

    notaNaTela('66.67%', 2);
    expect(tem(NOTA_1)).toBe(true);
    const acertos = screen.getByText('Você acertou 2 de 3 questões');
    expect(acertos.nextElementSibling?.textContent).toBe(NOTA_1);
  });

  it.each<[string, string[], string, number, string | null]>([
    ['q1 e q2 retiradas', ['q1', 'q2'], '33.33%', 1, NOTA_2],
    ['nenhuma retirada', [], '100%', 3, null],
  ])('6b. %s', async (_nome, retiradas, porcento, certas, frase) => {
    for (const q of retiradas) servidor.retiradas.add(q);
    await simulado(true);
    await responder(true);
    await terminar();

    notaNaTela(porcento, certas);
    if (frase) expect(tem(frase)).toBe(true);
    else expect(tem(/não foi aceita|não foram aceitas/)).toBe(false);
  });

  it('6c. a recusa que chega depois da nota aparece sozinha, e a nota continua', async () => {
    servidor.retiradas.add('q1');
    servidor.erroRpc = { q1: { status: 500, message: 'Internal Server Error' } };
    await simulado(true);
    await responder(true);
    await terminar(25_000);
    notaNaTela('66.67%', 2);
    expect(tem(NOTA_1)).toBe(false);

    await redeVolta();

    expect(tem(NOTA_1)).toBe(true);
    notaNaTela('66.67%', 2);
    expect(tem('Falha na correção')).toBe(false);
  });

  it('6d. Modo Estudos: recusa antes de finalizar não entra na frase da nota', async () => {
    servidor.retiradas.add('q1');
    await simulado(false);
    await responder(false);
    expect(screen.getByText(/• 2 respondidas/)).toBeTruthy();
    await terminar();

    notaNaTela('66.67%', 2);
    expect(tem(/não foi aceita|não foram aceitas/)).toBe(false);
  });

  it('6d. Modo Estudos: pendente recusada depois de finalizar entra na frase, e a nota continua', async () => {
    servidor.retiradas.add('q1');
    servidor.erroRpc = { q1: REDE };
    await simulado(false);
    await responder(false, ['A', 'A', 'A'], 25_000);
    await terminar(25_000);
    notaNaTela('66.67%', 2);
    expect(tem(NOTA_1)).toBe(false);

    await redeVolta();

    expect(tem(NOTA_1)).toBe(true);
    notaNaTela('66.67%', 2);
    expect(tem('Falha na correção')).toBe(false);
  });

  it('6e. dispensar o aviso do topo não tira a frase da nota', async () => {
    servidor.retiradas.add('q1');
    await simulado(true);
    await responder(true);
    await terminar();

    await tocar(COM_FALHA);
    await tocar('Dispensar aviso');

    expect(botao(COM_FALHA)).toBeNull();
    expect(tem(NOTA_1)).toBe(true);
  });

  it.each([
    ['Prova', true],
    ['Estudos', false],
  ])('6f. Modo %s: recusada não é errada, e a questão recusada não manda tentar de novo', async (_nome, isExamMode) => {
    servidor.retiradas.add('q1');
    if (!isExamMode) servidor.erroRpc = { q1: REDE }; // pendente ao concluir; recusada depois
    await simulado(isExamMode);
    await responder(isExamMode, ['A', 'A', 'B'], isExamMode ? 500 : 25_000);
    await terminar(isExamMode ? 500 : 25_000);
    if (!isExamMode) await redeVolta();

    notaNaTela('33.33%', 1);
    expect(tem('A questão errada foi para o caderno de erros.')).toBe(true);
    expect(tem(/erradas foram/)).toBe(false);

    const semTentarDeNovo = async () => {
      await irPara(1);
      expect(tem(NA_QUESTAO)).toBe(true);
      expect(cartao().textContent).not.toContain('Tentar novamente');
    };
    await semTentarDeNovo();
    await tocar(COM_FALHA);
    await tocar('Dispensar aviso');
    await semTentarDeNovo();
  });

  it('6f. questão sem correção por rede segue pendente, sem o texto de recusa', async () => {
    servidor.erroRpc = { q1: REDE };
    await simulado(true);
    await responder(true);
    await terminar(50_000);

    expect(tem('Correção pendente')).toBe(true);
    await irPara(1);
    expect(cartao().textContent).toContain(PENDENTE);
    expect(tem(NA_QUESTAO)).toBe(false);
  });

  it('6g. gravação que falhou e foi refeita não herda a recusa da tentativa anterior', async () => {
    servidor.retiradas.add('q1');
    const app = await simulado(true);
    await responder(true);
    vi.spyOn(app.StorageService, 'saveSimuladoSession').mockImplementationOnce(() => {
      throw new Error('armazenamento cheio');
    });
    await terminar();
    expect(tem(/Não foi possível gravar a prova agora/)).toBe(true);

    servidor.retiradas.clear();
    await terminar();

    notaNaTela('100%', 3);
    expect(tem(/não foi aceita|não foram aceitas/)).toBe(false);
  });

  it.each([
    ['Prova', true],
    ['Estudos', false],
  ])('6h. Modo %s: recusada que o reenvio entrega antes da nota entra nela, sem a frase', async (_nome, isExamMode) => {
    // Recusa com a questão ainda no ar: a nota espera por essa resposta.
    servidor.erroRpc = { q1: isExamMode ? NEGADO : REDE };
    await simulado(isExamMode);
    await responder(isExamMode, ['A', 'A', 'A'], isExamMode ? 500 : 25_000);
    await terminar(50_000);
    if (!isExamMode) {
      servidor.erroRpc = { q1: NEGADO };
      window.dispatchEvent(new Event('online'));
      await passar(500);
    }
    expect(tem('Falha na correção')).toBe(true);

    servidor.erroRpc = {};
    await tocar(COM_FALHA);
    await tocar('Tentar novamente');
    window.dispatchEvent(new Event('online')); // a sessão estava na espera do reenvio
    await passar(500);

    notaNaTela('100%', 3);
    expect(tem(/não foi aceita|não foram aceitas/)).toBe(false);
    expect(tem('Nenhum erro para revisar.')).toBe(true);
    await irPara(1);
    expect(tem(NA_QUESTAO)).toBe(false);
    expect(cartao().textContent).toContain('Gabarito de q1');
  });

  it('R7. "Falha na correção" só manda usar "Tentar novamente" enquanto o aviso tem o botão', async () => {
    // Recusa com a questão ainda no ar: a nota não vem.
    servidor.erroRpc = { q1: NEGADO };
    await simulado(true);
    await responder(true);
    await terminar(50_000);

    const CURTA = 'Suas respostas continuam guardadas.';
    const INTEIRA = `${CURTA} Use “Tentar novamente” no indicador de sincronização.`;
    expect(tem('Falha na correção')).toBe(true);
    expect(tem(INTEIRA)).toBe(true);
    expect(tem(/não foi aceita|não foram aceitas/)).toBe(false);

    await tocar(COM_FALHA);
    await tocar('Dispensar aviso');

    expect(tem('Falha na correção')).toBe(true);
    expect(tem(CURTA)).toBe(true);
    expect(tem(INTEIRA)).toBe(false);
  });

  // A fila guarda só as 30 últimas aceitas: com mais do que isso, quem só olha
  // na chegada da nota já não acha as primeiras.
  const muitas = Array.from({ length: 32 }, (_, i) => question(`q${i + 1}`));
  /** q6, q7 e q8 erradas; as outras certas. */
  const letras = muitas.map((_, i) => (i >= 5 && i < 8 ? 'B' : 'A'));
  const emTodas = (erro: unknown) => Object.fromEntries(muitas.map((q) => [q.id, erro]));

  /** As 32 recusadas com a nota ainda na espera: as questões seguem no ar. */
  async function todasRecusadas(isExamMode: boolean) {
    const rede = vi.spyOn(navigator, 'onLine', 'get');
    rede.mockReturnValue(isExamMode); // Modo Estudos sem rede: confirmar não espera o servidor
    servidor.erroRpc = emTodas(isExamMode ? NEGADO : REDE);
    await simulado(isExamMode, muitas);
    await responder(isExamMode, letras, 100);
    // 25 s: a sessão falhou há pouco e ainda espera o próximo envio quando o reenvio sai.
    await terminar(isExamMode ? 25_000 : 500);
    if (!isExamMode) {
      rede.mockReturnValue(true);
      servidor.erroRpc = emTodas(NEGADO);
      window.dispatchEvent(new Event('online'));
      await passar(1_000);
    }
    expect(tem('Falha na correção')).toBe(true);
  }
  async function reenviarTudo() {
    servidor.erroRpc = {};
    await tocar(COM_FALHA);
    await tocar('Tentar novamente');
    await passar(1_000);
    window.dispatchEvent(new Event('online')); // a sessão estava na espera do reenvio
    await passar(1_000);
  }

  it.each([
    ['Prova', true],
    ['Estudos', false],
  ])(
    'C1. Modo %s: 32 recusadas aceitas no reenvio antes da nota, nenhuma segue como não contada',
    async (_nome, isExamMode) => {
      await todasRecusadas(isExamMode);
      await reenviarTudo();

      notaNaTela('90.63%', 29, 32);
      expect(servidor.aceitas.size).toBe(32);
      expect(fraseDaNota()).toBeNull();
      expect(tem('As 3 erradas foram para o caderno de erros.')).toBe(true);
      for (const n of [1, 32]) {
        await irPara(n);
        expect(tem(NA_QUESTAO)).toBe(false);
        expect(cartao().textContent).toContain(`Gabarito de q${n}`);
      }
    },
    60_000
  );

  it.each([
    ['Prova', true],
    ['Estudos', false],
  ])(
    'C1. Modo %s: 31 aceitas e 1 recusada de novo, a frase diz 1',
    async (_nome, isExamMode) => {
      await todasRecusadas(isExamMode);
      servidor.retiradas.add('q1');
      await reenviarTudo();

      notaNaTela('87.5%', 28, 32);
      expect(servidor.aceitas.size).toBe(31);
      expect(fraseDaNota()).toBe(NOTA_1);
      expect(tem('As 3 erradas foram para o caderno de erros.')).toBe(true);
      await irPara(1);
      expect(tem(NA_QUESTAO)).toBe(true);
      await irPara(32);
      expect(cartao().textContent).toContain('Gabarito de q32');
    },
    60_000
  );

  it.each([
    ['Prova', true],
    ['Estudos', false],
  ])('C1. Modo %s: aceita depois da nota continua dita como não contada', async (_nome, isExamMode) => {
    servidor.retiradas.add('q1');
    if (!isExamMode) servidor.erroRpc = { q1: REDE };
    await simulado(isExamMode);
    await responder(isExamMode, ['A', 'A', 'A'], isExamMode ? 500 : 25_000);
    await terminar(isExamMode ? 500 : 25_000);
    if (!isExamMode) await redeVolta();
    expect(fraseDaNota()).toBe(NOTA_1);

    servidor.retiradas.clear();
    await tocar(COM_FALHA);
    await tocar('Tentar novamente');
    await passar(1_000);

    expect(guardadas().filter((op) => op.state !== 'synced')).toEqual([]);
    notaNaTela('66.67%', 2);
    expect(fraseDaNota()).toBe(NOTA_1);
    await irPara(1);
    expect(tem(NA_QUESTAO)).toBe(true);
  });

  // Outra aba: outra cópia da fila sobre o mesmo armazenamento. O que ela grava
  // não avisa esta, que só relê no próprio movimento seguinte.

  /** "Tentar novamente" na outra aba, que envia também a sessão na espera. */
  async function reenviarNaOutraAba() {
    const outra = await abrir();
    await outra.sq.retryAllFailed(servidor.uid);
    void outra.sq.flush(servidor.uid, true);
    await passar(500);
    return outra;
  }
  const tudoContou = async () => {
    notaNaTela('100%', 3);
    expect(fraseDaNota()).toBeNull();
    expect(tem('Nenhum erro para revisar.')).toBe(true);
    await irPara(1);
    expect(tem(NA_QUESTAO)).toBe(false);
    expect(cartao().textContent).toContain('Gabarito de q1');
  };
  const umaNaoContou = async () => {
    notaNaTela('66.67%', 2);
    expect(fraseDaNota()).toBe(NOTA_1);
    expect(tem('Nenhum erro para revisar.')).toBe(true);
    await irPara(1);
    expect(tem(NA_QUESTAO)).toBe(true);
  };
  const modos: [string, boolean][] = [
    ['Prova', true],
    ['Estudos', false],
  ];

  it.each(modos)('Outra aba, Modo %s: recusada que ela entrega antes da nota entra nela', async (_nome, isExamMode) => {
    servidor.erroRpc = { q1: REDE };
    const app = await simulado(isExamMode);
    await responder(isExamMode, ['A', 'A', 'A'], isExamMode ? 500 : 25_000);
    await terminar(50_000);
    servidor.erroRpc = { q1: NEGADO };
    window.dispatchEvent(new Event('online'));
    await passar(500);
    expect(tem('Falha na correção')).toBe(true);

    servidor.erroRpc = {};
    await reenviarNaOutraAba();
    expect(guardadas().filter((op) => op.state !== 'synced')).toEqual([]);
    expect(tem('Falha na correção')).toBe(true); // esta aba ainda não sabe

    await anotar(app);

    await tudoContou();
  });

  it('Outra aba, Modo Prova em "Gravando…": recusada que ela entrega antes da nota entra nela', async () => {
    servidor.erroRpc = { q1: NEGADO };
    await simulado(true);
    await responder(true);
    await terminar();
    expect(tem(/Gravando/)).toBe(true);

    servidor.erroRpc = {};
    await reenviarNaOutraAba();

    await tudoContou();
  });

  it.each(modos)('Outra aba, Modo %s: aceita depois da nota na tela continua não contada', async (_nome, isExamMode) => {
    servidor.retiradas.add('q1');
    if (!isExamMode) servidor.erroRpc = { q1: REDE };
    const app = await simulado(isExamMode);
    await responder(isExamMode, ['A', 'A', 'A'], isExamMode ? 500 : 25_000);
    await terminar(isExamMode ? 500 : 25_000);
    if (!isExamMode) await redeVolta();
    await umaNaoContou();

    servidor.retiradas.clear();
    await reenviarNaOutraAba();
    await anotar(app);

    expect(guardadas().filter((op) => op.state !== 'synced')).toEqual([]);
    await umaNaoContou();
  });

  it.each(modos)('Outra aba, Modo %s: aceita depois da nota que esta aba ainda não viu, continua não contada', async (_nome, isExamMode) => {
    // q2 sem rede segura a sessão; q1, retirada do ar, é recusada.
    servidor.erroRpc = { q1: REDE, q2: REDE };
    const app = await simulado(isExamMode);
    await responder(isExamMode, ['A', 'A', 'A'], isExamMode ? 500 : 25_000);
    await terminar(50_000);
    servidor.retiradas.add('q1');
    servidor.erroRpc = { q2: REDE };
    window.dispatchEvent(new Event('online'));
    await passar(500);
    expect(tem('Falha na correção')).toBe(true);

    servidor.erroRpc = {};
    const outra = await reenviarNaOutraAba(); // q2 e a nota; q1 recusada de novo
    expect(guardadas().filter((op) => op.state !== 'synced')).toHaveLength(1);
    servidor.retiradas.clear();
    await outra.sq.retryAllFailed(servidor.uid);
    await passar(500);
    expect(guardadas().filter((op) => op.state !== 'synced')).toEqual([]);
    expect(tem('Falha na correção')).toBe(true); // esta aba ainda não sabe

    await anotar(app);

    await umaNaoContou();
  });
});

// HIGIA-10b (correção da revisão): a página só desce pela correção do envio feito agora. Aqui a recusada é
// aceita no reenvio, com a sessão terminada e a questão aberta, e nada pode se mexer.
describe('HIGIA-10b — a recusada aceita no reenvio não move a página', () => {
  const pedidos = () => vi.mocked(window.scrollTo).mock.calls.filter((c) => (c as unknown[]).length === 1).length;

  it.each([
    ['Prova', true],
    ['Estudos', false],
  ])('Modo %s terminado: "Tentar novamente" aceito com a questão recusada aberta', async (_nome, isExamMode) => {
    servidor.erroRpc = { q1: isExamMode ? NEGADO : REDE };
    await simulado(isExamMode);
    await responder(isExamMode, ['A', 'A', 'A'], isExamMode ? 500 : 25_000);
    await terminar(50_000);
    if (!isExamMode) {
      servidor.erroRpc = { q1: NEGADO };
      window.dispatchEvent(new Event('online'));
      await passar(500);
    }
    expect(tem('Falha na correção')).toBe(true);
    await irPara(1);
    expect(tem(NA_QUESTAO)).toBe(true);
    const antes = pedidos();

    servidor.erroRpc = {};
    await tocar(COM_FALHA);
    await tocar('Tentar novamente');
    window.dispatchEvent(new Event('online')); // a sessão estava na espera do reenvio
    await passar(500);

    expect(cartao().textContent).toContain('Gabarito de q1');
    expect(pedidos()).toBe(antes);
  });
});
