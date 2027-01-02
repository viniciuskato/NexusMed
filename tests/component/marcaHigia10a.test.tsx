import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

// HIGIA-10a: o site passa a se chamar Hígia, com o rosto dela no lugar do "N" e do estetoscópio.
// O que é guardado no aparelho continua com o nome antigo (ver o teste do Pomodoro).

// jsdom não tem ResizeObserver (usado pelo Header real) — stub mínimo.
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const usuario = { id: 'user-a', email: 'a@exemplo.test', user_metadata: {} };
vi.mock('../../src/contexts/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
  useAuth: () => ({
    user: usuario,
    profile: { role: 'student', status: 'active', displayName: 'Ana' },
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
vi.mock('../../src/hooks/useAppData', () => ({
  useAppData: () => ({
    disciplines: [],
    themes: [],
    compendiums: [],
    questions: [],
    answers: {},
    loading: false,
    ready: true,
    status: 'ok',
    refresh: vi.fn(),
  }),
}));
vi.mock('../../src/repositories/LeiturasRepository', () => ({
  leiturasRepository: { getLeituras: async () => [] },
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
vi.mock('../../src/lib/clientErrorReporter', () => ({ clientErrorReporter: { report: vi.fn() } }));

const { default: App } = await import('../../src/App');
const { Header } = await import('../../src/components/Header');
const { LoginView } = await import('../../src/components/auth/LoginView');
const { LoadingScreen } = await import('../../src/components/common/LoadingScreen');
const { Logo } = await import('../../src/components/common/Logo');
const { EmailVerificationScreen } = await import('../../src/components/auth/EmailVerificationScreen');
const { ForgotPasswordModal } = await import('../../src/components/auth/ForgotPasswordModal');
const { AwaitingApprovalView } = await import('../../src/components/auth/AwaitingApprovalView');
const { BlockedAccountView } = await import('../../src/components/auth/BlockedAccountView');
const { AppErrorBoundary } = await import('../../src/components/AppErrorBoundary');
const { MobileBottomNav } = await import('../../src/components/navigation/MobileBottomNav');

beforeEach(() => {
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});
afterEach(cleanup);

/** A tela mostra a frase e não sobra nome antigo em lugar nenhum dela (texto, rótulo ou atributo). */
function confereFrase(frase: string) {
  expect(document.body.textContent).toContain(frase);
  expect(document.body.innerHTML).not.toMatch(/nexusmed|synapsemed/i);
}

/** Um rosto só, sem texto alternativo: o nome escrito ao lado já é lido. */
function confereRosto() {
  const rostos = document.querySelectorAll('img[src="/icon-192.png"]');
  expect(rostos).toHaveLength(1);
  expect(rostos[0].getAttribute('alt')).toBe('');
}

const header = () => (
  <Header
    onOpenSearch={vi.fn()}
    activeView="dashboard"
    onSelectView={vi.fn()}
    theme={'light' as never}
    onToggleTheme={vi.fn()}
  />
);

function TelaQueFalha(): React.ReactElement {
  throw new Error('falha de teste');
}

describe('HIGIA-10a — nome e rosto da Hígia', () => {
  it('no Início com a conta aberta, o topo tem o botão "Hígia" e nenhum "NexusMed"', async () => {
    render(<App />);
    await screen.findByRole('heading', { name: 'Início', level: 1 });
    expect(screen.getByRole('button', { name: 'Hígia' })).toBeTruthy();
    confereFrase('Hígia');
  });

  it('topo: o rosto no lugar do "N", com alt vazio', () => {
    render(header());
    confereRosto();
  });

  it('entrada: diz "Hígia" e mostra o rosto', () => {
    render(<LoginView />);
    expect(screen.getByText('Hígia')).toBeTruthy();
    confereFrase('Hígia');
    confereRosto();
  });

  it('carregamento: diz "Hígia" e mostra o rosto no lugar do estetoscópio', () => {
    render(<LoadingScreen />);
    expect(screen.getByRole('heading', { name: 'Hígia' })).toBeTruthy();
    confereFrase('Hígia');
    confereRosto();
    expect(document.querySelector('.lucide-stethoscope')).toBeNull();
  });

  it('confirmação de e-mail: diz "Hígia", não diz de quem vem o e-mail e mostra o rosto', () => {
    render(<EmailVerificationScreen />);
    expect(screen.getByText('Hígia')).toBeTruthy();
    confereFrase('Localize o e-mail de verificação.');
    confereRosto();
    expect(document.querySelector('.lucide-stethoscope')).toBeNull();
  });

  it('recuperar senha: frase da Hígia', () => {
    render(<ForgotPasswordModal isOpen onClose={vi.fn()} />);
    confereFrase('Redefina o acesso à sua conta Hígia');
  });

  it('aguardando aprovação: frase da Hígia', () => {
    render(<AwaitingApprovalView />);
    confereFrase(
      'A Hígia é uma biblioteca médica e ambiente de estudos restrito a um grupo seleto de convidados. Seu e-mail já foi validado e está em fila de autorização pela moderação.',
    );
  });

  it('aguardando aprovação: o rosto no lugar da letra "N"', () => {
    render(<AwaitingApprovalView />);
    confereRosto();
    expect(screen.queryByText('N', { exact: true })).toBeNull();
  });

  it('conta bloqueada: frase da Hígia', () => {
    render(<BlockedAccountView />);
    confereFrase('Este perfil não tem acesso à Hígia no momento.');
  });

  it('tela de erro: frase da Hígia', () => {
    const erro = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <AppErrorBoundary resetKey="a">
        <TelaQueFalha />
      </AppErrorBoundary>,
    );
    confereFrase('Pode ter saído uma versão nova da Hígia ou a conexão caiu. Recarregar a página costuma resolver.');
    erro.mockRestore();
  });

  it('o Logo é a imagem do rosto, sem o desenho do "N"', () => {
    const { container } = render(<Logo />);
    confereRosto();
    expect(container.querySelector('svg')).toBeNull();
  });

  it('os ciclos do Pomodoro já guardados no aparelho continuam depois da troca de nome', async () => {
    window.localStorage.setItem('nexusmed_pomodoro_cycles', '3');
    render(<MobileBottomNav activeView="dashboard" onSelectView={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Pomodoro' }));
    await waitFor(() => expect(document.body.textContent).toContain('3 blocos concluídos'));
  });
});
