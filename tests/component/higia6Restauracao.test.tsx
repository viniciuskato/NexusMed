import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, configure, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

// HIGIA-6, correção (issue #171), regressão no App real: a restauração da última tela decidia antes de o
// perfil chegar (o admin que abria `#/admin` caía no Início e ficava lá) e, quando os dados só vinham na
// segunda tentativa, tirava a pessoa da tela que ela já tinha aberto.

// O App inteiro: com a máquina carregada passa dos prazos padrão. Só o prazo é maior.
configure({ asyncUtilTimeout: 15_000 });
vi.setConfig({ testTimeout: 60_000 });

// jsdom não tem ResizeObserver (usado pelo Header real) — stub mínimo.
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

interface Perfil {
  uid: string;
  role: 'student' | 'admin';
  status: 'active' | 'pending' | 'blocked';
}

const sessao = vi.hoisted(() => ({
  userId: 'user-a',
  profile: null as Perfil | null,
  dados: { ready: true, loading: false, status: 'ok' as 'ok' | 'offline' },
}));

vi.mock('../../src/contexts/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
  useAuth: () => ({
    user: { id: sessao.userId },
    profile: sessao.profile,
    loading: false,
    loginError: null,
    isConfigured: true,
    isEmailVerified: true,
    logout: vi.fn(),
    clearError: vi.fn(),
  }),
}));

vi.mock('../../src/hooks/useAppData', () => ({
  useAppData: () => ({
    disciplines: [],
    themes: [],
    compendiums: [],
    questions: [],
    answers: {},
    loading: sessao.dados.loading,
    ready: sessao.dados.ready,
    status: sessao.dados.status,
    refresh: vi.fn(),
  }),
}));

vi.mock('../../src/components/dashboard/DashboardView', () => ({
  DashboardView: () => <div data-testid="tela-inicio">inicio</div>,
}));
vi.mock('../../src/components/questions/QuestionsView', () => ({
  QuestionsView: () => <div data-testid="tela-questoes">questoes</div>,
}));
vi.mock('../../src/components/admin/AdminCMSView', () => ({
  AdminCMSView: () => <div data-testid="tela-admin">gerenciar</div>,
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
const { marcarEntradaNestaAba } = await import('../../src/utils/navEntrada');

const ADMIN: Perfil = { uid: 'user-a', role: 'admin', status: 'active' };
const ESTUDANTE: Perfil = { uid: 'user-a', role: 'student', status: 'active' };
// O que o AuthContext põe no lugar quando a leitura do perfil falha sem a conta ter sido lida como ativa.
const DE_RESERVA: Perfil = { uid: 'user-a', role: 'student', status: 'pending' };

beforeEach(() => {
  sessao.userId = 'user-a';
  sessao.profile = null;
  sessao.dados = { ready: true, loading: false, status: 'ok' };
  for (const k of Object.keys(ui)) delete ui[k];
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});
afterEach(cleanup);

async function abrirApp() {
  const r = render(<App />);
  await act(async () => {});
  return {
    // O que muda na sessão (perfil, conta, dados) chega ao App montado, como no app de verdade.
    async chega(mudanca: Partial<typeof sessao>) {
      Object.assign(sessao, mudanca);
      r.rerender(<App />);
      await act(async () => {});
    },
  };
}
const endereco = (hash: string) => window.history.replaceState(null, '', hash);
const gerenciar = () => screen.findByTestId('tela-admin');
const inicio = () => screen.findByTestId('tela-inicio');

describe('HIGIA-6 — a restauração da tela espera o perfil (regressão, issue #171)', () => {
  it('dados antes do perfil, endereço #/admin, admin ativo: quando o perfil chega, abre Gerenciar', async () => {
    endereco('#/admin');
    const app = await abrirApp();

    await app.chega({ profile: ADMIN });

    expect(await gerenciar()).toBeTruthy();
    expect(window.location.hash).toBe('#/admin');
  });

  it('perfil de reserva primeiro e o ativo depois: abre Gerenciar', async () => {
    endereco('#/admin');
    const app = await abrirApp();

    await app.chega({ profile: DE_RESERVA });
    expect(screen.queryByTestId('tela-admin')).toBeNull();
    await app.chega({ profile: ADMIN });

    expect(await gerenciar()).toBeTruthy();
    expect(window.location.hash).toBe('#/admin');
  });

  it('primeira carga dos dados falha, a pessoa abre outra tela, a segunda dá certo: fica onde estava', async () => {
    sessao.profile = ESTUDANTE;
    sessao.dados = { ready: false, loading: false, status: 'offline' };
    const app = await abrirApp();

    fireEvent.click(document.getElementById('nav-questions') as HTMLElement);
    expect(await screen.findByTestId('tela-questoes')).toBeTruthy();

    await app.chega({ dados: { ready: true, loading: false, status: 'ok' } });

    expect(screen.queryByTestId('tela-inicio')).toBeNull();
    expect(screen.getByTestId('tela-questoes')).toBeTruthy();
    // A restauração conta como feita: a tela passa a ser lembrada e vai para o endereço.
    expect(window.location.hash).toBe('#/questions');
    expect(ui['nav_active_view']).toBe('questions');
  });

  it('estudante ativo com #/admin vai ao Início', async () => {
    endereco('#/admin');
    const app = await abrirApp();

    await app.chega({ profile: ESTUDANTE });

    expect(await inicio()).toBeTruthy();
    expect(screen.queryByTestId('tela-admin')).toBeNull();
    expect(window.location.hash).toBe('#/dashboard');
  });

  it('aba nova sem endereço entra pelo Início, mesmo com tela salva', async () => {
    ui['nav_active_view'] = 'questions';
    const app = await abrirApp();

    await app.chega({ profile: ESTUDANTE });

    expect(await inicio()).toBeTruthy();
    expect(screen.queryByTestId('tela-questoes')).toBeNull();
  });

  it('página recarregada volta à tela salva', async () => {
    ui['nav_active_view'] = 'questions';
    marcarEntradaNestaAba('user-a');
    const app = await abrirApp();

    await app.chega({ profile: ESTUDANTE });

    expect(await screen.findByTestId('tela-questoes')).toBeTruthy();
    expect(window.location.hash).toBe('#/questions');
  });

  it('troca de conta: o perfil de estudante da conta anterior não barra o admin da nova', async () => {
    sessao.profile = ESTUDANTE;
    const app = await abrirApp();
    await inicio();

    // O AuthContext troca o usuário antes de ler o perfil: por um instante o perfil é o da conta anterior.
    endereco('#/admin');
    await app.chega({ userId: 'user-b' });
    await app.chega({ profile: { uid: 'user-b', role: 'admin', status: 'active' } });

    expect(await gerenciar()).toBeTruthy();
  });

  it('troca de conta: o perfil de admin da conta anterior não abre Gerenciar para a nova', async () => {
    sessao.profile = ADMIN;
    const app = await abrirApp();
    await inicio();

    endereco('#/admin');
    await app.chega({ userId: 'user-b' });
    expect(screen.queryByTestId('tela-admin')).toBeNull();
    await app.chega({ profile: { uid: 'user-b', role: 'student', status: 'active' } });

    expect(await inicio()).toBeTruthy();
    expect(screen.queryByTestId('tela-admin')).toBeNull();
    expect(document.getElementById('admin-access-denied-box')).toBeNull();
  });
});
