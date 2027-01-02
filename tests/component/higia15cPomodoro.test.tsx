import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, configure, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import type { Question } from '../../src/types';
import { reguaDeAlvo } from '../helpers/reguaDeAlvo';
import { reguaDeEstilo } from '../helpers/reguaDeEstilo';

// ============================================================================
// HIGIA-15c: o Pomodoro sai da pílula flutuante (que cobria o fim das telas) e
// vira um botão à direita das abas; a aba do dono passa de "CMS" a "Gerenciar".
//
// Reais: App, Header, barra de baixo, busca, Início, Questões, simulado e o
// módulo do cronômetro. Simulados: repositórios, dados, conta e Área Editorial.
// ============================================================================

configure({ asyncUtilTimeout: 15_000 });
vi.setConfig({ testTimeout: 60_000 });

(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const h = vi.hoisted(() => ({
  conta: 'user-a' as string | null,
  role: 'student' as 'student' | 'admin',
  desenhos: { inicio: 0, questoes: 0 },
}));

vi.mock('../../src/contexts/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
  useAuth: () => ({
    user: h.conta ? { id: h.conta, email_confirmed_at: '2026-01-01' } : null,
    profile: h.conta ? { uid: h.conta, role: h.role, status: 'active' } : null,
    loading: false,
    loginError: null,
    isConfigured: true,
    isEmailVerified: true,
    logout: vi.fn(),
    clearError: vi.fn(),
  }),
}));
vi.mock('../../src/components/auth/LoginView', () => ({ LoginView: () => <p>tela de entrada</p> }));
vi.mock('../../src/hooks/useSyncQueueStatus', () => ({
  useSyncQueueStatus: () => ({
    pending: 0,
    syncing: 0,
    failed: 0,
    failedNeedsLogin: 0,
    failedNeedsSupport: 0,
    synced: 0,
    status: 'synced',
  }),
}));
vi.mock('../../src/hooks/useAmbiguousRecoveries', () => ({ useAmbiguousRecoveries: () => [] }));

