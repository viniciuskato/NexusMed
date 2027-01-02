import React from 'react';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ErrorLogItem, Question, QuestionAttemptSummary } from '../../src/types';
import type { SyncOp } from '../../src/services/syncQueue';

// HIGIA-10b no App real (ACEITE 5 e 12): o botão do Início leva ao caderno filtrado na disciplina sugerida, e o
// interruptor "Mostrar a Hígia" do menu da conta. Reais: App, Início, caderno, refazer, Questões e o cartão; falsos:
// a conta, a fila e o servidor (o mesmo de higia11bApp). Relógio: 10/01/2027, 12h, São Paulo.

const fusoOriginal = process.env.TZ;
process.env.TZ = 'America/Sao_Paulo';
afterAll(() => {
  if (fusoOriginal === undefined) delete process.env.TZ;
  else process.env.TZ = fusoOriginal;
});

configure({ asyncUtilTimeout: 15_000 });
vi.setConfig({ testTimeout: 60_000 });

(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const h = vi.hoisted(() => ({
  questions: [] as unknown[],
  tentativas: [] as unknown[],
  caderno: [] as unknown[],
  /** Como o servidor trata a próxima resposta de cada questão. */
  envio: {} as Record<string, 'sem rede' | 'recusa'>,
  /** Minutos que o relógio do servidor está atrás do aparelho. */
  atraso: 0,
  marcadaAntes: 'A',
  pronto: true,
  semLeitura: false,
  ops: [] as unknown[],
  ouvintesDaFila: new Set<() => void>(),
  conta: 'user-a',
  getAnswers: vi.fn(),
  getAttempts: vi.fn(),
  getQuestionReview: vi.fn(),
  getMyReaction: vi.fn(),
}));

vi.mock('../../src/contexts/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
  useAuth: () => ({
    user: { id: h.conta },
    profile: { uid: h.conta, role: 'student', status: 'active' },
    loading: false,
    loginError: null,
    isConfigured: true,
    isEmailVerified: true,
    logout: vi.fn(),
    clearError: vi.fn(),
  }),
}));
vi.mock('../../src/hooks/useSyncQueueStatus', () => ({
  useSyncQueueStatus: () => ({
    pending: 0, syncing: 0, failed: 0, failedNeedsLogin: false, failedNeedsSupport: 0, synced: 0, status: 'synced',
  }),
}));
vi.mock('../../src/hooks/useAmbiguousRecoveries', () => ({ useAmbiguousRecoveries: () => [] }));
vi.mock('../../src/services/syncQueue', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/services/syncQueue')>()),
  getOps: () => h.ops,
  subscribe: (_userId: string, ouvinte: () => void) => {
    h.ouvintesDaFila.add(ouvinte);
    return () => h.ouvintesDaFila.delete(ouvinte);
  },
}));
vi.mock('../../src/hooks/useAppData', async () => {
  const { useState } = await import('react');
  const disciplinas = ['Medicina Preventiva', 'Cardiologia', 'Pediatria', 'Ginecologia', 'Cirurgia', 'Clínica Médica'];
  const disciplines = disciplinas.map((name) => ({ id: name, name }));
  const themes = disciplinas.map((name) => ({ id: `tema ${name}`, disciplineId: name, name: `Tema de ${name}` }));
  const compendiums: never[] = [];
  return {
    useAppData: () => {
      const [dados, setDados] = useState(() => ({ questions: h.questions, answers: respostas() }));
      return {
        disciplines, themes, compendiums, ...dados, loading: false, ready: h.pronto, status: 'ok',
        refresh: async () => setDados({ questions: h.questions, answers: respostas() }),
      };
    },
  };
});
vi.mock('../../src/repositories/AnswersRepository', () => ({
  answersRepository: {
    getAnswers: () => h.getAnswers(),
    getAttempts: () => h.getAttempts(),
    recordAnswer: async ({ questionId, selectedOption, answerStrategy }: never) =>
      responderNoServidor(questionId, selectedOption === 'B', answerStrategy),
    subscribeToCorrection: () => () => undefined,
  },
}));
vi.mock('../../src/repositories/ErrorNotebookRepository', () => ({
  errorNotebookRepository: {
    getErrorLogs: async () => {
      if (h.semLeitura) throw new Error('Failed to fetch');
      return [...h.caderno];
    },
    updateErrorLog: async (item: ErrorLogItem) => {
      h.caderno = (h.caderno as ErrorLogItem[]).map((l) => (l.id === item.id ? item : l));
    },
  },
}));
vi.mock('../../src/repositories/QuestionsRepository', () => ({
  questionsRepository: { getQuestions: async () => [], getQuestionReview: (id: string) => h.getQuestionReview(id) },
}));
vi.mock('../../src/repositories/SimuladosRepository', () => ({
  simuladosRepository: {
    getSimuladoHistory: async () => [],
    saveSimuladoSession: vi.fn(),
    subscribeToResult: () => () => undefined,
  },
}));
vi.mock('../../src/repositories/LeiturasRepository', () => ({ leiturasRepository: { getLeituras: async () => [] } }));
vi.mock('../../src/repositories/BookmarksRepository', () => ({
  bookmarksRepository: {
    getBookmarks: async () => ({ questions: [], compendiums: [], flashcards: [] }),
    setBookmark: async () => true,
  },
}));
vi.mock('../../src/repositories/QuestionReactionsRepository', () => ({
  questionReactionsRepository: {
    getMyReactions: async () => ({}),
    getMyReaction: (id: string) => h.getMyReaction(id),
    setReaction: vi.fn(),
    removeReaction: vi.fn(),
  },
}));
vi.mock('../../src/repositories/ReadingProgressRepository', () => ({
  readingProgressRepository: { getReadingProgress: async () => ({}) },
}));
vi.mock('../../src/repositories/QuestionSealRepository', () => ({ questionSealsRepository: { getSeal: async () => null } }));
vi.mock('canvas-confetti', () => ({ default: vi.fn() }));
// O limite de erro real lê `__APP_RELEASE__`, que só existe no build (mesmo atalho dos outros testes do App).
vi.mock('../../src/components/AppErrorBoundary', () => ({
  AppErrorBoundary: ({ children }: { children: React.ReactNode }) => children,
}));

