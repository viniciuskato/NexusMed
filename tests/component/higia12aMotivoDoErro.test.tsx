import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Question, QuestionReviewResult, SimuladoConfig } from '../../src/types';
import { reguaDeAlvo } from '../helpers/reguaDeAlvo';

// HIGIA-12a — a pessoa diz por que errou, se quiser. QuestionCard, SimuladoSession, a tela de refazer, o caderno e o
// repositório do caderno reais; o Supabase do caderno é falso e guarda o que foi enviado a ele.

interface Linha {
  id: string;
  question_id: string;
  created_at: string;
  error_reason: string;
  informed_reason: string | null;
  user_notes: string;
  resolved: boolean;
  selected_option_id: string;
  correct_option_id: string;
}

const h = vi.hoisted(() => ({
  linhas: [] as Record<string, unknown>[],
  /** Os UPDATE que chegaram ao servidor, na ordem. */
  envios: [] as { onde: [string, unknown][]; patch: Record<string, unknown> }[],
  falha: null as null | 'recusa' | 'zero' | 'rede',
  /** Com uma promessa aqui, o UPDATE espera por ela antes de responder. */
  porta: null as null | Promise<void>,
  /** Com uma promessa aqui, a leitura do caderno tira o retrato e espera por ela para entregar. */
  portaDaLeitura: null as null | Promise<void>,
  recordAnswer: vi.fn(),
  getQuestionReview: vi.fn(),
  respostas: {} as Record<string, unknown>,
  tentativas: [] as unknown[],
  salvar: vi.fn(),
  ouvintes: new Map<string, (c: unknown) => void>(),
}));

vi.mock('../../src/lib/supabaseClient', () => {
  function consulta(tabela: string) {
    const q = {
      onde: [] as [string, unknown][],
      ordens: [] as [string, boolean][],
      limite: Infinity,
      faixa: null as [number, number] | null,
      patch: null as Record<string, unknown> | null,
    };
    const executar = async () => {
      if (tabela === 'question_options') {
        const ids = h.linhas.flatMap((l) => [l.selected_option_id, l.correct_option_id]) as string[];
        return { data: [...new Set(ids)].map((id) => ({ id, letter: id.slice(-1) })), error: null };
      }
      if (h.falha === 'rede') return { data: null, error: { message: 'TypeError: Failed to fetch' } };
      let linhas = h.linhas.filter((l) => q.onde.every(([coluna, valor]) => l[coluna] === valor));
      if (q.patch) {
        h.envios.push({ onde: q.onde, patch: q.patch });
        const { falha } = h;
        if (h.porta) await h.porta;
        if (falha === 'recusa') return { data: null, error: { code: '23514', message: 'violates check constraint' } };
        if (falha === 'zero') return { data: [], error: null };
        for (const linha of linhas) Object.assign(linha, q.patch);
        return { data: linhas.map((l) => ({ id: l.id })), error: null };
      }
      for (const [coluna, crescente] of [...q.ordens].reverse()) {
        linhas = [...linhas].sort((a, b) => String(a[coluna]).localeCompare(String(b[coluna])) * (crescente ? 1 : -1));
      }
      if (q.faixa) linhas = linhas.slice(q.faixa[0], q.faixa[1] + 1);
      const data = linhas.slice(0, q.limite).map((l) => ({ ...l }));
      if (q.faixa && h.portaDaLeitura) await h.portaDaLeitura;
      return { data, error: null };
    };
    const cadeia = {
      select: () => cadeia,
      update: (patch: Record<string, unknown>) => ((q.patch = patch), cadeia),
      eq: (coluna: string, valor: unknown) => (q.onde.push([coluna, valor]), cadeia),
      in: () => cadeia,
      order: (coluna: string, o?: { ascending?: boolean }) => (q.ordens.push([coluna, o?.ascending ?? true]), cadeia),
      limit: (n: number) => ((q.limite = n), cadeia),
      range: (de: number, ate: number) => ((q.faixa = [de, ate]), cadeia),
      then: (ok: (v: unknown) => unknown, erro: (e: unknown) => unknown) => executar().then(ok, erro),
    };
    return cadeia;
  }
  return {
    isSupabaseConfigured: true,
    supabase: {
      from: consulta,
      auth: {
        getSession: async () => ({ data: { session: { user: { id: 'user-test' } } } }),
        getUser: async () => ({ data: { user: { id: 'user-test' } } }),
      },
      rpc: async () => ({ data: null, error: null }),
    },
  };
});
vi.mock('../../src/repositories/AnswersRepository', () => ({
  answersRepository: {
    recordAnswer: (...args: unknown[]) => h.recordAnswer(...args),
    getAnswers: async () => ({ ...h.respostas }),
    getAttempts: async () => [...h.tentativas],
    subscribeToCorrection: (id: string, ouvinte: (c: unknown) => void) => {
      h.ouvintes.set(id, ouvinte);
      return () => h.ouvintes.delete(id);
    },
  },
}));
vi.mock('../../src/repositories/QuestionsRepository', () => ({
  questionsRepository: {
    getQuestions: async () => [],
    getQuestionReview: (id: string) => h.getQuestionReview(id),
  },
}));
vi.mock('../../src/repositories/BookmarksRepository', () => ({
  bookmarksRepository: {
    getBookmarks: async () => ({ questions: [], compendiums: [], flashcards: [] }),
    setBookmark: async () => true,
  },
}));
vi.mock('../../src/repositories/QuestionReactionsRepository', () => ({
  questionReactionsRepository: { getMyReaction: async () => null, setReaction: async () => {}, removeReaction: async () => {} },
}));
vi.mock('../../src/repositories/QuestionSealRepository', () => ({ questionSealsRepository: { getSeal: async () => null } }));
vi.mock('../../src/repositories/SimuladosRepository', () => ({
  simuladosRepository: {
    saveSimuladoSession: () => h.salvar(),
    subscribeToResult: () => () => undefined,
  },
}));
vi.mock('../../src/components/feedback/ContextualFeedbackPopover', () => ({
  ContextualFeedbackPopover: ({ label }: { label: string }) => <button type="button">{label}</button>,
}));
vi.mock('../../src/services/storage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/services/storage')>()),
  getStorageUser: () => 'user-test',
}));
vi.mock('canvas-confetti', () => ({ default: vi.fn() }));

