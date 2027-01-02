import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SyncOp } from '../../src/services/syncQueue';
import type { QuestionAttemptOpPayload } from '../../src/services/syncHandlers';

// ============================================================================
// HIGIA-16a — o sinal de volta da conexão não se perde, nada sai (nem entra no
// aparelho) pela conta de outra pessoa, e as respostas da mesma questão chegam
// ao servidor na ordem em que foram dadas.
//
// Reais: a fila, os handlers (`registerSyncHandlers`), o StorageService e o
// repositório de respostas. Falso: o cliente Supabase. Cada teste carrega os
// módulos de novo e usa o seu UID.
// ============================================================================

interface Chamada {
  alvo: string;
  /** Conta da sessão no momento em que o pedido saiu. */
  uid: string | null;
  args: Record<string, unknown>;
}

const servidor = vi.hoisted(() => ({
  /** Conta da sessão de agora (`null` = sem sessão, sem erro). */
  sessao: null as string | null,
  /** Como `getSession` responde agora. */
  leitura: 'ok' as 'ok' | 'erro' | 'lanca',
  /** O próximo `getSession` fica preso até `soltar`. */
  prenderSessao: false,
  soltar: null as null | ((como: 'erro' | 'lanca') => void),
  consultas: 0,
  /** Roda uma vez, na próxima consulta da sessão, já com a resposta pronta. */
  aoConsultar: null as null | (() => void),
  /** A sessão foi encerrada no servidor ("Sair" em outro aparelho): `getUser` descobre. */
  revogada: false,
  /** `getUser` não alcança o servidor. */
  usuarioSemRede: false,
  /** Roda quando uma leitura (tabela ou `getUser`) já tem a resposta pronta. */
  aoLer: null as null | ((alvo: string) => void),
  /** Roda quando uma gravação (RPC ou tabela) já saiu. */
  aoGravar: null as null | ((alvo: string) => void),
  linhas: {} as Record<string, Record<string, unknown> | null>,
  erroLeitura: {} as Record<string, unknown>,
  /** Resposta de cada gravação; `undefined` = a de sempre (aceita). */
  responder: null as null | ((c: Chamada) => unknown),
  gravacoes: [] as Chamada[],
}));

const correcao = vi.hoisted(() => ({
  is_correct: false,
  correct_option_id: 'A',
  general_commentary: 'Gabarito do servidor',
  high_yield_summary: '',
  options: [],
  references: [],
}));

vi.mock('../../src/lib/supabaseClient', async () => {
  // Os erros que o `getUser` de verdade devolve, da própria biblioteca.
  const { AuthRetryableFetchError, AuthSessionMissingError } = await import('@supabase/auth-js');
  const falhaDeRede = () => new TypeError('Failed to fetch');
  const sessaoAgora = () => {
    if (servidor.leitura === 'lanca') throw falhaDeRede();
    if (servidor.leitura === 'erro') return { data: { session: null }, error: falhaDeRede() };
    return { data: { session: servidor.sessao ? { user: { id: servidor.sessao } } : null }, error: null };
  };
  const getSession = async () => {
    servidor.consultas += 1;
    if (servidor.prenderSessao) {
      servidor.prenderSessao = false;
      return new Promise((resolve, reject) => {
        servidor.soltar = (como) => (como === 'lanca' ? reject(falhaDeRede()) : resolve({ data: { session: null }, error: falhaDeRede() }));
      });
    }
    const resposta = sessaoAgora();
    const depois = servidor.aoConsultar;
    servidor.aoConsultar = null;
    depois?.();
    return resposta;
  };
  const getUser = async () => {
    // Como a biblioteca: ao ver que a sessão acabou no servidor, ela a apaga daqui.
    if (servidor.revogada) servidor.sessao = null;
    const resposta = servidor.usuarioSemRede
      ? { data: { user: null }, error: new AuthRetryableFetchError('Failed to fetch', 0) }
      : servidor.sessao
        ? { data: { user: { id: servidor.sessao } }, error: null }
        : { data: { user: null }, error: new AuthSessionMissingError() };
    servidor.aoLer?.('getUser');
    return resposta;
  };
  const gravar = (alvo: string, args: Record<string, unknown>) => {
    const chamada = { alvo, uid: servidor.sessao, args };
    servidor.gravacoes.push(chamada);
    const resposta = servidor.responder?.(chamada);
    servidor.aoGravar?.(alvo);
    return resposta;
  };
  const from = (tabela: string) => {
    let acao = 'select';
    let linha: Record<string, unknown> = {};
    const responder = (forma: 'lista' | 'uma') => {
      if (acao !== 'select') return (gravar(`${acao}:${tabela}`, linha) ?? { data: null, error: null }) as object;
      const erro = servidor.erroLeitura[tabela] ?? null;
      const achada = servidor.linhas[tabela] ?? null;
      const resposta = erro ? { data: null, error: erro } : { data: forma === 'lista' ? (achada ? [achada] : []) : achada, error: null };
      servidor.aoLer?.(tabela);
      return resposta;
    };
    const consulta = {
      select: () => consulta,
      eq: () => consulta,
      in: () => consulta,
      insert: (l: Record<string, unknown>) => ((acao = 'insert'), (linha = l), consulta),
      upsert: (l: Record<string, unknown>) => ((acao = 'upsert'), (linha = l), consulta),
      delete: () => ((acao = 'delete'), consulta),
      single: async () => responder('uma'),
      maybeSingle: async () => responder('uma'),
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
        Promise.resolve(responder('lista')).then(resolve, reject),
    };
    return consulta;
  };
  const rpc = async (nome: string, args: Record<string, unknown>) => {
    const resposta = gravar(nome, args);
    if (resposta !== undefined) return resposta;
    if (nome === 'submit_question_attempt') return { data: correcao, error: null };
    if (nome === 'upsert_note') return { data: { conflict: false, updated_at: '2027-01-01T12:00:00.000Z' }, error: null };
    return { data: null, error: null };
  };
  return { isSupabaseConfigured: true, supabase: { auth: { getSession, getUser }, from, rpc } };
});
vi.mock('../../src/services/legacyRecovery', () => ({ recoverLegacyLocalProgress: async () => {} }));

