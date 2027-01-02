import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, configure, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import type { ErrorLogItem, Question, QuestionAnswerRecord, QuestionReviewResult } from '../../src/types';
import type { SyncOp } from '../../src/services/syncQueue';

// ============================================================================
// HIGIA-11a: "Refazer Questão" mostrava a questão já respondida, com o gabarito.
// Agora abre uma tela própria, às cegas; e a pessoa pode dizer que foi no chute.
//
// Reais: App, Header, barra de baixo, busca, caderno, tela de refazer, Questões,
// simulado e QuestionCard. Simulados: repositórios, dados, conta e a fila de envio.
// ============================================================================

configure({ asyncUtilTimeout: 15_000 });
vi.setConfig({ testTimeout: 60_000 });

(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

type Correcao = { status: 'confirmed'; review: QuestionReviewResult } | { status: 'failed'; errorKind: 'validation' };
const h = vi.hoisted(() => ({
  userId: 'user-a',
  refresh: vi.fn(),
  recordAnswer: vi.fn(),
  getAnswers: vi.fn(),
  getQuestionReview: vi.fn(),
  getMyReaction: vi.fn(),
  getBookmarks: vi.fn(),
  setReaction: vi.fn(),
  respostas: {} as Record<string, unknown>,
  ops: [] as unknown[],
  ouvintesDaFila: new Set<() => void>(),
  ouvintesDaCorrecao: new Map<string, (c: unknown) => void>(),
}));

vi.mock('../../src/contexts/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
  useAuth: () => ({
    user: { id: h.userId },
    profile: { uid: h.userId, role: 'student', status: 'active' },
    loading: false,
    loginError: null,
    isConfigured: true,
    isEmailVerified: true,
    logout: vi.fn(),
    clearError: vi.fn(),
  }),
}));
vi.mock('../../src/hooks/useSyncQueueStatus', () => ({
  useSyncQueueStatus: () => ({
    pending: 0, syncing: 0, failed: 0, failedNeedsLogin: false, failedNeedsSupport: 0, synced: 0, status: 'synced',
  }),
}));
vi.mock('../../src/hooks/useAmbiguousRecoveries', () => ({ useAmbiguousRecoveries: () => [] }));
vi.mock('../../src/services/syncQueue', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/services/syncQueue')>()),
  getOps: (userId: string) => (userId === 'user-a' ? h.ops : []),
  subscribe: (_userId: string, ouvinte: () => void) => {
    h.ouvintesDaFila.add(ouvinte);
    return () => h.ouvintesDaFila.delete(ouvinte);
  },
}));

const LETTERS = ['A', 'B', 'C', 'D'];
function questao(id: string, nome: string): Question {
  return {
    id,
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
  } as unknown as Question;
}
// C: a errada do caderno. E: outra errada. N: nunca respondida.
const C = questao('q-c', 'cetose');
const E = questao('q-e', 'edema');
const N = questao('q-n', 'nefrite');
const questions = [C, E, N];
const disciplines = [{ id: 'd1', name: 'Clínica Médica' }];
const themes = [{ id: 't1', disciplineId: 'd1', name: 'Tema Um' }];
const vazio: never[] = [];

vi.mock('../../src/hooks/useAppData', () => ({
  useAppData: (userId: string | null) => ({
    disciplines,
    themes,
    compendiums: vazio,
    questions,
    answers: h.respostas,
    loading: false,
    ready: Boolean(userId),
    status: 'ok',
    refresh: h.refresh,
  }),
}));

const COMENTARIO = 'Comentario secreto';
const LEMBRAR = 'Fato secreto';
const EXPLICACAO = 'Explicacao secreta';
const NOTA = 'Anotacao secreta';
const review = (isCorrect: boolean): QuestionReviewResult =>
  ({
    isCorrect,
    correctOptionId: 'B',
    generalCommentary: COMENTARIO,
    highYieldSummary: LEMBRAR,
    options: LETTERS.map((letter) => ({
      optionId: letter,
      letter,
      isCorrect: letter === 'B',
      explanation: `${EXPLICACAO} ${letter}`,
    })),
    references: [],
  }) as QuestionReviewResult;

