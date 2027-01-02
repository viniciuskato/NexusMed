import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { reguaDeEstilo } from '../helpers/reguaDeEstilo';
import { reguaDeAlvo } from '../helpers/reguaDeAlvo';

// HIGIA-15a (regressão) — entrada, conta, feedback e avisos: havia letra de 10 e
// 11 px, botões de 40 px ou menos e teal claro com branco. As duas réguas sobre
// os arquivos das telas, cada uma montada em cada estado.

const h = vi.hoisted(() => ({
  auth: {} as Record<string, unknown>,
  feedbackFalha: false,
}));

vi.mock('../../src/contexts/AuthContext', () => ({ useAuth: () => h.auth }));
vi.mock('../../src/repositories/FeedbackRepository', () => ({
  feedbackRepository: {
    saveFeedback: async () => {
      if (h.feedbackFalha) throw new Error('falhou');
    },
  },
}));
vi.mock('../../src/services/storage', () => ({
  StorageService: { migrateLegacyData: () => ({ success: false, error: 'Não deu.' }), dismissMigration: () => undefined },
}));
vi.mock('../../src/services/legacyRecovery', () => ({
  resolveAmbiguousSubmitAsNew: () => undefined,
  resolveAmbiguousKeepLocalOnly: () => undefined,
}));
vi.mock('../../src/lib/clientErrorReporter', () => ({ clientErrorReporter: { report: () => undefined } }));

import { LoginView } from '../../src/components/auth/LoginView';
import { ForgotPasswordModal } from '../../src/components/auth/ForgotPasswordModal';
import { SetNewPasswordView } from '../../src/components/auth/SetNewPasswordView';
import { EmailVerificationScreen } from '../../src/components/auth/EmailVerificationScreen';
import { AwaitingApprovalView } from '../../src/components/auth/AwaitingApprovalView';
import { BlockedAccountView } from '../../src/components/auth/BlockedAccountView';
import { UnsyncedLogoutDialog } from '../../src/components/auth/UnsyncedLogoutDialog';
import { MigrateDataModal } from '../../src/components/auth/MigrateDataModal';
import { ProfileRefreshNotice } from '../../src/components/auth/ProfileRefreshNotice';
import { FeedbackModal } from '../../src/components/feedback/FeedbackModal';
import { ContextualFeedbackPopover } from '../../src/components/feedback/ContextualFeedbackPopover';
import { LegacyRecoveryDialog } from '../../src/components/common/LegacyRecoveryDialog';
import { ConnectionNotice } from '../../src/components/common/ConnectionNotice';
import { LoadingScreen } from '../../src/components/common/LoadingScreen';
import { AppErrorBoundary } from '../../src/components/AppErrorBoundary';

const EMAIL = 'um.nome.bem.comprido.de.estudante@faculdade-de-medicina.exemplo.test';

beforeEach(() => {
  h.feedbackFalha = false;
  h.auth = {
    user: { id: 'u1', email: EMAIL, user_metadata: {} },
    profile: { email: EMAIL, displayName: 'Maria Aparecida dos Santos Albuquerque' },
    isConfigured: true,
    loginError: null,
    profileRefreshFailed: true,
    clearError: () => undefined,
    loginWithGoogle: async () => undefined,
    loginWithDemo: async () => undefined,
    loginWithEmail: async () => undefined,
    registerWithEmail: async () => undefined,
    logout: async () => undefined,
    retryProfile: async () => undefined,
    sendPasswordReset: async () => undefined,
    sendVerificationEmail: async () => undefined,
    reloadUser: async () => false,
    updatePassword: async () => undefined,
    finishPasswordRecovery: () => undefined,
  };
});

afterEach(cleanup);

const clicar = async (nome: string | RegExp) => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: nome }));
  });
};
const digitar = (rotulo: string | RegExp, valor: string) =>
  fireEvent.change(screen.getByLabelText(rotulo), { target: { value: valor } });
const enviar = async () => {
  await act(async () => {
    fireEvent.submit(document.querySelector('form') as HTMLFormElement);
  });
};

const Quebrada = (): never => {
  throw new Error('tela quebrada');
};