// A fila de envio real: é por ela que a anotação e "dominada" chegam ao servidor.
(await import('../../src/services/syncHandlers')).registerSyncHandlers();
const { flush } = await import('../../src/services/syncQueue');
const { QuestionCard } = await import('../../src/components/questions/QuestionCard');
const { SimuladoSession } = await import('../../src/components/questions/SimuladoSession');
const { RefazerQuestao } = await import('../../src/components/revisao/RefazerQuestao');
const { IntegratedCadernoErros } = await import('../../src/components/dashboard/IntegratedCadernoErros');

vi.setConfig({ testTimeout: 30_000 });

const LETRAS = ['A', 'B', 'C', 'D'];
const PERGUNTA = 'Por que você errou? (opcional)';
const FALHA = 'Não deu para guardar o motivo. Tente de novo.';
const AMANHA = 'Ela volta a partir de amanhã.';
const CADERNO = 'Esta questão foi para o seu caderno de erros.';

const questao = (id = 'q') =>
  ({
    id,
    disciplineId: 'd',
    themeId: 't',
    compendiumRefId: '',
    cycle: 'clinico',
    difficulty: 'medio',
    institution: 'USP',
    year: 2024,
    clinicalVignette: '',
    questionStem: `Enunciado ${id}`,
    options: LETRAS.map((letter) => ({ letter, text: `Alternativa ${letter}`, explanation: '' })),
    generalCommentary: '',
    highYieldSummary: '',
    tags: [],
  }) as unknown as Question;

const review = (marcada: string): QuestionReviewResult => ({
  isCorrect: marcada === 'B',
  correctOptionId: 'id-B',
  generalCommentary: 'COMENT',
  highYieldSummary: 'RESUMO',
  options: LETRAS.map((letter) => ({
    optionId: `id-${letter}`,
    letter,
    isCorrect: letter === 'B',
    explanation: `EXP-${letter}`,
  })),
  references: [],
});

const entrada = (id: string, questionId: string, informed: string | null, extra: Partial<Linha> = {}) =>
  ({
    id,
    question_id: questionId,
    created_at: '2026-12-01T10:00:00.000Z',
    error_reason: 'lacuna_teorica',
    informed_reason: informed,
    user_notes: '',
    resolved: false,
    selected_option_id: 'opt-A',
    correct_option_id: 'opt-B',
    ...extra,
  }) as unknown as Record<string, unknown>;

const confirmada = (marcada: string, id = 'q') => ({
  status: 'confirmed' as const,
  clientOpId: `local-${id}`,
  serverClientOpId: `op-${id}`,
  review: review(marcada),
});
const pendente = (id = 'q') => ({ status: 'pending' as const, clientOpId: `local-${id}`, serverClientOpId: `op-${id}` });

const assentar = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
const alternativa = (letra: string) =>
  screen.getByText(`Alternativa ${letra}`, { selector: 'span' }).closest('[role="button"]') as HTMLElement;
const grupo = (nome: string = PERGUNTA) => screen.queryByRole('group', { name: nome });
const botao = (nome: string, doGrupo: string = PERGUNTA) =>
  within(screen.getByRole('group', { name: doGrupo })).getByRole('button', { name: nome }) as HTMLButtonElement;
const marcados = (doGrupo: string = PERGUNTA) =>
  within(screen.getByRole('group', { name: doGrupo }))
    .getAllByRole('button')
    .map((b) => `${b.textContent}:${b.getAttribute('aria-pressed')}`);
const NADA_MARCADO = ['Não sabia:false', 'Confundi:false', 'Li rápido:false'];
async function tocar(nome: string, doGrupo: string = PERGUNTA) {
  fireEvent.click(botao(nome, doGrupo));
  await assentar();
}
async function confirmar(letra: string) {
  fireEvent.click(alternativa(letra));
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar Resposta' }));
  await assentar();
}
function segurar() {
  let soltar!: () => void;
  h.porta = new Promise<void>((resolve) => (soltar = resolve));
  return async () => {
    h.porta = null;
    await act(async () => soltar());
    await assentar();
  };
}
function segurarLeitura() {
  let soltar!: () => void;
  h.portaDaLeitura = new Promise<void>((resolve) => (soltar = resolve));
  return async () => {
    h.portaDaLeitura = null;
    await act(async () => soltar());
    await assentar();
  };
}
const antesDe = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
const envioDoMotivo = (id: string, informed_reason: string | null) => ({ onde: [['id', id]], patch: { informed_reason } });

