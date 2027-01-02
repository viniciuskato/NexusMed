import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

// HIGIA-10a: quem não informou nome aparece como "Estudante", sem o nome do site; quem tem nome
// gravado não muda. AuthProvider real, com o Supabase simulado.

const USER = { id: 'user-a', email: 'a@exemplo.test', email_confirmed_at: '2026-01-01T00:00:00Z' };

const h = vi.hoisted(() => ({ nome: null as string | null, falha: false }));

vi.mock('../../src/lib/supabaseClient', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: { user: USER } } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () =>
            h.falha
              ? { data: null, error: { message: 'permission denied', code: '42501' }, status: 403 }
              : {
                  data: { id: 'user-a', email: 'a@exemplo.test', display_name: h.nome, avatar_url: null, role: 'student', status: 'active', created_at: '2026-01-01' },
                  error: null,
                  status: 200,
                },
        }),
      }),
    }),
  },
}));
vi.mock('../../src/services/syncQueue', () => ({
  getOps: () => [],
  getSummary: () => ({ pending: 0, syncing: 0, failed: 0 }),
  flush: async () => undefined,
  onActiveUserChanged: () => undefined,
  syncQueueStorageKey: (uid: string) => `synapse_${uid}_sync_queue_v1`,
}));
vi.mock('../../src/services/legacyRecovery', () => ({ recoverLegacyLocalProgress: async () => undefined }));

const { AuthProvider, useAuth } = await import('../../src/contexts/AuthContext');

const Nome = () => <p data-testid="nome">{useAuth().profile?.displayName ?? ''}</p>;

async function nomeMostrado(esperado: string) {
  render(
    <AuthProvider>
      <Nome />
    </AuthProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('nome').textContent).toBe(esperado));
}

afterEach(() => {
  cleanup();
  h.nome = null;
  h.falha = false;
  window.localStorage.clear();
});

describe('HIGIA-10a — nome de quem usa', () => {
  it('perfil sem nome aparece como "Estudante"', async () => {
    await nomeMostrado('Estudante');
  });

  it('perfil com nome "Ana" continua "Ana"', async () => {
    h.nome = 'Ana';
    await nomeMostrado('Ana');
  });

  it('sem conseguir ler o perfil, e sem nome na conta, aparece "Estudante"', async () => {
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    h.falha = true;
    await nomeMostrado('Estudante');
    aviso.mockRestore();
  });
});