const ESTADOS: [string, () => void | Promise<void>][] = [
  ['entrar', () => void render(<LoginView />)],
  [
    'entrar com erro e sem servidor',
    () => {
      Object.assign(h.auth, { loginError: 'E-mail ou senha incorretos.', isConfigured: false });
      render(<LoginView />);
    },
  ],
  [
    'entrando',
    async () => {
      h.auth.loginWithEmail = () => new Promise(() => undefined);
      render(<LoginView />);
      digitar('E-mail', EMAIL);
      digitar('Senha', '123456');
      await enviar();
      screen.getByText('Entrando...');
    },
  ],
  [
    'criar conta',
    async () => {
      render(<LoginView />);
      await clicar('Cadastre-se');
    },
  ],
  ['esqueci a senha', () => void render(<ForgotPasswordModal isOpen onClose={() => undefined} defaultEmail={EMAIL} />)],
  [
    'esqueci a senha com erro',
    async () => {
      render(<ForgotPasswordModal isOpen onClose={() => undefined} />);
      await enviar();
      screen.getByText('Por favor, informe seu endereço de e-mail.');
    },
  ],
  [
    'esqueci a senha enviado',
    async () => {
      render(<ForgotPasswordModal isOpen onClose={() => undefined} defaultEmail={EMAIL} />);
      await enviar();
      screen.getByText('E-mail de Recuperação Enviado!');
    },
  ],
  ['senha nova', () => void render(<SetNewPasswordView />)],
  [
    'senha nova com erro',
    async () => {
      render(<SetNewPasswordView />);
      await enviar();
      screen.getByRole('alert');
    },
  ],
  [
    'senha nova salva',
    async () => {
      render(<SetNewPasswordView />);
      digitar('Nova senha', '123456');
      digitar('Confirmar nova senha', '123456');
      await enviar();
      screen.getByText('Senha atualizada');
    },
  ],
  ['confirmar e-mail', () => void render(<EmailVerificationScreen />)],
  [
    'confirmar e-mail reenviado',
    async () => {
      render(<EmailVerificationScreen />);
      await clicar('Reenviar e-mail de confirmação');
      screen.getByText(/Aguarde 60s/);
    },
  ],
  ['aguardando aprovação', () => void render(<AwaitingApprovalView />)],
  ['conta bloqueada', () => void render(<BlockedAccountView />)],
  ['sair com envios pendentes', () => void render(<UnsyncedLogoutDialog count={3} onCancel={() => undefined} onKeep={() => undefined} onDiscard={() => undefined} />)],
  [
    'trazer dados antigos',
    async () => {
      render(
        <MigrateDataModal
          summary={{ answersCount: 12, flashcardsCount: 3, simuladosCount: 2, bookmarksCount: 4, notesCount: 5 } as never}
          userUid="u1"
          onComplete={() => undefined}
        />
      );
      await clicar('Associar à Minha Conta');
      screen.getByText('Não deu.');
    },
  ],
  [
    'progresso antigo',
    () =>
      void render(
        <LegacyRecoveryDialog
          userId="u1"
          onClose={() => undefined}
          items={[{ questionId: 'q1', questionStem: 'Enunciado de exemplo, comprido de propósito. '.repeat(8), local: { selectedOption: 'B', timestamp: '2026-12-01T12:00:00Z' } } as never]}
        />
      ),
  ],
  ['feedback', () => void render(<FeedbackModal isOpen onClose={() => undefined} />)],
  [
    'feedback de problema com erro',
    async () => {
      h.feedbackFalha = true;
      render(<FeedbackModal isOpen onClose={() => undefined} />);
      await clicar('Problema');
      await clicar('Erro de gabarito em questão');
      digitar('Descrição Detalhada', 'A letra certa é outra.');
      await enviar();
      screen.getByText(/Ocorreu um erro ao registrar/);
    },
  ],
  [
    'feedback registrado',
    async () => {
      render(<FeedbackModal isOpen onClose={() => undefined} />);
      digitar('Título do Feedback', 'Um título');
      digitar('Descrição Detalhada', 'Uma descrição.');
      await enviar();
      screen.getByText('Feedback Registrado!');
    },
  ],
  ['reportar erro (botão do cartão)', () => void render(<ContextualFeedbackPopover questionId="q1" />)],
  ['reportar erro (botão discreto)', () => void render(<ContextualFeedbackPopover variant="subtle" />)],
  ['reportar erro (botão de ícone)', () => void render(<ContextualFeedbackPopover variant="compact" />)],
  [
    'reportar erro aberto',
    async () => {
      render(<ContextualFeedbackPopover questionId="q1" />);
      await clicar('Reportar erro');
      await clicar('Gabarito errado');
    },
  ],
  [
    'reportar erro enviado',
    async () => {
      render(<ContextualFeedbackPopover questionId="q1" />);
      await clicar('Reportar erro');
      await clicar('Gabarito errado');
      await clicar('Enviar Relato');
      screen.getByText('Obrigado! Relato registrado.');
    },
  ],
  ['sem conexão', () => void render(<ConnectionNotice status="offline" />)],
  ['carga que falhou', () => void render(<ConnectionNotice status="error" />)],
  ['conta não confirmada', () => void render(<ProfileRefreshNotice />)],
  ['carregando', () => void render(<LoadingScreen />)],
  [
    'tela que não abriu',
    () => {
      const erro = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      render(
        <AppErrorBoundary resetKey="a">
          <Quebrada />
        </AppErrorBoundary>
      );
      erro.mockRestore();
      screen.getByRole('alert');
    },
  ],
];