beforeEach(() => {
  localStorage.clear();
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  h.linhas = [
    // Duas entradas da mesma questão, a velha primeiro: a que vale é a nova.
    entrada('velha', 'q', null, { created_at: '2026-11-01T10:00:00.000Z' }),
    entrada('nova', 'q', null),
  ];
  h.envios = [];
  h.falha = null;
  h.porta = null;
  h.portaDaLeitura = null;
  h.respostas = {};
  h.tentativas = [];
  h.ouvintes.clear();
  h.getQuestionReview.mockReset();
  h.recordAnswer.mockReset().mockImplementation(async ({ questionId, selectedOption }) => confirmada(selectedOption, questionId));
  h.salvar
    .mockReset()
    .mockResolvedValue({ status: 'confirmed', clientOpId: 'sim-op', result: { score: 0, correctCount: 0, totalCount: 3 } });
});
afterEach(cleanup);

const EM_BRANCO = { answer: null, bookmarked: false, reaction: null, known: true };
async function abrirCartao(extra: Partial<React.ComponentProps<typeof QuestionCard>> = {}) {
  render(<QuestionCard question={questao()} onOpenCompendium={() => {}} hydrated={EM_BRANCO} {...extra} />);
  await assentar();
}
async function errar() {
  await abrirCartao();
  await confirmar('A');
}

describe('HIGIA-12a — a pergunta na questão', () => {
  it('2. "(opcional)", nada marcado; um toque grava só o motivo, na entrada mais recente', async () => {
    await errar();

    expect(grupo()).toBeTruthy();
    expect(marcados()).toEqual(NADA_MARCADO);
    await tocar('Confundi');

    expect(h.envios).toEqual([envioDoMotivo('nova', 'confundi')]);
    expect(marcados()).toEqual(['Não sabia:false', 'Confundi:true', 'Li rápido:false']);
    expect(h.linhas.map((l) => l.informed_reason)).toEqual([null, 'confundi']);
  });

  it('3. tocar no mesmo tira; tocar em outro troca', async () => {
    await errar();
    await tocar('Confundi');
    await tocar('Confundi');
    expect(marcados()).toEqual(NADA_MARCADO);
    await tocar('Não sabia');
    await tocar('Li rápido');

    expect(h.envios.map((e) => e.patch.informed_reason)).toEqual(['confundi', null, 'nao_sabia', 'li_rapido']);
    expect(marcados()).toEqual(['Não sabia:false', 'Confundi:false', 'Li rápido:true']);
  });

  it('4. e 13. dois toques seguidos, com o envio sem resposta: um envio; os três travados e nada marcado antes dela', async () => {
    await errar();
    const soltar = segurar();
    const confundi = botao('Confundi');
    fireEvent.click(confundi);
    fireEvent.click(confundi);
    await assentar();
    fireEvent.click(botao('Li rápido'));
    await assentar();

    expect(h.envios).toEqual([envioDoMotivo('nova', 'confundi')]);
    expect(marcados()).toEqual(NADA_MARCADO);
    expect(['Não sabia', 'Confundi', 'Li rápido'].map((n) => botao(n).getAttribute('aria-disabled'))).toEqual([
      'true',
      'true',
      'true',
    ]);
    await soltar();

    expect(h.envios).toHaveLength(1);
    expect(marcados()).toEqual(['Não sabia:false', 'Confundi:true', 'Li rápido:false']);
    expect(botao('Li rápido').getAttribute('aria-disabled')).toBeNull();
  });

  it.each(['recusa', 'zero', 'rede'] as const)('5. envio com falha (%s): o aviso, e os botões como antes', async (falha) => {
    await errar();
    await tocar('Confundi');
    h.falha = falha;
    await tocar('Li rápido');

    expect(screen.getByRole('alert').textContent).toBe(FALHA);
    expect(marcados()).toEqual(['Não sabia:false', 'Confundi:true', 'Li rápido:false']);
    h.falha = null;
    await tocar('Li rápido');
    expect(screen.queryByText(FALHA)).toBeNull();
    expect(marcados()).toEqual(['Não sabia:false', 'Confundi:false', 'Li rápido:true']);
  });

  it('5. a entrada ainda não achada: o aviso, e nada marcado', async () => {
    h.linhas = [];
    await errar();
    await tocar('Confundi');

    expect(screen.getByRole('alert').textContent).toBe(FALHA);
    expect(h.envios).toEqual([]);
    expect(marcados()).toEqual(NADA_MARCADO);
  });

  it('6. depois dos quadros e antes de quando volta, fora da área de anúncio; "Próxima" não espera', async () => {
    await errar();

    const certa = screen.getByText('Por que esta é a certa').closest('[data-quadro]')!;
    expect(antesDe(certa, grupo()!)).toBe(true);
    expect(antesDe(grupo()!, screen.getByText(AMANHA))).toBe(true);
    const area = document.querySelector('#question-q [aria-live="polite"]')!;
    expect(area.contains(grupo())).toBe(false);
    expect(reguaDeAlvo(grupo()!)).toEqual([]);
  });

  it('6. revisão do dia, na tela de refazer: a pergunta aparece no mesmo lugar', async () => {
    render(
      <RefazerQuestao
        questao={questao()}
        disciplines={[]}
        themes={[]}
        compendiums={[]}
        onOpenCompendium={() => {}}
        onConfirmada={() => {}}
        onVoltar={() => {}}
      />
    );
    await assentar();
    await confirmar('A');

    expect(antesDe(screen.getByText('Por que esta é a certa'), grupo()!)).toBe(true);
    expect(antesDe(grupo()!, screen.getByText(AMANHA))).toBe(true);
  });

  it('6. correção pendente que vira errada com o cartão aberto: sem antes, com depois', async () => {
    h.recordAnswer.mockResolvedValue(pendente());
    await errar();
    expect(grupo()).toBeNull();

    await act(async () => h.ouvintes.get('local-q')!({ status: 'confirmed', review: review('A') }));
    await assentar();
    expect(grupo()).toBeTruthy();
  });

  it('6. gabarito mudado depois da resposta: sem pergunta, e o motivo do erro antigo fica', async () => {
    h.linhas = [entrada('antiga', 'q', 'nao_sabia')];
    // Gravada como certa, e o gabarito de hoje dá a marcada como errada: este "erro" não tem entrada no caderno.
    h.recordAnswer.mockResolvedValue({ ...confirmada('A'), review: { ...review('A'), isCorrect: true } });
    await errar();

    expect(screen.getByText('Por que a sua está errada')).toBeTruthy();
    expect(grupo()).toBeNull();
    expect(h.envios).toEqual([]);
    expect(h.linhas.map((l) => l.informed_reason)).toEqual(['nao_sabia']);
  });

  it('6. acerto: sem', async () => {
    await abrirCartao();
    await confirmar('B');

    expect(screen.getByText('Resposta correta')).toBeTruthy();
    expect(grupo()).toBeNull();
  });

  it('6. acerto no chute: sem; erro no chute: com', async () => {
    await abrirCartao();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Foi no chute' }));
    await confirmar('B');
    expect(grupo()).toBeNull();
    cleanup();

    await abrirCartao();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Foi no chute' }));
    await confirmar('A');
    expect(grupo()).toBeTruthy();
  });

  it('6. questão reaberta, já respondida errada: sem', async () => {
    h.getQuestionReview.mockResolvedValue(review('A'));
    await abrirCartao({
      hydrated: {
        answer: { questionId: 'q', selectedOption: 'A', isCorrect: false, timestamp: '2026-12-01T00:00:00Z' } as never,
        bookmarked: false,
        reaction: null,
        known: true,
      },
    });

    expect(screen.getByText('Por que a sua está errada')).toBeTruthy();
    expect(grupo()).toBeNull();
  });
});

