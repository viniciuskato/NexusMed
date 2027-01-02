import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, configure, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import type { Question, QuestionAnswerRecord } from '../../src/types';

// HIGIA-6 (R2 e R3), regressão no App real: o resultado da busca entrava SOMADO à lista filtrada, e o
// "só erradas" do "Treinar…" ficava preso no aparelho. Só o cartão da questão é simulado.

// O App inteiro, com várias trocas de tela por teste: com a máquina carregada passa dos prazos padrão, e um
// teste que estoura o prazo segue rodando por cima dos seguintes. Só o prazo é maior.
configure({ asyncUtilTimeout: 15_000 });
vi.setConfig({ testTimeout: 60_000 });

// jsdom não tem ResizeObserver (usado pelo Header real) — stub mínimo.
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

vi.mock('../../src/contexts/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
  useAuth: () => ({
    user: { id: 'user-a' },
    profile: { uid: 'user-a', role: 'student', status: 'active' },
    loading: false,
    loginError: null,
    isConfigured: true,
    isEmailVerified: true,
    logout: vi.fn(),
    clearError: vi.fn(),
  }),
}));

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
    options: [],
    generalCommentary: '',
    highYieldSummary: '',
    tags: [],
  } as Question;
}

// alfa: acertada; beta: errada; gama: não respondida.
const ALFA = 'Enunciado alfa';
const BETA = 'Enunciado beta';
const GAMA = 'Enunciado gama';
const TODAS = [ALFA, BETA, GAMA];

const resposta = (questionId: string, isCorrect: boolean): QuestionAnswerRecord => ({
  questionId,
  selectedOption: 'A',
  isCorrect,
  timestamp: '2026-09-20T10:00:00.000Z',
  timeSpentSeconds: 10,
});

const disciplines = [{ id: 'd1', name: 'Clínica Médica' }];
const themes = [{ id: 't1', disciplineId: 'd1', name: 'Tema Um' }];
const questions = [questao('q-alfa', 'alfa'), questao('q-beta', 'beta'), questao('q-gama', 'gama')];
const answers = { 'q-alfa': resposta('q-alfa', true), 'q-beta': resposta('q-beta', false) };
const compendiums: never[] = [];

vi.mock('../../src/hooks/useAppData', () => ({
  useAppData: (userId: string | null) => ({
    disciplines,
    themes,
    compendiums,
    questions,
    answers,
    loading: false,
    ready: Boolean(userId),
    status: 'ok',
    refresh: vi.fn(),
  }),
}));
vi.mock('../../src/repositories/LeiturasRepository', () => ({ leiturasRepository: { getLeituras: async () => [] } }));
vi.mock('../../src/repositories/AnswersRepository', () => ({
  answersRepository: { getAnswers: async () => answers, getAttempts: async () => Object.values(answers) },
}));
vi.mock('../../src/repositories/BookmarksRepository', () => ({
  bookmarksRepository: { getBookmarks: async () => ({ questions: [], compendiums: [], flashcards: [] }) },
}));
vi.mock('../../src/repositories/QuestionReactionsRepository', () => ({
  questionReactionsRepository: { getMyReactions: async () => ({}) },
}));
vi.mock('../../src/repositories/ErrorNotebookRepository', () => ({
  errorNotebookRepository: { getErrorLogs: async () => [], updateErrorLog: vi.fn() },
}));
vi.mock('../../src/repositories/ReadingProgressRepository', () => ({
  readingProgressRepository: { getReadingProgress: async () => ({}) },
}));
vi.mock('../../src/repositories/QuestionsRepository', () => ({
  questionsRepository: { getQuestionReview: async (id: string) => ({ questionId: id, isCorrect: false, options: [] }) },
}));
vi.mock('../../src/components/questions/QuestionCard', () => ({
  QuestionCard: ({ question }: { question: Question }) => <div data-testid="card">{question.questionStem}</div>,
}));

// O limite de erro real lê `__APP_RELEASE__`, que só existe no build (mesmo atalho dos outros testes do App).
vi.mock('../../src/components/AppErrorBoundary', () => ({
  AppErrorBoundary: ({ children }: { children: React.ReactNode }) => children,
}));

const ui = vi.hoisted(() => ({}) as Record<string, unknown>);
vi.mock('../../src/services/storage', () => ({
  StorageService: {
    getTheme: () => 'light',
    getLastReadingSession: () => null,
    saveLastReadingSession: vi.fn(),
    checkLegacyDataSummary: () => ({ hasLegacyData: false }),
    getUIState: (key: string, fallback: unknown) => (key in ui ? ui[key] : fallback),
    setUIState: (key: string, value: unknown) => {
      ui[key] = value;
    },
    setActiveUser: vi.fn(),
    setTheme: vi.fn(),
  },
}));

const { default: App } = await import('../../src/App');
const { QuestionsView } = await import('../../src/components/questions/QuestionsView');

const scrollTo = vi.fn();
let scrollY = 0;