vi.mock('../../src/repositories/AnswersRepository', () => ({
  answersRepository: {
    getAnswers: () => h.getAnswers(),
    getAttempts: async () => Object.values(h.respostas),
    recordAnswer: (...a: unknown[]) => h.recordAnswer(...a),
    subscribeToCorrection: (id: string, ouvinte: (c: unknown) => void) => {
      h.ouvintesDaCorrecao.set(id, ouvinte);
      return () => h.ouvintesDaCorrecao.delete(id);
    },
  },
}));
vi.mock('../../src/repositories/SimuladosRepository', () => ({
  simuladosRepository: {
    getSimuladoHistory: async () => [],
    saveSimuladoSession: vi.fn(),
    subscribeToResult: () => () => undefined,
  },
}));
vi.mock('../../src/repositories/LeiturasRepository', () => ({ leiturasRepository: { getLeituras: async () => [] } }));
vi.mock('../../src/repositories/BookmarksRepository', () => ({
  bookmarksRepository: { getBookmarks: () => h.getBookmarks(), setBookmark: async () => true },
}));
vi.mock('../../src/repositories/QuestionReactionsRepository', () => ({
  questionReactionsRepository: {
    getMyReactions: async () => ({}),
    getMyReaction: (...a: unknown[]) => h.getMyReaction(...a),
    setReaction: (...a: unknown[]) => h.setReaction(...a),
    removeReaction: vi.fn(),
  },
}));
const log = (questionId: string): ErrorLogItem => ({
  id: `log-${questionId}`,
  questionId,
  timestamp: '2026-09-20T10:00:00.000Z',
  selectedOption: 'A',
  correctOption: 'B',
  errorReason: 'lacuna_teorica',
  userNotes: questionId === 'q-c' ? NOTA : '',
  resolved: false,
});
vi.mock('../../src/repositories/ErrorNotebookRepository', () => ({
  errorNotebookRepository: { getErrorLogs: async () => [log('q-c'), log('q-e')], updateErrorLog: vi.fn() },
}));
vi.mock('../../src/repositories/ReadingProgressRepository', () => ({
  readingProgressRepository: { getReadingProgress: async () => ({}) },
}));
vi.mock('../../src/repositories/QuestionsRepository', () => ({
  questionsRepository: { getQuestions: async () => [], getQuestionReview: (...a: unknown[]) => h.getQuestionReview(...a) },
}));
vi.mock('../../src/repositories/QuestionSealRepository', () => ({ questionSealsRepository: { getSeal: async () => null } }));
vi.mock('canvas-confetti', () => ({ default: vi.fn() }));
// O limite de erro real lê `__APP_RELEASE__`, que só existe no build (mesmo atalho dos outros testes do App).
vi.mock('../../src/components/AppErrorBoundary', () => ({
  AppErrorBoundary: ({ children }: { children: React.ReactNode }) => children,
}));

const { setStorageUser } = await import('../../src/services/storage');
const { default: App } = await import('../../src/App');

const errada = (questionId: string, selectedOption = 'A'): QuestionAnswerRecord => ({
  questionId,
  selectedOption,
  isCorrect: false,
  timestamp: '2026-09-20T10:00:00.000Z',
  timeSpentSeconds: 10,
});
const scrollTo = vi.fn();
let scrollY = 0;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  h.userId = 'user-a';
  setStorageUser('user-a');
  h.ops = [];
  h.ouvintesDaFila.clear();
  h.ouvintesDaCorrecao.clear();
  h.respostas = { 'q-c': errada('q-c'), 'q-e': errada('q-e') };
  h.refresh.mockReset().mockResolvedValue(undefined);
  h.getAnswers.mockReset().mockImplementation(async () => h.respostas);
  h.getQuestionReview.mockReset().mockImplementation(async () => review(false));
  h.getMyReaction.mockReset().mockResolvedValue('up');
  h.setReaction.mockReset().mockResolvedValue(undefined);
  h.getBookmarks.mockReset().mockResolvedValue({ questions: [], compendiums: [], flashcards: [] });
  h.recordAnswer.mockReset().mockImplementation(async ({ selectedOption }) => ({
    status: 'confirmed',
    clientOpId: 'op-1',
    review: review(selectedOption === 'B'),
  }));
  scrollTo.mockReset();
  window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
  scrollY = 0;
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => scrollY });
  window.history.replaceState(null, '', '/');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// ── Gestos ──────────────────────────────────────────────────────────────────
