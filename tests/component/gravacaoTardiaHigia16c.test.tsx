import React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Question, SimuladoConfig, SimuladoSessionData } from '../../src/types';
import type { SyncOp } from '../../src/services/syncQueue';
import type { SimuladoTerminalOutcome } from '../../src/repositories/SimuladosRepository';

// ============================================================================
// HIGIA-16c: toda resposta que o servidor aceitou aparece corrigida e contada,
// com qualquer quantidade de questões e com duas abas.
//
// Defeitos: a fila guardava só as 30 últimas aceitas, e uma prova de 40 deixava
// q1 a q10 para sempre em "Aguardando o servidor confirmar o gabarito"; com
// outra aba reenviando, a tela dizia que respostas aceitas não contaram; a nota
// recusada e aceita no reenvio nunca aparecia.
//
// Reais: a fila, os handlers, o StorageService, os repositórios, o indicador e a
// sessão de simulado. Falso: o cliente Supabase. "Outra aba" é outra cópia dos
// módulos da fila sobre o mesmo localStorage.
// ============================================================================

/** Resposta do servidor presa até o teste soltar; vale para um envio só. */
interface Presa {
  solta: Promise<void>;
  /** Com erro, é ele que volta, e nada é gravado. */
  erro?: unknown;
}

const servidor = vi.hoisted(() => ({
  uid: '',
  semRede: false,
  /** Questões retiradas do ar: sem alternativas e a RPC recusa. */
  retiradas: new Set<string>(),
  /** Erro da RPC de tentativa, por questão. */
  erroRpc: {} as Record<string, unknown>,
  erroNota: null as unknown,
  tentativaPresa: {} as Record<string, { solta: Promise<void>; erro?: unknown } | undefined>,
  sessaoPresa: null as null | Promise<void>,
  /** Tentativas gravadas: `client_op_id` → acertou. */
  aceitas: new Map<string, boolean>(),
  score: 0,
  /** Acrescentado ao comentário de cada correção, para ela pesar na fila. */
  comentario: '',
  rpcs: [] as { nome: string; args: Record<string, unknown> }[],
}));