beforeEach(() => {
  scrollTo.mockReset();
  window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
  scrollY = 0;
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => scrollY });
  for (const k of Object.keys(ui)) delete ui[k];
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});
afterEach(cleanup);

// ── Gestos ──────────────────────────────────────────────────────────────────
const cartoes = () => screen.queryAllByTestId('card').map((c) => c.textContent);
const clicar = (el: HTMLElement) => fireEvent.click(el);
const quadros = () =>
  act(async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => requestAnimationFrame(() => r(null)));
  });

const noInicio = () => screen.findByRole('heading', { name: 'Início', level: 1 });
async function abrirApp() {
  const r = render(<App />);
  await act(async () => {});
  return r;
}
async function irAoInicio() {
  clicar(document.getElementById('nav-dashboard') as HTMLElement);
  await noInicio();
}
async function menuQuestoes() {
  clicar(document.getElementById('nav-questions') as HTMLElement);
  await screen.findByRole('heading', { name: 'Banco de Questões Médicas' });
  await act(async () => {});
}
async function irAoCaderno() {
  await irAoInicio();
  clicar(await screen.findByRole('button', { name: 'Abrir caderno de erros' }));
  await screen.findByRole('button', { name: /Treinar Apenas Questões Erradas/ });
  await screen.findAllByText(BETA);
}
async function treinar() {
  await irAoCaderno();
  clicar(screen.getByRole('button', { name: /Treinar Apenas Questões Erradas/ }));
  await screen.findByRole('heading', { name: 'Banco de Questões Médicas' });
  await act(async () => {});
}
async function abrirPelaBusca(enunciado: string) {
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
  const busca = await screen.findByRole('dialog', { name: 'Busca global' });
  fireEvent.change(within(busca).getByRole('textbox', { name: /Pesquisar/ }), {
    target: { value: enunciado },
  });
  clicar(within(busca).getByText(enunciado).closest('button') as HTMLElement);
  await screen.findByRole('heading', { name: 'Banco de Questões Médicas' });
  await act(async () => {});
}
const status = (rotulo: RegExp) => clicar(screen.getByRole('button', { name: rotulo }));
const faixaDeAberta = () => screen.queryByText('Você abriu esta questão.');
const verTodas = () => clicar(screen.getByRole('button', { name: 'Ver todas as questões' }));

describe('HIGIA-6 — abrir uma questão mostra só ela (regressão)', () => {
  it('com "corretas" lembrado, o toque na busca mostra só aquela questão; "Ver todas" mostra as três', async () => {
    ui['questions_status'] = 'correct';
    await abrirApp();
    await menuQuestoes();
    expect(cartoes()).toEqual([ALFA]);

    await abrirPelaBusca(GAMA);
    expect(cartoes()).toEqual([GAMA]);
    expect(faixaDeAberta()).toBeTruthy();

    verTodas();
    expect(cartoes()).toEqual(TODAS);
    expect(faixaDeAberta()).toBeNull();
  });

  it('já em Questões com uma aberta, a segunda substitui a primeira e a página vai ao topo', async () => {
    await abrirApp();
    await menuQuestoes();
    await abrirPelaBusca(ALFA);
    expect(cartoes()).toEqual([ALFA]);
    await quadros();
    scrollY = 800;
    scrollTo.mockClear();

    await abrirPelaBusca(BETA);
    expect(cartoes()).toEqual([BETA]);
    await quadros();
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
  });

  it('vindo do caderno e do Início, a posição antiga de Questões não volta: abre no topo', async () => {
    await abrirApp();
    await menuQuestoes();
    await quadros();
    scrollY = 800;
    fireEvent.scroll(window);
    await quadros();
    // Preparo conferido: sair e voltar pelo menu restaura os 800.
    await irAoInicio();
    await menuQuestoes();
    await quadros();
    expect(scrollTo).toHaveBeenLastCalledWith(0, 800);

    await irAoCaderno();
    scrollTo.mockClear();
    // HIGIA-11a: do caderno, a questão abre na tela de refazer, não na lista de Questões.
    // HIGIA-11b: a linha do erro vem fechada.
    clicar(within(screen.getByRole('region', { name: /^Todos os erros/ })).getByText(BETA).closest('button') as HTMLElement);
    clicar(screen.getByRole('button', { name: 'Refazer sem gabarito' }));
    await screen.findByRole('heading', { name: 'Refazer questão' });
    await quadros();
    expect(cartoes()).toEqual([BETA]);
    expect(faixaDeAberta()).toBeNull();
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);

    // Idem pela busca, a partir do Início.
    scrollY = 800;
    fireEvent.scroll(window);
    await quadros();
    await irAoInicio();
    scrollTo.mockClear();
    await abrirPelaBusca(GAMA);
    await quadros();
    expect(cartoes()).toEqual([GAMA]);
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
  });

  it('a mesma questão tocada de novo aparece, mesmo depois de filtrar ou digitar', async () => {
    await abrirApp();
    await menuQuestoes();
    await abrirPelaBusca(GAMA);

    status(/^Acertadas$/);
    expect(cartoes()).toEqual([]);
    await abrirPelaBusca(GAMA);
    expect(cartoes()).toEqual([GAMA]);

    const campo = screen.getByPlaceholderText(/Buscar por banca ou palavra/);
    fireEvent.change(campo, { target: { value: 'nada disso' } });
    expect(cartoes()).toEqual([]);
    await abrirPelaBusca(GAMA);
    expect(cartoes()).toEqual([GAMA]);
    expect((screen.getByPlaceholderText(/Buscar por banca ou palavra/) as HTMLInputElement).value).toBe('');

    // Sem filtrar nada: continua nela.
    await abrirPelaBusca(GAMA);
    expect(cartoes()).toEqual([GAMA]);
  });

  it('depois de "Treinar…", a questão acertada aberta pela busca vem sozinha; "Ver todas" traz as três', async () => {
    await abrirApp();
    await treinar();
    expect(cartoes()).toEqual([BETA]);

    await abrirPelaBusca(ALFA);
    expect(cartoes()).toEqual([ALFA]);
    verTodas();
    expect(cartoes()).toEqual(TODAS);
  });

  it('o menu Questões com uma questão aberta volta a todas', async () => {
    await abrirApp();
    await menuQuestoes();
    await abrirPelaBusca(GAMA);
    await menuQuestoes();
    expect(cartoes()).toEqual(TODAS);
    expect(faixaDeAberta()).toBeNull();
  });
});

