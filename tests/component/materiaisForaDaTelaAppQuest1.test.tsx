import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import type { Compendium, Question } from '../../src/types';
import { marcarEntradaNestaAba } from '../../src/utils/navEntrada';

// jsdom não tem ResizeObserver (usado pelo Header real) — stub mínimo.
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// QUEST-1 (D-18) — o App com os materiais fora das telas (interruptor como está no código): link,
// "voltar" do navegador e estado salvo que apontam para a Biblioteca, a leitura ou "Como escrever um
// material" caem no Início; o Início e o menu não oferecem leitura; "Enviar questões" abre em Questões.
// As telas de material são simuladas: se alguma abrir, o teste a vê.

const authState: { user: { id: string } | null; role: 'student' | 'admin' } = {
  user: { id: 'user-a' },
  role: 'student',
};
vi.mock('../../src/contexts/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
  useAuth: () => ({
    user: authState.user,
    profile: { uid: authState.user?.id, role: authState.role, status: 'active' },
    loading: false,
    loginError: null,
    isConfigured: true,
    isEmailVerified: true,
    loginWithGoogle: vi.fn(),
    loginWithDemo: vi.fn(),
    loginWithEmail: vi.fn(),
    registerWithEmail: vi.fn(),
    sendPasswordReset: vi.fn(),
    sendVerificationEmail: vi.fn(),
    reloadUser: vi.fn(),
    logout: vi.fn(),
    clearError: vi.fn(),
  }),
}));

const material: Compendium = {
  id: 'mat-1',
  disciplineId: 'd1',
  themeId: 't1',
  title: 'Material Um',
  subtitle: '',
  estimatedReadTimeMinutes: 10,
  lastUpdated: '',
  author: '',
  sections: [{ id: 'sec-2', title: 'Segunda seção', content: '', keyTakeaways: [] }],
  references: [],
};
const questao: Question = {
  id: 'q-1',
  disciplineId: 'd1',
  themeId: 't1',
  compendiumRefId: 'mat-1',
  materialLinks: [{ materialId: 'mat-1' }],
  cycle: 'clinico',
  difficulty: 'medio',
  institution: 'ENARE',
  year: 2024,
  clinicalVignette: '',
  questionStem: 'Questão um',
  options: [],
  generalCommentary: '',
  highYieldSummary: '',
  tags: [],
};
const dados = { questions: [questao] as Question[] };
const compendiums = [material];
const themes = [{ id: 't1', disciplineId: 'd1', name: 'Tema Um' }];
vi.mock('../../src/hooks/useAppData', () => ({
  useAppData: (userId: string | null) => ({
    disciplines: [{ id: 'd1', name: 'Clínica Médica' }],
    themes,
    compendiums,
    questions: dados.questions,
    answers: {},
    loading: false,
    ready: Boolean(userId),
    status: 'ok',
    refresh: vi.fn(),
  }),
}));

vi.mock('../../src/repositories/LeiturasRepository', () => ({
  leiturasRepository: {
    getLeituras: async () => [{ materialId: 'mat-1', secoesLidas: 1, ultimaLeitura: new Date().toISOString() }],
  },
}));
vi.mock('../../src/repositories/AnswersRepository', () => ({
  answersRepository: { getAnswers: async () => ({}), getAttempts: async () => [] },
}));
vi.mock('../../src/repositories/ErrorNotebookRepository', () => ({
  errorNotebookRepository: { getErrorLogs: async () => [] },
}));
vi.mock('../../src/repositories/ReadingProgressRepository', () => ({
  readingProgressRepository: { getReadingProgress: async () => ({}) },
}));

