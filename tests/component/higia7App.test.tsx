import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, configure, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import type { Question, QuestionReviewResult } from '../../src/types';

// ============================================================================
// HIGIA-7 (NexusMed#160): sair de um simulado no meio jogava a prova fora sem
// avisar. Aqui: toda saída (seta, menu, logotipo, barra de baixo, busca, voltar
// do navegador, sair da conta) pergunta com a mesma janela.
//
// Reais: App, Header, barra de baixo, busca, Questões, criador de simulado,
// SimuladoSession e QuestionCard. Simulados: repositórios, dados e conta.
// ============================================================================

configure({ asyncUtilTimeout: 15_000 });
vi.setConfig({ testTimeout: 60_000 });

(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const h = vi.hoisted(() => ({
  logout: vi.fn(),
  refresh: vi.fn(),
  recordAnswer: vi.fn(),
  save: vi.fn(),
  sessaoExpirada: false,
}));

vi.mock('../../src/contexts/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
  useAuth: () => ({
    user: { id: 'user-a' },
    profile: { uid: 'user-a', role: 'student', status: 'active' },
    loading: false,
    loginError: null,
    isConfigured: true,
    isEmailVerified: true,
    logout: h.logout,
    clearError: vi.fn(),
  }),
}));
vi.mock('../../src/hooks/useSyncQueueStatus', () => ({
  useSyncQueueStatus: () => ({
    pending: 0,
    syncing: 0,
    failed: h.sessaoExpirada ? 1 : 0,
    failedNeedsLogin: h.sessaoExpirada,
    failedNeedsSupport: 0,
    synced: 0,
    status: h.sessaoExpirada ? 'error' : 'synced',
  }),
}));
vi.mock('../../src/hooks/useAmbiguousRecoveries', () => ({ useAmbiguousRecoveries: () => [] }));
vi.mock('../../src/services/syncQueue', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/services/syncQueue')>()),
  retryAllFailed: async () => ({ needsLogin: true }),
}));

const LETTERS = ['A', 'B', 'C', 'D'];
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
    options: LETTERS.map((letter) => ({ letter, text: `Alternativa ${letter}`, explanation: '' })),
    generalCommentary: '',
    highYieldSummary: '',
    tags: [],
  } as unknown as Question;
}
const TODAS = ['Enunciado alfa', 'Enunciado beta', 'Enunciado gama'];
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
const review = (isCorrect: boolean): QuestionReviewResult => ({
  isCorrect,
  correctOptionId: 'A',
  generalCommentary: 'Gabarito',
  highYieldSummary: '',
  options: [],
  references: [],
});
vi.mock('../../src/repositories/AnswersRepository', () => ({
  answersRepository: {
    getAnswers: async () => ({}),
    getAttempts: async () => [],
    recordAnswer: (...a: unknown[]) => h.recordAnswer(...a),
    subscribeToCorrection: () => () => undefined,
  },
}));
vi.mock('../../src/repositories/SimuladosRepository', () => ({
  simuladosRepository: {
    getSimuladoHistory: async () => [],
    saveSimuladoSession: (...a: unknown[]) => h.save(...a),
    subscribeToResult: () => () => undefined,
  },
}));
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
  questionsRepository: { getQuestions: async () => [], getQuestionReview: async () => review(true) },
}));
vi.mock('../../src/repositories/QuestionSealRepository', () => ({ questionSealsRepository: { getSeal: async () => null } }));
vi.mock('canvas-confetti', () => ({ default: vi.fn() }));
// O limite de erro real lê `__APP_RELEASE__`, que só existe no build (mesmo atalho dos outros testes do App).
vi.mock('../../src/components/AppErrorBoundary', () => ({
  AppErrorBoundary: ({ children }: { children: React.ReactNode }) => children,
}));

const { setStorageUser } = await import('../../src/services/storage');
const { default: App } = await import('../../src/App');

const nota = { status: 'confirmed', clientOpId: 'sim-op', result: { score: 33, correctCount: 1, totalCount: 3 } };
const scrollTo = vi.fn();

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  setStorageUser('user-a');
  h.sessaoExpirada = false;
  h.logout.mockReset().mockResolvedValue(undefined);
  h.refresh.mockReset().mockResolvedValue(undefined);
  h.recordAnswer.mockReset().mockImplementation(async ({ questionId, selectedOption }) => ({
    status: 'confirmed',
    clientOpId: `local-${questionId}`,
    serverClientOpId: `op-${questionId}`,
    review: review(selectedOption === 'A'),
  }));
  h.save.mockReset().mockResolvedValue(nota);
  scrollTo.mockReset();
  window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
  window.history.replaceState(null, '', '/');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// ── Gestos ──────────────────────────────────────────────────────────────────
