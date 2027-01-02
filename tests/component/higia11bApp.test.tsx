import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import type { ErrorLogItem, Question, QuestionAttemptSummary } from '../../src/types';
import type { SyncOp } from '../../src/services/syncQueue';
import { reguaDeAlvo } from '../helpers/reguaDeAlvo';
import { reguaDeEstilo } from '../helpers/reguaDeEstilo';

// ============================================================================
// HIGIA-11b: os erros voltam no dia certo. Início, caderno, revisão do dia e exportação mostram o que a agenda
// da HIGIA-9 calcula.
//
// Reais: App, Início, caderno, revisão, Questões, janela do simulado, QuestionCard e a agenda. Falsos: a conta, a
// fila de envio e o servidor, que aqui é uma lista de tentativas e uma de entradas do caderno.
// Relógio: 10/01/2027, 12h, São Paulo.
// ============================================================================

const fusoOriginal = process.env.TZ;
process.env.TZ = 'America/Sao_Paulo';
afterAll(() => {
  if (fusoOriginal === undefined) delete process.env.TZ;
  else process.env.TZ = fusoOriginal;
});

configure({ asyncUtilTimeout: 15_000 });
vi.setConfig({ testTimeout: 90_000 });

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
  getAnswers: vi.fn(),
  getAttempts: vi.fn(),
  getQuestionReview: vi.fn(),
  getMyReaction: vi.fn(),
}));