describe('HIGIA-6 — questão aberta que saiu do ar', () => {
  it('mostra o vazio da lista, com a faixa e "Ver todas"', async () => {
    const onClearScope = vi.fn();
    render(
      <QuestionsView
        questions={questions}
        disciplines={disciplines as never}
        themes={themes as never}
        onOpenCompendium={vi.fn()}
        onOpenCreateSimulado={vi.fn()}
        scopeQuestionIds={['q-que-saiu']}
        aberturaDeQuestao={1}
        onClearScope={onClearScope}
      />,
    );
    await act(async () => {});
    expect(cartoes()).toEqual([]);
    expect(faixaDeAberta()).toBeTruthy();
    expect(screen.getByText('Nenhuma questão encontrada com estes filtros.')).toBeTruthy();
    verTodas();
    expect(onClearScope).toHaveBeenCalled();
  });
});

describe('HIGIA-6 — o "só erradas" não fica preso (regressão)', () => {
  it('estando em Questões depois de "Treinar…", o menu mostra todas', async () => {
    ui['questions_status'] = 'correct';
    await abrirApp();
    await menuQuestoes();
    expect(cartoes()).toEqual([ALFA]);
    await treinar();
    expect(cartoes()).toEqual([BETA]);
    await menuQuestoes();
    expect(cartoes()).toEqual(TODAS);
  });

  it('saindo para o Início e voltando pelo menu, mostra todas', async () => {
    ui['questions_status'] = 'correct';
    await abrirApp();
    await treinar();
    await irAoInicio();
    await menuQuestoes();
    expect(cartoes()).toEqual(TODAS);
  });

  it('recarregando a página depois de "Treinar…", mostra todas', async () => {
    ui['questions_status'] = 'correct';
    const { unmount } = await abrirApp();
    await treinar();
    unmount();
    await abrirApp();
    await screen.findByRole('heading', { name: 'Banco de Questões Médicas' });
    await act(async () => {});
    expect(cartoes()).toEqual(TODAS);
  });

  it('"incorrect" já guardado no aparelho é lido como todas', async () => {
    ui['questions_status'] = 'incorrect';
    await abrirApp();
    await menuQuestoes();
    expect(cartoes()).toEqual(TODAS);
  });

  it('"Erros" escolhido com a mão também não é lembrado, nem pelo menu estando na tela', async () => {
    await abrirApp();
    await menuQuestoes();
    status(/^Erros \(1\)$/);
    expect(cartoes()).toEqual([BETA]);
    await menuQuestoes();
    expect(cartoes()).toEqual(TODAS);
    status(/^Erros \(1\)$/);
    await irAoInicio();
    await menuQuestoes();
    expect(cartoes()).toEqual(TODAS);
  });
});

describe('HIGIA-6 — o status escolhido com a mão segue lembrado', () => {
  it('"corretas" sobrevive a sair e voltar pelo menu, e ao menu estando na tela', async () => {
    await abrirApp();
    await menuQuestoes();
    status(/^Acertadas$/);
    await irAoInicio();
    await menuQuestoes();
    expect(cartoes()).toEqual([ALFA]);
    await menuQuestoes();
    expect(cartoes()).toEqual([ALFA]);
  });

  it('também quando escolhido depois de chegar por "Treinar…"', async () => {
    await abrirApp();
    await treinar();
    status(/^Acertadas$/);
    expect(cartoes()).toEqual([ALFA]);
    await menuQuestoes();
    expect(cartoes()).toEqual([ALFA]);
    await irAoInicio();
    await menuQuestoes();
    expect(cartoes()).toEqual([ALFA]);
  });
});