const assentar = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
const clicar = (el: Element) => void fireEvent.click(el);
const porId = (id: string) => document.getElementById(id) as HTMLElement;

async function abrirSimulado({ estudos = false, antes }: { estudos?: boolean; antes?: () => void } = {}) {
  render(<App />);
  await screen.findByRole('heading', { name: 'Início', level: 1 });
  clicar(porId('nav-questions'));
  clicar(await screen.findByRole('button', { name: 'Criar Simulado Personalizado' }));
  const criador = await screen.findByRole('dialog', { name: /Criador de Simulados/ });
  if (estudos) clicar(within(criador).getByRole('button', { name: /^Modo Estudos/ }));
  antes?.();
  clicar(within(criador).getByRole('button', { name: /^Iniciar Modo/ }));
  await screen.findByRole('button', { name: /Finalizar Prova|Concluir Sessão/ });
  await assentar();
  h.refresh.mockClear();
}
const option = (letter: string) => screen.getByText(`Alternativa ${letter}`).closest('[role="button"]') as HTMLElement;
const marcadas = () => LETTERS.filter((l) => option(l).getAttribute('aria-pressed') === 'true');
const questaoNaTela = () => screen.getByText(/^Enunciado /).textContent;
const seta = () => screen.getByTitle(/Sair/);
const logotipo = () => document.querySelector('header button') as HTMLElement;
const finalizar = async () => {
  clicar(screen.getByRole('button', { name: /Finalizar Prova|Concluir Sessão/ }));
  await assentar();
};
async function confirmarResposta(letter: string) {
  clicar(option(letter));
  clicar(screen.getByRole('button', { name: 'Confirmar Resposta' }));
  await assentar();
}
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
async function sairDaConta() {
  clicar(porId('btn-user-profile-menu'));
  clicar(porId('btn-logout'));
  await assentar();
}

// ── O que se vê ─────────────────────────────────────────────────────────────
const janela = () => screen.queryByRole('dialog', { name: 'Sair do simulado?' });
const botao = (nome: string) => within(janela()!).getByRole('button', { name: nome });
const noSimulado = () => screen.queryByTitle(/Sair/) !== null;
const TEXTO_PROVA = (n: number, total = 3) => `Você respondeu ${n} de ${total}. Se sair agora, a prova fica sem nota.`;
const TEXTO_GRAVANDO = 'O resultado está sendo gravado. Se sair agora, o simulado pode ficar sem nota.';
const inicio = () => screen.findByRole('heading', { name: 'Início', level: 1 });
const simulados = () => screen.findByRole('heading', { name: 'Simulados Customizados e Treino de Prova' });
const banco = () => screen.findByRole('heading', { name: 'Banco de Questões Médicas' });
const cartoes = () => screen.queryAllByText(/^Enunciado /).map((e) => e.textContent);
const tituloDoQuadro = () => screen.getByRole('heading', { name: 'Resultado do Simulado' });

/** Abre a janela pelo gesto, continua (nada muda) e, na segunda vez, sai. */
async function perguntaContinuaESai(gesto: () => void | Promise<void>, chegou: () => Promise<unknown>) {
  const antes = { questao: questaoNaTela(), marcadas: marcadas(), hash: window.location.hash };
  await gesto();
  expect(janela()).toBeTruthy();
  expect(within(janela()!).getByText(TEXTO_PROVA(1))).toBeTruthy();
  expect(document.activeElement).toBe(botao('Continuar'));
  expect(noSimulado()).toBe(true);

  clicar(botao('Continuar'));
  await assentar();
  expect(janela()).toBeNull();
  expect({ questao: questaoNaTela(), marcadas: marcadas(), hash: window.location.hash }).toEqual(antes);
  expect(h.refresh).not.toHaveBeenCalled();

  await gesto();
  clicar(botao('Sair'));
  await chegou();
  await assentar();
  expect(noSimulado()).toBe(false);
  expect(janela()).toBeNull();
  expect(h.save).not.toHaveBeenCalled();
  expect(h.refresh).toHaveBeenCalledTimes(1);
}