const assentar = () => act(async () => void (await new Promise((r) => setTimeout(r, 30))));
const quadros = () =>
  act(async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  });
const clicar = (el: Element) => void fireEvent.click(el);
const porId = (id: string) => document.getElementById(id) as HTMLElement;
const botao = (name: string | RegExp) => screen.getByRole('button', { name });
const semBotao = (name: string | RegExp) => screen.queryByRole('button', { name });

const inicio = () => screen.findByRole('heading', { name: 'Início', level: 1 });
const caderno = () => screen.findByRole('heading', { name: 'Caderno de erros', level: 1 });
const banco = () => screen.findByRole('heading', { name: 'Banco de Questões Médicas' });
const naTela = () => screen.queryByText('Refazer questão') !== null;
// HIGIA-11b: no caderno, a mesma questão está em "Para revisar hoje" e em "Todos os erros".
const enunciados = () => [...new Set(screen.queryAllByText(/^Enunciado /).map((e) => e.textContent))];

async function irAoCaderno() {
  await inicio();
  clicar(await screen.findByRole('button', { name: 'Abrir caderno de erros' }));
  await caderno();
  await screen.findAllByText('Enunciado cetose');
  await assentar();
}
async function abrirCaderno() {
  const r = render(<App />);
  await irAoCaderno();
  return r;
}
/** A linha daquela questão em "Todos os erros", aberta (HIGIA-11b: ela vem fechada). */
const noCaderno = (enunciado: string) => {
  const todos = within(screen.getByRole('region', { name: /^Todos os erros/ }));
  const linha = todos.getAllByText(enunciado)[0].closest('li') as HTMLElement;
  const abrir = linha.querySelector('button')!;
  if (abrir.getAttribute('aria-expanded') !== 'true') clicar(abrir);
  return within(linha);
};
const botaoRefazer = (enunciado: string) =>
  noCaderno(enunciado).getByRole('button', { name: /^Refazer/ }) as HTMLButtonElement;
function zerar() {
  for (const f of [h.getAnswers, h.getQuestionReview, h.getMyReaction, h.recordAnswer, h.refresh, scrollTo]) f.mockClear();
}
async function refazer(enunciado = 'Enunciado cetose') {
  const b = botaoRefazer(enunciado);
  await assentar();
  zerar();
  clicar(b);
  await screen.findByText('Alternativa A');
  await screen.findByText(enunciado);
  await assentar();
}
const option = (letter: string) => screen.getByText(`Alternativa ${letter}`).closest('[role="button"]') as HTMLElement;
const marcadas = () => LETTERS.filter((l) => option(l).getAttribute('aria-pressed') === 'true');
const riscadas = () => LETTERS.filter((l) => within(option(l)).queryByTitle('Restaurar alternativa') !== null);
const caixa = () => screen.getByRole('checkbox', { name: 'Foi no chute' }) as HTMLInputElement;
const semCaixa = () => screen.queryByRole('checkbox', { name: 'Foi no chute' }) === null;
const confirmar = async () => {
  clicar(botao('Confirmar Resposta'));
  await assentar();
};
async function voltarDoNavegador() {
  await act(async () => {
    const chegou = new Promise((r) => window.addEventListener('popstate', r, { once: true }));
    window.history.back();
    await chegou;
    await new Promise((r) => setTimeout(r, 20));
  });
}
async function tocarNaBusca(enunciado: string) {
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
  const busca = await screen.findByRole('dialog', { name: 'Busca global' });
  fireEvent.change(within(busca).getByRole('textbox', { name: /Pesquisar/ }), { target: { value: enunciado } });
  clicar(within(busca).getByText(enunciado).closest('button') as HTMLElement);
  await assentar();
}

// ── A fila de envio ─────────────────────────────────────────────────────────
const naFila = (questionId: string, state: SyncOp['state'], lastError?: SyncOp['lastError']) =>
  ({
    id: 'op-1', clientOpId: 'op-1', userId: 'user-a', category: 'question_attempt', payload: { questionId },
    createdAt: '', updatedAt: '', state, attempts: 1, lastError,
  }) as SyncOp;
const filaMuda = (ops: SyncOp[]) =>
  act(async () => {
    h.ops = ops;
    h.ouvintesDaFila.forEach((f) => f());
    await new Promise((r) => setTimeout(r, 30));
  });