async function abrirSimulado(isExamMode: boolean) {
  const questoes = [questao('q1'), questao('q2'), questao('q3')];
  h.linhas = [entrada('e1', 'q1', null), entrada('e2', 'q2', null)];
  render(
    <SimuladoSession
      config={
        {
          id: 'sim', name: 'Simulado', disciplineIds: [], themeIds: [], difficulties: [], cycles: [],
          onlyMistakes: false, questionCount: 3, timeLimitMinutes: 30, isExamMode,
        } as SimuladoConfig
      }
      questions={questoes}
      eligibleCount={3}
      disciplines={[]}
      themes={[]}
      onFinishSession={vi.fn()}
      onOpenCompendium={vi.fn()}
    />
  );
  await assentar();
}
async function irPara(n: number) {
  fireEvent.click(screen.getByRole('button', { name: String(n) }));
  await assentar();
  expect(screen.getByText(`Enunciado q${n}`)).toBeTruthy();
}
async function terminar() {
  fireEvent.click(screen.getByRole('button', { name: /Concluir Sessão|Finalizar Prova/ }));
  await assentar();
}
const resultadoNaTela = () => screen.getByText('Por que a sua está errada');
async function chegar(id: string) {
  await act(async () => h.ouvintes.get(`local-${id}`)!({ status: 'confirmed', review: review('A') }));
  await assentar();
}

