// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// HIGIA-9 — a agenda dos erros precisa saber o que foi chute: `getAttempts` traz a estratégia da
// resposta (servidor e cópia local). E resposta ainda não enviada não está no histórico.

const estado = vi.hoisted(() => ({
  configurado: true,
  linhas: [] as Record<string, unknown>[],
  selects: [] as string[],
}));

vi.mock('../../src/lib/supabaseClient', () => ({
  get isSupabaseConfigured() {
    return estado.configurado;
  },
  supabase: {
    // A fila só envia com a sessão do próprio usuário.
    auth: { getSession: async () => ({ data: { session: { user: { id: 'u-higia9' } } }, error: null }) },
    from() {
      const builder = {
        select(colunas: string) {
          estado.selects.push(colunas);
          return builder;
        },
        eq: () => builder,
        order: () => builder,
        range: async () => ({ data: estado.linhas, error: null }),
      };
      return builder;
    },
  },
}));

const { answersRepository } = await import('../../src/repositories/AnswersRepository');
const { SupabaseAnswersRepository } = await import('../../src/repositories/SupabaseAnswersRepository');
const { StorageService } = await import('../../src/services/storage');
const queue = await import('../../src/services/syncQueue');

const linha = (id: string, answer_strategy: string | null) => ({
  question_id: id,
  is_correct: true,
  answered_at: '2027-01-01T10:00:00.000Z',
  answer_strategy,
});
const resposta = {
  questionId: 'q1',
  selectedOption: 'A',
  isCorrect: true,
  timestamp: '2027-01-01T10:00:00.000Z',
  timeSpentSeconds: 3,
  answerStrategy: 'guess' as const,
};

beforeEach(() => {
  localStorage.clear();
  estado.configurado = true;
  estado.linhas = [];
  estado.selects = [];
  StorageService.setActiveUser('u-higia9');
});
afterEach(() => {
  StorageService.setActiveUser(null);
  Object.defineProperty(globalThis.navigator, 'onLine', { value: true, configurable: true });
});

describe('getAttempts — estratégia da resposta (HIGIA-9, aceite 9)', () => {
  it('servidor: pede answer_strategy no select e devolve o campo', async () => {
    estado.linhas = [linha('q1', 'guess'), linha('q2', null)];

    const tentativas = await new SupabaseAnswersRepository().getAttempts();

    expect(estado.selects).toEqual(['question_id, is_correct, answered_at, answer_strategy']);
    expect(tentativas.map((t) => t.answerStrategy)).toEqual(['guess', undefined]);
  });

  it('cópia local: devolve a estratégia gravada', async () => {
    estado.configurado = false;
    StorageService.recordAnswer(resposta);

    const tentativas = await answersRepository.getAttempts();

    expect(tentativas.map((t) => [t.questionId, t.answerStrategy])).toEqual([['q1', 'guess']]);
  });

  it('resposta ainda não enviada ao servidor só entra depois de enviada', async () => {
    Object.defineProperty(globalThis.navigator, 'onLine', { value: false, configurable: true });
    queue.registerHandler('question_attempt', async () => {
      throw new TypeError('Failed to fetch');
    });

    expect((await answersRepository.recordAnswer(resposta)).status).toBe('pending');
    expect(await answersRepository.getAttempts()).toEqual([]);

    estado.linhas = [linha('q1', 'guess')]; // o servidor passa a tê-la
    expect((await answersRepository.getAttempts()).map((t) => t.questionId)).toEqual(['q1']);
  });
});