describe('HIGIA-7 — sair no meio pergunta, por qualquer caminho', () => {
  it('11. regressão #160: a seta pergunta; "Continuar" deixa tudo como estava e "Sair" volta a Simulados', async () => {
    await abrirSimulado();
    clicar(option('B'));
    await perguntaContinuaESai(() => clicar(seta()), simulados);
  });

  it('11b. a seta diz o que faz', async () => {
    await abrirSimulado();
    expect(screen.getByRole('button', { name: 'Sair do simulado' })).toBe(screen.getByTitle('Sair do simulado'));
  });

  it.each([
    ['o Início do menu', () => clicar(porId('nav-dashboard')), inicio],
    ['o logotipo', () => clicar(logotipo()), inicio],
    ['o Início da barra de baixo', () => clicar(porId('dock-nav-dashboard')), inicio],
    ['Questões no menu', () => clicar(porId('nav-questions')), banco],
  ])('12. regressão #160: %s pergunta e, no "Sair", leva aonde a pessoa pediu', async (_nome, gesto, chegou) => {
    await abrirSimulado();
    clicar(option('B'));
    await perguntaContinuaESai(gesto, chegou);
  });

  it('12b. regressão #160: a questão tocada na busca pergunta e, no "Sair", abre aquela questão', async () => {
    await abrirSimulado();
    clicar(option('B'));
    await perguntaContinuaESai(() => tocarNaBusca('Enunciado gama'), banco);
    expect(cartoes()).toEqual(['Enunciado gama']);
  });

  it('13. a busca abandonada no "Continuar" não deixa recorte preparado em Questões', async () => {
    await abrirSimulado();
    clicar(option('B'));
    await tocarNaBusca('Enunciado gama');
    clicar(botao('Continuar'));
    await finalizar();
    await voltarDoNavegador();
    await banco();
    await assentar();
    expect(cartoes().sort()).toEqual(TODAS);
    expect(screen.queryByText('Você abriu esta questão.')).toBeNull();
  });

  it('14. voltar do navegador: pergunta, fecha, pergunta de novo, e "Sair" volta a Questões sem deixar rastro', async () => {
    await abrirSimulado();
    clicar(option('B'));
    const antes = questaoNaTela();

    await voltarDoNavegador();
    expect(janela()).toBeTruthy();
    expect(questaoNaTela()).toBe(antes);

    await voltarDoNavegador();
    expect(janela()).toBeNull();
    expect(window.location.hash).toBe('#/simulado-session');
    expect(marcadas()).toEqual(['B']);

    await voltarDoNavegador();
    expect(janela()).toBeTruthy();
    clicar(botao('Sair'));
    await banco();
    await assentar();
    expect(window.location.hash).toBe('#/questions');
    expect(h.refresh).toHaveBeenCalledTimes(1);

    await voltarDoNavegador();
    await inicio();
    expect(noSimulado()).toBe(false);
    expect(janela()).toBeNull();
  });

  it('21. a janela do Modo Estudos diz o que já está guardado, sem falar em prova', async () => {
    await abrirSimulado({ estudos: true });
    await confirmarResposta('A');
    clicar(screen.getByRole('button', { name: '2' }));
    await assentar();
    await confirmarResposta('B');
    clicar(seta());
    expect(
      within(janela()!).getByText(
        'Você respondeu 2 de 3. Se sair agora, o simulado fica sem nota. O que você confirmou já está guardado.'
      )
    ).toBeTruthy();
    expect(janela()!.textContent).not.toMatch(/prova/i);
  });

  it('21a. a confirmação em voo conta; se é recusada com a janela aberta, o número acompanha a barra', async () => {
    let responder!: (v: unknown) => void;
    await abrirSimulado({ estudos: true });
    await confirmarResposta('A');
    clicar(screen.getByRole('button', { name: '2' }));
    await assentar();
    h.recordAnswer.mockReturnValueOnce(new Promise((r) => { responder = r; }));
    await confirmarResposta('B');
    clicar(seta());
    expect(janela()!.textContent).toContain('Você respondeu 2 de 3.');
    await act(async () => responder({ status: 'failed', clientOpId: 'x', errorKind: 'validation' }));
    expect(screen.getByText(/• 1 respondidas/)).toBeTruthy();
    expect(janela()!.textContent).toContain('Você respondeu 1 de 3.');
  });
});