describe('HIGIA-12a — no simulado', () => {
  it('7. Modo Estudos: só na visita em que a correção chegou, e concluir tira na hora', async () => {
    // Sem a Hígia, o erro traz a frase do caderno, e a pergunta vem antes dela.
    localStorage.setItem('synapse_ui_mostrar_higia_v1', 'false');
    await abrirSimulado(false);
    await confirmar('A');
    expect(antesDe(grupo()!, screen.getByText(CADERNO))).toBe(true);
    await tocar('Confundi');

    await irPara(2);
    await irPara(1);
    expect(resultadoNaTela()).toBeTruthy();
    expect(grupo()).toBeNull();

    await irPara(2);
    await confirmar('A');
    expect(marcados()).toEqual(NADA_MARCADO);
    // A gravação da sessão ainda sem resposta: a pergunta já saiu.
    let gravou!: (v: unknown) => void;
    h.salvar.mockReturnValue(new Promise((r) => (gravou = r)));
    await terminar();
    expect(screen.getByText('Gravando…')).toBeTruthy();
    expect(grupo()).toBeNull();
    await act(async () =>
      gravou({ status: 'confirmed', clientOpId: 'sim-op', result: { score: 0, correctCount: 0, totalCount: 3 } })
    );
    await assentar();

    expect(screen.getByRole('heading', { name: 'Resultado do Simulado' })).toBeTruthy();
    await irPara(1);
    expect(grupo()).toBeNull();
    await irPara(2);
    expect(resultadoNaTela()).toBeTruthy();
    expect(grupo()).toBeNull();
  });

  it('7. pendente cuja correção chega com outra questão na tela: sem, ao voltar', async () => {
    h.recordAnswer.mockResolvedValue(pendente('q1'));
    await abrirSimulado(false);
    await confirmar('A');
    await irPara(2);
    await chegar('q1');
    await irPara(1);

    expect(resultadoNaTela()).toBeTruthy();
    expect(grupo()).toBeNull();
  });

  it('7. pendente cuja correção chega com o cartão nela: com', async () => {
    h.recordAnswer.mockResolvedValue(pendente('q1'));
    await abrirSimulado(false);
    await confirmar('A');
    expect(grupo()).toBeNull();
    await chegar('q1');

    expect(grupo()).toBeTruthy();
  });

  it('7. pendente que chega depois de concluir o Modo Estudos: sem', async () => {
    h.recordAnswer.mockResolvedValue(pendente('q1'));
    await abrirSimulado(false);
    await confirmar('A');
    await terminar();
    await chegar('q1');

    expect(resultadoNaTela()).toBeTruthy();
    expect(grupo()).toBeNull();
  });

  it('7. Modo Prova: nem em andamento, nem finalizada', async () => {
    await abrirSimulado(true);
    fireEvent.click(alternativa('A'));
    expect(grupo()).toBeNull();
    await terminar();

    expect(resultadoNaTela()).toBeTruthy();
    expect(grupo()).toBeNull();
  });

  it('7. Modo Prova: correção que chega depois do fim: sem', async () => {
    h.recordAnswer.mockResolvedValue(pendente('q1'));
    await abrirSimulado(true);
    fireEvent.click(alternativa('A'));
    await terminar();
    await chegar('q1');

    expect(resultadoNaTela()).toBeTruthy();
    expect(grupo()).toBeNull();
  });

  it('8. gravação lenta e ida à próxima: a nova abre sem marca, e a resposta que chega não a marca', async () => {
    await abrirSimulado(false);
    await confirmar('A');
    const soltar = segurar();
    fireEvent.click(botao('Confundi'));
    await assentar();
    await irPara(2);
    await confirmar('A');
    expect(marcados()).toEqual(NADA_MARCADO);
    expect(botao('Confundi').getAttribute('aria-disabled')).toBeNull();
    await soltar();

    expect(marcados()).toEqual(NADA_MARCADO);
    expect(h.envios).toEqual([envioDoMotivo('e1', 'confundi')]);
  });
});

// ── O caderno ──

const errada = (questionId: string) => ({
  questionId,
  isCorrect: false,
  timestamp: '2026-12-01T10:00:00.000Z',
});
const chute = (questionId: string) => ({
  questionId,
  isCorrect: true,
  answerStrategy: 'guess',
  timestamp: '2026-12-01T10:00:00.000Z',
});
const porDisciplina = (id: string) => ({ ...questao(id), disciplineId: id === 'q2' ? 'd2' : 'd' }) as Question;

async function abrirCaderno(ids = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7']) {
  render(
    <IntegratedCadernoErros
      questions={ids.map(porDisciplina)}
      disciplines={[{ id: 'd', name: 'Clínica' } as never, { id: 'd2', name: 'Cirurgia' } as never]}
      themes={[]}
      compendiums={[]}
      onOpenCompendium={() => {}}
      onOpenQuestion={() => {}}
      onStartErrorSimulado={() => {}}
      onUpdate={() => {}}
    />
  );
  await assentar();
}
/** 1 "Não sabia", 1 "Confundi", 4 sem motivo e a q7, que só entrou pelo chute. */
function seteQuestoes() {
  h.tentativas = [...['q1', 'q2', 'q3', 'q4', 'q5', 'q6'].map(errada), chute('q7')];
  const motivos = ['nao_sabia', 'confundi', null, null, null, null];
  h.linhas = motivos.map((m, i) => entrada(`e${i + 1}`, `q${i + 1}`, m));
  h.getQuestionReview.mockResolvedValue(review('A'));
}
const todos = () => within(screen.getByRole('region', { name: /^Todos os erros/ }));
const linhaDe = (id: string) => todos().getByText(`Enunciado ${id}`).closest('button') as HTMLElement;
const naLista = () => todos().queryAllByText(/^Enunciado q\d$/).map((n) => n.textContent!.slice(-2));
const porMotivo = () => screen.getByRole('group', { name: 'Por motivo' });
const numerosPorMotivo = () => [...porMotivo().children].map((linha) => linha.textContent);
const linhaPorMotivo = (nome: string) => within(porMotivo()).queryByRole('button', { name: new RegExp(`^${nome}`) });
const filtrar = () => screen.getByRole('button', { name: /^Filtrar/ });
async function abrirErro(id: string) {
  fireEvent.click(linhaDe(id));
  await assentar();
}