function semRede() {
  h.recordAnswer.mockImplementation(async ({ questionId }) => {
    h.ops = [naFila(questionId, 'failed', { kind: 'network', message: '' })];
    return { status: 'pending', clientOpId: 'op-1' };
  });
}
const correcaoChega = (c: Correcao) =>
  act(async () => {
    h.ouvintesDaCorrecao.get('op-1')?.(c);
    await new Promise((r) => setTimeout(r, 30));
  });

/** A página inteira, com os atributos; os ids gerados pelo React mudam a cada montagem e não contam. */
const pagina = () => document.body.innerHTML.replace(/_r_\w+_|«\w+»|:r\w+:/g, 'ID');
const SEGREDOS = /secret[oa]|Para lembrar|Por que está|Por que a sua|Por que esta|>Resposta correta<|>Resposta incorreta<|Comentário da questão|Explicação de|foi para o seu caderno|Resposta Correta|Distrator|Caderno de Erros<|Sua resposta/i;
const PROMESSAS = /amanhã|\bvolta\b|\bfila\b|Próxima questão|Questão 1 de/i;

describe('HIGIA-11a — refazer sem ver o gabarito', () => {
  it('1. regressão: do caderno, a questão abre sem a resposta antiga nem o gabarito', async () => {
    await abrirCaderno();
    await refazer();
    expect(marcadas()).toEqual([]);
    expect(pagina()).not.toMatch(SEGREDOS);
    expect(enunciados()).toEqual(['Enunciado cetose']);
    clicar(option('B'));
    expect(marcadas()).toEqual(['B']);
    expect(h.getQuestionReview).toHaveBeenCalledTimes(0);
    expect(h.getAnswers).toHaveBeenCalledTimes(0);
    expect(pagina()).not.toMatch(SEGREDOS);
  });

  it('1b. nada na página, nem atributo, muda com a alternativa marcada antes', async () => {
    const paginas: string[] = [];
    for (const antiga of ['A', 'B']) {
      h.respostas = { 'q-c': errada('q-c', antiga), 'q-e': errada('q-e') };
      window.history.replaceState(null, '', '/');
      sessionStorage.clear();
      await abrirCaderno();
      clicar(noCaderno('Enunciado cetose').getByRole('button', { name: 'Refazer sem gabarito' }));
      await screen.findByText('Refazer questão');
      await assentar();
      paginas.push(pagina());
      cleanup();
    }
    expect(paginas[0]).toContain('Alternativa B');
    expect(paginas[1]).toBe(paginas[0]);
  });

  it('2. a reação só é lida depois da correção, uma vez, e os botões dela funcionam', async () => {
    let corrigir = (_v: unknown) => {};
    h.recordAnswer.mockImplementation(() => new Promise((r) => (corrigir = r)));
    await abrirCaderno();
    await refazer();
    clicar(option('B'));
    await confirmar();
    expect(h.getMyReaction).toHaveBeenCalledTimes(0);
    const favoritos = h.getBookmarks.mock.calls.length;

    await act(async () => {
      corrigir({ status: 'confirmed', clientOpId: 'op-1', review: review(true) });
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(h.getMyReaction).toHaveBeenCalledTimes(1);
    expect(h.getMyReaction).toHaveBeenCalledWith('q-c');
    const util = screen.getByTitle('Explicação útil') as HTMLButtonElement;
    expect(util.disabled).toBe(false);
    expect(util.className).toContain('bg-emerald-50');
    // O favorito já era conhecido: reler poderia desfazer um toque que ainda está subindo.
    expect(h.getBookmarks.mock.calls.length).toBe(favoritos);
    clicar(screen.getByTitle('Explicação confusa'));
    expect(h.setReaction).toHaveBeenCalledWith('q-c', 'down');
  });

  it('2b. a reação que não carrega avisa e deixa os botões dela desligados, com o resultado na tela', async () => {
    h.getMyReaction.mockRejectedValue(new Error('Failed to fetch'));
    await abrirCaderno();
    await refazer();
    clicar(option('B'));
    await confirmar();
    expect(screen.getByText(COMENTARIO)).toBeTruthy();
    expect((screen.getByTitle('Explicação útil') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByText(/sem conexão/i).length).toBeGreaterThan(0);
  });

  it('3. dois toques em Confirmar gravam uma tentativa; o resultado vem no cartão e "Terminar" volta ao caderno', async () => {
    await abrirCaderno();
    await refazer();
    expect(semBotao('Terminar')).toBeNull();
    expect(document.body.textContent).not.toMatch(PROMESSAS);
    clicar(option('B'));
    const b = botao('Confirmar Resposta');
    act(() => {
      b.click();
      b.click();
    });
    await assentar();
    expect(h.recordAnswer).toHaveBeenCalledTimes(1);
    expect(h.recordAnswer.mock.calls[0][0]).toMatchObject({ questionId: 'q-c', selectedOption: 'B' });
    expect(screen.getByText(COMENTARIO)).toBeTruthy();
    expect(screen.getByText('Resposta correta', { exact: true })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(PROMESSAS);
    clicar(botao('Terminar'));
    await caderno();
    expect(naTela()).toBe(false);
  });
});

describe('HIGIA-11a — "Foi no chute"', () => {
  it.each([
    ['certa', 'B'],
    ['errada', 'A'],
  ])('4. %s, com a caixa marcada, grava "guess"; a caixa fica travada', async (_n, letra) => {
    await abrirCaderno();
    await refazer();
    expect(caixa().checked).toBe(false);
    clicar(option(letra));
    clicar(caixa());
    await confirmar();
    expect(h.recordAnswer).toHaveBeenCalledTimes(1);
    expect(h.recordAnswer.mock.calls[0][0].answerStrategy).toBe('guess');
    expect(screen.queryByText('Resposta correta', { exact: true }) !== null).toBe(letra === 'B');
    expect(caixa().disabled).toBe(true);
    expect(caixa().checked).toBe(true);
  });

  it('4b. sem a caixa, o envio não leva valor nenhum; marcar e desmarcar também não', async () => {
    await abrirCaderno();
    await refazer();
    clicar(option('B'));
    clicar(caixa());
    clicar(caixa());
    await confirmar();
    expect(h.recordAnswer.mock.calls[0][0].answerStrategy).toBeUndefined();
  });

  it.each([
    ['o envio falha', async () => Promise.reject(new Error('x')), 'Não foi possível enviar a resposta agora. Tente novamente.'],
    [
      'a resposta é recusada',
      async () => ({ status: 'failed', clientOpId: 'op-1', errorKind: 'validation' }),
      'Não foi possível confirmar a resposta. Revise a alternativa e tente novamente.',
    ],
  ])('4c e 8. %s: aviso de hoje, sem resultado, marca mantida e destravada, e "Terminar" leva ao caderno', async (_n, envio, aviso) => {
    h.recordAnswer.mockImplementation(envio as never);
    await abrirCaderno();
    await refazer();
    clicar(option('B'));
    clicar(caixa());
    await confirmar();
    expect(screen.getByText(aviso)).toBeTruthy();
    expect(pagina()).not.toMatch(SEGREDOS);
    expect(h.getQuestionReview).toHaveBeenCalledTimes(0);
    expect(h.getMyReaction).toHaveBeenCalledTimes(0);
    expect([caixa().checked, caixa().disabled]).toEqual([true, false]);
    expect(marcadas()).toEqual(['B']);
    expect((botao('Confirmar Resposta') as HTMLButtonElement).disabled).toBe(false);
    clicar(botao('Terminar'));
    await caderno();
  });

  it('4d. em Questões, a caixa existe na não respondida e não na já respondida, e grava', async () => {
    render(<App />);
    await inicio();
    clicar(porId('nav-questions'));
    await banco();
    await assentar();
    expect(enunciados()).toHaveLength(3);
    expect(screen.getAllByRole('checkbox', { name: 'Foi no chute' })).toHaveLength(1);
    const cartao = within(porId('question-q-n'));
    clicar(cartao.getByText('Alternativa B'));
    clicar(cartao.getByRole('checkbox', { name: 'Foi no chute' }));
    clicar(cartao.getByRole('button', { name: 'Confirmar Resposta' }));
    await assentar();
    expect(h.recordAnswer.mock.calls[0][0]).toMatchObject({ questionId: 'q-n', answerStrategy: 'guess' });
  });

  it.each([['Prova'], ['Estudos']])('4e. no simulado, Modo %s, a caixa não existe', async (modo) => {
    render(<App />);
    await inicio();
    clicar(porId('nav-questions'));
    clicar(await screen.findByRole('button', { name: 'Criar Simulado Personalizado' }));
    const criador = await screen.findByRole('dialog', { name: /Criador de Simulados/ });
    if (modo === 'Estudos') clicar(within(criador).getByRole('button', { name: /^Modo Estudos/ }));
    clicar(within(criador).getByRole('button', { name: /^Iniciar Modo/ }));
    await screen.findByRole('button', { name: /Finalizar Prova|Concluir Sessão/ });
    await assentar();
    expect(screen.getByText('Alternativa A')).toBeTruthy();
    expect(semCaixa()).toBe(true);
  });
});

describe('HIGIA-11a — cada abertura começa do zero', () => {
  it('5. risco, marca e chute não passam para a mesma questão nem para outra', async () => {
    await abrirCaderno();
    for (const proxima of ['Enunciado cetose', 'Enunciado edema']) {
      await refazer('Enunciado cetose');
      clicar(within(option('D')).getByTitle('Riscar alternativa'));
      clicar(option('B'));
      clicar(caixa());
      expect([riscadas(), marcadas(), caixa().checked]).toEqual([['D'], ['B'], true]);
      clicar(botao('Voltar ao caderno'));
      await caderno();
      await screen.findAllByText(proxima);
      await refazer(proxima);
      expect(enunciados()).toEqual([proxima]);
      expect([riscadas(), marcadas(), caixa().checked]).toEqual([[], [], false]);
      expect(h.recordAnswer).toHaveBeenCalledTimes(0);
      clicar(botao('Voltar ao caderno'));
      await caderno();
      await screen.findAllByText('Enunciado cetose');
    }
  });
});

describe('HIGIA-11a — teclado', () => {
  it.each([
    ['com o mouse sobre o cartão', true],
    ['sem o mouse', false],
  ])('6. foco na caixa, %s: a letra marca a alternativa e Enter não confirma', async (_n, comMouse) => {
    await abrirCaderno();
    await refazer();
    if (comMouse) fireEvent.mouseEnter(porId('question-q-c'));
    caixa().focus();
    // O espaço é do navegador: a caixa é nativa e ninguém o cancela (fireEvent devolve false se cancelar).
    expect(caixa().type).toBe('checkbox');
    expect(fireEvent.keyDown(caixa(), { key: ' ' })).toBe(true);
    expect(fireEvent.keyUp(caixa(), { key: ' ' })).toBe(true);
    clicar(caixa());
    expect(caixa().checked).toBe(true);

    fireEvent.keyDown(caixa(), { key: 'b' });
    expect(marcadas()).toEqual(['B']);
    fireEvent.keyDown(caixa(), { key: 'Enter' });
    await assentar();
    expect(h.recordAnswer).toHaveBeenCalledTimes(0);
    expect(caixa().checked).toBe(true);
    expect(document.activeElement).toBe(caixa());
    // Ctrl+C é do navegador.
    fireEvent.keyDown(caixa(), { key: 'c', ctrlKey: true });
    expect(marcadas()).toEqual(['B']);
  });

  it('6b. com o mouse sobre o cartão, Enter na seta ou em "Terminar" não confirma a resposta', async () => {
    h.recordAnswer.mockResolvedValue({ status: 'failed', clientOpId: 'op-1', errorKind: 'validation' });
    await abrirCaderno();
    await refazer();
    clicar(option('B'));
    await confirmar();
    expect(h.recordAnswer).toHaveBeenCalledTimes(1);
    fireEvent.mouseEnter(porId('question-q-c'));
    for (const nome of ['Voltar ao caderno', 'Terminar']) {
      // true: ninguém cancelou a tecla, e o botão a recebe.
      expect(fireEvent.keyDown(botao(nome), { key: 'Enter' })).toBe(true);
    }
    await assentar();
    expect(h.recordAnswer).toHaveBeenCalledTimes(1);
    // Fora deles, Enter segue confirmando.
    fireEvent.keyDown(document.body, { key: 'Enter' });
    await assentar();
    expect(h.recordAnswer).toHaveBeenCalledTimes(2);
  });
});

describe('HIGIA-11a — resposta ainda por corrigir', () => {
  const FRASE = 'Resposta guardada. Aguardando a correção.';

  async function refazerSemRede() {
    semRede();
    await abrirCaderno();
    await refazer();
    clicar(option('B'));
    clicar(caixa());
    await confirmar();
  }

  it('7. pendente: nada do gabarito; no caderno, o botão desta fica desligado com a frase, e a correção o resolve', async () => {
    await refazerSemRede();
    expect(screen.getByText('Correção pendente')).toBeTruthy();
    expect(caixa().disabled).toBe(true);
    expect(pagina()).not.toMatch(SEGREDOS);
    expect([h.getQuestionReview.mock.calls.length, h.getMyReaction.mock.calls.length]).toEqual([0, 0]);

    clicar(botao('Terminar'));
    await caderno();
    await screen.findAllByText('Enunciado cetose');
    expect(noCaderno('Enunciado cetose').getByText(FRASE)).toBeTruthy();
    expect(screen.getAllByText(FRASE)).toHaveLength(1);
    expect(botaoRefazer('Enunciado cetose').disabled).toBe(true);
    expect(botaoRefazer('Enunciado edema').disabled).toBe(false);
    clicar(botaoRefazer('Enunciado cetose'));
    await assentar();
    expect(naTela()).toBe(false);

    // Errou: continua na lista, e o botão liga de novo.
    await filaMuda([naFila('q-c', 'synced')]);
    expect(botaoRefazer('Enunciado cetose').disabled).toBe(false);
    expect(screen.queryByText(FRASE)).toBeNull();
  });

  it('7b. a correção chega com acerto: a questão sai da lista', async () => {
    await refazerSemRede();
    clicar(botao('Terminar'));
    await caderno();
    await screen.findAllByText('Enunciado cetose');
    h.respostas = { ...h.respostas, 'q-c': { ...errada('q-c', 'B'), isCorrect: true } };
    await filaMuda([naFila('q-c', 'synced')]);
    expect(enunciados()).toEqual(['Enunciado edema']);
  });

  it('7c. recusada de vez: liga de novo; sessão vencida ainda espera', async () => {
    await refazerSemRede();
    clicar(botao('Terminar'));
    await caderno();
    await screen.findAllByText('Enunciado cetose');
    await filaMuda([naFila('q-c', 'failed', { kind: 'auth', message: '' })]);
    expect(botaoRefazer('Enunciado cetose').disabled).toBe(true);
    await filaMuda([naFila('q-c', 'failed', { kind: 'validation', message: '' })]);
    expect(botaoRefazer('Enunciado cetose').disabled).toBe(false);
    expect(screen.queryByText(FRASE)).toBeNull();
  });

  it('7e. uma entrada estragada na fila, sem conteúdo, não derruba o caderno', async () => {
    h.ops = [{ ...naFila('q-c', 'pending'), payload: null }, naFila('q-e', 'pending')];
    await abrirCaderno();
    expect(botaoRefazer('Enunciado cetose').disabled).toBe(false);
    expect(botaoRefazer('Enunciado edema').disabled).toBe(true);
  });

  it('7d. a correção que chega com a tela aberta mostra o resultado e só então lê a reação', async () => {
    await refazerSemRede();
    await correcaoChega({ status: 'confirmed', review: review(true) });
    expect(screen.getByText(COMENTARIO)).toBeTruthy();
    expect(h.getMyReaction).toHaveBeenCalledTimes(1);
    expect(botao('Terminar')).toBeTruthy();
  });
});

describe('HIGIA-11a — navegação', () => {
  const sair = {
    seta: async () => clicar(botao('Voltar ao caderno')),
    'voltar do navegador': voltarDoNavegador,
    Terminar: async () => clicar(botao('Terminar')),
  };

  it.each(['seta', 'voltar do navegador', 'Terminar'] as const)('9. %s: caderno, do topo, e os dados recarregam uma vez', async (nome) => {
    await abrirCaderno();
    await quadros();
    scrollY = 700;
    fireEvent.scroll(window);
    await quadros();
    await refazer();
    clicar(option('B'));
    await confirmar();
    expect(h.refresh).toHaveBeenCalledTimes(0);
    scrollTo.mockClear();
    await sair[nome]();
    await caderno();
    await quadros();
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
    expect(window.location.hash).toBe('#/errors');
    expect(h.refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();

    // Um voltar do navegador sai do caderno; a tela não reabre, nem por "avançar".
    await voltarDoNavegador();
    await inicio();
    expect(naTela()).toBe(false);
  });

  it('9b. sair sem confirmar não recarrega nada; a lista do caderno é a mesma', async () => {
    await abrirCaderno();
    const antes = enunciados();
    expect(antes).toEqual(['Enunciado cetose', 'Enunciado edema']);
    await refazer();
    clicar(option('B'));
    clicar(botao('Voltar ao caderno'));
    await caderno();
    await screen.findAllByText('Enunciado cetose');
    expect(enunciados()).toEqual(antes);
    expect(h.refresh).toHaveBeenCalledTimes(0);
  });

  it('9c. o menu Questões no meio abre todas, sem pergunta nem recorte', async () => {
    await abrirCaderno();
    await refazer();
    clicar(option('B'));
    clicar(porId('nav-questions'));
    await banco();
    await assentar();
    expect(enunciados()).toHaveLength(3);
    expect(screen.queryByText('Você abriu esta questão.')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    await voltarDoNavegador();
    await caderno();
    expect(naTela()).toBe(false);
  });

  it('9d. a questão tocada na busca, no meio, abre em Questões como antes', async () => {
    await abrirCaderno();
    await refazer();
    await tocarNaBusca('Enunciado nefrite');
    await banco();
    expect(enunciados()).toEqual(['Enunciado nefrite']);
    expect(screen.getByText('Você abriu esta questão.')).toBeTruthy();
  });

  it('9e. recarregar a página nesta tela abre o Início', async () => {
    const { unmount } = await abrirCaderno();
    await refazer();
    expect(naTela()).toBe(true);
    unmount();
    render(<App />);
    await inicio();
    await assentar();
    expect(naTela()).toBe(false);
  });

  it('9f. trocar de conta nesta tela abre o Início, sem a questão da conta anterior', async () => {
    const { rerender } = await abrirCaderno();
    await refazer();
    h.userId = 'user-b';
    h.respostas = {};
    setStorageUser('user-b');
    rerender(<App />);
    await inicio();
    await assentar();
    expect(naTela()).toBe(false);
    expect(screen.queryByText('Alternativa A')).toBeNull();
    expect(h.refresh).toHaveBeenCalledTimes(0);
  });

  it('9g. dois toques em "Refazer sem gabarito" abrem uma tela; dois em "Terminar" não passam do caderno', async () => {
    await abrirCaderno();
    const b = botaoRefazer('Enunciado cetose');
    act(() => {
      b.click();
      b.click();
    });
    await screen.findByText('Refazer questão');
    await assentar();
    await voltarDoNavegador();
    await caderno();
    await screen.findAllByText('Enunciado cetose');

    await refazer();
    clicar(option('B'));
    await confirmar();
    const t = botao('Terminar');
    act(() => {
      t.click();
      t.click();
    });
    await assentar();
    await caderno();
    expect(window.location.hash).toBe('#/errors');
  });
});

describe('HIGIA-11a — foco, leitor de tela e toque', () => {
  it('10. abre no topo, com o foco no começo da questão; nomes, estados e alvos', async () => {
    await abrirCaderno();
    expect(botaoRefazer('Enunciado cetose').textContent).toBe('Refazer sem gabarito');
    expect(semBotao(/Refazer Questão/)).toBeNull();
    await refazer();
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
    const foco = document.activeElement as HTMLElement;
    expect(foco).not.toBe(document.body);
    expect(foco.firstElementChild).toBe(porId('question-q-c'));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Refazer questão');

    clicar(option('B'));
    await confirmar();
    const alvo = (el: Element) => expect(el.className).toMatch(/\bmin-h-11\b/);
    alvo(caixa().closest('label')!);
    alvo(botao('Voltar ao caderno'));
    expect(botao('Voltar ao caderno').className).toMatch(/\bmin-w-11\b/);
    alvo(botao('Terminar'));
    expect(porId('dock-nav-questions').getAttribute('aria-current')).toBe('page');
    expect(porId('dock-nav-dashboard').getAttribute('aria-current')).toBeNull();
    expect(porId('nav-questions').getAttribute('aria-current')).toBe('page');
  });
});