const questions = ['alfa', 'beta'].map(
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
      options: ['A', 'B'].map((letter) => ({ letter, text: `Alternativa ${letter}`, explanation: '' })),
      generalCommentary: '',
      highYieldSummary: '',
      tags: [],
    }) as unknown as Question,
);
const disciplines = [{ id: 'd1', name: 'Clínica Médica' }];
const themes = [{ id: 't1', disciplineId: 'd1', name: 'Tema Um' }];
const vazio: never[] = [];
const semRespostas = {};
const refresh = vi.fn(async () => undefined);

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
    refresh,
  }),
}));
vi.mock('../../src/repositories/AnswersRepository', () => ({
  answersRepository: {
    getAnswers: async () => ({}),
    getAttempts: async () => [],
    subscribeToCorrection: () => () => undefined,
  },
}));
vi.mock('../../src/repositories/SimuladosRepository', () => ({
  simuladosRepository: { getSimuladoHistory: async () => [], subscribeToResult: () => () => undefined },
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
vi.mock('../../src/repositories/QuestionSealRepository', () => ({ questionSealsRepository: { getSeal: async () => null } }));
vi.mock('canvas-confetti', () => ({ default: vi.fn() }));
vi.mock('../../src/components/AppErrorBoundary', () => ({
  AppErrorBoundary: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('../../src/components/admin/AdminCMSView', () => ({ AdminCMSView: () => <h1>tela de gerenciar</h1> }));
// As telas de verdade, contando quantas vezes são desenhadas.
vi.mock('../../src/components/dashboard/DashboardView', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/components/dashboard/DashboardView')>();
  return {
    DashboardView: (props: React.ComponentProps<typeof real.DashboardView>) => {
      h.desenhos.inicio++;
      return <real.DashboardView {...props} />;
    },
  };
});
vi.mock('../../src/components/questions/QuestionsView', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/components/questions/QuestionsView')>();
  return {
    QuestionsView: (props: React.ComponentProps<typeof real.QuestionsView>) => {
      h.desenhos.questoes++;
      return <real.QuestionsView {...props} />;
    },
  };
});

const { setStorageUser } = await import('../../src/services/storage');
const { default: App } = await import('../../src/App');
const { MobileBottomNav } = await import('../../src/components/navigation/MobileBottomNav');

/** Um toque do alarme é um oscilador ligado. */
const toques = vi.fn();
class AudioDeTeste {
  currentTime = 0;
  destination = {};
  createOscillator() {
    const frequency = { setValueAtTime() {}, exponentialRampToValueAtTime() {} };
    return { type: '', frequency, connect() {}, start: toques, stop() {} };
  }
  createGain() {
    return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} };
  }
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  setStorageUser('user-a');
  h.conta = 'user-a';
  h.role = 'student';
  h.desenhos.inicio = 0;
  h.desenhos.questoes = 0;
  toques.mockReset();
  vi.stubGlobal('AudioContext', AudioDeTeste);
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  window.history.replaceState(null, '', '/');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// ── Gestos ──────────────────────────────────────────────────────────────────
const assentar = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
const porId = (id: string) => document.getElementById(id) as HTMLElement;
const clicar = (el: Element) => void fireEvent.click(el);
const relogioSimulado = () => void vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
const andar = (segundos: number) => act(() => void vi.advanceTimersByTime(segundos * 1000));

const botao = () => screen.getByRole('button', { name: /^Pomodoro/ });
const nomeDoBotao = () => botao().getAttribute('aria-label');
const temIcone = () => botao().querySelector('svg') !== null;
const painel = () => screen.queryByRole('dialog', { name: 'Pomodoro' }) as HTMLElement;
const noPainel = (nome: string) => within(painel()).getByRole('button', { name: nome });
const abrir = () => clicar(botao());
const tocar = (nome: string) => clicar(noPainel(nome));
const esc = () => void fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

const barra = () => render(<MobileBottomNav activeView="dashboard" onSelectView={vi.fn()} />);

async function app() {
  const tela = render(<App />);
  await screen.findByRole('heading', { name: 'Início', level: 1 });
  await assentar();
  return tela;
}
const irAQuestoes = async () => {
  clicar(porId('dock-nav-questions'));
  await screen.findByRole('button', { name: 'Criar Simulado Personalizado' });
};
const irAoInicio = async () => {
  clicar(porId('dock-nav-dashboard'));
  await screen.findByRole('heading', { name: 'Início', level: 1 });
};
async function abrirSimulado() {
  await irAQuestoes();
  clicar(screen.getByRole('button', { name: 'Criar Simulado Personalizado' }));
  const criador = await screen.findByRole('dialog', { name: /Criador de Simulados/ });
  clicar(within(criador).getByRole('button', { name: /^Iniciar Modo/ }));
  await screen.findByRole('button', { name: /Finalizar Prova|Concluir Sessão/ });
  await assentar();
}

function botaoDepoisDasAbas() {
  const abas = screen.getByRole('navigation', { name: 'Navegação Principal' });
  expect(screen.getAllByRole('button', { name: /^Pomodoro/ })).toHaveLength(1);
  expect(nomeDoBotao()).toBe('Pomodoro');
  expect(abas.contains(botao())).toBe(false);
  expect(abas.compareDocumentPosition(botao()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(document.body.innerHTML).not.toMatch(/Plantão de Foco/i);
}

describe('HIGIA-15c — o botão na barra (App real)', () => {
  it('em Início, Questões e simulado há um botão "Pomodoro" depois das abas e nenhum "Plantão de Foco"', async () => {
    await app();
    botaoDepoisDasAbas();
    await irAQuestoes();
    botaoDepoisDasAbas();
    await irAoInicio();
    await abrirSimulado();
    botaoDepoisDasAbas();
  });

  it('o painel e o tempo seguem ao trocar de tela, com o painel aberto ou fechado', async () => {
    h.role = 'admin';
    await app();
    relogioSimulado();
    abrir();
    tocar('Iniciar');
    andar(4);
    await irAQuestoes();
    expect(painel()).toBeTruthy();
    andar(3);
    await irAoInicio();
    andar(3);
    expect(nomeDoBotao()).toBe('Pomodoro, faltam 24:50');
    expect(botao().textContent).toBe('24:50');

    tocar('Fechar');
    await irAQuestoes();
    andar(5);
    clicar(porId('dock-nav-admin'));
    await screen.findByRole('heading', { name: 'tela de gerenciar' });
    expect(porId('dock-nav-admin').textContent).toBe('Gerenciar');
    expect(porId('dock-nav-admin').getAttribute('aria-current')).toBe('page');
    andar(5);
    expect(nomeDoBotao()).toBe('Pomodoro, faltam 24:40');
    expect(painel()).toBeNull();
  });

  it('andar o relógio com o painel fechado não redesenha o App nem a tela aberta', async () => {
    await app();
    relogioSimulado();
    abrir();
    tocar('Iniciar');
    tocar('Fechar');

    const noInicio = h.desenhos.inicio;
    expect(noInicio).toBeGreaterThan(0);
    andar(5);
    expect(nomeDoBotao()).toBe('Pomodoro, faltam 24:55');
    expect(h.desenhos.inicio).toBe(noInicio);

    await irAQuestoes();
    await assentar();
    const emQuestoes = h.desenhos.questoes;
    expect(emQuestoes).toBeGreaterThan(0);
    andar(5);
    expect(nomeDoBotao()).toBe('Pomodoro, faltam 24:50');
    expect(h.desenhos.questoes).toBe(emQuestoes);
  });

  it('sair da conta com ele rodando e entrar com outra zera, sem som depois', async () => {
    const tela = await app();
    relogioSimulado();
    abrir();
    tocar('Iniciar');
    andar(3);

    h.conta = null;
    tela.rerender(<App />);
    expect(screen.getByText('tela de entrada')).toBeTruthy();
    andar(1600);

    h.conta = 'user-b';
    setStorageUser('user-b');
    tela.rerender(<App />);
    await screen.findByRole('heading', { name: 'Início', level: 1 });
    expect(nomeDoBotao()).toBe('Pomodoro');
    expect(temIcone()).toBe(true);
    andar(1600);
    expect(toques).not.toHaveBeenCalled();
    expect(localStorage.getItem('nexusmed_pomodoro_cycles')).toBeNull();
  });

  it('trocar direto da conta A para a B zera, sem som depois', async () => {
    const tela = await app();
    relogioSimulado();
    abrir();
    tocar('Iniciar');
    andar(3);
    expect(nomeDoBotao()).toBe('Pomodoro, faltam 24:57');

    h.conta = 'user-b';
    setStorageUser('user-b');
    tela.rerender(<App />);
    expect(nomeDoBotao()).toBe('Pomodoro');
    expect(temIcone()).toBe(true);
    andar(1600);
    expect(nomeDoBotao()).toBe('Pomodoro');
    expect(toques).not.toHaveBeenCalled();
    expect(localStorage.getItem('nexusmed_pomodoro_cycles')).toBeNull();
  });

  it('Esc com a busca aberta, e com o menu da conta aberto, fecha só ela ou ele', async () => {
    await app();
    abrir();

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const busca = await screen.findByRole('dialog', { name: /Busca/i });
    fireEvent.keyDown(within(busca).getAllByRole('textbox')[0], { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: /Busca/i })).toBeNull();
    expect(painel()).toBeTruthy();

    clicar(porId('btn-user-profile-menu'));
    expect(screen.getByRole('menu')).toBeTruthy();
    esc();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(painel()).toBeTruthy();

    esc();
    expect(painel()).toBeNull();
    expect(document.activeElement).toBe(botao());
  });

  it('no simulado, o Esc fecha a janela de sair antes do painel', async () => {
    await app();
    await abrirSimulado();
    // Com uma resposta dada, sair pergunta antes.
    clicar(screen.getByText('Alternativa A').closest('[role="button"]') as HTMLElement);
    await assentar();
    abrir();
    clicar(screen.getByTitle(/Sair/));
    expect(await screen.findByRole('dialog', { name: /Sair/ })).toBeTruthy();
    esc();
    expect(screen.queryByRole('dialog', { name: /Sair/ })).toBeNull();
    expect(painel()).toBeTruthy();
    esc();
    expect(painel()).toBeNull();
    expect(screen.getByRole('button', { name: /Finalizar Prova|Concluir Sessão/ })).toBeTruthy();
  });
});

describe('HIGIA-15c — botão e painel', () => {
  it('parado mostra o ícone; rodando e em pausa, o tempo; o nome lido diz o mesmo', () => {
    barra();
    relogioSimulado();
    expect(nomeDoBotao()).toBe('Pomodoro');
    expect(temIcone()).toBe(true);

    abrir();
    tocar('Iniciar');
    andar(1);
    expect(nomeDoBotao()).toBe('Pomodoro, faltam 24:59');
    expect(botao().textContent).toBe('24:59');
    expect(temIcone()).toBe(false);
    expect(botao().querySelector('[aria-live], [role="timer"]')).toBeNull();
    expect(botao().getAttribute('aria-live')).toBeNull();

    tocar('Pausar');
    andar(5);
    expect(nomeDoBotao()).toBe('Pomodoro em pausa, faltam 24:59');
    expect(botao().textContent).toBe('24:59');
    expect(temIcone()).toBe(false);

    tocar('Retomar');
    andar(1);
    expect(nomeDoBotao()).toBe('Pomodoro, faltam 24:58');

    tocar('Reiniciar');
    expect(nomeDoBotao()).toBe('Pomodoro');
    expect(temIcone()).toBe(true);
    expect(within(painel()).getByText('25:00')).toBeTruthy();

    tocar('Prova 50m');
    expect(nomeDoBotao()).toBe('Pomodoro');
    expect(temIcone()).toBe(true);
    expect(within(painel()).getByText('50:00')).toBeTruthy();
    expect(noPainel('Prova 50m').getAttribute('aria-pressed')).toBe('true');
    expect(noPainel('Foco 25m').getAttribute('aria-pressed')).toBe('false');
    tocar('Iniciar');
    expect(nomeDoBotao()).toBe('Pomodoro, faltam 50:00');
    expect(botao().textContent).toBe('50:00');
  });

  it('no último segundo o botão mostra 00:01 e, um segundo depois, o ícone', () => {
    barra();
    relogioSimulado();
    abrir();
    tocar('Pausa 5m');
    tocar('Iniciar');
    andar(299);
    expect(botao().textContent).toBe('00:01');
    andar(1);
    expect(temIcone()).toBe(true);
    expect(nomeDoBotao()).toBe('Pomodoro');
    expect(within(painel()).getByText('25:00')).toBeTruthy();
    expect(within(painel()).getByText('0 blocos concluídos')).toBeTruthy();
  });

  it('o bloco que termina com o painel fechado toca e conta um; a pausa não conta; silenciado, não toca', () => {
    localStorage.setItem('nexusmed_pomodoro_cycles', '3');
    barra();
    relogioSimulado();
    abrir();
    tocar('Iniciar');
    tocar('Fechar');
    andar(1500);
    expect(localStorage.getItem('nexusmed_pomodoro_cycles')).toBe('4');
    expect(toques).toHaveBeenCalledTimes(1);
    expect(temIcone()).toBe(true);
    expect(nomeDoBotao()).toBe('Pomodoro');

    abrir();
    expect(within(painel()).getByText('05:00')).toBeTruthy();
    expect(within(painel()).getByText('Pausa')).toBeTruthy();
    expect(within(painel()).getByText('4 blocos concluídos')).toBeTruthy();
    // Com o painel aberto, o fim da pausa mostra a próxima fase parada.
    tocar('Iniciar');
    andar(300);
    expect(within(painel()).getByText('25:00')).toBeTruthy();
    expect(within(painel()).getByText('Foco')).toBeTruthy();
    expect(within(painel()).getByText('4 blocos concluídos')).toBeTruthy();
    expect(localStorage.getItem('nexusmed_pomodoro_cycles')).toBe('4');
    expect(noPainel('Iniciar')).toBeTruthy();

    toques.mockClear();
    tocar('Silenciar alarme');
    tocar('Iniciar');
    tocar('Fechar');
    andar(1500);
    expect(localStorage.getItem('nexusmed_pomodoro_cycles')).toBe('5');
    expect(toques).not.toHaveBeenCalled();
    abrir();
    expect(noPainel('Ativar alarme').textContent).toBe('Ativar alarme');
  });

  it.each([
    ['3', '3 blocos concluídos'],
    ['1', '1 bloco concluído'],
    ['abc', '0 blocos concluídos'],
  ])('com "%s" guardado, o painel diz "%s", sem "hoje"', (valor, frase) => {
    localStorage.setItem('nexusmed_pomodoro_cycles', valor);
    barra();
    abrir();
    expect(within(painel()).getByText(frase)).toBeTruthy();
    expect(painel().textContent).not.toMatch(/hoje|NaN/);
  });

  it('o painel tem tudo, abre com o foco nele, e fechar (botão, "Fechar" ou Esc) não para o cronômetro', () => {
    barra();
    relogioSimulado();
    expect(botao().getAttribute('aria-expanded')).toBe('false');
    botao().focus();
    abrir();
    expect(botao().getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(painel());
    expect(within(painel()).getByRole('heading', { name: 'Pomodoro' })).toBeTruthy();
    for (const nome of ['Foco 25m', 'Prova 50m', 'Pausa 5m', 'Iniciar', 'Reiniciar', 'Silenciar alarme', 'Fechar']) {
      expect(noPainel(nome)).toBeTruthy();
    }
    expect(within(painel()).queryByRole('button', { name: /Minimizar|Expandir/ })).toBeNull();
    expect(within(painel()).getByText('Foco')).toBeTruthy();
    expect(within(painel()).getByText('0 blocos concluídos')).toBeTruthy();

    tocar('Iniciar');
    esc();
    expect(painel()).toBeNull();
    expect(document.activeElement).toBe(botao());
    andar(2);

    abrir();
    tocar('Fechar');
    expect(painel()).toBeNull();
    expect(document.activeElement).toBe(botao());
    andar(2);

    // Dois toques rápidos: abre e fecha, e o relógio segue um só.
    abrir();
    abrir();
    expect(painel()).toBeNull();
    andar(2);
    expect(nomeDoBotao()).toBe('Pomodoro, faltam 24:54');
  });

  it('pausar por fora do componente muda o nome do botão', async () => {
    const { iniciarPomodoro, pausarPomodoro } = await import('../../src/utils/pomodoro');
    barra();
    relogioSimulado();
    act(() => iniciarPomodoro());
    andar(2);
    expect(nomeDoBotao()).toBe('Pomodoro, faltam 24:58');
    act(() => pausarPomodoro());
    expect(nomeDoBotao()).toBe('Pomodoro em pausa, faltam 24:58');
  });

  it('nomes das abas com a letra mínima marcada; alvos de 44 px e nenhum texto em px escrito à mão', () => {
    h.role = 'admin';
    const { container } = barra();
    abrir();
    const nomes = within(screen.getByRole('navigation', { name: 'Navegação Principal' })).getAllByRole('button');
    expect(nomes.map((b) => b.querySelector('[data-letra-minima="11"]')?.textContent)).toEqual([
      'Início',
      'Questões',
      'Gerenciar',
    ]);
    expect(container.querySelectorAll('button').length).toBeGreaterThanOrEqual(11);
    expect(reguaDeAlvo(container)).toEqual([]);
    expect(
      reguaDeEstilo([
        'src/components/common/ClinicalPomodoroWidget.tsx',
        'src/components/navigation/MobileBottomNav.tsx',
        'src/utils/pomodoro.ts',
      ]),
    ).toEqual([]);
  });
});