const T0 = Date.UTC(2027, 0, 1, 12, 0, 0);
const rede = () => ({ data: null, error: { message: 'TypeError: Failed to fetch', code: '' } });
const desconhecido = () => ({ data: null, error: { message: 'algo nunca visto' } });
const recusa = () => ({ data: null, error: { code: 'P0001', message: 'questão não está publicada' } });
const negado = { code: '42501', message: 'permission denied for table x' };

let usuario = 0;
let A = '';
let B = '';

async function abrir({ entrar = true } = {}) {
  vi.resetModules();
  const sq = await import('../../src/services/syncQueue');
  const { StorageService, setStorageUser } = await import('../../src/services/storage');
  const { registerSyncHandlers } = await import('../../src/services/syncHandlers');
  const { answersRepository } = await import('../../src/repositories/AnswersRepository');
  registerSyncHandlers();
  if (entrar) setStorageUser(A);
  return { sq, StorageService, setStorageUser, answersRepository };
}
type App = Awaited<ReturnType<typeof abrir>>;

const assentar = () => vi.advanceTimersByTimeAsync(0);
const ate = (s: number) => vi.advanceTimersByTimeAsync(T0 + s * 1000 - Date.now());

const resposta = (questionId: string, letra: string): QuestionAttemptOpPayload => ({
  questionId,
  selectedOption: letra as QuestionAttemptOpPayload['selectedOption'],
  timeSpentSeconds: 30,
  timestamp: new Date().toISOString(),
});
const responder = (app: App, questionId: string, letra: string) =>
  app.sq.enqueue(A, 'question_attempt', resposta(questionId, letra));
const opDe = (app: App, id: string): SyncOp => app.sq.getOps(A).find((o) => o.id === id)!;
/** Letra de cada tentativa pelo `client_op_id` (a RPC só recebe o id da alternativa). */
const servidorLetra = new Map<string, string>();
/** As tentativas que saíram, como `questão:alternativa`. */
const saidas = () =>
  servidor.gravacoes
    .filter((g) => g.alvo === 'submit_question_attempt')
    .map((g) => `${g.args.p_question_id}:${servidorLetra.get(String(g.args.p_client_op_id))}`);
const idsEnviados = () =>
  servidor.gravacoes.filter((g) => g.alvo === 'submit_question_attempt').map((g) => g.args.p_client_op_id);