describe('HIGIA-12a — o caderno', () => {
  it('1. regressão: erro gravado "lacuna_teorica" e sem motivo dito é "não informado"', async () => {
    h.tentativas = [errada('q1')];
    h.linhas = [entrada('e1', 'q1', null, { error_reason: 'lacuna_teorica' })];
    await abrirCaderno(['q1']);

    expect(linhaDe('q1').textContent).toContain('Motivo: não informado');
    expect(numerosPorMotivo()).toEqual(['Não sabia 0', 'Confundi 0', 'Li rápido 0', 'Não informado 1']);
    expect(document.body.textContent).not.toMatch(/lacuna/i);
  });

  it('9. conta por questão, na ordem fixa, e o chute sem entrada fica fora', async () => {
    seteQuestoes();
    // Duas entradas na q3: continua uma questão só.
    h.linhas.push(entrada('e3-velha', 'q3', null, { created_at: '2026-11-01T10:00:00.000Z' }));
    await abrirCaderno();

    expect(numerosPorMotivo()).toEqual(['Não sabia 1', 'Confundi 1', 'Li rápido 0', 'Não informado 4']);
    expect(linhaPorMotivo('Li rápido')).toBeNull();
    expect(naLista()).toHaveLength(7);
    expect(linhaDe('q7').textContent).not.toContain('Motivo');
    expect(linhaDe('q2').textContent).toContain('Motivo: confundi');
  });

  it('9. tocar numa linha filtra a lista, conta em "Filtrar (n)", leva até ela e se tira ali', async () => {
    seteQuestoes();
    await abrirCaderno();
    const rolar = vi.fn();
    Element.prototype.scrollIntoView = rolar;
    fireEvent.click(linhaPorMotivo('Confundi')!);
    await assentar();

    expect(naLista()).toEqual(['q2']);
    expect(filtrar().textContent).toBe('Filtrar (1)');
    const doFiltro = within(screen.getByRole('group', { name: 'Motivo' }));
    expect(doFiltro.getAllByRole('button').map((b) => `${b.textContent}:${b.getAttribute('aria-pressed')}`)).toEqual([
      'Não sabia:false',
      'Confundi:true',
      'Li rápido:false',
      'Não informado:false',
    ]);
    expect(rolar).toHaveBeenCalledTimes(1);
    expect(document.activeElement?.textContent).toMatch(/^Todos os erros/);
    // O que se conta não muda com o filtro.
    expect(numerosPorMotivo()).toEqual(['Não sabia 1', 'Confundi 1', 'Li rápido 0', 'Não informado 4']);

    // Soma com a disciplina: a q2 é a única de Cirurgia.
    fireEvent.change(screen.getByRole('combobox', { name: 'Filtrar por Especialidade Médica' }), { target: { value: 'd' } });
    expect(naLista()).toEqual([]);
    expect(filtrar().textContent).toBe('Filtrar (2)');
    expect(screen.getByText('Nenhum erro com esses filtros. Troque a disciplina, a situação, o motivo ou a busca.')).toBeTruthy();

    fireEvent.change(screen.getByRole('combobox', { name: 'Filtrar por Especialidade Médica' }), { target: { value: 'all' } });
    fireEvent.click(doFiltro.getByRole('button', { name: 'Não informado' }));
    expect(naLista().sort()).toEqual(['q3', 'q4', 'q5', 'q6']);
    fireEvent.click(doFiltro.getByRole('button', { name: 'Não informado' }));
    expect(naLista()).toHaveLength(7);
    expect(filtrar().textContent).toBe('Filtrar');
  });

  it('9. caderno só com o chute: sem "Por motivo"', async () => {
    h.tentativas = [chute('q7')];
    h.linhas = [];
    await abrirCaderno(['q7']);

    expect(screen.getByText('Números do caderno')).toBeTruthy();
    expect(screen.queryByText('Por motivo')).toBeNull();
  });

  it('10. erro novo sem motivo: "não informado", mesmo com "Confundi" no erro antigo', async () => {
    h.tentativas = [errada('q1')];
    h.linhas = [entrada('antiga', 'q1', 'confundi', { created_at: '2026-11-01T10:00:00.000Z' }), entrada('atual', 'q1', null)];
    await abrirCaderno(['q1']);

    expect(linhaDe('q1').textContent).toContain('Motivo: não informado');
    expect(numerosPorMotivo()).toEqual(['Não sabia 0', 'Confundi 0', 'Li rápido 0', 'Não informado 1']);
  });

  it('13. erro aberto: a linha e os três botões dizem, mudam e tiram o motivo', async () => {
    seteQuestoes();
    await abrirCaderno();
    await abrirErro('q3');

    const vazio = 'Motivo: não informado';
    expect(marcados(vazio)).toEqual(NADA_MARCADO);
    // Aberto, a linha aparece uma vez só, fora do cabeçalho.
    expect(todos().getByRole('button', { expanded: true }).textContent).not.toContain('Motivo');
    await tocar('Li rápido', vazio);
    expect(marcados('Motivo: li rápido')).toEqual(['Não sabia:false', 'Confundi:false', 'Li rápido:true']);
    expect(numerosPorMotivo()).toEqual(['Não sabia 1', 'Confundi 1', 'Li rápido 1', 'Não informado 3']);
    await tocar('Não sabia', 'Motivo: li rápido');
    await tocar('Não sabia', 'Motivo: não sabia');
    expect(marcados(vazio)).toEqual(NADA_MARCADO);
    expect(h.envios).toEqual([
      envioDoMotivo('e3', 'li_rapido'),
      envioDoMotivo('e3', 'nao_sabia'),
      envioDoMotivo('e3', null),
    ]);
    expect(reguaDeAlvo(grupo(vazio)!)).toEqual([]);
  });

  it('5. no caderno, envio recusado: o aviso, e a linha como antes', async () => {
    seteQuestoes();
    await abrirCaderno();
    await abrirErro('q2');
    h.falha = 'recusa';
    await tocar('Li rápido', 'Motivo: confundi');

    expect(screen.getByRole('alert').textContent).toBe(FALHA);
    expect(marcados('Motivo: confundi')).toEqual(['Não sabia:false', 'Confundi:true', 'Li rápido:false']);
  });

  it.each([
    [null, 'Motivo: confundi', ['Não sabia:false', 'Confundi:true', 'Li rápido:false']],
    ['recusa', 'Motivo: não informado', NADA_MARCADO],
  ] as const)('R3: fechar e reabrir o erro com a gravação em curso não destrava os botões (falha: %s)', async (falha, depois, marca) => {
    seteQuestoes();
    await abrirCaderno();
    await abrirErro('q3');
    h.falha = falha;
    const soltar = segurar();
    await tocar('Confundi', 'Motivo: não informado');
    // Aberto, o enunciado também está no detalhe: fecha pelo cabeçalho.
    fireEvent.click(todos().getByRole('button', { expanded: true }));
    await assentar();
    expect(grupo('Motivo: não informado')).toBeNull();
    await abrirErro('q3');

    expect(botao('Li rápido', 'Motivo: não informado').getAttribute('aria-disabled')).toBe('true');
    await tocar('Li rápido', 'Motivo: não informado');
    expect(h.envios).toHaveLength(1);
    await soltar();

    expect(marcados(depois)).toEqual(marca);
    expect(botao('Li rápido', depois).getAttribute('aria-disabled')).toBeNull();
    expect(screen.queryByRole('alert')?.textContent ?? null).toBe(falha ? FALHA : null);
  });

  it('o erro que só entrou pelo chute: sem linha de motivo e sem botões', async () => {
    seteQuestoes();
    await abrirCaderno();
    await abrirErro('q7');

    expect(screen.queryByRole('button', { name: 'Confundi' })).toBeNull();
    expect(todos().queryByText(/^Motivo: /, { selector: '[id]' })).toBeNull();
  });

  it('11. anotar e marcar como dominada depois do motivo: ele continua, e esses envios não o levam', async () => {
    seteQuestoes();
    await abrirCaderno();
    await abrirErro('q3');
    await tocar('Confundi', 'Motivo: não informado');

    fireEvent.click(screen.getByRole('button', { name: 'Escrever' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Minha anotação' }), { target: { value: 'rever' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar Reflexão' }));
    await assentar();
    // Quem dispara a fila no app é o App; aqui, o teste, uma vez por gravação.
    await act(() => flush('user-test', true));
    fireEvent.click(screen.getByRole('button', { name: 'Marcar como dominada' }));
    await assentar();

    await act(() => flush('user-test', true));
    await waitFor(() => expect(h.envios).toHaveLength(3));
    expect(h.envios.slice(1).map((e) => e.patch)).toEqual([
      { resolved: false, user_notes: 'rever' },
      { resolved: true, user_notes: 'rever' },
    ]);
    expect(h.linhas.find((l) => l.id === 'e3')?.informed_reason).toBe('confundi');
    expect(marcados('Motivo: confundi')).toEqual(['Não sabia:false', 'Confundi:true', 'Li rápido:false']);
    // Dominada mantém o motivo nas contas.
    expect(numerosPorMotivo()).toEqual(['Não sabia 1', 'Confundi 2', 'Li rápido 0', 'Não informado 3']);
  });
});

