import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { LastReadingSession } from '../../src/types';
import { MATERIAIS_NA_TELA } from '../../src/config/materiaisNaTela';

// QUEST-1 (D-18) — com o interruptor como está no código (desligado), o menu do topo, o dock do
// celular e o menu da conta não mostram materiais: sem Biblioteca, sem "Retomar leitura", sem "Como
// escrever um material"; o item de envio vira "Enviar questões" e "Como escrever questões" fica.

// jsdom não tem ResizeObserver (usado pelo Header para a altura do cabeçalho).
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const auth: { role: string } = { role: 'student' };
vi.mock('../../src/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1', email: 'a@b.c', user_metadata: {} },
    profile: { role: auth.role, status: 'active', displayName: 'Fulana' },
    logout: vi.fn(),
  }),
}));
vi.mock('../../src/components/common/SyncStatusIndicator', () => ({ SyncStatusIndicator: () => null }));

const { Header } = await import('../../src/components/Header');
const { MobileBottomNav } = await import('../../src/components/navigation/MobileBottomNav');

const sessao: LastReadingSession = { compendiumId: 'm1', sectionId: 's1', compendiumTitle: 'Material lido', updatedAt: 1 };

function renderHeader(onSelectView = vi.fn()) {
  render(
    <Header
      onOpenSearch={vi.fn()}
      activeView="dashboard"
      onSelectView={onSelectView}
      theme={'light' as never}
      onToggleTheme={vi.fn()}
    />,
  );
  return onSelectView;
}

afterEach(() => {
  cleanup();
  auth.role = 'student';
});

describe('QUEST-1 — o interruptor', () => {
  it('está desligado no código: os materiais estão fora das telas', () => {
    expect(MATERIAIS_NA_TELA).toBe(false);
  });
});

describe('QUEST-1 — menu do topo (desktop)', () => {
  it('não tem Biblioteca: só Início e Questões', () => {
    renderHeader();
    const nav = screen.getByRole('navigation', { name: 'Navegação principal' });
    expect(within(nav).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual(['Início', 'Questões']);
    expect(screen.queryByRole('button', { name: /Biblioteca/ })).toBeNull();
  });

  it('admin: o menu da conta não tem "Como escrever um material"; o envio vira "Enviar questões" e "Como escrever questões" fica', () => {
    auth.role = 'admin';
    const onSelectView = renderHeader();
    fireEvent.click(screen.getByRole('button', { name: 'Menu do perfil de usuário' }));
    expect(screen.queryByRole('menuitem', { name: 'Como escrever um material' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Enviar material' })).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Como escrever questões' })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Enviar questões' }));
    expect(onSelectView).toHaveBeenCalledWith('enviar-material');
  });
});

describe('QUEST-1 — dock do celular', () => {
  it('não tem Biblioteca (estudante e admin)', () => {
    const { unmount } = render(<MobileBottomNav activeView="questions" onSelectView={vi.fn()} />);
    const dock = screen.getByRole('navigation', { name: 'Navegação Principal' });
    expect(within(dock).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual(['Início', 'Questões']);
    unmount();

    auth.role = 'admin';
    render(<MobileBottomNav activeView="questions" onSelectView={vi.fn()} />);
    expect(
      within(screen.getByRole('navigation', { name: 'Navegação Principal' }))
        .getAllByRole('button')
        .map((b) => b.textContent?.trim()),
    ).toEqual(['Início', 'Questões', 'Gerenciar']);
  });

  it('não mostra "Retomar leitura", mesmo com uma leitura guardada', () => {
    const onResumeReading = vi.fn();
    render(
      <MobileBottomNav
        activeView="questions"
        onSelectView={vi.fn()}
        lastReadingSession={sessao}
        onResumeReading={onResumeReading}
      />,
    );
    expect(screen.queryByTitle(/Retomar leitura/)).toBeNull();
    expect(screen.queryByText('Material lido')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Retomar/);
  });
});