vi.mock('../../src/contexts/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
  useAuth: () => ({
    user: { id: 'user-a' },
    profile: { uid: 'user-a', role: 'student', status: 'active' },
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

// ── Dados D ─────────────────────────────────────────────────────────────────
function questao(id: string, disciplineId: string): Question {
  return {
    id, disciplineId, themeId: `tema ${disciplineId}`, compendiumRefId: '', cycle: 'clinico', difficulty: 'medio',
    institution: 'USP', year: 2024, clinicalVignette: '', questionStem: `Enunciado ${id}`,
    options: ['A', 'B', 'C', 'D'].map((letter) => ({ letter, text: `Alternativa ${letter}`, explanation: '' })),
    generalCommentary: '', highYieldSummary: '', tags: [],
  } as unknown as Question;
}
const DISCIPLINA: Record<string, string> = {
  P: 'Medicina Preventiva', C: 'Cardiologia', B: 'Pediatria', G: 'Ginecologia',
  K: 'Cirurgia', E: 'Pediatria', X: 'Cirurgia', Y: 'Clínica Médica',
};
/** 9h do dia, em São Paulo. */
const em = (dia: number) => `2027-01-${String(dia).padStart(2, '0')}T12:00:00.000Z`;
const historico: Record<string, () => void> = {
  P: () => (gravar('P', false, em(5)), gravar('P', true, em(6))),
  C: () => gravar('C', false, em(8), { nota: 'Nota da C' }),
  B: () => gravar('B', false, em(9)),
  G: () => gravar('G', false, em(10)),
  K: () => gravar('K', true, em(10), { chute: true }),
  E: () => (gravar('E', false, em(9)), gravar('E', true, em(10))),
  X: () => gravar('X', false, em(1), { dominada: true }),
  Y: () => (gravar('Y', false, em(1)), gravar('Y', true, em(2)), gravar('Y', true, em(4)), gravar('Y', true, em(9))),
};
function dadosD(ids = 'YXEKGBCP') {
  h.questions = [...'YXEKGBCP'].map((id) => questao(id, DISCIPLINA[id]));
  for (const id of ids) historico[id]();
}
const id43 = (n: number) => `Q${String(n).padStart(2, '0')}`;
function dados43() {
  const ids = Array.from({ length: 43 }, (_, i) => id43(i + 1));
  h.questions = ids.map((id) => questao(id, 'Cardiologia'));
  for (const id of ids) gravar(id, false, em(1));
  return ids;
}

const scrollTo = vi.fn();
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-10T15:00:00.000Z') });
  localStorage.clear();
  sessionStorage.clear();
  setStorageUser('user-a');
  // HIGIA-10b: desligada, o botão do Início abre o caderno sem filtro, que é o que estes casos medem.
  localStorage.setItem('synapse_user-a_ui_mostrar_higia_v1', 'false');
  Object.assign(h, {
    questions: [], tentativas: [], caderno: [], envio: {}, atraso: 0, marcadaAntes: 'A', pronto: true,
    semLeitura: false, ops: [],
  });
  h.ouvintesDaFila.clear();
  const ler = async (o: () => unknown) => {
    if (h.semLeitura) throw new Error('Failed to fetch');
    return o();
  };
  h.getAnswers.mockReset().mockImplementation(() => ler(respostas));
  h.getAttempts.mockReset().mockImplementation(() => ler(() => [...tentativas()]));
  h.getQuestionReview.mockReset().mockImplementation(async (id: string) => review(id, false));
  h.getMyReaction.mockReset().mockResolvedValue(null);
  scrollTo.mockReset();
  window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
  window.history.replaceState(null, '', '/');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// ── Gestos e leituras ───────────────────────────────────────────────────────
const assentar = (ms = 30) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const clicar = (el: Element) => void fireEvent.click(el);
const botao = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const tem = (texto: string | RegExp) => screen.queryAllByText(texto).length > 0;
const limpo = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

const abrirInicio = async () => {
  const r = render(<App />);
  await screen.findByRole('heading', { name: 'Início', level: 1 });
  await assentar();
  return r;
};
const noInicio = () => limpo(document.getElementById('painel-erros-total'));
const tituloDoCaderno = () => screen.findByRole('heading', { name: 'Caderno de erros', level: 1 });
const irAoCaderno = async () => {
  clicar(botao('Abrir caderno de erros'));
  await tituloDoCaderno();
  await assentar();
};
const abrirCaderno = async () => {
  await abrirInicio();
  await irAoCaderno();
};
const bloco = (name: string | RegExp) => within(screen.getByRole('region', { name }));
const secaoDeHoje = () => screen.getByRole('region', { name: 'Para revisar hoje' });
const linhasDeHoje = () => within(secaoDeHoje()).queryAllByRole('listitem').map(limpo);
const todos = () => bloco(/^Todos os erros/);
/** As linhas de "Todos os erros", fechadas. */
const linhas = () => todos().queryAllByRole('listitem').map(limpo);
const linhaDe = (id: string) =>
  todos().getAllByRole('button').find((b) => b.hasAttribute('aria-expanded') && limpo(b).includes(`Enunciado ${id}`)) as HTMLButtonElement;
const numeros = () => bloco('Números do caderno').queryAllByRole('listitem').map(limpo);
const abrirErro = async (id: string) => {
  clicar(linhaDe(id));
  await assentar();
};
const questaoNaTela = () => limpo(screen.getAllByText(/^Enunciado /)[0]).replace('Enunciado ', '');
const contagem = () => limpo(screen.queryByText(/^Questão \d+ de \d+$/));
const volta = () => limpo(screen.queryByText(/^(Ela volta|Ainda não era|Dominada: saiu)/));
const alternativa = (letra: string) => screen.getByText(`Alternativa ${letra}`).closest('[role="button"]') as HTMLElement;
const responder = async (certa: boolean, chute = false) => {
  clicar(alternativa(certa ? 'B' : 'A'));
  if (chute) clicar(screen.getByRole('checkbox', { name: 'Foi no chute' }));
  clicar(botao('Confirmar Resposta'));
  await assentar();
};
const avancar = async (nome = 'Próxima questão') => {
  clicar(botao(nome));
  await assentar();
};
const comecar = async () => {
  clicar(botao('Começar revisão'));
  await screen.findByText('Revisão de hoje');
  await assentar();
};
const fim = () => screen.findByRole('heading', { name: 'Revisão feita.' });
const voltarAoCaderno = async () => {
  clicar(botao('Voltar ao caderno'));
  await tituloDoCaderno();
  await assentar();
};
const filaMuda = (ops: SyncOp[]) =>
  act(async () => {
    h.ops = ops;
    h.ouvintesDaFila.forEach((f) => f());
    await new Promise((r) => setTimeout(r, 30));
  });
const voltarAAba = async () => {
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
  await assentar();
};
const outraAba = (id: string, certa = true) => gravar(id, certa, new Date(Date.now() - h.atraso * 60_000).toISOString());
const filtrar = (situacao: RegExp) => clicar(bloco(/^Todos os erros/).getByRole('button', { name: situacao }));
const filtrarDisciplina = (value: string) =>
  void fireEvent.change(screen.getByRole('combobox', { name: 'Filtrar por Especialidade Médica' }), { target: { value } });

describe('HIGIA-11b — Início e caderno mostram a agenda', () => {
  it('1. o número do Início, as de hoje e os números do caderno saem da agenda', async () => {
    dadosD();
    await abrirInicio();
    expect(noInicio()).toBe('3 erros para revisar hoje');
    await irAoCaderno();
    expect(linhasDeHoje()).toEqual([
      'Medicina Preventiva Enunciado P',
      'Cardiologia Enunciado C',
      'Pediatria Enunciado B',
    ]);
    expect(limpo(secaoDeHoje())).toContain('3 questões');
    expect(screen.getByRole('heading', { name: 'Todos os erros · 8' })).toBeTruthy();
    expect(numeros()).toEqual(['8 erros', '6 pendentes', '2 dominadas (25%)', '1 com anotação']);
  });

  it('2. todos os erros, na ordem da volta; os filtros só mudam a lista', async () => {
    dadosD();
    await abrirCaderno();
    expect(linhas()).toEqual([
      'Medicina Preventiva Hoje Enunciado P Motivo: não informado',
      'Cardiologia Hoje Enunciado C Motivo: não informado',
      'Pediatria Hoje Enunciado B Motivo: não informado',
      'Ginecologia Amanhã Enunciado G Motivo: não informado',
      'Cirurgia Amanhã Enunciado K Você acertou no chute',
      'Pediatria Em 2 dias Enunciado E Motivo: não informado',
      'Cirurgia Dominada Enunciado X Motivo: não informado',
      'Clínica Médica Dominada Enunciado Y Motivo: não informado',
    ]);
    const ids = () => linhas().map((l) => /Enunciado (\w)/.exec(l)![1]).join('');
    const fixos = () => {
      expect(linhasDeHoje()).toHaveLength(3);
      expect(numeros()).toEqual(['8 erros', '6 pendentes', '2 dominadas (25%)', '1 com anotação']);
    };
    expect(screen.queryByRole('combobox', { name: 'Filtrar por Especialidade Médica' })).toBeNull();
    clicar(botao('Filtrar'));
    filtrarDisciplina('Pediatria');
    expect(ids()).toBe('BE');
    expect(botao('Filtrar (1)')).toBeTruthy();
    fixos();
    filtrar(/^Dominadas \(2\)/);
    expect(linhas()).toEqual([]);
    expect(tem('Nenhum erro com esses filtros. Troque a disciplina, a situação ou a busca.')).toBe(true);
    expect(botao('Filtrar (2)')).toBeTruthy();
    fixos();
    filtrarDisciplina('all');
    expect(ids()).toBe('XY');
    fixos();
    filtrar(/^Todas \(8\)/);
    fireEvent.change(screen.getByRole('textbox', { name: 'Buscar nos erros' }), { target: { value: 'enunciado g' } });
    expect(ids()).toBe('G');
    expect(botao('Filtrar (1)')).toBeTruthy();
    fixos();
  });

  it('15. vazios: nenhum erro, nada para hoje, só dominadas', async () => {
    dadosD('');
    await abrirInicio();
    expect(noInicio()).toBe('Nenhum erro para revisar hoje.');
    await irAoCaderno();
    expect(tem('Nenhum erro ainda.')).toBe(true);
    expect(tem('Quando você errar uma questão, ela aparece aqui para refazer no dia certo.')).toBe(true);
    expect(screen.queryByText(/Todos os erros|Números do caderno|Para revisar hoje/)).toBeNull();
    expect([botao('Treinar Apenas Questões Erradas').disabled, botao('Baixar meus erros').disabled]).toEqual([true, true]);
    clicar(botao('Fazer questões'));
    await screen.findByRole('heading', { name: 'Banco de Questões Médicas' });
    cleanup();

    dadosD('E');
    window.history.replaceState(null, '', '/');
    sessionStorage.clear();
    await abrirCaderno();
    expect(tem('Nada para hoje.')).toBe(true);
    expect(tem('Próxima revisão: em 2 dias, 1 questão.')).toBe(true);
    cleanup();

    h.tentativas = [];
    h.caderno = [];
    dadosD('XY');
    window.history.replaceState(null, '', '/');
    sessionStorage.clear();
    await abrirCaderno();
    expect(tem('Nada para hoje.')).toBe(true);
    expect(tem(/Próxima revisão/)).toBe(false);
    expect(botao('Baixar meus erros').disabled).toBe(false);
  });

  it.each([['a leitura falhou'], ['os dados do app não vieram']])('15b. %s: aviso, sem vazio e sem número', async (caso) => {
    dadosD();
    await abrirInicio();
    if (caso === 'a leitura falhou') h.semLeitura = true;
    else h.pronto = false;
    await irAoCaderno();
    expect(screen.queryByText(/Nada para hoje|Nenhum erro|Todos os erros|Números do caderno|Para revisar hoje/)).toBeNull();
    expect([botao('Treinar Apenas Questões Erradas').disabled, botao('Baixar meus erros').disabled]).toEqual([true, true]);
    if (caso === 'a leitura falhou') {
      expect(tem(/sem conexão/i)).toBe(true);
      expect(tem('Os erros aparecem quando a conexão voltar.')).toBe(true);
    }
  });

  it('16. a ordem dos blocos, os números que abrem e fecham, e cada botão pela sua conta', async () => {
    dadosD();
    await abrirCaderno();
    const tela = document.body.textContent!;
    const ordem = ['Para revisar hoje', 'Todos os erros · 8', 'Números do caderno', 'Treinar Apenas Questões Erradas', 'Baixar meus erros'];
    const lugares = ordem.map((t) => tela.indexOf(t));
    expect(lugares).toEqual([...lugares].sort((a, b) => a - b));
    expect(Math.min(...lugares)).toBeGreaterThan(0);
    expect(tela).not.toMatch(/Taxa de Recuperação|Total no Caderno|escritas por você/i);
    const abre = botao('Números do caderno');
    expect(abre.getAttribute('aria-expanded')).toBe('true');
    clicar(abre);
    expect(numeros()).toEqual([]);
    expect([botao('Treinar Apenas Questões Erradas').disabled, botao('Baixar meus erros').disabled]).toEqual([false, false]);
    cleanup();

    h.tentativas = [];
    h.caderno = [];
    dadosD('EY');
    window.history.replaceState(null, '', '/');
    sessionStorage.clear();
    await abrirCaderno();
    expect([botao('Treinar Apenas Questões Erradas').disabled, botao('Baixar meus erros').disabled]).toEqual([true, false]);
  });

  it('20. a exportação leva a agenda; "não resolvidas" tira as dominadas dela', async () => {
    dadosD();
    await abrirCaderno();
    clicar(botao('Baixar meus erros'));
    const janela = within(screen.getByRole('dialog', { name: 'Baixar meus erros' }));
    const idsNaJanela = () =>
      [...new Set(Array.from(limpo(screen.getByRole('dialog', { name: 'Baixar meus erros' })).matchAll(/Enunciado (\w)/g), (m) => m[1]))].join('');
    expect(idsNaJanela()).toBe('PCBGKE');
    expect(janela.getAllByText('Minha anotação:')).toHaveLength(1);
    clicar(janela.getByRole('checkbox', { name: 'Apenas não resolvidas' }));
    expect(idsNaJanela()).toBe('PCBGKEXY');
  });

  it('21. a janela do simulado diz o que o número dela conta', async () => {
    dadosD();
    await abrirInicio();
    clicar(document.getElementById('nav-questions')!);
    clicar(await screen.findByRole('button', { name: 'Criar Simulado Personalizado' }));
    const criador = await screen.findByRole('dialog', { name: /Criador de Simulados/ });
    expect(limpo(criador)).toContain('Questões cuja última resposta foi errada: 4.');
    expect(limpo(criador)).not.toMatch(/registradas no seu Caderno/);
  });
});

describe('HIGIA-11b — um erro aberto', () => {
  it('17. marcar e reabrir mudam a agenda; o botão que nada mudaria não aparece', async () => {
    dadosD();
    await abrirCaderno();
    await abrirErro('C');
    expect(tem('Volta hoje')).toBe(true);
    clicar(botao('Marcar como dominada'));
    await assentar();
    expect(linhasDeHoje()).toHaveLength(2);
    expect(numeros()[2]).toBe('3 dominadas (38%)');
    expect(tem('Dominada por você')).toBe(true);
    clicar(botao('Reabrir'));
    await assentar();
    expect(linhasDeHoje()).toHaveLength(3);
    expect(numeros()[2]).toBe('2 dominadas (25%)');

    await abrirErro('X');
    clicar(botao('Reabrir'));
    await assentar();
    expect(limpo(secaoDeHoje())).toContain('4 questões');
    expect(linhasDeHoje()[0]).toBe('Cirurgia Enunciado X');

    await abrirErro('K');
    expect(tem('Volta amanhã')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Marcar como dominada' })).toBeNull();
    expect(tem('Minha anotação')).toBe(false);
  });

  it.each([[false], [true]])('17b. dominada por 3 acertos, com a marca à mão = %s: sem "Reabrir"', async (marcada) => {
    dadosD();
    h.caderno = caderno().map((l) => (l.questionId === 'Y' ? { ...l, resolved: marcada } : l));
    await abrirCaderno();
    await abrirErro('Y');
    expect(tem('Dominada: você acertou 3 vezes no dia certo.')).toBe(true);
    expect(screen.queryByRole('button', { name: /Reabrir|Marcar como dominada/ })).toBeNull();
  });

  it('18. com um erro novo por cima, a anotação segue à vista, na conta e na exportação; apagar tira das três', async () => {
    dadosD();
    gravar('C', false, em(10));
    const [nova, velha] = caderno().filter((l) => l.questionId === 'C').map((l) => l.id);
    const notas = () => [nova, velha].map((id) => caderno().find((l) => l.id === id)!.userNotes);
    const naExportacao = () => {
      clicar(botao('Baixar meus erros'));
      const dialogo = within(screen.getByRole('dialog', { name: 'Baixar meus erros' }));
      const n = dialogo.queryAllByText('Minha anotação:').length;
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
      return n;
    };
    await abrirCaderno();
    await abrirErro('C');
    expect(tem('Nota da C')).toBe(true);
    expect([numeros()[3], naExportacao()]).toEqual(['1 com anotação', 1]);
    const escrever = async (texto: string) => {
      clicar(botao('Editar'));
      fireEvent.change(screen.getByRole('textbox', { name: 'Minha anotação' }), { target: { value: texto } });
      clicar(botao('Salvar Reflexão'));
      await assentar();
    };
    await escrever('Nota nova');
    expect(notas()).toEqual(['Nota nova', 'Nota da C']);
    expect(tem('Nota nova')).toBe(true);
    await escrever('');
    expect(notas()).toEqual(['', '']);
    expect(tem(/Nota (nova|da C)/)).toBe(false);
    expect(botao('Escrever')).toBeTruthy();
    expect([numeros()[3], naExportacao()]).toEqual(['0 com anotação', 0]);
  });

  it('19. o gabarito só é pedido ao abrir, uma vez; abre um por vez; a falha avisa só ali', async () => {
    dadosD();
    await abrirCaderno();
    expect(document.body.innerHTML).not.toMatch(/Comentario|Lembrete/);
    expect(h.getQuestionReview).toHaveBeenCalledTimes(0);
    await abrirErro('C');
    expect(h.getQuestionReview.mock.calls).toEqual([['C']]);
    expect([tem('Comentario de C'), tem('Lembrete de C')]).toEqual([true, true]);

    h.getQuestionReview.mockRejectedValue(new Error('Failed to fetch'));
    await abrirErro('G');
    expect(tem(/de C$/)).toBe(false);
    expect(tem('Volta amanhã')).toBe(true);
    const aberta = linhaDeTitulo('Ginecologia').closest('li')!;
    expect(limpo(aberta)).toMatch(/sem conexão/i);
    expect(screen.getAllByText(/sem conexão/i)).toHaveLength(1);
    expect(linhasDeHoje()).toHaveLength(3);
  });

  it('19b. o texto que a importação põe no lugar do comentário não aparece como se fosse da questão', async () => {
    dadosD();
    h.getQuestionReview.mockImplementation(async (id: string) => ({
      ...review(id, false),
      generalCommentary: 'Comentário cadastrado via Painel Administrativo.',
      highYieldSummary: 'Conceito chave adicionado pelo autor.',
    }));
    await abrirCaderno();
    await abrirErro('C');
    expect(document.body.textContent).not.toMatch(/Painel Administrativo|adicionado pelo autor|Comentário da questão|Para lembrar/);
  });

  it('os alvos do caderno, com o filtro e um erro abertos, e os da revisão têm 44 px', async () => {
    dadosD();
    await abrirCaderno();
    clicar(botao('Filtrar'));
    await abrirErro('C');
    clicar(botao('Editar'));
    const raiz = (await tituloDoCaderno()).parentElement!.parentElement!;
    expect(reguaDeAlvo(raiz)).toEqual([]);
    await comecar();
    await responder(true);
    // O cartão da questão não é desta parte.
    const daRevisao = reguaDeAlvo(screen.getByText('Revisão de hoje').closest('main') ?? document.body);
    expect(daRevisao.filter((a) => /Sair da revisão|Próxima questão/.test(a))).toEqual([]);
  });

  it('as telas novas usam as letras e as cores da régua', () => {
    const revisao = ['ErroAberto', 'FimDaRevisao', 'QuestaoAsCegas', 'RefazerQuestao', 'RevisaoDoDia'].map((n) => `src/components/revisao/${n}.tsx`);
    expect(reguaDeEstilo([...revisao, 'src/components/dashboard/IntegratedCadernoErros.tsx'])).toEqual([]);
  });
});
const linhaDeTitulo = (disciplina: string) =>
  todos().getAllByRole('button').find((b) => b.getAttribute('aria-expanded') === 'true' && limpo(b).includes(disciplina))!;

describe('HIGIA-11b — a revisão do dia', () => {
  it('3. as de hoje em sequência, a data de cada uma, e o fim com a próxima revisão', async () => {
    dadosD();
    await abrirCaderno();
    await comecar();
    expect([questaoNaTela(), contagem()]).toEqual(['P', 'Questão 1 de 3']);
    expect(screen.queryByRole('button', { name: /Próxima questão|Terminar/ })).toBeNull();
    await responder(true);
    expect(volta()).toBe('Ela volta a partir de 15/01, daqui a 5 dias.');
    await avancar();
    expect([questaoNaTela(), contagem()]).toEqual(['C', 'Questão 2 de 3']);
    await responder(true);
    expect(volta()).toBe('Ela volta a partir de 12/01, daqui a 2 dias.');
    await avancar();
    expect([questaoNaTela(), contagem()]).toEqual(['B', 'Questão 3 de 3']);
    await responder(false);
    expect(volta()).toBe('Ela volta a partir de amanhã.');
    await avancar('Terminar');
    await fim();
    expect(tem('2 certas e 1 errada')).toBe(true);
    expect(tem('Próxima revisão: amanhã, 3 questões.')).toBe(true);
    expect(tem(/na fila|aguardando/)).toBe(false);
    await voltarAoCaderno();
    expect(tem('Nada para hoje.')).toBe(true);
    expect(tem('Próxima revisão: amanhã, 3 questões.')).toBe(true);
  });

  it('4. tocar numa linha começa por ela e segue com todas as outras; refazer uma só não tem contagem nem fim', async () => {
    dadosD();
    await abrirCaderno();
    clicar(within(secaoDeHoje()).getByRole('button', { name: /Enunciado B/ }));
    await screen.findByText('Revisão de hoje');
    await assentar();
    const vistas: string[] = [];
    for (const nome of ['Próxima questão', 'Próxima questão', 'Terminar']) {
      vistas.push(`${questaoNaTela()} ${contagem()}`);
      await responder(true);
      await avancar(nome);
    }
    expect(vistas).toEqual(['B Questão 1 de 3', 'P Questão 2 de 3', 'C Questão 3 de 3']);
    await fim();
    await voltarAoCaderno();

    await abrirErro('G');
    clicar(botao('Refazer sem gabarito'));
    await screen.findByText('Refazer questão');
    await assentar();
    expect(contagem()).toBe('');
    await responder(true);
    await avancar('Terminar');
    await tituloDoCaderno();
    expect(tem('Revisão feita.')).toBe(false);
  });

  it('4b. sair no meio e começar de novo traz só o que falta; o navegador volta ao caderno', async () => {
    dadosD();
    await abrirCaderno();
    await comecar();
    await responder(true);
    clicar(botao('Sair da revisão'));
    await tituloDoCaderno();
    await assentar();
    expect(linhasDeHoje()).toHaveLength(2);
    await comecar();
    expect([questaoNaTela(), contagem()]).toEqual(['C', 'Questão 1 de 2']);
  });

  it('5. com 43 vencidas: 20 por dia, e a fila segue para amanhã', async () => {
    dados43();
    await abrirInicio();
    expect(noInicio()).toBe('20 erros para revisar hoje');
    await irAoCaderno();
    expect(linhasDeHoje()).toHaveLength(3);
    const FILA = 'Mais 23 na fila. Entram nos próximos dias, até 20 por dia.';
    expect(tem(FILA)).toBe(true);
    clicar(botao('Ver todas (20)'));
    expect(linhasDeHoje()).toHaveLength(20);
    expect(limpo(document.activeElement)).toContain('Enunciado Q04');
    await comecar();
    for (let n = 1; n <= 20; n++) {
      expect(contagem()).toBe(`Questão ${n} de 20`);
      await responder(true);
      await avancar(n < 20 ? 'Próxima questão' : 'Terminar');
    }
    await fim();
    const PROXIMA = 'Próxima revisão: amanhã, 20 questões.';
    expect([tem('20 certas'), tem('Ainda há 23 na fila.'), tem(PROXIMA)]).toEqual([true, true, true]);
    await voltarAoCaderno();
    expect([tem('Nada para hoje.'), tem(FILA), tem(PROXIMA)]).toEqual([true, true, true]);
  });

  it('6. as que esperam correção saem de hoje depois do corte, e a vaga não é reposta', async () => {
    const ids = dados43();
    h.ops = ids.slice(0, 5).map(pendente);
    await abrirInicio();
    expect(noInicio()).toBe('15 erros para revisar hoje');
    await irAoCaderno();
    expect(limpo(secaoDeHoje())).toContain('15 questões');
    expect(botao('Ver todas (15)')).toBeTruthy();
    expect(tem(/^Mais 23 na fila/)).toBe(true);
    expect(screen.getByRole('heading', { name: 'Todos os erros · 43' })).toBeTruthy();
    expect(todos().getAllByText('Aguardando correção')).toHaveLength(5);
    expect(linhas()[0]).toBe('Cardiologia Aguardando correção Enunciado Q01 Motivo: não informado');

    await filaMuda(ids.slice(0, 20).map(pendente));
    expect(tem('Nada para hoje.')).toBe(true);
    expect(tem('Próxima revisão: amanhã, 20 questões.')).toBe(true);
    // Recusada de vez, volta.
    await filaMuda(ids.slice(0, 20).map((id) => ({ ...pendente(id), lastError: { kind: 'validation', message: '' } }) as SyncOp));
    expect(limpo(secaoDeHoje())).toContain('20 questões');
  });

  it('10. às cegas: nada da resposta antiga é pedido nem chega à página, nem em P nem em C', async () => {
    const paginas: string[][] = [];
    for (const antiga of ['A', 'D']) {
      cleanup();
      h.tentativas = [];
      h.caderno = [];
      h.marcadaAntes = antiga;
      dadosD();
      window.history.replaceState(null, '', '/');
      sessionStorage.clear();
      await abrirCaderno();
      const pagina = () => document.body.innerHTML.replace(/_r_\w+_|«\w+»|:r\w+:/g, 'ID');
      const zero = (o: string) => {
        const n = [h.getAnswers, h.getQuestionReview, h.getMyReaction].map((f) => f.mock.calls.length);
        expect([o, ...n]).toEqual([o, 0, 0, 0]);
        expect(document.body.textContent).not.toMatch(/Comentario|Lembrete|Nota da C|Sua resposta|Resposta correta|Por que a sua|chute de antes/);
      };
      const zerar = () => [h.getAnswers, h.getQuestionReview, h.getMyReaction].forEach((f) => f.mockClear());
      zerar();
      await comecar();
      zero('P');
      const destaVez = [pagina()];
      await responder(true);
      zerar();
      await avancar();
      expect(questaoNaTela()).toBe('C');
      zero('C');
      destaVez.push(pagina());
      paginas.push(destaVez);
    }
    expect(paginas[1]).toEqual(paginas[0]);
  });

  it('11. cada questão começa do zero, do topo e com o foco nela', async () => {
    dadosD();
    await abrirCaderno();
    await comecar();
    clicar(within(alternativa('D')).getByTitle('Riscar alternativa'));
    await responder(true, true);
    scrollTo.mockClear();
    await avancar();
    expect(questaoNaTela()).toBe('C');
    expect(screen.queryByTitle('Restaurar alternativa')).toBeNull();
    expect((screen.getByRole('checkbox', { name: 'Foi no chute' }) as HTMLInputElement).checked).toBe(false);
    expect(document.querySelectorAll('[role="button"][aria-pressed="true"]')).toHaveLength(0);
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
    const grupo = screen.getByRole('group', { name: 'Questão 2 de 3' });
    expect(document.activeElement).toBe(grupo);
    expect(limpo(grupo)).toContain('Enunciado C');
  });

  it('12. sem rede em C: segue, o fim a conta à parte, e a correção a agenda', async () => {
    dadosD();
    h.envio = { C: 'sem rede' };
    await abrirCaderno();
    await comecar();
    await responder(true);
    await avancar();
    await responder(true);
    expect(tem('Correção pendente')).toBe(true);
    expect(volta()).toBe('');
    await avancar();
    await responder(false);
    await avancar('Terminar');
    await fim();
    expect([tem('1 certa e 1 errada'), tem('1 aguardando correção'), tem('Próxima revisão: amanhã, 3 questões.')]).toEqual([true, true, true]);
    await voltarAoCaderno();
    expect(tem('Nada para hoje.')).toBe(true);
    expect(linhas()[0]).toBe('Cardiologia Aguardando correção Enunciado C Motivo: não informado');
    clicar(botao('Voltar ao Início'));
    await screen.findByRole('heading', { name: 'Início', level: 1 });
    await assentar();
    expect(noInicio()).toBe('Nenhum erro para revisar hoje.');
    await irAoCaderno();
    outraAba('C');
    await filaMuda([]);
    expect(linhas()).toContain('Cardiologia Em 2 dias Enunciado C Motivo: não informado');
  });

  it('12b. a correção que chega no fim entra na conta', async () => {
    dadosD();
    h.envio = { C: 'sem rede' };
    await abrirCaderno();
    await comecar();
    await responder(true);
    await avancar();
    await responder(false);
    await avancar();
    await responder(false);
    await avancar('Terminar');
    await fim();
    outraAba('C', false);
    await filaMuda([]);
    expect(tem('1 certa e 2 erradas')).toBe(true);
    expect(tem(/aguardando/)).toBe(false);
  });

  it.each([[0], [5]])('13. outra aba responde C (relógio do servidor %s min atrás): é pulada', async (atraso) => {
    dadosD();
    h.atraso = atraso;
    await abrirCaderno();
    await comecar();
    outraAba('C');
    await responder(true);
    await avancar();
    expect([questaoNaTela(), contagem()]).toEqual(['B', 'Questão 2 de 2']);
  });

  it.each([[0], [5]])('13b. outra aba responde P e C, e esta volta a aparecer (%s min atrás): vai a B', async (atraso) => {
    dadosD();
    h.atraso = atraso;
    await abrirCaderno();
    await comecar();
    outraAba('P');
    outraAba('C');
    await voltarAAba();
    expect([questaoNaTela(), contagem()]).toEqual(['B', 'Questão 1 de 1']);
  });

  it('13c. a confirmada aqui não conta como de outra aba; com todas respondidas fora, o fim não tem contagem', async () => {
    dadosD();
    await abrirCaderno();
    await comecar();
    await responder(true);
    await voltarAAba();
    expect([questaoNaTela(), contagem()]).toEqual(['P', 'Questão 1 de 3']);
    expect(volta()).toContain('15/01');
    cleanup();

    h.tentativas = [];
    h.caderno = [];
    dadosD();
    window.history.replaceState(null, '', '/');
    sessionStorage.clear();
    await abrirCaderno();
    await comecar();
    for (const id of 'PCB') outraAba(id);
    await voltarAAba();
    await fim();
    expect(tem(/certas?|erradas?/)).toBe(false);
  });

  it('13d. a releitura que falha segue com a lista que tem', async () => {
    dadosD();
    await abrirCaderno();
    await comecar();
    outraAba('C');
    await responder(true);
    h.semLeitura = true;
    await avancar();
    expect([questaoNaTela(), contagem()]).toEqual(['C', 'Questão 2 de 3']);
  });

  it('14. C sai do ar no meio: aviso, segue, e não conta como certa nem errada', async () => {
    dadosD();
    await abrirCaderno();
    await comecar();
    h.questions = (h.questions as Question[]).filter((q) => q.id !== 'C');
    h.envio = { C: 'recusa' };
    await responder(true);
    await avancar();
    await responder(true);
    expect(tem('Não foi possível confirmar a resposta. Revise a alternativa e tente novamente.')).toBe(true);
    await avancar();
    await responder(false);
    await avancar('Terminar');
    await fim();
    expect(tem('1 certa e 1 errada')).toBe(true);
    expect(tem(/aguardando/)).toBe(false);
  });

  it('22. a revisão atravessa a meia-noite: a lista é a do começo, e a data conta do dia da resposta', async () => {
    dadosD();
    vi.setSystemTime(new Date('2027-01-11T02:50:00.000Z'));
    await abrirCaderno();
    await comecar();
    vi.setSystemTime(new Date('2027-01-11T02:55:00.000Z'));
    await responder(true);
    vi.setSystemTime(new Date('2027-01-11T03:10:00.000Z'));
    await avancar();
    await responder(true);
    expect(volta()).toBe('Ela volta a partir de 13/01, daqui a 2 dias.');
    await avancar();
    expect([questaoNaTela(), contagem()]).toEqual(['B', 'Questão 3 de 3']);
    clicar(botao('Sair da revisão'));
    await tituloDoCaderno();
    await assentar();
    expect(linhas()).toContain('Cardiologia Em 2 dias Enunciado C Motivo: não informado');
    expect(linhas()).toContain('Medicina Preventiva Em 4 dias Enunciado P Motivo: não informado');
  });
});

describe('HIGIA-11b — a meia-noite com o app à vista, e o voltar do navegador', () => {
  /** 23:59 de 10/01; o relógio anda junto com o de verdade até `virarODia`. */
  const as2359 = () => {
    vi.useRealTimers();
    vi.useFakeTimers({
      toFake: ['Date', 'setTimeout', 'clearTimeout'],
      now: new Date('2027-01-11T02:59:00.000Z'),
      shouldAdvanceTime: true,
    });
  };
  const virarODia = async () => {
    await act(async () => void (await vi.advanceTimersByTimeAsync(120_000)));
    expect(new Date().getDate()).toBe(11);
  };

  it('C2. o número do Início e os rótulos do caderno viram sozinhos, sem reler nada', async () => {
    dadosD();
    as2359();
    await abrirInicio();
    expect(noInicio()).toBe('3 erros para revisar hoje');
    await virarODia();
    expect(noInicio()).toBe('5 erros para revisar hoje');
    cleanup();

    as2359();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/');
    await abrirCaderno();
    expect(linhasDeHoje()).toHaveLength(3);
    expect(linhas()).toContain('Pediatria Em 2 dias Enunciado E Motivo: não informado');
    const leituras = h.getAttempts.mock.calls.length;
    await virarODia();
    expect(limpo(secaoDeHoje())).toContain('5 questões');
    expect(linhas()).toContain('Ginecologia Hoje Enunciado G Motivo: não informado');
    expect(linhas()).toContain('Pediatria Amanhã Enunciado E Motivo: não informado');
    expect(h.getAttempts.mock.calls.length).toBe(leituras);
  });

  it('C2b. no meio da revisão, virar o dia não troca a lista nem a questão na tela', async () => {
    dadosD();
    as2359();
    await abrirCaderno();
    await comecar();
    await responder(true);
    await avancar();
    clicar(alternativa('D'));
    await virarODia();
    expect([questaoNaTela(), contagem()]).toEqual(['C', 'Questão 2 de 3']);
    expect(alternativa('D').getAttribute('aria-pressed')).toBe('true');
    await responder(true);
    await avancar();
    expect([questaoNaTela(), contagem()]).toEqual(['B', 'Questão 3 de 3']);
  });

  it('C3. voltar do navegador no meio da revisão leva ao caderno, no topo, de uma vez', async () => {
    dadosD();
    await abrirCaderno();
    const quadros = () =>
      act(async () => {
        for (let i = 0; i < 5; i++) await new Promise((r) => requestAnimationFrame(() => r(null)));
      });
    const rolagem = vi.spyOn(window, 'scrollY', 'get').mockReturnValue(700);
    await quadros();
    fireEvent.scroll(window);
    await quadros();
    await comecar();
    await responder(true);
    await avancar();
    expect(contagem()).toBe('Questão 2 de 3');
    scrollTo.mockClear();
    const voltar = () =>
      act(async () => {
        const chegou = new Promise((r) => window.addEventListener('popstate', r, { once: true }));
        window.history.back();
        await chegou;
        await new Promise((r) => setTimeout(r, 30));
      });
    await voltar();
    await tituloDoCaderno();
    await quadros();
    expect(tem('Revisão de hoje')).toBe(false);
    expect(window.location.hash).toBe('#/errors');
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
    expect(linhasDeHoje()).toHaveLength(2);
    // A revisão não ficou no caminho: o voltar seguinte já sai do caderno.
    await voltar();
    await screen.findByRole('heading', { name: 'Início', level: 1 });
    rolagem.mockRestore();
  });
});

describe('HIGIA-11b — em Questões', () => {
  it('8. a linha usa o que o servidor tem na hora da resposta, não o que a tela leu ao abrir', async () => {
    h.questions = [questao('W', 'Cardiologia')];
    await abrirInicio();
    clicar(document.getElementById('nav-questions')!);
    await screen.findByText('Enunciado W');
    await assentar();
    gravar('W', false, em(9));
    await responder(true);
    await waitFor(() => expect(volta()).toBe('Ela volta a partir de 12/01, daqui a 2 dias.'));
  });
});