describe('HIGIA-7 — sair da conta', () => {
  it('15. "Sair" da conta pergunta; só o "Sair" da janela encerra, uma vez', async () => {
    await abrirSimulado();
    clicar(option('B'));
    await sairDaConta();
    expect(janela()).toBeTruthy();
    clicar(botao('Continuar'));
    await assentar();
    expect(h.logout).not.toHaveBeenCalled();
    expect(marcadas()).toEqual(['B']);

    await sairDaConta();
    const sair = botao('Sair');
    act(() => {
      sair.click();
      sair.click();
    });
    await assentar();
    expect(h.logout).toHaveBeenCalledTimes(1);
  });

  it('15b. com 0 respondidas, e fora do simulado, "Sair" da conta é direto', async () => {
    await abrirSimulado();
    await sairDaConta();
    expect(janela()).toBeNull();
    expect(h.logout).toHaveBeenCalledTimes(1);
    clicar(seta());
    await simulados();
    await sairDaConta();
    expect(h.logout).toHaveBeenCalledTimes(2);
  });

  it('15c. "Entrar de novo", do aviso de sincronização, também pergunta', async () => {
    h.sessaoExpirada = true;
    await abrirSimulado();
    clicar(screen.getByRole('button', { name: 'Faça login novamente para sincronizar' }));
    clicar(screen.getByRole('button', { name: 'Tentar novamente' }));
    const entrar = await screen.findByRole('button', { name: 'Entrar de novo' });
    clicar(option('B'));
    clicar(entrar);
    expect(janela()).toBeTruthy();
    clicar(botao('Continuar'));
    expect(h.logout).not.toHaveBeenCalled();
    clicar(entrar);
    clicar(botao('Sair'));
    await assentar();
    expect(h.logout).toHaveBeenCalledTimes(1);
  });
});

describe('HIGIA-7 — sem nada a perder, nenhuma pergunta', () => {
  const caminhos: [string, () => void | Promise<void>, () => Promise<unknown>][] = [
    ['seta', () => clicar(seta()), simulados],
    ['menu', () => clicar(porId('nav-dashboard')), inicio],
    ['voltar', voltarDoNavegador, banco],
  ];
  it.each(caminhos)('16. nada respondido, pela %s', async (_nome, gesto, chegou) => {
    await abrirSimulado();
    await gesto();
    expect(janela()).toBeNull();
    await chegou();
  });

  it.each(caminhos)('16b. Modo Estudos, só marcada, pela %s', async (_nome, gesto, chegou) => {
    await abrirSimulado({ estudos: true });
    clicar(option('B'));
    await gesto();
    expect(janela()).toBeNull();
    await chegou();
  });

  it.each(caminhos)('16c. terminado e com a correção pendente, pela %s', async (_nome, gesto, chegou) => {
    h.save.mockResolvedValue({ status: 'pending', clientOpId: 'sim-op' });
    await abrirSimulado();
    clicar(option('B'));
    await finalizar();
    expect(screen.getByText('Correção pendente')).toBeTruthy();
    await gesto();
    expect(janela()).toBeNull();
    await chegou();
  });
});