/** Falha (ou aceita) cada tentativa conforme a letra dela. */
function servidorResponde(porLetra: Record<string, () => unknown>) {
  servidor.responder = (c) => porLetra[servidorLetra.get(String(c.args.p_client_op_id)) ?? '']?.();
}
/** `responder` que guarda a letra da operação antes de qualquer envio. */
function dar(app: App, questionId: string, letra: string) {
  const op = responder(app, questionId, letra);
  servidorLetra.set(op.clientOpId!, letra);
  return op;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  localStorage.clear();
  servidorLetra.clear();
  usuario += 1;
  A = `higia16a-a-${usuario}`;
  B = `higia16a-b-${usuario}`;
  Object.assign(servidor, {
    sessao: A,
    leitura: 'ok',
    prenderSessao: false,
    soltar: null,
    consultas: 0,
    aoConsultar: null,
    revogada: false,
    usuarioSemRede: false,
    aoLer: null,
    aoGravar: null,
    linhas: { question_options: { id: 'opcao-1', question_id: 'q1', letter: 'A' }, simulations: { score: 100 } },
    erroLeitura: {},
    responder: null,
    gravacoes: [],
  });
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// R9 — sinal forte durante uma passada que não leu a sessão
// ---------------------------------------------------------------------------
describe('HIGIA-16a R9 — o sinal de reconexão não é absorvido por passada que não leu a sessão', () => {
  /** Uma resposta que falhou por rede e está em espera; o servidor já voltou. */
  async function emEspera() {
    const app = await abrir();
    servidorResponde({ A: rede });
    const op = dar(app, 'q1', 'A');
    await assentar();
    expect(opDe(app, op.id)).toMatchObject({ state: 'pending', attempts: 1 });
    servidor.responder = null;
    servidor.gravacoes = [];
    servidor.consultas = 0;
    return { app, op };
  }

  it.each(['erro', 'lanca'] as const)(
    '1 (regressão, P1). dois sinais e a 1ª leitura da sessão falha (%s): exatamente 1 envio, sem o relógio andar',
    async (como) => {
      const { app, op } = await emEspera();
      servidor.prenderSessao = true;
      void app.sq.flush(A, true);
      await assentar();
      void app.sq.flush(A, true);
      servidor.soltar!(como);
      await assentar();

      expect(saidas()).toEqual(['q1:A']);
      expect(opDe(app, op.id).state).toBe('synced');
      expect(Date.now()).toBe(T0);
    }
  );

  it.each(['erro', 'lanca'] as const)('1b. dois sinais e a sessão sempre falhando (%s): 2 consultas, 0 envio', async (como) => {
    const { app } = await emEspera();
    servidor.leitura = como;
    servidor.prenderSessao = true;
    void app.sq.flush(A, true);
    await assentar();
    void app.sq.flush(A, true);
    servidor.soltar!(como);
    await assentar();

    expect(servidor.consultas).toBe(2);
    expect(saidas()).toEqual([]);
  });

  it.each(['erro', 'lanca'] as const)('1b. um sinal só e a sessão falhando (%s): 1 consulta, sem repetição', async (como) => {
    const { app } = await emEspera();
    servidor.leitura = como;
    await app.sq.flush(A, true);
    await assentar();

    expect(servidor.consultas).toBe(1);
    expect(saidas()).toEqual([]);
  });

  it('1b. dois sinais e "sem sessão" sem erro: 1 consulta, porque a leitura foi feita', async () => {
    const { app } = await emEspera();
    servidor.sessao = null;
    void app.sq.flush(A, true);
    void app.sq.flush(A, true);
    await assentar();

    expect(servidor.consultas).toBe(1);
    expect(saidas()).toEqual([]);
  });

  it('1b. três sinais, o primeiro preso, e a passada extra sem ler: 2 consultas, sem laço', async () => {
    const { app } = await emEspera();
    servidor.leitura = 'erro';
    servidor.prenderSessao = true;
    void app.sq.flush(A, true);
    await assentar();
    void app.sq.flush(A, true);
    void app.sq.flush(A, true);
    servidor.soltar!('erro');
    await assentar();

    expect(servidor.consultas).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// R10 — nada sai nem entra no aparelho pela conta de outra pessoa
// ---------------------------------------------------------------------------
interface Caso {
  categoria: string;
  payload: Record<string, unknown>;
  /** Prepara o falso; `trocar` passa a sessão (e o aparelho) para B. */
  preparar: (trocar: () => void) => void;
  /** Gravações que chegam a sair antes da troca valer. */
  saidasAntes?: number;
}

const destino = { materials: null, material_sections: null, questions: { id: 'alvo' }, flashcards: null, bookmarks: null };
const nota = { targetId: 'alvo', noteText: 'nota secreta de A' };
const simulado = {
  session: {
    id: 's1',
    config: { name: 'x' },
    startedAt: '2027-01-01T12:00:00.000Z',
    totalTimeSeconds: 1,
    questionIds: ['q1'],
    answers: { q1: { selectedOption: 'A', timeSpent: 1 } },
  },
};
const aoLer = (alvo: string, trocar: () => void) => {
  servidor.aoLer = (lido) => {
    if (lido !== alvo) return;
    servidor.aoLer = null;
    trocar();
  };
};
const aoGravar = (alvo: string, trocar: () => void, quando = 1) => {
  let vez = 0;
  servidor.aoGravar = (gravado) => {
    if (gravado !== alvo || (vez += 1) !== quando) return;
    servidor.aoGravar = null;
    trocar();
  };
};

const CASOS: [string, Caso][] = [
  [
    '(a) question_attempt com alternativa encontrada',
    { categoria: 'question_attempt', payload: { ...resposta('q1', 'A') }, preparar: (t) => aoLer('question_options', t) },
  ],
  [
    '(b) question_attempt com 42501 na busca',
    {
      categoria: 'question_attempt',
      payload: { ...resposta('q1', 'A') },
      preparar: (t) => {
        servidor.erroLeitura.question_options = negado;
        aoLer('question_options', t);
      },
    },
  ],
  [
    '(c) note_upsert, troca ao descobrir o tipo do destino',
    {
      categoria: 'note_upsert',
      payload: nota,
      preparar: (t) => {
        Object.assign(servidor.linhas, destino);
        aoLer('materials', t);
      },
    },
  ],
  [
    '(c) note_upsert, destino invisível à outra conta',
    {
      categoria: 'note_upsert',
      payload: nota,
      preparar: (t) => {
        Object.assign(servidor.linhas, destino, { questions: null });
        aoLer('materials', t);
      },
    },
  ],
  [
    '(c) note_upsert, 42501 ao descobrir o destino',
    {
      categoria: 'note_upsert',
      payload: nota,
      preparar: (t) => {
        Object.assign(servidor.linhas, destino);
        servidor.erroLeitura.materials = negado;
        aoLer('materials', t);
      },
    },
  ],
  [
    '(d) note_upsert, troca durante a 1ª gravação, que volta com conflito',
    {
      categoria: 'note_upsert',
      payload: nota,
      saidasAntes: 1,
      preparar: (t) => {
        Object.assign(servidor.linhas, destino);
        let vez = 0;
        servidor.responder = () =>
          (vez += 1) === 1
            ? { data: { conflict: true, server_text: 'texto do outro aparelho de A', server_updated_at: 'u2' }, error: null }
            : undefined;
        aoGravar('upsert_note', t);
      },
    },
  ],
  [
    '(e) bookmark_set sem linha existente',
    {
      categoria: 'bookmark_set',
      payload: { type: 'questions', id: 'q1', desired: true },
      preparar: (t) => aoLer('bookmarks', t),
    },
  ],
  [
    '(e) bookmark_set, troca entre a leitura e a gravação',
    {
      categoria: 'bookmark_set',
      payload: { type: 'questions', id: 'q1', desired: true },
      preparar: (t) => aoLer('getUser', t),
    },
  ],
  [
    '(f) bookmark_set com linha existente',
    {
      categoria: 'bookmark_set',
      payload: { type: 'questions', id: 'q1', desired: true },
      preparar: (t) => {
        servidor.linhas.bookmarks = { id: 'b1' };
        aoLer('bookmarks', t);
      },
    },
  ],
  [
    '(g) reaction_set',
    { categoria: 'reaction_set', payload: { questionId: 'q1', reaction: 'up' }, preparar: (t) => aoLer('getUser', t) },
  ],
  ['(h) simulado_save', { categoria: 'simulado_save', payload: simulado, preparar: (t) => aoLer('question_options', t) }],
];

describe('HIGIA-16a R10 — com a sessão de outra conta nada é gravado', () => {
  function trocarPara(app: App, uid: string) {
    servidor.sessao = uid;
    app.setStorageUser(uid);
  }

  /** Nada do que é de A no aparelho de B. */
  const doAparelhoDeB = () =>
    Object.keys(localStorage)
      .filter((k) => k.includes(B))
      .map((k) => localStorage.getItem(k))
      .join('\n');

  it.each(CASOS)('2 (regressão, P2). %s: 0 gravação, `auth`; e sobe quando A volta', async (_nome, caso) => {
    const app = await abrir();
    caso.preparar(() => trocarPara(app, B));
    const op = app.sq.enqueue(A, caso.categoria, caso.payload);
    await assentar();

    expect(servidor.sessao).toBe(B);
    expect(servidor.gravacoes).toHaveLength(caso.saidasAntes ?? 0);
    expect(opDe(app, op.id)).toMatchObject({ state: 'failed', attempts: 1, lastError: { kind: 'auth' } });
    expect(app.StorageService.getNotes()).toEqual({});
    expect(doAparelhoDeB()).not.toContain('nota secreta de A');
    expect(doAparelhoDeB()).not.toContain('texto do outro aparelho de A');

    servidor.gravacoes = [];
    servidor.erroLeitura = {};
    // Para a dona o destino é visível, e o favorito que a leitura achou não era dela.
    if (caso.categoria === 'note_upsert') Object.assign(servidor.linhas, destino);
    servidor.linhas.bookmarks = null;
    trocarPara(app, A);
    await assentar();

    expect(servidor.gravacoes).toHaveLength(1);
    expect(servidor.gravacoes[0].uid).toBe(A);
    expect(opDe(app, op.id).state).toBe('synced');
    if (caso.categoria === 'question_attempt') expect(servidor.gravacoes[0].args.p_client_op_id).toBe(op.clientOpId);
  });

  it.each([
    ['sessão nula, sem erro', 'nula'],
    ['outra conta', 'outra'],
  ])('2. %s antes de remover favorito e reação: 0 gravação, `auth`', async (_nome, como) => {
    for (const [categoria, payload] of [
      ['bookmark_set', { type: 'questions', id: 'q1', desired: false }],
      ['reaction_set', { questionId: 'q1', reaction: null }],
    ] as const) {
      localStorage.clear();
      Object.assign(servidor, { sessao: A, gravacoes: [] });
      const app = await abrir();
      // A fila confere a sessão (1ª consulta) e só então a conta muda.
      const original = servidor.consultas;
      const op = app.sq.enqueue(A, categoria, payload);
      expect(servidor.consultas).toBe(original + 1);
      servidor.sessao = como === 'nula' ? null : B;
      await assentar();

      expect(servidor.gravacoes).toEqual([]);
      expect(opDe(app, op.id)).toMatchObject({ state: 'failed', lastError: { kind: 'auth' } });
    }
  });

  const COM_GET_USER: [string, string, Record<string, unknown>][] = [
    ['favorito', 'bookmark_set', { type: 'questions', id: 'q1', desired: true }],
    ['reação', 'reaction_set', { questionId: 'q1', reaction: 'up' }],
  ];

  it.each(COM_GET_USER)(
    '2 (correção). %s com a sessão encerrada no servidor: `auth`, e sobe na hora em que a dona entra',
    async (_nome, categoria, payload) => {
      const app = await abrir();
      servidor.revogada = true;
      const op = app.sq.enqueue(A, categoria, payload);
      await assentar();

      expect(servidor.gravacoes).toEqual([]);
      expect(opDe(app, op.id)).toMatchObject({ state: 'failed', attempts: 1, lastError: { kind: 'auth' } });

      servidor.revogada = false;
      trocarPara(app, A);
      await assentar();

      expect(servidor.gravacoes).toHaveLength(1);
      expect(servidor.gravacoes[0].uid).toBe(A);
      expect(opDe(app, op.id)).toMatchObject({ state: 'synced', clientOpId: op.clientOpId });
      expect(Date.now()).toBe(T0);
    }
  );

  it.each(COM_GET_USER)('2 (correção). %s com o `getUser` sem rede: pendente, `network`, 0 gravação', async (_nome, categoria, payload) => {
    const app = await abrir();
    servidor.usuarioSemRede = true;
    const op = app.sq.enqueue(A, categoria, payload);
    await assentar();

    expect(servidor.gravacoes).toEqual([]);
    expect(opDe(app, op.id)).toMatchObject({ state: 'pending', attempts: 1, lastError: { kind: 'network' } });
  });

  it('2 (correção). simulado aceito e a conta muda antes da leitura da nota: `auth`, e a dona reenvia na volta', async () => {
    const app = await abrir();
    // Para a outra conta a sessão do simulado não existe.
    aoGravar('save_simulado_session', () => {
      servidor.erroLeitura.simulations = { code: 'PGRST116', message: 'Cannot coerce the result to a single JSON object' };
      trocarPara(app, B);
    });
    const op = app.sq.enqueue(A, 'simulado_save', simulado);
    await assentar();

    expect(opDe(app, op.id)).toMatchObject({ state: 'failed', attempts: 1, lastError: { kind: 'auth' } });
    expect(app.StorageService.getSimulados()).toEqual([]);

    servidor.erroLeitura = {};
    servidor.gravacoes = [];
    trocarPara(app, A);
    await assentar();

    expect(servidor.gravacoes.map((g) => [g.alvo, g.uid])).toEqual([['save_simulado_session', A]]);
    expect(opDe(app, op.id)).toMatchObject({ state: 'synced', result: { score: 100, correctCount: 1, totalCount: 1 } });
  });

  it.each<[string, string, string, Record<string, unknown>]>([
    ['resposta', 'submit_question_attempt', 'question_attempt', { ...resposta('q1', 'A') }],
    ['nota', 'upsert_note', 'note_upsert', nota],
    ['simulado', 'select:simulations', 'simulado_save', simulado],
  ])(
    '2 (correção). %s aceita depois de um "sair" que não derrubou a sessão: nada vai para a área sem dono',
    async (_nome, quando, categoria, payload) => {
      const app = await abrir();
      if (categoria === 'note_upsert') Object.assign(servidor.linhas, destino);
      // "Sair" sem rede: a sessão fica, e o aparelho já não tem conta ativa.
      const sair = () => app.setStorageUser(null);
      if (quando === 'select:simulations') aoLer('simulations', sair);
      else aoGravar(quando, sair);
      const op = app.sq.enqueue(A, categoria, payload);
      await assentar();

      expect(servidor.sessao).toBe(A);
      expect(opDe(app, op.id).state).toBe('synced');
      expect(app.StorageService.getNotes()).toEqual({});
      expect(app.StorageService.getAnswers()).toEqual({});
      expect(app.StorageService.getSimulados()).toEqual([]);
    }
  );

  it.each(['erro', 'lanca'] as const)(
    '2b. a conferência falha (%s) depois da leitura do favorito: pendente por rede, 0 gravação',
    async (como) => {
      const app = await abrir();
      aoLer('bookmarks', () => (servidor.leitura = como));
      const op = app.sq.enqueue(A, 'bookmark_set', { type: 'questions', id: 'q1', desired: true });
      await assentar();

      expect(servidor.gravacoes).toEqual([]);
      expect(opDe(app, op.id)).toMatchObject({ state: 'pending', attempts: 1, lastError: { kind: 'network' } });
    }
  );

  it('2. 42501 na gravação com a sessão já de outra conta é `auth`, nunca recusa', async () => {
    const app = await abrir();
    servidor.responder = () => ({ data: null, error: negado });
    aoGravar('upsert:question_reactions', () => trocarPara(app, B));
    const op = app.sq.enqueue(A, 'reaction_set', { questionId: 'q1', reaction: 'up' });
    await assentar();

    expect(opDe(app, op.id)).toMatchObject({ state: 'failed', lastError: { kind: 'auth' } });
  });

  it('2. conflito esgotado com a sessão de outra conta é `auth`, não `conflict`', async () => {
    const app = await abrir();
    Object.assign(servidor.linhas, destino);
    servidor.responder = () => ({ data: { conflict: true, server_text: 'outro', server_updated_at: 'u2' }, error: null });
    aoGravar('upsert_note', () => trocarPara(app, B), 3);
    const op = app.sq.enqueue(A, 'note_upsert', nota);
    await assentar();

    expect(opDe(app, op.id)).toMatchObject({ state: 'failed', lastError: { kind: 'auth' } });
    expect(doAparelhoDeB()).not.toContain('nota secreta de A');
  });

  it.each([
    ['depois de um conflito, a edição nova também recebe o texto do outro aparelho', true],
    ['depois de aceita, o aparelho fica com a edição nova', false],
  ])('2. nota editada durante a conferência feita antes de gravar no aparelho: %s', async (_nome, conflito) => {
    const app = await abrir();
    Object.assign(servidor.linhas, destino);
    const outro = 'texto do outro aparelho de A';
    let vez = 0;
    servidor.responder = () => {
      vez += 1;
      if (conflito && vez === 1) return { data: { conflict: true, server_text: outro, server_updated_at: 'u2' }, error: null };
      // Sem conflito, a edição nova fica sem sair: o aparelho é tudo o que há dela.
      if (!conflito && vez > 1) return rede();
      return undefined;
    };
    aoGravar('upsert_note', () => {
      servidor.aoConsultar = () => {
        app.StorageService.saveNote('alvo', 'edição feita depois');
        app.sq.enqueue(A, 'note_upsert', { targetId: 'alvo', noteText: 'edição feita depois' });
      };
    });
    app.sq.enqueue(A, 'note_upsert', nota);
    await assentar();

    expect(app.StorageService.getNotes().alvo).toContain('edição feita depois');
    if (conflito) {
      const textos = servidor.gravacoes.map((g) => String(g.args.p_note_text));
      expect(textos.slice(1).filter((t) => !t.includes(outro))).toEqual([]);
      expect(app.StorageService.getNotes().alvo).toContain(outro);
    }
  });

  it.each<[string, string, string, Record<string, unknown>]>([
    ['resposta', 'submit_question_attempt', 'question_attempt', { ...resposta('q1', 'A') }],
    ['nota', 'upsert_note', 'note_upsert', nota],
    ['simulado', 'select:simulations', 'simulado_save', simulado],
  ])(
    '2. %s aceita e a conta muda antes de gravar no aparelho: fica `synced` e o aparelho de B não recebe nada',
    async (_nome, quando, categoria, payload) => {
      const app = await abrir();
      if (categoria === 'note_upsert') Object.assign(servidor.linhas, destino);
      // A conta ativa muda depois que o servidor já respondeu o que ia responder.
      if (quando === 'select:simulations') aoLer('simulations', () => trocarPara(app, B));
      else aoGravar(quando, () => trocarPara(app, B));
      const op = app.sq.enqueue(A, categoria, payload);
      await assentar();

      expect(opDe(app, op.id).state).toBe('synced');
      expect(app.StorageService.getNotes()).toEqual({});
      expect(app.StorageService.getAnswers()).toEqual({});
      expect(app.StorageService.getSimulados()).toEqual([]);
    }
  );
});

// ---------------------------------------------------------------------------
// R11 — respostas da mesma questão chegam na ordem em que foram dadas
// ---------------------------------------------------------------------------
describe('HIGIA-16a R11 — a resposta nova não passa na frente da antiga', () => {
  /** Resposta 1 de q1 com `falhas` falhas de rede, em espera. */
  async function umaPresa(segundos: number, falhas: number, falha: () => unknown = rede) {
    const app = await abrir();
    servidorResponde({ A: falha });
    const um = dar(app, 'q1', 'A');
    await ate(segundos);
    expect(opDe(app, um.id).attempts).toBe(falhas);
    servidor.gravacoes = [];
    return { app, um };
  }

  it.each([
    ['8ª', 1620, 8],
    ['3ª', 120, 3],
  ])(
    '2c (regressão). depois da %s falha, com o servidor de volta: a 2 dada manda a 1 e a 2, na ordem',
    async (_nome, segundos, falhas) => {
      const { app, um } = await umaPresa(segundos, falhas);
      servidor.responder = null;
      const dois = dar(app, 'q1', 'B');
      await assentar();

      expect(saidas()).toEqual(['q1:A', 'q1:B']);
      expect(idsEnviados()).toEqual([um.clientOpId, dois.clientOpId]);
      expect([opDe(app, um.id).state, opDe(app, dois.id).state]).toEqual(['synced', 'synced']);
    }
  );

  it('2d. a 1 falha outra vez por rede: a 2 não sai, e as duas saem em ordem no reenvio seguinte', async () => {
    const { app, um } = await umaPresa(120, 3);
    const dois = dar(app, 'q1', 'B');
    await assentar();
    expect(saidas()).toEqual(['q1:A']);
    expect(opDe(app, dois.id)).toMatchObject({ state: 'pending', attempts: 0 });

    servidor.responder = null;
    servidor.gravacoes = [];
    await ate(600);
    expect(saidas()).toEqual(['q1:A', 'q1:B']);
    expect(opDe(app, um.id).state).toBe('synced');
  });

  it('2d. a 1 recusada de vez: a 2 sai na mesma passada', async () => {
    const { app, um } = await umaPresa(120, 3);
    servidorResponde({ A: recusa });
    const dois = dar(app, 'q1', 'B');
    await assentar();

    expect(saidas()).toEqual(['q1:A', 'q1:B']);
    expect(app.sq.failedForGood(opDe(app, um.id))).toBe(true);
    expect(opDe(app, dois.id).state).toBe('synced');

    // A recusada não segura as próximas nem é reenviada por causa delas.
    servidor.gravacoes = [];
    dar(app, 'q1', 'C');
    await assentar();
    expect(saidas()).toEqual(['q1:C']);
  });

  it('2d. com a 1 de q presa, resposta de outra questão sai normalmente', async () => {
    const { app } = await umaPresa(120, 3);
    dar(app, 'q2', 'B');
    await assentar();

    expect(saidas()).toEqual(['q2:B']);
  });

  it('2d. fila recarregada do aparelho com as duas: a mesma ordem', async () => {
    const { app } = await umaPresa(120, 3);
    dar(app, 'q1', 'B');
    await assentar();
    vi.clearAllTimers();
    vi.setSystemTime(T0 + 3600 * 1000);
    servidor.gravacoes = [];
    servidor.responder = null;

    const nova = await abrir();
    nova.sq.subscribe(A, () => {});
    await assentar();

    expect(saidas()).toEqual(['q1:A', 'q1:B']);
  });

  it('2d. "Tentar novamente" com a 1 e a 2: em ordem', async () => {
    const { app, um } = await umaPresa(1620, 8);
    dar(app, 'q1', 'B');
    await assentar();
    expect(opDe(app, um.id).state).toBe('failed');
    servidor.gravacoes = [];
    servidor.responder = null;

    await app.sq.retryAllFailed(A);
    await assentar();

    expect(saidas()).toEqual(['q1:A', 'q1:B']);
  });

  it('2d. a 1 com erro desconhecido depois da 8ª falha: a 1 é tentada e a 2 sai na mesma passada', async () => {
    const { app, um } = await umaPresa(1620, 8, desconhecido);
    const dois = dar(app, 'q1', 'B');
    await assentar();

    expect(saidas()).toEqual(['q1:A', 'q1:B']);
    expect(opDe(app, um.id)).toMatchObject({ state: 'failed', attempts: 9 });
    expect(opDe(app, dois.id).state).toBe('synced');
  });

  it.each([
    ['6 falhas antes (a 7ª segura)', 540, 6, ['q1:A']],
    ['7 falhas antes (a 8ª já não segura)', 1020, 7, ['q1:A', 'q1:B']],
  ])('2d. erro desconhecido, limite: %s', async (_nome, segundos, falhas, esperado) => {
    const { app } = await umaPresa(segundos, falhas, desconhecido);
    dar(app, 'q1', 'B');
    await assentar();

    expect(saidas()).toEqual(esperado);
  });

  it('2d. a 1 em falha de sessão, com a sessão já boa, e a 2 dada: 1 e 2 em ordem', async () => {
    const app = await abrir();
    servidorResponde({ A: () => ({ data: null, error: { code: 'PGRST301', message: 'JWT expired' } }) });
    const um = dar(app, 'q1', 'A');
    await assentar();
    expect(opDe(app, um.id)).toMatchObject({ state: 'failed', lastError: { kind: 'auth' } });
    servidor.gravacoes = [];
    servidor.responder = null;

    dar(app, 'q1', 'B');
    await assentar();

    expect(saidas()).toEqual(['q1:A', 'q1:B']);
  });

  it('2d. a 1 falha por sessão com a 2 já na fila: a 2 espera e as duas saem em ordem no login', async () => {
    const app = await abrir();
    servidorResponde({ A: () => ({ data: null, error: { code: 'PGRST301', message: 'JWT expired' } }) });
    dar(app, 'q1', 'A'); // em voo quando a 2 nasce
    const dois = dar(app, 'q1', 'B');
    await assentar();
    await app.sq.flush(A);
    expect(saidas()).toEqual(['q1:A']);
    expect(opDe(app, dois.id).state).toBe('pending');

    servidor.gravacoes = [];
    servidor.responder = null;
    app.setStorageUser(A);
    await assentar();
    expect(saidas()).toEqual(['q1:A', 'q1:B']);
  });

  it('2d. depois de a 1 falhar de novo, outro envio comum e outra questão não a reenviam antes da hora', async () => {
    const { app, um } = await umaPresa(120, 3);
    dar(app, 'q1', 'B');
    await assentar();
    const proximo = Date.parse(opDe(app, um.id).nextRetryAt!);
    expect(proximo).toBeGreaterThan(Date.now());
    servidor.gravacoes = [];

    await app.sq.flush(A);
    dar(app, 'q2', 'C');
    await assentar();

    expect(saidas()).toEqual(['q2:C']);
    expect(Date.parse(opDe(app, um.id).nextRetryAt!)).toBe(proximo);
  });

  it('2d. três respostas da mesma questão chegam na ordem em que foram dadas', async () => {
    const { app } = await umaPresa(120, 3);
    dar(app, 'q1', 'B');
    await assentar();
    dar(app, 'q1', 'C');
    await assentar();
    servidor.gravacoes = [];
    servidor.responder = null;
    window.dispatchEvent(new Event('online'));
    await assentar();

    expect(saidas()).toEqual(['q1:A', 'q1:B', 'q1:C']);
  });

  it.each([
    ['sem rede', false],
    ['com rede e o servidor falhando', true],
  ])('2e. %s: a 2ª resposta volta `pending` na hora e a correção chega depois', async (_nome, comRede) => {
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(comRede);
    const app = await abrir();
    servidor.responder = rede;
    const um = responder(app, 'q1', 'A');
    await assentar();
    expect(opDe(app, um.id).state).toBe('pending');

    let volta: Awaited<ReturnType<typeof app.answersRepository.recordAnswer>> | undefined;
    void app.answersRepository
      .recordAnswer({ ...resposta('q1', 'B'), isCorrect: false })
      .then((r) => (volta = r));
    await assentar();

    expect(volta).toMatchObject({ status: 'pending' });
    expect(Date.now()).toBe(T0);

    const correcoes: string[] = [];
    app.answersRepository.subscribeToCorrection(volta!.clientOpId!, (o) => correcoes.push(o.status));
    onLine.mockReturnValue(true);
    servidor.responder = null;
    window.dispatchEvent(new Event('online'));
    await assentar();

    expect(correcoes).toEqual(['confirmed']);
  });
});