// ── Correção 2/2: a gravação atravessa as telas, e o filtro não some com o erro aberto ──

/** Erra, toca "Confundi" com o envio segurado e sai da questão. */
async function dizerESair(falha: typeof h.falha) {
  await errar();
  h.falha = falha;
  const soltar = segurar();
  await tocar('Confundi');
  cleanup();
  h.tentativas = [errada('q')];
  h.getQuestionReview.mockResolvedValue(review('A'));
  return soltar;
}
const DEPOIS = [
  [null, 'Motivo: confundi', ['Não sabia 0', 'Confundi 1', 'Li rápido 0', 'Não informado 0'], 'Confundi:true'],
  ['recusa', 'Motivo: não informado', ['Não sabia 0', 'Confundi 0', 'Li rápido 0', 'Não informado 1'], 'Confundi:false'],
] as const;

describe('HIGIA-12a — o motivo dito na questão chega ao caderno aberto antes da resposta', () => {
  async function conferir(linha: string, contas: readonly string[], confundi: string) {
    expect(linhaDe('q').textContent).toContain(linha);
    expect(numerosPorMotivo()).toEqual(contas);
    await abrirErro('q');
    expect(marcados(linha)).toContain(confundi);
    expect(botao('Li rápido', linha).getAttribute('aria-disabled')).toBeNull();
  }

  it.each(DEPOIS)('a resposta chega com o caderno já lido (falha: %s)', async (falha, linha, contas, confundi) => {
    const soltarEnvio = await dizerESair(falha);
    await abrirCaderno(['q']);
    expect(linhaDe('q').textContent).toContain('Motivo: não informado');
    await soltarEnvio();
    await conferir(linha, contas, confundi);
  });

  it.each(DEPOIS)('uma leitura pedida antes termina depois e não cobre (falha: %s)', async (falha, linha, contas, confundi) => {
    const soltarEnvio = await dizerESair(falha);
    const soltarLeitura = segurarLeitura();
    await abrirCaderno(['q']);
    expect(screen.getByRole('status').textContent).toBe('Carregando…');
    await soltarEnvio();
    await soltarLeitura();
    await conferir(linha, contas, confundi);
  });

  it('com o filtro ligado e o erro aberto, a resposta que chega não o tira da lista', async () => {
    const soltarEnvio = await dizerESair(null);
    await abrirCaderno(['q']);
    fireEvent.click(linhaPorMotivo('Não informado')!);
    await abrirErro('q');
    await soltarEnvio();

    expect(marcados('Motivo: confundi')).toContain('Confundi:true');
    expect(numerosPorMotivo()).toEqual(DEPOIS[0][2]);
  });
});