const { setStorageUser } = await import('../../src/services/storage');
const { default: App } = await import('../../src/App');

// ── O servidor de mentira ───────────────────────────────────────────────────
type Tentativa = QuestionAttemptSummary;
const tentativas = () => h.tentativas as Tentativa[];
const caderno = () => h.caderno as ErrorLogItem[];
let seq = 0;

/** A última resposta de cada questão. */
function respostas() {
  const todas = [...tentativas()].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  return Object.fromEntries(
    todas.map((t) => [
      t.questionId,
      { questionId: t.questionId, selectedOption: t.isCorrect ? 'B' : h.marcadaAntes, isCorrect: t.isCorrect, timestamp: t.timestamp, timeSpentSeconds: 9 },
    ]),
  );
}
/** Grava a tentativa e, no erro, a entrada do caderno com o mesmo horário, como a função do banco. */
function gravar(questionId: string, isCorrect: boolean, timestamp: string, extra: { chute?: boolean; nota?: string; dominada?: boolean } = {}) {
  h.tentativas = [...tentativas(), { questionId, isCorrect, timestamp, ...(extra.chute ? { answerStrategy: 'guess' } : {}) }];
  if (isCorrect) return;
  const entrada = {
    id: `log-${++seq}`, questionId, timestamp, selectedOption: 'A', correctOption: 'B', errorReason: 'lacuna_teorica',
    userNotes: extra.nota ?? '', resolved: extra.dominada ?? false,
  } as ErrorLogItem;
  h.caderno = [...caderno(), entrada].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
}
const review = (id: string, isCorrect: boolean) => ({
  isCorrect,
  correctOptionId: 'B',
  generalCommentary: `Comentario de ${id}`,
  highYieldSummary: `Lembrete de ${id}`,
  options: ['A', 'B', 'C', 'D'].map((letter) => ({ optionId: letter, letter, isCorrect: letter === 'B', explanation: '' })),
  references: [],
});
function responderNoServidor(id: string, certa: boolean, estrategia?: string) {
  if (h.envio[id] === 'recusa') return { status: 'failed', clientOpId: id, errorKind: 'validation' };
  if (h.envio[id] === 'sem rede') {
    h.ops = [...h.ops, pendente(id)];
    return { status: 'pending', clientOpId: id };
  }
  gravar(id, certa, new Date(Date.now() - h.atraso * 60_000).toISOString(), { chute: estrategia === 'guess' });
  return { status: 'confirmed', clientOpId: id, review: review(id, certa) };
}
const pendente = (questionId: string) =>
  ({
    id: `op-${questionId}`, clientOpId: `op-${questionId}`, userId: 'user-a', category: 'question_attempt',
    payload: { questionId }, createdAt: '', updatedAt: '', state: 'failed', attempts: 1,
    lastError: { kind: 'network', message: '' },
  }) as SyncOp;

