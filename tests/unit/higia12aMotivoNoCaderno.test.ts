import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// HIGIA-12a (ACEITE 12): o motivo informado é pedido ao banco e chega ao app; sem Supabase, a cópia local o guarda e
// devolve. Sem isto, o campo apareceria sempre vazio.

const pedidos: string[] = [];
const LINHA = {
  id: 'e1',
  question_id: 'q1',
  created_at: '2026-12-01T10:00:00.000Z',
  error_reason: 'lacuna_teorica',
  informed_reason: 'li_rapido',
  user_notes: '',
  resolved: false,
  selected_option_id: 'oa',
  correct_option_id: 'ob',
};

function fakeSupabase(configurado: boolean) {
  vi.doMock('../../src/lib/supabaseClient', () => ({
    isSupabaseConfigured: configurado,
    supabase: {
      from: (tabela: string) => {
        const cadeia = {
          select: (colunas: string) => {
            if (tabela === 'error_notebook') pedidos.push(colunas);
            return cadeia;
          },
          in: () => cadeia,
          order: () => cadeia,
          range: () => cadeia,
          then: (ok: (v: unknown) => unknown) =>
            ok({
              data: tabela === 'error_notebook' ? [LINHA] : [{ id: 'oa', letter: 'A' }, { id: 'ob', letter: 'B' }],
              error: null,
            }),
        };
        return cadeia;
      },
    },
  }));
}

beforeEach(() => {
  vi.resetModules();
  pedidos.length = 0;
  const guardado = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => guardado.get(k) ?? null,
    setItem: (k: string, v: string) => void guardado.set(k, v),
    removeItem: (k: string) => void guardado.delete(k),
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('HIGIA-12a — o motivo no caderno', () => {
  it('a leitura pede informed_reason no .select e a traz ao app', async () => {
    fakeSupabase(true);
    const { errorNotebookRepository } = await import('../../src/repositories/ErrorNotebookRepository');

    const [lida] = await errorNotebookRepository.getErrorLogs();

    expect(pedidos).toEqual([
      'id, question_id, created_at, error_reason, informed_reason, user_notes, resolved, selected_option_id, correct_option_id',
    ]);
    expect(lida.informedReason).toBe('li_rapido');
  });

  it('sem Supabase, a cópia local guarda e devolve; anotar depois não apaga', async () => {
    fakeSupabase(false);
    const { errorNotebookRepository } = await import('../../src/repositories/ErrorNotebookRepository');
    const { StorageService } = await import('../../src/services/storage');
    StorageService.recordAnswer({
      questionId: 'q1',
      selectedOption: 'A',
      isCorrect: false,
      timestamp: '2026-12-01T10:00:00.000Z',
      timeSpentSeconds: 1,
    });
    const [antes] = await errorNotebookRepository.getErrorLogs();
    expect(antes.informedReason ?? null).toBeNull();

    await errorNotebookRepository.setInformedReason('q1', 'confundi');
    expect((await errorNotebookRepository.getErrorLogs())[0].informedReason).toBe('confundi');

    // Quem anota com o que leu antes do motivo não o apaga.
    await errorNotebookRepository.updateErrorLog({ ...antes, userNotes: 'n' });
    expect((await errorNotebookRepository.getErrorLogs())[0]).toMatchObject({ userNotes: 'n', informedReason: 'confundi' });

    await errorNotebookRepository.setInformedReason('q1', null);
    expect((await errorNotebookRepository.getErrorLogs())[0].informedReason).toBeNull();
    await expect(errorNotebookRepository.setInformedReason('outra', 'confundi')).rejects.toThrow();
  });
});