describe('HIGIA-12a — com um filtro de motivo ligado', () => {
  const doFiltro = (nome: string) => within(screen.getByRole('group', { name: 'Motivo' })).getByRole('button', { name: nome });
  const fechar = async () => {
    // "Por motivo" abre também o painel de filtros, e "Filtrar" diz que está aberto: a linha é a que está num item.
    fireEvent.click(todos().getAllByRole('button', { expanded: true }).find((b) => b.closest('li'))!);
    await assentar();
  };
  const naTela = () =>
    todos()
      .queryAllByRole('listitem')
      .map((li) => /Enunciado (q\d)/.exec(li.textContent ?? '')?.[1]);
  async function filtradoCom(motivo: string, id: string) {
    seteQuestoes();
    await abrirCaderno();
    fireEvent.click(linhaPorMotivo(motivo)!);
    await abrirErro(id);
  }

  it.each([
    ['dizer', 'Não informado', 'q3', 'Motivo: não informado', 'Motivo: confundi', ['q3', 'q4', 'q5', 'q6'], ['q4', 'q5', 'q6']],
    ['tirar', 'Confundi', 'q2', 'Motivo: confundi', 'Motivo: não informado', ['q2'], []],
  ] as const)('%s não some com o erro aberto; some ao fechar', async (_, filtro, id, antes, depois, aberta, fechada) => {
    await filtradoCom(filtro, id);
    const toque = botao('Confundi', antes);
    toque.focus();
    await tocar('Confundi', antes);

    expect(naTela()).toEqual(aberta);
    expect(grupo(depois)).toBeTruthy();
    expect(document.activeElement).toBe(toque);
    // As contagens mudam na hora.
    expect(numerosPorMotivo()[1]).toBe(filtro === 'Confundi' ? 'Confundi 0' : 'Confundi 2');
    await fechar();
    expect(naTela()).toEqual(fechada);
  });

  it('erro fechado, ou já aberto quando o filtro é ligado, sem caber nele fica fora', async () => {
    seteQuestoes();
    await abrirCaderno();
    await abrirErro('q2');
    fireEvent.click(linhaPorMotivo('Não informado')!);
    await assentar();

    expect(naTela()).toEqual(['q3', 'q4', 'q5', 'q6']);
  });

  it('trocar de filtro tira o aberto que não cabe, e voltar ao filtro de antes não o traz', async () => {
    await filtradoCom('Não informado', 'q3');
    await tocar('Confundi', 'Motivo: não informado');
    fireEvent.click(doFiltro('Não sabia'));
    expect(naTela()).toEqual(['q1']);
    fireEvent.click(doFiltro('Não informado'));
    expect(naTela()).toEqual(['q4', 'q5', 'q6']);
  });

  it('a lista vazia diz também o motivo; sem filtro de motivo, a frase de antes', async () => {
    seteQuestoes();
    await abrirCaderno();
    fireEvent.click(filtrar());
    fireEvent.change(screen.getByRole('textbox', { name: 'Buscar nos erros' }), { target: { value: 'nada disso' } });
    expect(screen.getByText('Nenhum erro com esses filtros. Troque a disciplina, a situação ou a busca.')).toBeTruthy();
    fireEvent.click(doFiltro('Confundi'));
    expect(screen.getByText('Nenhum erro com esses filtros. Troque a disciplina, a situação, o motivo ou a busca.')).toBeTruthy();
  });
});