describe('HIGIA-7 — com a janela aberta', () => {
  it.each([['Prova', false], ['Estudos', true]])(
    '17. Modo %s: o teclado não chega ao simulado, Esc fecha, toque fora não, e Ctrl+K não abre a busca',
    async (_nome, estudos) => {
      await abrirSimulado({ estudos });
      if (estudos) {
        await confirmarResposta('A');
        clicar(screen.getByRole('button', { name: '2' }));
        await assentar();
      }
      clicar(option('A'));
      fireEvent.mouseEnter(document.querySelector('[data-answer-origin]')!);
      const antes = questaoNaTela();
      const gravadas = h.recordAnswer.mock.calls.length;
      clicar(seta());

      for (const alvo of [() => botao('Continuar'), () => document.body, () => window]) {
        for (const tecla of ['B', '2', 'ArrowRight', 'PageDown', 'ArrowLeft', 'Enter']) fireEvent.keyDown(alvo(), { key: tecla });
        fireEvent.keyDown(alvo(), { key: 'k', ctrlKey: true });
      }
      await assentar();
      expect(questaoNaTela()).toBe(antes);
      expect(marcadas()).toEqual(['A']);
      expect(h.recordAnswer).toHaveBeenCalledTimes(gravadas);
      expect(screen.queryByRole('dialog', { name: 'Busca global' })).toBeNull();

      fireEvent.mouseDown(janela()!.parentElement!);
      clicar(janela()!.parentElement!);
      expect(janela()).toBeTruthy();
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      expect(janela()).toBeNull();
      expect(noSimulado()).toBe(true);
      // Fechada a janela, o teclado volta a ser do simulado.
      fireEvent.keyDown(window, { key: 'b' });
      expect(marcadas()).toEqual(['B']);
    }
  );

  it('17b. o tempo acaba com a janela aberta: ela some, a prova é gravada, e a página vai ao topo e ao título', async () => {
    await abrirSimulado({ antes: () => vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] }) });
    clicar(option('B'));
    let gravar!: (v: unknown) => void;
    h.save.mockReturnValue(new Promise((r) => { gravar = r; }));
    seta().focus();
    clicar(seta());
    expect(janela()).toBeTruthy();
    scrollTo.mockClear();

    await act(async () => void vi.advanceTimersByTime(15 * 60_000));
    await assentar();
    expect(janela()).toBeNull();
    expect(document.activeElement).not.toBe(seta());
    expect(h.save).toHaveBeenCalledTimes(1);

    await act(async () => gravar(nota));
    await assentar();
    expect(screen.getByText('33%')).toBeTruthy();
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    expect(document.activeElement).toBe(tituloDoQuadro());
    expect(h.save).toHaveBeenCalledTimes(1);
  });

  it.each([1, 0])('18. "Gravando…", com %i respondidas: pergunta com o texto de gravação e fecha quando grava', async (n) => {
    let gravar!: (v: unknown) => void;
    h.save.mockReturnValue(new Promise((r) => { gravar = r; }));
    await abrirSimulado();
    if (n) clicar(option('B'));
    await finalizar();
    expect(screen.getByRole('button', { name: 'Gravando…' })).toBeTruthy();
    seta().focus();
    clicar(seta());
    expect(within(janela()!).getByText(TEXTO_GRAVANDO)).toBeTruthy();
    await act(async () => gravar(nota));
    await assentar();
    expect(janela()).toBeNull();
    expect(screen.getByText('33%')).toBeTruthy();
    expect(document.activeElement).toBe(tituloDoQuadro());
  });

  it('18b. a gravação falha com a janela aberta: ela some e o erro aparece', async () => {
    let falhar!: (e: Error) => void;
    h.save.mockReturnValue(new Promise((_r, rejeitar) => { falhar = rejeitar; }));
    await abrirSimulado();
    clicar(option('B'));
    await finalizar();
    clicar(seta());
    await act(async () => falhar(new Error('rede caiu')));
    await assentar();
    expect(janela()).toBeNull();
    expect(screen.getByText(/Não foi possível gravar a prova agora/)).toBeTruthy();
    expect(noSimulado()).toBe(true);
  });
});

describe('HIGIA-7 — fechar a aba e voltar ao app', () => {
  const navegadorPergunta = () => {
    const evento = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(evento);
    return evento.defaultPrevented;
  };

  it('19. o navegador pergunta com resposta e durante a gravação, e só então', async () => {
    let gravar!: (v: unknown) => void;
    h.save.mockReturnValue(new Promise((r) => { gravar = r; }));
    await abrirSimulado();
    expect(navegadorPergunta()).toBe(false);
    clicar(option('B'));
    expect(navegadorPergunta()).toBe(true);
    await finalizar();
    expect(navegadorPergunta()).toBe(true);
    await act(async () => gravar(nota));
    await assentar();
    expect(navegadorPergunta()).toBe(false);
  });

  it('19b. nem depois de sair; e pergunta gravando com 0 respondidas', async () => {
    h.save.mockReturnValue(new Promise(() => undefined));
    await abrirSimulado();
    await finalizar();
    expect(navegadorPergunta()).toBe(true);
    clicar(seta());
    clicar(botao('Sair'));
    await simulados();
    expect(navegadorPergunta()).toBe(false);
  });

  it.each<[string, () => void | Promise<void>, () => Promise<unknown>]>([
    ['"Voltar ao Início" abre o Início', () => clicar(screen.getByRole('button', { name: 'Voltar ao Início' })), inicio],
    ['a seta abre Simulados', () => clicar(seta()), simulados],
    ['o menu abre o Início', () => clicar(porId('nav-dashboard')), inicio],
    ['o logotipo abre o Início', () => clicar(logotipo()), inicio],
    ['a busca abre a questão', () => tocarNaBusca('Enunciado gama'), banco],
    ['o voltar do navegador abre Questões', voltarDoNavegador, banco],
  ])('20. depois da nota, %s, sem perguntar, e os dados são recarregados 1 vez', async (_nome, gesto, chegou) => {
    await abrirSimulado();
    clicar(option('A'));
    await finalizar();
    expect(h.refresh).not.toHaveBeenCalled();
    await gesto();
    expect(janela()).toBeNull();
    await chegou();
    await assentar();
    expect(noSimulado()).toBe(false);
    expect(h.refresh).toHaveBeenCalledTimes(1);
  });
});