const COMPONENTES = 'src/components';
const ARQUIVOS = [
  ...readdirSync(join(COMPONENTES, 'auth')).map((nome) => join(COMPONENTES, 'auth', nome)),
  ...[
    'feedback/FeedbackModal.tsx',
    'feedback/ContextualFeedbackPopover.tsx',
    'common/estilos.ts',
    'common/LegacyRecoveryDialog.tsx',
    'common/ConnectionNotice.tsx',
    'common/LoadingScreen.tsx',
    'AppErrorBoundary.tsx',
  ].map((nome) => join(COMPONENTES, nome)),
];

/** Frases, avisos, itens de escolha e campos: o tamanho vem da própria classe ou do ancestral mais perto. */
function leituraPequena(raiz: ParentNode): string[] {
  const frases = raiz.querySelectorAll(
    '[data-leitura], p:not(.uppercase), li, textarea, select, input:not([type="checkbox"]):not([type="radio"])'
  );
  return Array.from(frases).flatMap((el) => {
    let dono: Element | null = el;
    let classe: string | undefined;
    while (dono && !classe) {
      classe = (dono.getAttribute('class') ?? '').split(/\s+/).find((c) => /^text-(xs|sm|base|lg|xl|\dxl|\[[\d.]+(px|rem)\])$/.test(c));
      dono = dono.parentElement;
    }
    const pequena = !!classe && /^text-(xs|sm|\[([0-9]|1[0-5])(\.\d+)?px\])$/.test(classe);
    return pequena ? [`${el.tagName.toLowerCase()} "${(el.textContent || el.getAttribute('type') || '').slice(0, 40)}" em ${classe}`] : [];
  });
}

async function emCadaEstado(regua: (raiz: ParentNode) => string[]): Promise<string[]> {
  const acusacoes: string[] = [];
  for (const [estado, montar] of ESTADOS) {
    await montar();
    // `document.body` porque duas das janelas saem por portal.
    acusacoes.push(...regua(document.body).map((a) => `${estado}: ${a}`));
    cleanup();
    h.auth = { ...padrao };
    h.feedbackFalha = false;
  }
  return acusacoes;
}

let padrao: Record<string, unknown> = {};
beforeEach(() => {
  padrao = { ...h.auth };
});

describe('HIGIA-15a — entrada, conta, feedback e avisos', () => {
  it('cobre todos os arquivos de auth e o resto do escopo', () => {
    expect(ARQUIVOS).toHaveLength(16);
  });

  it('nenhuma letra em px, nenhum text-xs solto e nenhum teal claro com branco', () => {
    const acusacoes = reguaDeEstilo(ARQUIVOS).map((a) => `${a.arquivo.replace(/\\/g, '/')}:${a.linha} ${a.regra} ${a.trecho}`);
    expect(acusacoes.length, acusacoes.join('\n')).toBe(0);
  });

  it('nenhum alvo sem 44 px, em nenhum estado das telas', async () => {
    const acusacoes = await emCadaEstado(reguaDeAlvo);
    expect(acusacoes.length, acusacoes.join('\n')).toBe(0);
  });

  // Regressão HIGIA-15a: o enunciado do progresso antigo terminava em reticências.
  it('nenhum texto cortado por classe, em nenhum estado das telas', async () => {
    const acusacoes = await emCadaEstado((raiz) =>
      Array.from(raiz.querySelectorAll('[class*="line-clamp-"], [class~="truncate"]')).map((el) => el.getAttribute('class') ?? '')
    );
    expect(acusacoes.length, acusacoes.join('\n')).toBe(0);
  });

  // Regressão HIGIA-15a: o X da recuperação de senha não tinha nome.
  it('o X da recuperação de senha se chama Fechar', () => {
    render(<ForgotPasswordModal isOpen onClose={() => undefined} />);
    expect(screen.getByRole('button', { name: 'Fechar' }).querySelector('svg')).not.toBeNull();
  });

  it('nenhuma frase de leitura ou campo abaixo de 16 px, em nenhum estado das telas', async () => {
    const acusacoes = await emCadaEstado(leituraPequena);
    expect(acusacoes.length, acusacoes.join('\n')).toBe(0);
  });
});