// ── Dados ───────────────────────────────────────────────────────────────────
function questao(id: string, disciplineId: string): Question {
  return {
    id, disciplineId, themeId: `tema ${disciplineId}`, compendiumRefId: '', cycle: 'clinico', difficulty: 'medio',
    institution: 'USP', year: 2024, clinicalVignette: '', questionStem: `Enunciado ${id}`,
    options: ['A', 'B', 'C', 'D'].map((letter) => ({ letter, text: `Alternativa ${letter}`, explanation: '' })),
    generalCommentary: '', highYieldSummary: '', tags: [],
  } as unknown as Question;
}
/** 9h do dia, em São Paulo. */
const em = (dia: number) => `2027-01-${String(dia).padStart(2, '0')}T12:00:00.000Z`;
/** Duas de Pediatria e uma de Cardiologia na vez, e uma de Cardiologia respondida certo (fora da agenda). */
function dados() {
  h.questions = [questao('C1', 'Cardiologia'), questao('P1', 'Pediatria'), questao('P2', 'Pediatria'), questao('C2', 'Cardiologia')];
  gravar('C1', false, em(6));
  gravar('P1', false, em(7));
  gravar('P2', false, em(8));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-10T15:00:00.000Z') });
  localStorage.clear();
  sessionStorage.clear();
  setStorageUser('user-a');
  Object.assign(h, {
    questions: [], tentativas: [], caderno: [], envio: {}, atraso: 0, marcadaAntes: 'A', pronto: true,
    semLeitura: false, ops: [], conta: 'user-a',
  });
  h.ouvintesDaFila.clear();
  h.getAnswers.mockReset().mockImplementation(async () => respostas());
  h.getAttempts.mockReset().mockImplementation(async () => [...tentativas()]);
  h.getQuestionReview.mockReset().mockImplementation(async (id: string) => review(id, false));
  h.getMyReaction.mockReset().mockResolvedValue(null);
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  window.history.replaceState(null, '', '/');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const assentar = (ms = 30) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const clicar = (el: Element) => void fireEvent.click(el);
const botao = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const limpo = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const falas = () => [...document.querySelectorAll('[data-fala-da-higia]')].map((n) => n.textContent);

const abrirInicio = async () => {
  const r = render(<App />);
  await screen.findByRole('heading', { name: 'Início', level: 1 });
  await waitFor(() => expect(document.getElementById('painel-erros-total')).toBeTruthy());
  await assentar();
  return r;
};
const irAoCaderno = async () => {
  clicar(botao('Abrir caderno de erros'));
  await screen.findByRole('heading', { name: 'Caderno de erros', level: 1 });
  await screen.findByRole('region', { name: 'Para revisar hoje' });
  await assentar();
};
const irAoInicio = async () => {
  clicar(document.getElementById('nav-dashboard')!);
  await screen.findByRole('heading', { name: 'Início', level: 1 });
  await waitFor(() => expect(document.getElementById('painel-erros-total')).toBeTruthy());
  await assentar();
};
const regiao = (name: string | RegExp) => within(screen.getByRole('region', { name }));
const deHoje = () => limpo(screen.getByRole('region', { name: 'Para revisar hoje' }));
const numeros = () => limpo(screen.getByRole('region', { name: 'Números do caderno' }));
const linhas = () => regiao(/^Todos os erros/).queryAllByRole('listitem').map(limpo);
const filtro = () => screen.getByRole('button', { name: /^Filtrar/ });
const semFiltro = () => {
  expect(limpo(filtro())).toBe('Filtrar');
  expect(linhas()).toHaveLength(3);
};
const abrirMenu = () => clicar(botao('Menu do perfil de usuário'));
const interruptor = () => screen.getByRole('menuitemcheckbox', { name: 'Mostrar a Hígia' });
const guardarEscondida = () => localStorage.setItem('synapse_user-a_ui_mostrar_higia_v1', 'false');

describe('HIGIA-10b no App — o caderno abre na disciplina sugerida', () => {
  it('5. filtrado em Pediatria, no topo, sem mexer em hoje nem nos números; sem a sugestão, sem filtro', async () => {
    dados();
    guardarEscondida();
    await abrirInicio();
    await irAoCaderno();
    semFiltro();
    const hojeSemFiltro = deHoje();
    const numerosSemFiltro = numeros();

    await irAoInicio();
    abrirMenu();
    clicar(interruptor());
    abrirMenu();
    expect(falas()).toEqual(['Começamos por Pediatria?']);
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
    await irAoCaderno();

    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    expect(limpo(filtro())).toBe('Filtrar (1)');
    expect(linhas()).toHaveLength(2);
    expect(linhas().every((l) => l.includes('Pediatria'))).toBe(true);
    expect(deHoje()).toBe(hojeSemFiltro);
    expect(numeros()).toBe(numerosSemFiltro);
    expect(botao('Começar revisão')).toBeTruthy();
    clicar(filtro());
    const disciplina = screen.getByRole('combobox', { name: 'Filtrar por Especialidade Médica' }) as HTMLSelectElement;
    expect(disciplina.selectedOptions[0].textContent).toBe('Pediatria');

    // Menu → Início → botão com a Hígia escondida.
    await irAoInicio();
    abrirMenu();
    clicar(interruptor());
    abrirMenu();
    await irAoCaderno();
    semFiltro();
  });

  it('5. sair do caderno por "Refazer sem gabarito" e voltar abre sem filtro', async () => {
    dados();
    await abrirInicio();
    await irAoCaderno();
    expect(limpo(filtro())).toBe('Filtrar (1)');

    clicar(regiao(/^Todos os erros/).getAllByRole('button').find((b) => b.hasAttribute('aria-expanded') && limpo(b).includes('Enunciado P1'))!);
    clicar(await screen.findByRole('button', { name: 'Refazer sem gabarito' }));
    clicar(await screen.findByRole('button', { name: 'Voltar ao caderno' }));
    await screen.findByRole('region', { name: 'Para revisar hoje' });
    await assentar();

    semFiltro();
  });

  it('5. a revisão do dia e a volta também abrem sem filtro', async () => {
    dados();
    await abrirInicio();
    await irAoCaderno();
    clicar(botao('Começar revisão'));
    clicar(await screen.findByRole('button', { name: 'Sair da revisão' }));
    await screen.findByRole('region', { name: 'Para revisar hoje' });
    await assentar();

    semFiltro();
  });
});

describe('HIGIA-10b no App — o interruptor "Mostrar a Hígia"', () => {
  it('12. entre o Anki e o Sair, com estado, tira a fala na hora com o menu aberto e continua guardado', async () => {
    dados();
    const { unmount } = await abrirInicio();
    expect(falas()).toHaveLength(1);
    abrirMenu();

    const itens = [...document.querySelectorAll('#user-profile-dropdown button')];
    const posicao = itens.indexOf(interruptor());
    expect(limpo(itens[posicao - 1])).toBe('Baixar meus cartões para o Anki');
    expect(limpo(itens[posicao + 1])).toBe('Sair');
    expect(interruptor().tagName).toBe('BUTTON');
    expect(interruptor().getAttribute('aria-checked')).toBe('true');
    expect(interruptor().className).toContain('min-h-12');

    clicar(interruptor());
    expect(falas()).toEqual([]);
    expect(interruptor().getAttribute('aria-checked')).toBe('false');
    // Rosto e nome do topo, ordem dos cartões e botão cheio ficam.
    expect(screen.getByRole('button', { name: 'Hígia' })).toBeTruthy();
    expect(botao('Abrir caderno de erros').className).toContain('bg-[#0f766e]');

    unmount();
    await abrirInicio();
    expect(falas()).toEqual([]);

    // Outra conta no mesmo aparelho vem ligada.
    cleanup();
    sessionStorage.clear();
    h.conta = 'user-b';
    setStorageUser('user-b');
    await abrirInicio();
    expect(falas()).toHaveLength(1);
    abrirMenu();
    expect(interruptor().getAttribute('aria-checked')).toBe('true');
  });

  it('12. desligada, errar não mostra a Hígia, e o quadro explica como sempre', async () => {
    dados();
    guardarEscondida();
    await abrirInicio();
    clicar(document.getElementById('nav-questions')!);
    await screen.findAllByRole('button', { name: 'Confirmar Resposta' });
    await assentar();
    const cartao = document.getElementById('question-C2')!;
    clicar(within(cartao).getByText('Alternativa A'));
    clicar(within(cartao).getByRole('button', { name: 'Confirmar Resposta' }));
    await waitFor(() => expect(within(cartao).getByText('Resposta incorreta')).toBeTruthy());
    await assentar();

    expect(falas()).toEqual([]);
    expect(within(cartao).getByText('Ela volta a partir de amanhã.')).toBeTruthy();
    expect(cartao.querySelector('[data-quadro="errada"]')).toBeTruthy();
  });
});

const responder = async (letra: string) => {
  clicar(screen.getByText(`Alternativa ${letra}`).closest('[role="button"]')!);
  clicar(botao('Confirmar Resposta'));
  await assentar();
};
const COMENTA = 'Foi para o seu caderno. O comentário explica.';

describe('HIGIA-10b no App — revisão, refazer e onde a Hígia não vai', () => {
  it('19. "Revisão de hoje": a mesma fala no quadro; antes da correção nada; a próxima e o fim sem a Hígia', async () => {
    dados();
    await abrirInicio();
    await irAoCaderno();
    expect(falas()).toEqual([]);
    clicar(botao('Começar revisão'));
    await screen.findByText('Revisão de hoje');
    await assentar();
    const leituras = h.getAttempts.mock.calls.length;
    clicar(screen.getByText('Alternativa A').closest('[role="button"]')!);
    await assentar();
    expect(falas()).toEqual([]);
    expect(h.getAttempts.mock.calls.length).toBe(leituras);

    clicar(botao('Confirmar Resposta'));
    await assentar();
    const errada = document.querySelector('[data-quadro="errada"]')!;
    expect(errada.querySelector('[data-fala-da-higia]')?.textContent).toBe(COMENTA);
    expect(falas()).toEqual([COMENTA]);
    expect(screen.getByText('Ela volta a partir de amanhã.')).toBeTruthy();

    clicar(botao('Próxima questão'));
    await assentar();
    expect(falas()).toEqual([]);
    await responder('B');
    clicar(botao('Próxima questão'));
    await assentar();
    await responder('B');
    clicar(botao('Terminar'));
    await screen.findByRole('heading', { name: 'Revisão feita.' });
    expect(falas()).toEqual([]);
    clicar(botao('Voltar ao caderno'));
    await screen.findByRole('heading', { name: 'Caderno de erros', level: 1 });
    await assentar();
    expect(screen.getByText('Nada para hoje.')).toBeTruthy();
    expect(falas()).toEqual([]);
  });

  it('19. "Refazer questão": a mesma fala, e o erro aberto no caderno sem a Hígia', async () => {
    dados();
    await abrirInicio();
    await irAoCaderno();
    clicar(regiao(/^Todos os erros/).getAllByRole('button').find((b) => b.hasAttribute('aria-expanded') && limpo(b).includes('Enunciado P1'))!);
    await assentar();
    expect(falas()).toEqual([]);
    clicar(botao('Refazer sem gabarito'));
    await screen.findByText('Refazer questão');
    await assentar();
    expect(falas()).toEqual([]);
    await responder('A');

    const errada = document.querySelector('[data-quadro="errada"]')!;
    expect(errada.querySelector('[data-fala-da-higia]')?.textContent).toBe(COMENTA);
    expect(screen.getByText('Ela volta a partir de amanhã.')).toBeTruthy();
  });

  it('6. Questões: errar agora, a fala no quadro', async () => {
    dados();
    await abrirInicio();
    clicar(document.getElementById('nav-questions')!);
    await screen.findAllByRole('button', { name: 'Confirmar Resposta' });
    await assentar();
    const cartao = document.getElementById('question-C2')!;
    clicar(within(cartao).getByText('Alternativa A'));
    clicar(within(cartao).getByRole('button', { name: 'Confirmar Resposta' }));
    await waitFor(() => expect(falas()).toEqual([COMENTA]));

    expect(cartao.querySelector('[data-quadro="errada"] [data-fala-da-higia]')).toBeTruthy();
  });
});