// Telas de sempre, reduzidas ao que o teste precisa ver (o Início é o real).
vi.mock('../../src/components/questions/QuestionsView', () => ({
  QuestionsView: ({ onOpenSimulados }: { onOpenSimulados?: () => void }) => (
    <div data-testid="tela-questoes">
      <button type="button" onClick={onOpenSimulados}>
        abrir-simulados
      </button>
    </div>
  ),
}));
vi.mock('../../src/components/dashboard/IntegratedCadernoErros', () => ({
  IntegratedCadernoErros: ({ onSwitchToOverview }: { onSwitchToOverview: () => void }) => (
    <div data-testid="tela-caderno">
      <button type="button" onClick={onSwitchToOverview}>
        voltar-ao-inicio
      </button>
    </div>
  ),
}));
vi.mock('../../src/components/simulados/SimuladosView', () => ({
  SimuladosView: () => <div data-testid="tela-simulados">simulados</div>,
}));
vi.mock('../../src/components/admin/AdminCMSView', () => ({
  AdminCMSView: () => <div data-testid="tela-admin">admin</div>,
}));
vi.mock('../../src/components/compendium/CompendiumReader', () => ({
  CompendiumReader: ({ compendium, targetSectionId }: { compendium: Compendium; targetSectionId?: string }) => (
    <div data-testid="leitor">{`${compendium.id}|${targetSectionId ?? ''}`}</div>
  ),
}));
vi.mock('../../src/components/testar/TestarOQueLiModal', () => ({
  TestarOQueLiModal: () => <div role="dialog" aria-label="Testar o que li" />,
}));
vi.mock('../../src/components/compendium/CompendiumView', () => ({
  CompendiumView: () => <div data-testid="biblioteca">biblioteca</div>,
}));
vi.mock('../../src/components/material/ComoEscreverMaterialView', () => ({
  ComoEscreverMaterialView: () => <div data-testid="como-escrever-material">como escrever material</div>,
}));
vi.mock('../../src/components/material/ComoEscreverQuestoesView', () => ({
  ComoEscreverQuestoesView: ({ onAbrirEnvio }: { onAbrirEnvio?: () => void }) => (
    <div data-testid="como-escrever-questoes">
      <button type="button" onClick={onAbrirEnvio}>
        ir-para-o-envio
      </button>
    </div>
  ),
}));
vi.mock('../../src/components/material/EnviarMaterialView', () => ({
  EnviarMaterialView: ({ modoInicial, onAbrirMaterial, onAbrirComoEscrever }: { modoInicial?: string; onAbrirMaterial?: unknown; onAbrirComoEscrever?: unknown }) => (
    <div data-testid="tela-envio">{`${modoInicial}|${onAbrirMaterial ? 'abre-material' : 'sem-material'}|${onAbrirComoEscrever ? 'como-material' : 'sem-como-material'}`}</div>
  ),
}));
vi.mock('../../src/components/AppErrorBoundary', () => ({
  AppErrorBoundary: ({ children }: { children: React.ReactNode }) => children,
}));

const ui = vi.hoisted(() => ({}) as Record<string, unknown>);
vi.mock('../../src/services/storage', () => ({
  StorageService: {
    getTheme: () => 'light',
    getLastReadingSession: () => ({
      compendiumId: 'mat-1',
      sectionId: 'sec-2',
      compendiumTitle: 'Material Um',
      updatedAt: 1,
    }),
    saveLastReadingSession: vi.fn(),
    checkLegacyDataSummary: () => ({
      hasLegacyData: false,
      answersCount: 0,
      flashcardsCount: 0,
      simuladosCount: 0,
      bookmarksCount: 0,
      notesCount: 0,
      readingProgressCount: 0,
    }),
    getUIState: (key: string, fallback: unknown) => (key in ui ? ui[key] : fallback),
    setUIState: (key: string, value: unknown) => {
      ui[key] = value;
    },
    setActiveUser: vi.fn(),
    setTheme: vi.fn(),
  },
}));

const { default: App } = await import('../../src/App');

beforeEach(() => {
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo; // jsdom não implementa (useScrollMemory)
  authState.user = { id: 'user-a' };
  authState.role = 'student';
  dados.questions = [questao];
  for (const k of Object.keys(ui)) delete ui[k];
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});
afterEach(cleanup);