vi.mock('../../src/lib/supabaseClient', () => {
  const REDE = { message: 'TypeError: Failed to fetch', code: '' };
  const getSession = async () => {
    const presa = servidor.sessaoPresa;
    servidor.sessaoPresa = null;
    if (presa) await presa;
    return { data: { session: { user: { id: servidor.uid } } }, error: null };
  };
  const from = (tabela: string) => {
    const filtros: Record<string, unknown> = {};
    let ids: string[] = [];
    const responder = (forma: 'lista' | 'um') => {
      if (servidor.semRede) return { data: null, error: REDE };
      if (tabela === 'simulations' && forma === 'um') return { data: { score: servidor.score }, error: null };
      if (tabela === 'question_options') {
        if (forma === 'lista') {
          const data = ids
            .filter((id) => !servidor.retiradas.has(id))
            .flatMap((id) => ['A', 'B'].map((letter) => ({ id: `opcao-${id}-${letter}`, question_id: id, letter })));
          return { data, error: null };
        }
        if (servidor.retiradas.has(String(filtros.question_id))) return { data: null, error: null };
        return { data: { id: `opcao-${filtros.question_id}-${filtros.letter}` }, error: null };
      }
      return { data: forma === 'lista' ? [] : { id: filtros.id }, error: null };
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
    if (servidor.semRede) return { data: null, error: REDE };
    if (nome === 'submit_question_attempt') {
      const questao = String(args.p_question_id);
      const presa = servidor.tentativaPresa[questao];
      if (presa) {
        servidor.tentativaPresa[questao] = undefined;
        await presa.solta;
        if (presa.erro) return { data: null, error: presa.erro };
      }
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
          general_commentary: `Gabarito de ${questao}.${servidor.comentario}`,
          high_yield_summary: '',
          options: [],
          references: [],
        },
        error: null,
      };
    }
    if (nome === 'save_simulado_session') {
      if (servidor.erroNota) return { data: null, error: servidor.erroNota };
      const sessao = args.p_session as { questions: unknown[]; answers: { client_op_id: string }[] };
      // Como no banco: resposta sem a sua tentativa segura a sessão inteira.
      if (sessao.answers.some((a) => !servidor.aceitas.has(a.client_op_id))) {
        return { data: null, error: { code: '40001', message: 'tentativa da resposta do simulado ainda não foi gravada' } };
      }
      const certas = sessao.answers.filter((a) => servidor.aceitas.get(a.client_op_id)).length;
      servidor.score = Math.round((certas * 10000) / sessao.questions.length) / 100;
      return { data: null, error: null };
    }
    return { data: nome === 'upsert_note' ? { conflict: false } : null, error: null };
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

const NOTA_1 = '1 resposta não foi aceita pelo servidor e não contou como acerto.';
const NA_QUESTAO = 'Esta resposta não foi aceita pelo servidor e não contou.';
const PENDENTE = 'Aguardando o servidor confirmar o gabarito';
const COM_FALHA = 'Falha ao sincronizar — toque para tentar de novo';
const REDE = { message: 'TypeError: Failed to fetch', code: '' };
const SESSAO = { message: 'JWT expired', code: 'PGRST301' };
const NEGADO = { code: '42501', message: 'permission denied for table question_attempts' };
/** O teste de 40 questões desenha a sessão inteira e é lento em máquina carregada. */
const PRAZO = 60_000;

/** Carrega os módulos de novo, como ao recarregar a página ou abrir outra aba. */
async function abrir() {
  vi.resetModules();
  const sq = await import('../../src/services/syncQueue');
  const { setStorageUser } = await import('../../src/services/storage');
  const { registerSyncHandlers } = await import('../../src/services/syncHandlers');
  const { answersRepository } = await import('../../src/repositories/AnswersRepository');
  const { simuladosRepository } = await import('../../src/repositories/SimuladosRepository');
  const { SyncStatusIndicator } = await import('../../src/components/common/SyncStatusIndicator');
  const { SimuladoSession } = await import('../../src/components/questions/SimuladoSession');
  registerSyncHandlers();
  setStorageUser(servidor.uid);
  return { sq, answersRepository, simuladosRepository, SyncStatusIndicator, SimuladoSession };
}
type Aba = Awaited<ReturnType<typeof abrir>>;

const passar = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const tentativas = (questionId: string) =>
  servidor.rpcs.filter((r) => r.nome === 'submit_question_attempt' && r.args.p_question_id === questionId);
type Op = SyncOp<Record<string, unknown>>;
const guardadas = () => JSON.parse(localStorage.getItem(`synapse_${servidor.uid}_sync_queue_v1`) ?? '[]') as Op[];
const aceitas = () => guardadas().filter((op) => op.state === 'synced');
const naoAceitas = () => guardadas().filter((op) => op.state !== 'synced');
const daQuestao = (questionId: string) => guardadas().find((op) => op.payload.questionId === questionId);
const daNota = () => guardadas().find((op) => op.category === 'simulado_save');

/** Prende o próximo envio de uma questão. Devolve quem o solta. */
function prender(questionId: string, erro?: unknown) {
  let soltar!: () => void;
  const presa: Presa = { solta: new Promise<void>((resolve) => (soltar = resolve)), erro };
  servidor.tentativaPresa[questionId] = presa;
  return soltar;
}

let usuario = 0;

// A primeira carga dos módulos é lenta e não entra no prazo do primeiro teste.
beforeAll(async () => void (await import('../../src/components/questions/SimuladoSession')), PRAZO);

beforeEach(() => {
  localStorage.clear();
  Object.assign(servidor, {
    uid: `higia16c-${(usuario += 1)}`,
    semRede: false,
    erroRpc: {},
    erroNota: null,
    tentativaPresa: {},
    sessaoPresa: null,
    score: 0,
    comentario: '',
    rpcs: [],
  });
  servidor.retiradas.clear();
  servidor.aceitas.clear();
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

// ── A sessão na tela ────────────────────────────────────────────────────────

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
const ids = (quantas: number, prefixo = 'q') => Array.from({ length: quantas }, (_, i) => `${prefixo}${i + 1}`);
const idDoSimulado = () => `sim-${servidor.uid}`;

function configDe(quantas: number, isExamMode: boolean): SimuladoConfig {
  return {
    id: idDoSimulado(),
    name: 'Simulado de teste',
    disciplineIds: [],
    themeIds: [],
    difficulties: [],
    cycles: [],
    onlyMistakes: false,
    questionCount: quantas,
    timeLimitMinutes: 60,
    isExamMode,
  };
}

/** Abre a sessão numa aba nova ou, com `aba`, é a sessão seguinte dela: outro simulado, outras questões. */
async function simulado(isExamMode: boolean, quantas = 3, mesmaAba?: Aba) {
  const aba = mesmaAba ?? (await abrir());
  const config = configDe(quantas, isExamMode);
  if (mesmaAba) config.id += '-seguinte';
  render(
    <>
      <aba.SyncStatusIndicator />
      <aba.SimuladoSession
        config={config}
        questions={ids(quantas, mesmaAba ? 's' : 'q').map(question)}
        disciplines={[]}
        themes={[]}
        onFinishSession={vi.fn()}
        onOpenCompendium={vi.fn()}
      />
    </>
  );
  await passar(100);
  return aba;
}

const tem = (texto: string | RegExp) => screen.queryByText(texto) !== null;
const cartao = () => document.querySelector('[data-answer-origin]') as HTMLElement;
const irPara = async (n: number) => {
  // Pela matriz de questões: buscar por texto em 158 botões a cada questão pesa no teste.
  const matriz = screen.getByText('Matriz de Questões').parentElement!.querySelector('.grid')!;
  fireEvent.click(matriz.children[n - 1]);
  await passar(10);
};
async function tocar(nome: string) {
  fireEvent.click(screen.getByRole('button', { name: nome }));
  await passar(100);
}
async function responder(isExamMode: boolean, letras: string[], primeira = 1) {
  for (const [i, letra] of letras.entries()) {
    await irPara(primeira + i);
    fireEvent.click(screen.getByText(`Alternativa ${letra}`).closest('[role="button"]') as HTMLElement);
    if (!isExamMode) {
      fireEvent.click(screen.getByText('Confirmar Resposta'));
      await passar(100);
    }
  }
}
async function terminar(espera = 500) {
  fireEvent.click(screen.getByText(/^(Concluir Sessão|Finalizar Prova)$/));
  await passar(espera);
}
const todasCertas = (quantas: number) => ids(quantas).map(() => 'A');

const notaNaTela = (porcento: string, certas: number, total: number) => {
  expect(tem(porcento)).toBe(true);
  expect(tem(`Você acertou ${certas} de ${total} questões`)).toBe(true);
};
/** A frase do que não contou, como está no quadro. */
const fraseDaNota = () => screen.queryByText(/como acerto\.$/)?.textContent ?? null;
const quadro = () => ['Correção pendente', 'Falha na correção'].filter((texto) => tem(texto));

/** Abre as questões, uma a uma, e separa pelo que o cartão diz. */
async function cartoes(quantas: number) {
  const corrigidas: string[] = [];
  const aguardando: string[] = [];
  const recusadas: string[] = [];
  for (const [i, id] of ids(quantas).entries()) {
    await irPara(i + 1);
    const texto = cartao().textContent ?? '';
    if (texto.includes(`Gabarito de ${id}.`)) corrigidas.push(id);
    if (texto.includes(PENDENTE)) aguardando.push(id);
    if (texto.includes(NA_QUESTAO)) recusadas.push(id);
  }
  return { corrigidas, aguardando, recusadas };
}

function ficarSemRede() {
  servidor.semRede = true;
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
}
function redeDeVolta() {
  servidor.semRede = false;
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
}
/** Um movimento qualquer da fila desta aba: é quando ela relê o que outra gravou. */
async function movimento(aba: Aba) {
  aba.sq.enqueue(servidor.uid, 'note_upsert', { targetId: 'alvo', noteText: 'anotação' });
  await passar(200);
}
/** "Tentar novamente" na outra aba, que envia também a sessão na espera. */
async function enviarNaOutraAba() {
  const outra = await abrir();
  await outra.sq.retryAllFailed(servidor.uid);
  void outra.sq.flush(servidor.uid, true);
  await passar(1_000);
  return outra;
}

/** `recusadas` sem aceite, as outras aceitas, e a nota ainda na espera por elas. */
async function recusadasComNotaNaEspera(isExamMode: boolean, letras: string[], recusadas: string[]) {
  const comErro = (erro: unknown) => Object.fromEntries(recusadas.map((id) => [id, erro]));
  servidor.erroRpc = comErro(isExamMode ? NEGADO : REDE);
  // Modo Estudos sem rede: confirmar não espera o servidor.
  const rede = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(isExamMode);
  const aba = await simulado(isExamMode, letras.length);
  await responder(isExamMode, letras);
  // 25 s: a sessão falhou há pouco e ainda espera o próximo envio quando o reenvio sai.
  await terminar(isExamMode ? 25_000 : 500);
  if (!isExamMode) {
    rede.mockReturnValue(true);
    servidor.erroRpc = comErro(NEGADO);
    void aba.sq.flush(servidor.uid, true);
    await passar(1_000);
  }
  expect(quadro()).toEqual(['Falha na correção']);
  expect(daNota()?.state).toBe('pending');
  return aba;
}
async function tentarNovamente() {
  if (!screen.queryByRole('button', { name: 'Tentar novamente' })) await tocar(COM_FALHA);
  await tocar('Tentar novamente');
  await passar(300);
}

const modos: [string, boolean][] = [
  ['Prova', true],
  ['Estudos', false],
];

// ── Quantidade ──────────────────────────────────────────────────────────────

describe('HIGIA-16c — toda resposta aceita aparece corrigida', () => {
  it(
    '1 (regressão). Modo Prova, 40 questões aceitas: 40 corrigidas, nenhuma aguardando',
    async () => {
      await simulado(true, 40);
      await responder(true, todasCertas(40));
      await terminar(1_000);

      notaNaTela('100%', 40, 40);
      expect(await cartoes(40)).toEqual({ corrigidas: ids(40), aguardando: [], recusadas: [] });
    },
    PRAZO
  );

  it(
    '2. 40 finalizadas sem rede e enviadas por outra aba: no movimento seguinte desta, todas corrigidas',
    async () => {
      ficarSemRede();
      const aba = await simulado(true, 40);
      await responder(true, todasCertas(40));
      await terminar(1_000);
      expect(quadro()).toEqual(['Correção pendente']);

      redeDeVolta();
      await enviarNaOutraAba();
      expect(naoAceitas()).toEqual([]);
      expect(quadro()).toEqual(['Correção pendente']); // esta aba ainda não sabe
      await movimento(aba);

      notaNaTela('100%', 40, 40);
      expect(await cartoes(40)).toEqual({ corrigidas: ids(40), aguardando: [], recusadas: [] });
    },
    PRAZO
  );

  /** 32 questões, só a última errada, todas recusadas com a nota na espera. */
  const comA32Errada = [...todasCertas(31), 'B'];

  it.each(modos)(
    '3a e 3b. Modo %s: 32 recusadas que outra aba entrega antes da nota contam todas',
    async (_nome, isExamMode) => {
      const aba = await recusadasComNotaNaEspera(isExamMode, comA32Errada, ids(32));
      servidor.erroRpc = {};
      await enviarNaOutraAba();
      expect(naoAceitas()).toEqual([]);
      await movimento(aba);

      notaNaTela('96.88%', 31, 32);
      expect(fraseDaNota()).toBeNull();
      expect(tem('A questão errada foi para o caderno de erros.')).toBe(true);
      expect(await cartoes(3)).toEqual({ corrigidas: ids(3), aguardando: [], recusadas: [] });
    },
    PRAZO
  );

  it(
    '3c. Modo Prova: a que o servidor recusa de novo continua dita, e só ela',
    async () => {
      const aba = await recusadasComNotaNaEspera(true, comA32Errada, ids(32));
      servidor.erroRpc = {};
      servidor.retiradas.add('q1');
      await enviarNaOutraAba();
      await movimento(aba);

      notaNaTela('93.75%', 30, 32);
      expect(fraseDaNota()).toBe(NOTA_1);
      expect(await cartoes(3)).toEqual({ corrigidas: ['q2', 'q3'], aguardando: [], recusadas: ['q1'] });
    },
    PRAZO
  );
});

// ── Duas abas enviando a mesma operação ─────────────────────────────────────

const avulsa = (questionId: string) => ({
  questionId,
  selectedOption: 'A' as const,
  isCorrect: false,
  timeSpentSeconds: 30,
  timestamp: '2027-01-02T12:00:00.000Z',
});

describe('HIGIA-16c — a operação aceita é final', () => {
  it('4a. o retorno atrasado desta aba não tira da nota a resposta que a outra entregou antes dela', async () => {
    const aba = await recusadasComNotaNaEspera(true, todasCertas(3), ['q1']);
    servidor.erroRpc = {};
    const soltar = prender('q1');
    await aba.sq.retryAllFailed(servidor.uid);
    await passar(100);
    expect(daQuestao('q1')?.state).toBe('syncing');
    await enviarNaOutraAba();
    expect(naoAceitas()).toEqual([]);

    await passar(5_000);
    soltar();
    await passar(500);

    notaNaTela('100%', 3, 3);
    expect(fraseDaNota()).toBeNull();
    expect(await cartoes(3)).toEqual({ corrigidas: ids(3), aguardando: [], recusadas: [] });
  });

  it.each<[string, unknown]>([
    ['aceite', undefined],
    ['falha de rede', REDE],
    ['falha de sessão', SESSAO],
    ['recusa', NEGADO],
  ])('4b. retorno atrasado (%s): a operação fica idêntica', async (_nome, erro) => {
    const aba = await abrir();
    const soltar = prender('q1', erro);
    aba.sq.enqueue(servidor.uid, 'question_attempt', avulsa('q1'));
    await passar(100);
    await enviarNaOutraAba();
    const antes = daQuestao('q1');
    expect(antes).toMatchObject({ state: 'synced', attempts: 0 });

    await passar(5_000);
    soltar();
    await passar(500);

    expect(tentativas('q1')).toHaveLength(2);
    expect(daQuestao('q1')).toEqual(antes);
  });

  it('4c. a outra aba conclui enquanto esta consulta a sessão: esta não envia nem marca', async () => {
    const aba = await abrir();
    let soltar!: () => void;
    servidor.sessaoPresa = new Promise<void>((resolve) => (soltar = resolve));
    aba.sq.enqueue(servidor.uid, 'question_attempt', avulsa('q1'));
    await passar(100);
    expect(tentativas('q1')).toHaveLength(0);
    await enviarNaOutraAba();
    const antes = daQuestao('q1');
    expect(antes?.state).toBe('synced');
    expect(tentativas('q1')).toHaveLength(1);

    await passar(5_000);
    soltar();
    await passar(500);

    expect(tentativas('q1')).toHaveLength(1);
    expect(daQuestao('q1')).toEqual(antes);
  });

  it('4d. falha de sessão atrasada em operação já aceita não para a passada: a seguinte sai', async () => {
    ficarSemRede();
    const aba = await abrir();
    for (const id of ['q1', 'q2']) aba.sq.enqueue(servidor.uid, 'question_attempt', avulsa(id));
    await passar(500);
    expect(naoAceitas().map((op) => op.state)).toEqual(['pending', 'pending']);
    redeDeVolta();
    servidor.rpcs = [];

    const soltarQ1 = prender('q1', SESSAO);
    void aba.sq.flush(servidor.uid, true);
    await passar(100);
    const soltarQ2 = prender('q2'); // a outra aba entrega q1 e fica presa em q2
    await enviarNaOutraAba();
    expect(daQuestao('q1')?.state).toBe('synced');
    expect(tentativas('q2')).toHaveLength(1);

    soltarQ1();
    await passar(500);

    expect(tentativas('q2')).toHaveLength(2);
    expect(daQuestao('q2')?.state).toBe('synced');
    soltarQ2();
    await passar(100);
  });
});

// ── Tamanho da fila e o que ela guarda ──────────────────────────────────────

describe('HIGIA-16c — o que a fila guarda', () => {
  async function responderAvulsas(aba: Aba, questoes: string[], simuladoId?: string) {
    for (const id of questoes) {
      void aba.answersRepository.recordAnswer({ ...avulsa(id), ...(simuladoId ? { simuladoId } : {}) });
      await passar(20);
    }
    await passar(500);
  }
  async function gravarNota(aba: Aba, id: string, questionIds: string[]) {
    const sessao: SimuladoSessionData = {
      id,
      config: { ...configDe(questionIds.length, true), id },
      questionIds,
      answers: {},
      startedAt: '2027-01-02T12:00:00.000Z',
      totalTimeSeconds: 60,
    };
    void aba.simuladosRepository.saveSimuladoSession(sessao);
    await passar(500);
  }
  const questoesAceitas = () =>
    aceitas().filter((op) => op.category === 'question_attempt').map((op) => op.payload.questionId);

  it('5. guarda a última sessão inteira mais as 30 últimas; a sessão seguinte libera a anterior', async () => {
    const aba = await abrir();
    await responderAvulsas(aba, ids(40), 'sim-1');
    await gravarNota(aba, 'sim-1', ids(40));
    await responderAvulsas(aba, ids(35, 'a'));

    expect(naoAceitas()).toEqual([]);
    expect(aceitas()).toHaveLength(71);
    expect(questoesAceitas()).toEqual([...ids(40), ...ids(35, 'a').slice(5)]);
    expect(daNota()?.state).toBe('synced');

    await responderAvulsas(aba, ids(3, 'b'), 'sim-2');
    await gravarNota(aba, 'sim-2', ids(3, 'b'));

    expect(aceitas()).toHaveLength(30);
    expect(questoesAceitas()).toEqual([...ids(35, 'a').slice(9), ...ids(3, 'b')]);
  });

  it('5. fila antiga, sem o simulado na resposta: valem as 30, e sai a mais antiga', async () => {
    const antiga = (i: number): Op => ({
      id: `antiga-${i}`,
      clientOpId: `antiga-${i}`,
      userId: servidor.uid,
      category: 'question_attempt',
      payload: { ...avulsa(`q${i}`) },
      createdAt: '2026-12-01T12:00:00.000Z',
      updatedAt: `2026-12-01T12:00:${String(i).padStart(2, '0')}.000Z`,
      state: 'synced',
      attempts: 0,
      result: { is_correct: true },
    });
    // A mais antiga (1) não é a primeira da fila.
    const fila = [2, 3, 1, ...Array.from({ length: 27 }, (_, i) => i + 4)].map(antiga);
    localStorage.setItem(`synapse_${servidor.uid}_sync_queue_v1`, JSON.stringify(fila));
    const aba = await abrir();
    await responderAvulsas(aba, ['nova']);

    expect(aceitas()).toHaveLength(30);
    expect(aceitas().slice(0, 29)).toEqual(fila.filter((op) => op.id !== 'antiga-1'));
    expect(aceitas()[29].payload.questionId).toBe('nova');
  });

  it.each(modos)('6. Modo %s: a resposta leva o simulado na fila, e ele não vai ao servidor', async (_nome, isExamMode) => {
    await simulado(isExamMode);
    await responder(isExamMode, todasCertas(3));
    await terminar();

    notaNaTela('100%', 3, 3);
    expect(guardadas().slice(0, 3).map((op) => op.payload.simuladoId)).toEqual([1, 2, 3].map(idDoSimulado));
    for (const id of ids(3)) {
      expect(tentativas(id)).toHaveLength(1);
      expect(Object.keys(tentativas(id)[0].args).sort()).toEqual([
        'p_answer_mode',
        'p_answer_strategy',
        'p_client_op_id',
        'p_error_reason',
        'p_question_id',
        'p_selected_option_id',
        'p_time_spent_seconds',
        'p_user_notes',
      ]);
    }
  });

  it('6. a questão avulsa não leva simulado', async () => {
    const aba = await abrir();
    await responderAvulsas(aba, ['q1']);
    expect(daQuestao('q1')?.state).toBe('synced');
    expect(daQuestao('q1')?.payload).not.toHaveProperty('simuladoId');
  });
});

// ── Quadro e nota ───────────────────────────────────────────────────────────

describe('HIGIA-16c — o quadro acompanha a nota e as recusadas', () => {
  it.each(modos)('7a. Modo %s: a recusada aceita antes da nota volta o quadro a "Correção pendente"', async (_nome, isExamMode) => {
    await recusadasComNotaNaEspera(isExamMode, todasCertas(3), ['q1']);
    servidor.erroRpc = {};
    await tentarNovamente();

    expect(daNota()?.state).toBe('pending');
    expect(quadro()).toEqual(['Correção pendente']);
    expect(await cartoes(3)).toEqual({ corrigidas: ids(3), aguardando: [], recusadas: [] });

    window.dispatchEvent(new Event('online'));
    await passar(500);
    notaNaTela('100%', 3, 3);
    expect(fraseDaNota()).toBeNull();
  });

  it('7b. duas recusadas e só uma aceita: o quadro segue em "Falha na correção"', async () => {
    await recusadasComNotaNaEspera(true, todasCertas(3), ['q1', 'q2']);
    servidor.erroRpc = { q1: NEGADO };
    await tentarNovamente();

    expect(quadro()).toEqual(['Falha na correção']);
    expect(await cartoes(3)).toEqual({ corrigidas: ['q2', 'q3'], aguardando: [], recusadas: ['q1'] });
  });

  async function simuladoSemNota() {
    const aba = await simulado(true);
    await responder(true, todasCertas(3));
    await terminar();
    return aba;
  }

  it('7c. nota recusada na hora e aceita no reenvio aparece', async () => {
    servidor.erroNota = NEGADO;
    await simuladoSemNota();
    expect(quadro()).toEqual(['Falha na correção']);

    servidor.erroNota = null;
    await tentarNovamente();

    notaNaTela('100%', 3, 3);
    expect(quadro()).toEqual([]);
  });

  it('7c. nota pendente, depois recusada e por fim aceita aparece', async () => {
    servidor.erroNota = REDE;
    const rede = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await simuladoSemNota();
    expect(quadro()).toEqual(['Correção pendente']);

    rede.mockReturnValue(true);
    servidor.erroNota = NEGADO;
    window.dispatchEvent(new Event('online'));
    await passar(500);
    expect(quadro()).toEqual(['Falha na correção']);

    servidor.erroNota = null;
    await tentarNovamente();
    notaNaTela('100%', 3, 3);
  });

  it('7d. nota e resposta recusadas: só a resposta aceita não desfaz a falha; a nota aceita desfaz', async () => {
    servidor.erroNota = NEGADO;
    servidor.erroRpc = { q1: NEGADO };
    await simuladoSemNota();
    expect(quadro()).toEqual(['Falha na correção']);

    servidor.erroRpc = {};
    await tentarNovamente();
    expect(daNota()?.state).toBe('failed');
    expect(quadro()).toEqual(['Falha na correção']);
    expect((await cartoes(3)).corrigidas).toEqual(ids(3));

    // Em novo envio, sem resposta do servidor, a nota segue como falha.
    servidor.erroNota = REDE;
    await tentarNovamente();
    expect(daNota()?.state).toBe('pending');
    expect(quadro()).toEqual(['Falha na correção']);

    servidor.erroNota = null;
    window.dispatchEvent(new Event('online'));
    await passar(500);
    notaNaTela('100%', 3, 3);
    expect(fraseDaNota()).toBeNull();
  });

  it('R9. quem acompanha a nota recebe a recusa uma vez, o aceite uma vez, e nada depois de cancelar', async () => {
    servidor.erroNota = NEGADO;
    const aba = await simuladoSemNota();
    const opId = daNota()!.id;
    const ouvidos: SimuladoTerminalOutcome[] = [];
    const cancelados: SimuladoTerminalOutcome[] = [];
    aba.simuladosRepository.subscribeToResult(opId, (o) => ouvidos.push(o));
    const cancelar = aba.simuladosRepository.subscribeToResult(opId, (o) => cancelados.push(o));
    cancelar();

    await tentarNovamente(); // recusada de novo
    expect(tem('1 item(ns) com falha')).toBe(true);
    expect(ouvidos).toEqual([{ status: 'failed', errorKind: 'permission' }]);

    servidor.erroNota = null;
    await tentarNovamente();
    await movimento(aba);
    await movimento(aba);

    const aceite = { status: 'confirmed', result: { score: 100, correctCount: 3, totalCount: 3 } };
    expect(ouvidos).toEqual([{ status: 'failed', errorKind: 'permission' }, aceite]);
    expect(cancelados).toEqual([{ status: 'failed', errorKind: 'permission' }]);
    // Já aceita: a entrega é na hora, antes de o cancelamento existir.
    const depois: SimuladoTerminalOutcome[] = [];
    aba.simuladosRepository.subscribeToResult(opId, (o) => depois.push(o))();
    expect(depois).toEqual([aceite]);
  });
});

// ── Pouco espaço no aparelho ────────────────────────────────────────────────

describe('HIGIA-16c — proteger a sessão não custa a gravação de mais nada', () => {
  const tamanho = () => Object.keys(localStorage).reduce((n, k) => n + k.length + localStorage.getItem(k)!.length, 0);
  const chaveDaFila = () => `synapse_${servidor.uid}_sync_queue_v1`;
  const semEspaco = () => new DOMException('sem espaço', 'QuotaExceededError');

  /** O aparelho passa a aceitar no máximo `cota` caracteres, entre chaves e valores. */
  function limitar(cota: number) {
    const gravar = Storage.prototype.setItem;
    const remover = Storage.prototype.removeItem;
    const tamanhos = new Map(Object.keys(localStorage).map((k) => [k, k.length + localStorage.getItem(k)!.length]));
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(function (this: Storage, chave) {
      remover.call(this, chave);
      tamanhos.delete(chave);
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, chave, valor) {
      const ocupado = [...tamanhos].reduce((n, [k, t]) => (k === chave ? n : n + t), 0);
      if (ocupado + chave.length + valor.length > cota) throw semEspaco();
      gravar.call(this, chave, valor);
      tamanhos.set(chave, chave.length + valor.length);
    });
  }
  const envios = () => servidor.rpcs.filter((r) => r.nome === 'submit_question_attempt').length;
  const chaveDoRascunho = () => `synapse_${servidor.uid}_simulado_draft_${idDoSimulado()}`;
  /** As aceitas além das 30 últimas, em caracteres. */
  const alemDas30 = () =>
    aceitas()
      .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))
      .slice(0, -30)
      .reduce((n, op) => n + JSON.stringify(op).length, 0);

  /** Uma fila já gravada: `quantas` aceitas do simulado, em ordem de aceite. */
  function filaDoSimulado(quantas: number, comentario: number, prefixo = 'p') {
    const fila = ids(quantas, prefixo).map((id, i): Op => ({
      id: `op-${id}`,
      clientOpId: `op-${id}`,
      userId: servidor.uid,
      category: 'question_attempt',
      payload: { ...avulsa(id), simuladoId: idDoSimulado() },
      createdAt: '2027-01-01T12:00:00.000Z',
      updatedAt: new Date(Date.UTC(2027, 0, 1, 12, 0, i)).toISOString(),
      state: 'synced',
      attempts: 0,
      result: { general_commentary: 'x'.repeat(comentario) },
    }));
    localStorage.setItem(chaveDaFila(), JSON.stringify(fila));
    return fila;
  }

  /** As 158 aceitas, enviadas uma vez cada, e a nota na tela. */
  const tudoChegou = (enviadas: number) => {
    expect(naoAceitas()).toEqual([]);
    expect(servidor.aceitas.size).toBe(158);
    expect(envios()).toBe(enviadas);
    expect(daNota()?.state).toBe('synced');
    notaNaTela('100%', 158, 158);
  };

  it(
    '10a (regressão). Modo Estudos, 158 questões, correções de 16 mil caracteres, cota de 5.000.000: a nota chega',
    async () => {
      limitar(5_000_000);
      servidor.comentario = ' ' + 'x'.repeat(16_000);
      // As 128 primeiras já confirmadas e a página recarregada: na tela, as 158 levam mais de um minuto.
      const fila = filaDoSimulado(128, 16_000, 'q');
      for (const op of fila) servidor.aceitas.set(op.clientOpId!, true);
      const confirmada = (op: Op) => ({
        option: 'A',
        status: 'confirmed',
        opId: op.id,
        clientOpId: op.clientOpId,
        review: { isCorrect: true, correctOptionId: 'A', generalCommentary: 'x'.repeat(16_000), highYieldSummary: '', options: [], references: [] },
      });
      localStorage.setItem(chaveDoRascunho(), JSON.stringify(Object.fromEntries(fila.map((op) => [op.payload.questionId, confirmada(op)]))));
      await simulado(false, 158);
      expect(screen.getByText(/• 128 respondidas/)).toBeTruthy();

      await responder(false, todasCertas(30), 129);
      // O rascunho, que também mora no aparelho, coube inteiro.
      expect(Object.keys(JSON.parse(localStorage.getItem(chaveDoRascunho())!))).toHaveLength(158);
      await terminar(1_000);

      tudoChegou(30);
      expect(alemDas30()).toBeLessThanOrEqual(1_500_000);
    },
    3 * PRAZO
  );

  it(
    '10b (regressão). em escala, sem chegar ao teto: 158 questões, 158 envios, e a nota chega',
    async () => {
      limitar(320_000);
      servidor.comentario = ' ' + 'x'.repeat(800);
      await simulado(false, 158);
      await responder(false, todasCertas(158));
      await terminar(1_000);

      tudoChegou(158);
    },
    3 * PRAZO
  );

  it(
    '11 (regressão). Modo Prova com pouco espaço: a nota chega, e a sessão seguinte grava as 5',
    async () => {
      limitar(75_000);
      servidor.comentario = ' ' + 'x'.repeat(1_000);
      const aba = await simulado(true, 45);
      await responder(true, todasCertas(45));
      await terminar(1_000);
      notaNaTela('100%', 45, 45);
      expect(naoAceitas()).toEqual([]);

      cleanup();
      await simulado(true, 5, aba);
      await responder(true, todasCertas(5));
      await terminar(1_000);
      notaNaTela('100%', 5, 5);
      expect(servidor.aceitas.size).toBe(50);
      expect(envios()).toBe(50);
      expect(naoAceitas()).toEqual([]);
    },
    PRAZO
  );

  it('12. com a fila no teto, a avulsa e o rascunho são gravados; saem só as aceitas mais antigas', async () => {
    limitar(5_000_000);
    filaDoSimulado(158, 16_000);
    const aba = await simulado(true, 3);
    void aba.answersRepository.recordAnswer(avulsa('avulsa'));
    await passar(500);
    expect(daQuestao('avulsa')?.state).toBe('synced');
    expect(alemDas30()).toBeLessThanOrEqual(1_500_000);
    // No teto de verdade: mais uma não caberia.
    expect(alemDas30()).toBeGreaterThan(1_500_000 - 17_000);
    const guardadas16c = aceitas().map((op) => op.payload.questionId);
    expect(guardadas16c).toEqual([...ids(158, 'p'), 'avulsa'].slice(-guardadas16c.length));

    await responder(true, todasCertas(3));
    expect(JSON.parse(localStorage.getItem(chaveDoRascunho()) ?? '{}')).toEqual({ q1: 'A', q2: 'A', q3: 'A' });
  });

  it(
    '13. 40 questões com explicações longas ficam abaixo do teto: 40 corrigidas',
    async () => {
      limitar(5_000_000);
      servidor.comentario = ' ' + 'x'.repeat(6_000 + 5 * 1_500);
      await simulado(true, 40);
      await responder(true, todasCertas(40));
      await terminar(1_000);

      notaNaTela('100%', 40, 40);
      expect(aceitas()).toHaveLength(41);
      expect(await cartoes(40)).toEqual({ corrigidas: ids(40), aguardando: [], recusadas: [] });
    },
    PRAZO
  );

  it('R12b. sem espaço, o que outra aba acabou de gravar entra junto, e só a aceita mais antiga sai', async () => {
    const fila = filaDoSimulado(32, 10);
    const pendente = (id: string): Op => ({ ...fila[0], id, clientOpId: id, payload: avulsa(id), state: 'pending', result: undefined });
    localStorage.setItem(chaveDaFila(), JSON.stringify([...fila, pendente('a'), pendente('b')]));
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    servidor.semRede = true;
    const { sq } = await abrir();

    // A primeira gravação não cabe e, no mesmo instante, outra aba conclui `a` e põe `c` na fila.
    const gravar = Storage.prototype.setItem;
    const daOutra = [...fila, { ...pendente('a'), state: 'synced', updatedAt: '2027-01-01T13:00:00.000Z' }, pendente('b'), pendente('c')];
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(function (this: Storage) {
      gravar.call(this, chaveDaFila(), JSON.stringify(daOutra));
      throw semEspaco();
    });
    sq.enqueue(servidor.uid, 'question_attempt', avulsa('minha'));

    expect(guardadas().map((op) => op.payload.questionId)).toEqual([...ids(32, 'p').slice(1), 'a', 'b', 'c', 'minha']);
    expect(guardadas().find((op) => op.id === 'a')).toMatchObject({ state: 'synced', updatedAt: '2027-01-01T13:00:00.000Z' });
  });

  it('R12b. sem nada a soltar, a fila guardada continua como estava', async () => {
    filaDoSimulado(30, 10);
    const antes = localStorage.getItem(chaveDaFila());
    const aba = await abrir();
    limitar(tamanho());
    aba.sq.enqueue(servidor.uid, 'question_attempt', avulsa('minha'));
    await passar(100);
    expect(localStorage.getItem(chaveDaFila())).toBe(antes);
  });
});