const inicio = () => screen.findByRole('heading', { name: 'Início', level: 1 });
const semMaterial = () => {
  expect(screen.queryByTestId('biblioteca')).toBeNull();
  expect(screen.queryByTestId('leitor')).toBeNull();
  expect(screen.queryByTestId('como-escrever-material')).toBeNull();
  expect(document.getElementById('material-nao-encontrado')).toBeNull();
  expect(screen.queryByText(/algo deu errado|erro inesperado/i)).toBeNull();
};

describe('QUEST-1 — as telas de material não abrem', () => {
  it.each(['compendiums', 'compendium-reader', 'como-escrever-material'])(
    'link direto #/%s cai no Início (também para o admin), e o endereço vira #/dashboard',
    async (tela) => {
      authState.role = 'admin';
      window.history.replaceState(null, '', `#/${tela}`);
      render(<App />);
      expect(await inicio()).toBeTruthy();
      await waitFor(() => expect(window.location.hash).toBe('#/dashboard'));
      semMaterial();
    },
  );

  it.each(['compendiums', 'como-escrever-material'])('recarregar com "%s" salvo como última tela cai no Início', async (tela) => {
    authState.role = 'admin';
    ui['nav_active_view'] = tela;
    marcarEntradaNestaAba('user-a');
    render(<App />);
    expect(await inicio()).toBeTruthy();
    semMaterial();
    await waitFor(() => expect(ui['nav_active_view']).toBe('dashboard'));
  });

  it('"voltar"/"avançar" do navegador para #/compendiums cai no Início', async () => {
    window.history.replaceState(null, '', '#/questions');
    render(<App />);
    expect(await screen.findByTestId('tela-questoes')).toBeTruthy();
    act(() => {
      window.history.pushState(null, '', '#/compendiums');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(await inicio()).toBeTruthy();
    semMaterial();
  });
});

describe('QUEST-1 — o Início e o menu sem leitura', () => {
  it('com uma leitura guardada: sem "Continuar lendo", "Minha leitura", "Testar o que li", "Retomar" nem Biblioteca', async () => {
    render(<App />);
    expect(await inicio()).toBeTruthy();
    await screen.findByText('Erros para revisar');
    expect(screen.queryByRole('button', { name: /Continuar de onde parei/ })).toBeNull();
    expect(screen.queryByText('Minha leitura')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Testar o que li' })).toBeNull();
    expect(screen.queryByTitle(/Retomar leitura/)).toBeNull();
    const nomes = (rotulo: string) =>
      within(screen.getByRole('navigation', { name: rotulo }))
        .getAllByRole('button')
        .map((b) => b.textContent?.trim());
    expect(nomes('Navegação principal')).toEqual(['Início', 'Questões']);
    expect(nomes('Navegação Principal')).toEqual(['Início', 'Questões']);
    // Fora do Início o dock também não oferece retomar a leitura.
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Navegação principal' })).getByRole('button', { name: 'Questões' }));
    expect(await screen.findByTestId('tela-questoes')).toBeTruthy();
    expect(screen.queryByTitle(/Retomar leitura/)).toBeNull();
    expect(document.body.textContent).not.toMatch(/Retomar:/);
  });
});

describe('QUEST-1 — "Enviar questões" (admin)', () => {
  it('o menu abre o envio em Questões, sem caminho para material; "Como escrever questões" leva ao mesmo envio', async () => {
    authState.role = 'admin';
    render(<App />);
    expect(await inicio()).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Menu do perfil de usuário' }));
    expect(screen.queryByRole('menuitem', { name: 'Como escrever um material' })).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Enviar questões' }));
    expect((await screen.findByTestId('tela-envio')).textContent).toBe('questoes|sem-material|sem-como-material');

    fireEvent.click(screen.getByRole('button', { name: 'Menu do perfil de usuário' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Como escrever questões' }));
    fireEvent.click(await screen.findByRole('button', { name: 'ir-para-o-envio' }));
    expect((await screen.findByTestId('tela-envio')).textContent).toBe('questoes|sem-material|sem-como-material');
  });
});
