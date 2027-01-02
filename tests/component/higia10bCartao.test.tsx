import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Question, QuestionReviewResult, SimuladoConfig } from '../../src/types';
import { DEFAULT_GENERAL_COMMENTARY } from '../../src/utils/questionsImport';

// HIGIA-10b — a Hígia no quadro do resultado e no fim do simulado (ACEITE 6 a 11 e 18). QuestionCard e
// SimuladoSession reais; só os repositórios e o confete são falsos.

interface Registro {
  questionId: string;
  selectedOption: string;
  isCorrect: boolean;
  timestamp: string;
  answerStrategy?: 'guess';
}

const h = vi.hoisted(() => ({
  recordAnswer: vi.fn(),
  getQuestionReview: vi.fn(),
  getAttempts: vi.fn(),
  confete: vi.fn(),
  salvar: vi.fn(),
  semGetAttempts: false,
  respostas: {} as Record<string, unknown>,
  questoes: [] as unknown[],
  ouvintes: new Map<string, (c: unknown) => void>(),
  notas: new Map<string, (c: unknown) => void>(),
}));

vi.mock('../../src/repositories/AnswersRepository', () => ({
  answersRepository: {
    recordAnswer: (...args: unknown[]) => h.recordAnswer(...args),
    getAnswers: async () => ({ ...h.respostas }),
    get getAttempts() {
      return h.semGetAttempts ? undefined : h.getAttempts;
    },
    subscribeToCorrection: (id: string, ouvinte: (c: unknown) => void) => {
      h.ouvintes.set(id, ouvinte);
      return () => h.ouvintes.delete(id);
    },
  },
}));
vi.mock('../../src/repositories/QuestionsRepository', () => ({
  questionsRepository: {
    getQuestions: async () => h.questoes,
    getQuestionReview: (id: string) => h.getQuestionReview(id),
  },
}));
vi.mock('../../src/repositories/ErrorNotebookRepository', () => ({
  errorNotebookRepository: { getErrorLogs: async () => [] },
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
    subscribeToResult: (id: string, ouvinte: (c: unknown) => void) => {
      h.notas.set(id, ouvinte);
      return () => h.notas.delete(id);
    },
  },
}));
vi.mock('../../src/components/feedback/ContextualFeedbackPopover', () => ({
  ContextualFeedbackPopover: ({ label }: { label: string }) => <button type="button">{label}</button>,
}));
vi.mock('../../src/services/storage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/services/storage')>()),
  getStorageUser: () => 'user-test',
}));
vi.mock('canvas-confetti', () => ({ default: h.confete }));

const { QuestionCard } = await import('../../src/components/questions/QuestionCard');
const { SimuladoSession } = await import('../../src/components/questions/SimuladoSession');

vi.setConfig({ testTimeout: 30_000 });

const LETRAS = ['A', 'B', 'C', 'D'];
const CARDIO = { id: 'car', name: 'Cardiologia' } as never;

const questao = (id = 'q', disciplineId = 'car') =>
  ({
    id,
    disciplineId,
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

interface Gabarito {
  comentario?: string;
  semExplicacao?: boolean;
  /** O que a correção diz; sem isto, acertou quem marcou B. */
  acertou?: boolean;
}
const gabarito = (marcada: string, g: Gabarito = {}): QuestionReviewResult => ({
  isCorrect: g.acertou ?? marcada === 'B',
  correctOptionId: 'id-B',
  generalCommentary: g.comentario ?? 'COMENT',
  highYieldSummary: 'RESUMO',
  options: LETRAS.map((letter) => ({
    optionId: `id-${letter}`,
    letter,
    isCorrect: letter === 'B',
    explanation: g.semExplicacao ? '' : `EXP-${letter}`,
  })),
  references: [],
});

/** O histórico, do mais antigo para o mais novo; a resposta de agora entra ao confirmar. */
let historico: Registro[] = [];
let minuto = 0;
const resposta = (questionId: string, isCorrect: boolean, extra: Partial<Registro> = {}): Registro => ({
  questionId,
  isCorrect,
  selectedOption: isCorrect ? 'B' : 'A',
  timestamp: new Date(Date.UTC(2027, 0, 1, 0, minuto++)).toISOString(),
  ...extra,
});
function antes(...registros: Registro[]) {
  for (const r of registros) {
    historico.push(r);
    h.respostas[r.questionId] = r;
  }
}
/** `n` acertos em outras questões da disciplina, já na conta. */
function sequencia(n: number, disciplineId = 'car') {
  for (let i = 0; i < n; i++) {
    h.questoes.push(questao(`s${i}`, disciplineId));
    antes(resposta(`s${i}`, true));
  }
}

function correcao(g: Gabarito) {
  h.recordAnswer.mockImplementation(async ({ questionId, selectedOption, answerStrategy }) => {
    const review = gabarito(selectedOption, g);
    antes(resposta(questionId, review.isCorrect, { selectedOption, answerStrategy }));
    return { status: 'confirmed', clientOpId: `op-${questionId}`, serverClientOpId: `s-${questionId}`, review };
  });
}

const assentar = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
const alternativa = (letra: string) =>
  screen.getByText(`Alternativa ${letra}`, { selector: 'span' }).closest('[role="button"]') as HTMLElement;
const confirmar = () => screen.getByRole('button', { name: 'Confirmar Resposta' }) as HTMLButtonElement;
const falas = () => [...document.querySelectorAll('[data-fala-da-higia]')].map((n) => n.textContent);
const tem = (texto: string) => screen.queryByText(texto, { exact: true }) !== null;
const quadro = (tom: 'errada' | 'certa') => document.querySelector(`[data-quadro="${tom}"]`) as HTMLElement;
const tituloDoQuadro = () => document.querySelector('[data-quadro] > p')?.textContent;
const antesDe = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
const rolagens = () => (window.scrollTo as unknown as ReturnType<typeof vi.fn>).mock.calls.filter((c) => c.length === 1);

const COMENTA = 'Foi para o seu caderno. O comentário explica.';
const SO_CADERNO = 'Foi para o seu caderno.';
const ERRAVA = 'Essa você errava. Hoje, não.';
const CADERNO = 'Esta questão foi para o seu caderno de erros.';
const MUDOU = 'O gabarito desta questão mudou depois da sua resposta.';
const ESCONDER = () => localStorage.setItem('synapse_ui_mostrar_higia_v1', 'false');

const EM_BRANCO = { answer: null, bookmarked: false, reaction: null, known: true };

async function abrirCartao(pergunta = questao(), extra: Partial<React.ComponentProps<typeof QuestionCard>> = {}) {
  // `hydrated` sem resposta: o cartão abre em branco mesmo com tentativas antigas no histórico, como no refazer.
  const view = render(
    <QuestionCard question={pergunta} discipline={CARDIO} onOpenCompendium={() => {}} hydrated={EM_BRANCO} {...extra} />
  );
  await assentar();
  return view;
}
async function marcar(letra: string) {
  fireEvent.click(alternativa(letra));
  fireEvent.click(confirmar());
  await assentar();
}
async function responder(letra: string, g: Gabarito = {}, pergunta = questao()) {
  correcao(g);
  const view = await abrirCartao(pergunta);
  await marcar(letra);
  return view;
}
async function reabrir(marcada: string, g: Gabarito = {}) {
  const review = gabarito(marcada, g);
  h.getQuestionReview.mockResolvedValue(review);
  await abrirCartao(questao(), {
    hydrated: {
      answer: resposta('q', review.isCorrect, { selectedOption: marcada }) as never,
      bookmarked: false,
      reaction: null,
      known: true,
    },
  });
}
/** A correção fica pendente e só chega quando `chegar` é chamada. */
async function pendente(letra: string, g: Gabarito = {}) {
  h.recordAnswer.mockResolvedValue({ status: 'pending', clientOpId: 'op-p' });
  await abrirCartao();
  await marcar(letra);
  return async () => {
    const review = gabarito(letra, g);
    antes(resposta('q', review.isCorrect, { selectedOption: letra }));
    await act(async () => h.ouvintes.get('op-p')!({ status: 'confirmed', review }));
    await assentar();
  };
}

beforeEach(() => {
  localStorage.clear();
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  historico = [];
  minuto = 0;
  h.semGetAttempts = false;
  h.respostas = {};
  h.questoes = [questao()];
  h.ouvintes.clear();
  h.notas.clear();
  h.confete.mockReset();
  h.recordAnswer.mockReset();
  h.salvar
    .mockReset()
    .mockResolvedValue({ status: 'confirmed', clientOpId: 'sim-op', result: { score: 0, correctCount: 0, totalCount: 3 } });
  h.getQuestionReview.mockReset();
  h.getAttempts.mockReset().mockImplementation(async () => [...historico]);
});
afterEach(() => {
  cleanup();
  delete (window as { matchMedia?: unknown }).matchMedia;
});

describe('HIGIA-10b — no erro', () => {
  it('6. a Hígia dentro do quadro vermelho, entre o título e a explicação', async () => {
    await responder('A');

    expect(tituloDoQuadro()).toBe('Por que a sua está errada');
    const errada = quadro('errada');
    const fala = errada.querySelector('[data-fala-da-higia]')!;
    expect(fala.textContent).toBe(COMENTA);
    expect(falas()).toEqual([COMENTA]);
    expect(antesDe(errada.querySelector('p')!, fala)).toBe(true);
    expect(antesDe(fala, screen.getByText('EXP-A'))).toBe(true);
    expect(fala.querySelector('[data-higia="consolando"]')).toBeTruthy();
    expect(tem(CADERNO)).toBe(false);
    expect(tem('Ela volta a partir de amanhã.')).toBe(true);
    expect(document.body.textContent).not.toMatch(/catalogada|Mecanismo Negligenciado|Excelente raciocínio/);
  });

  it.each([
    ['vazio', ''],
    ['só com espaços', '  \n '],
    ['com o texto padrão', DEFAULT_GENERAL_COMMENTARY],
  ])('6. comentário %s: não promete comentário', async (_nome, comentario) => {
    await responder('A', { comentario });

    expect(falas()).toEqual([SO_CADERNO]);
  });

  it('6. sem explicação na marcada: "Resposta incorreta" com a fala', async () => {
    await responder('A', { semExplicacao: true });

    expect(tituloDoQuadro()).toBe('Resposta incorreta');
    expect(quadro('errada').textContent).toContain(COMENTA);
  });

  it('6. toque duplo em Confirmar: uma fala', async () => {
    correcao({});
    await abrirCartao();
    fireEvent.click(alternativa('A'));
    const botao = confirmar();
    fireEvent.click(botao);
    fireEvent.click(botao);
    await assentar();

    expect(h.recordAnswer).toHaveBeenCalledTimes(1);
    expect(falas()).toHaveLength(1);
  });

  it('6. a área de anúncio já está na página antes de confirmar e depois contém o quadro, sem título repetido', async () => {
    correcao({});
    await abrirCartao();
    const area = document.querySelector('#question-q [aria-live="polite"]')!;
    expect(area).toBeTruthy();
    await marcar('A');

    expect(area.isConnected).toBe(true);
    expect(area.contains(quadro('errada'))).toBe(true);
    expect(area.textContent).toContain(COMENTA);
    expect(screen.getAllByText('Por que a sua está errada')).toHaveLength(1);
  });

  it('o aviso de 3,5 s não aparece mais na correção, com a Hígia ou sem ela', async () => {
    await responder('A');
    expect(document.body.textContent).not.toMatch(/Resposta incorreta\. |Resposta correta!/);
    cleanup();
    ESCONDER();
    await responder('B');
    expect(document.body.textContent).not.toMatch(/Resposta incorreta\. |Resposta correta!/);
  });

});

describe('HIGIA-10b — no acerto', () => {
  it('7. acerto na primeira resposta: quadro verde sem Hígia', async () => {
    await responder('B');

    expect(tituloDoQuadro()).toBe('Resposta correta');
    expect(falas()).toEqual([]);
  });

  it('7. certo depois de certo: sem Hígia', async () => {
    antes(resposta('q', true));
    await responder('B');

    expect(falas()).toEqual([]);
  });

  it('8. errava e acertou: a fala no quadro verde', async () => {
    antes(resposta('q', false));
    await responder('B');

    expect(falas()).toEqual([ERRAVA]);
    const certa = quadro('certa');
    expect(certa.textContent).toContain(ERRAVA);
    expect(antesDe(certa.querySelector('[data-fala-da-higia]')!, screen.getByText('EXP-B'))).toBe(true);
    expect(certa.querySelector('[data-higia="comemorando"]')).toBeTruthy();
    expect(h.confete).not.toHaveBeenCalled();
  });

  it('8. errou, acertou e acertou de novo: calada', async () => {
    antes(resposta('q', false), resposta('q', true));
    await responder('B');

    expect(falas()).toEqual([]);
  });

  it('8. errava e acertou no chute: calada', async () => {
    antes(resposta('q', false));
    correcao({});
    await abrirCartao();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Foi no chute' }));
    await marcar('B');

    expect(h.recordAnswer.mock.calls[0][0].answerStrategy).toBe('guess');
    expect(tituloDoQuadro()).toBe('Resposta correta');
    expect(falas()).toEqual([]);
  });

  it.each([
    [9, '10 seguidas em Cardiologia!'],
    [19, '20 seguidas em Cardiologia!'],
    [29, '30 seguidas em Cardiologia!'],
  ])('9. depois de %d seguidas, a fala e um confete', async (n, texto) => {
    sequencia(n);
    await responder('B');

    expect(falas()).toEqual([texto]);
    expect(h.confete).toHaveBeenCalledTimes(1);
  });

  it('9. a 11ª é silêncio', async () => {
    sequencia(10);
    await responder('B');

    expect(falas()).toEqual([]);
    expect(h.confete).not.toHaveBeenCalled();
  });

  it('9. a 10ª que também é recuperada: só a sequência', async () => {
    antes(resposta('q', false));
    sequencia(9);
    await responder('B');

    expect(falas()).toEqual(['10 seguidas em Cardiologia!']);
  });

  it('9. disciplina sem nome: só o número', async () => {
    sequencia(9);
    correcao({});
    await abrirCartao(questao(), { discipline: undefined });
    await marcar('B');

    expect(falas()).toEqual(['10 seguidas!']);
  });
});

describe('HIGIA-10b — só na resposta de agora, e a rolagem', () => {
  it.each(['A', 'B'])('10. reaberta com %s: o quadro sem Hígia e sem pedido de rolagem', async (marcada) => {
    antes(resposta('q', false));
    await reabrir(marcada);

    expect(quadro(marcada === 'B' ? 'certa' : 'errada')).toBeTruthy();
    expect(falas()).toEqual([]);
    expect(rolagens()).toEqual([]);
  });

  it.each([
    ['erro', 'A', {}],
    ['acerto comum', 'B', {}],
    ['erro, Hígia escondida', 'A', { escondida: true }],
    ['acerto, Hígia escondida', 'B', { escondida: true }],
  ])('10. %s respondido agora: um pedido de rolagem', async (_nome, letra, opcoes) => {
    if ('escondida' in opcoes) ESCONDER();
    await responder(letra);

    expect(rolagens()).toHaveLength(1);
    expect(rolagens()[0][0]).toMatchObject({ behavior: 'smooth' });
  });

  it('10. com "menos movimento", a rolagem vai direto', async () => {
    window.matchMedia = ((q: string) => ({
      matches: q.includes('reduce'),
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    await responder('A');

    expect(rolagens()).toHaveLength(1);
    expect(rolagens()[0][0]).toMatchObject({ behavior: 'instant' });
  });

  it('10. desce até o quadro, abaixo do que está preso no topo', async () => {
    const barra = document.createElement('div');
    barra.setAttribute('data-barra-fixa', '');
    barra.style.top = '61px';
    Object.defineProperty(barra, 'offsetHeight', { value: 50 });
    document.body.appendChild(barra);
    const medida = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ top: 500 } as DOMRect);
    try {
      await responder('A');
      // 500 do quadro, menos os 111 cobertos e 8 de folga.
      expect(rolagens()[0][0]).toMatchObject({ top: 381 });
    } finally {
      medida.mockRestore();
      barra.remove();
    }
  });

  it('10. correção que chega depois de pendente: fala sim, rolagem não', async () => {
    const chegar = await pendente('A');
    expect(falas()).toEqual([]);
    await chegar();

    expect(falas()).toEqual([COMENTA]);
    expect(rolagens()).toEqual([]);
  });

  it.each([
    ['o histórico falha', () => h.getAttempts.mockRejectedValue(new TypeError('Failed to fetch'))],
    ['o repositório não tem getAttempts', () => void (h.semGetAttempts = true)],
  ])('10. quando %s: o acerto sai sem Hígia e o erro, com', async (_nome, quebrar) => {
    quebrar();
    antes(resposta('q', false));
    await responder('B');
    expect(tituloDoQuadro()).toBe('Resposta correta');
    expect(falas()).toEqual([]);
    cleanup();

    await responder('A');
    expect(falas()).toEqual([COMENTA]);
  });

  it('10. histórico lento: o quadro sai na hora, a fala entra depois, e a tela rola uma vez só', async () => {
    let soltar: () => void = () => {};
    antes(resposta('q', false));
    h.getAttempts.mockImplementation(() => new Promise((r) => (soltar = () => r([...historico]))));
    const soltos: (() => void)[] = [];
    h.getAttempts.mockImplementation(() => new Promise((r) => soltos.push(() => r([...historico]))));
    soltar = () => soltos.forEach((s) => s());
    await responder('B');

    expect(tituloDoQuadro()).toBe('Resposta correta');
    expect(falas()).toEqual([]);
    expect(rolagens()).toHaveLength(1);

    await act(async () => soltar());
    await assentar();
    expect(falas()).toEqual([ERRAVA]);
    expect(rolagens()).toHaveLength(1);
  });

  it('10. trocar de questão antes de o histórico chegar: a nova não herda a fala', async () => {
    const soltos: (() => void)[] = [];
    antes(resposta('q', false));
    h.getAttempts.mockImplementation(() => new Promise((r) => soltos.push(() => r([...historico]))));
    correcao({});
    const view = await abrirCartao();
    await marcar('B');
    view.rerender(
      <QuestionCard question={questao('outra')} discipline={CARDIO} onOpenCompendium={() => {}} hydrated={EM_BRANCO} />
    );
    await assentar();
    await act(async () => soltos.forEach((s) => s()));
    await assentar();

    expect(falas()).toEqual([]);
  });
});

describe('HIGIA-10b — o gabarito mudou depois da resposta', () => {
  it.each([
    ['B é a certa nas alternativas e a correção diz errada', false],
    ['a correção diz certa e B não é a certa nas alternativas', true],
  ])('18. %s: sem Hígia e sem a fala do caderno, na hora e depois de pendente', async (_nome, acertou) => {
    const marcada = acertou ? 'A' : 'B';
    antes(resposta('q', false));
    await responder(marcada, { acertou });
    expect(tem(MUDOU)).toBe(true);
    expect(falas()).toEqual([]);
    expect(document.body.textContent).not.toContain('Foi para o seu caderno');
    cleanup();

    const chegar = await pendente(marcada, { acertou });
    await chegar();
    expect(tem(MUDOU)).toBe(true);
    expect(falas()).toEqual([]);
  });
});

// ── Simulado ────────────────────────────────────────────────────────────────

const DISCIPLINAS = [
  { id: 'car', name: 'Cardiologia' },
  { id: 'ped', name: 'Pediatria' },
  { id: 'cir', name: 'Cirurgia' },
] as never[];

const marcadas: Record<string, string> = {};

async function abrirSimulado(isExamMode: boolean, disciplinasDasQuestoes: string[]) {
  const questoes = disciplinasDasQuestoes.map((d, i) => questao(`q${i + 1}`, d));
  h.questoes = questoes;
  h.recordAnswer.mockImplementation(async ({ questionId, selectedOption }) => {
    marcadas[questionId] = selectedOption;
    const review = gabarito(selectedOption);
    antes(resposta(questionId, review.isCorrect, { selectedOption }));
    return { status: 'confirmed', clientOpId: `local-${questionId}`, serverClientOpId: `op-${questionId}`, review };
  });
  h.getQuestionReview.mockImplementation(async (id: string) => gabarito(marcadas[id] ?? 'A'));
  render(
    <SimuladoSession
      config={
        {
          id: 'sim', name: 'Simulado', disciplineIds: [], themeIds: [], difficulties: [], cycles: [],
          onlyMistakes: false, questionCount: questoes.length, timeLimitMinutes: 30, isExamMode,
        } as SimuladoConfig
      }
      questions={questoes}
      eligibleCount={questoes.length}
      disciplines={DISCIPLINAS}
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
}
/** Marca uma letra por questão (nula = em branco); no Modo Estudos, também confirma. */
async function percorrer(letras: (string | null)[], isExamMode: boolean) {
  for (const [i, letra] of letras.entries()) {
    await irPara(i + 1);
    if (!letra) continue;
    fireEvent.click(alternativa(letra));
    if (!isExamMode) fireEvent.click(confirmar());
    await assentar();
    expect(isExamMode ? falas() : []).toEqual([]);
  }
}
const finalizar = async () => {
  fireEvent.click(screen.getByRole('button', { name: /^(Finalizar|Concluir)/ }));
  await assentar();
};
const FEITO = (nome: string) => `Simulado feito! O que mais pediu revisão foi ${nome}.`;

describe('HIGIA-10b — o fim do simulado', () => {
  beforeEach(() => {
    for (const id of Object.keys(marcadas)) delete marcadas[id];
  });

  it.each([
    ['a disciplina com mais erros, sem contar as em branco', ['ped', 'ped', 'ped', 'car', 'car', 'cir', 'cir'],
      ['A', 'A', 'A', 'A', 'A', null, null], FEITO('Pediatria')],
    ['empate: a do último erro na ordem das questões', ['ped', 'car', 'ped', 'car'], ['A', 'A', 'A', 'A'], FEITO('Cardiologia')],
    ['empate ao contrário', ['car', 'ped', 'car', 'ped'], ['A', 'A', 'A', 'A'], FEITO('Pediatria')],
    ['tudo certo', ['car', 'ped'], ['B', 'B'], 'Simulado feito!'],
    ['erros só em disciplina sem nome', ['sem', 'car'], ['A', 'B'], 'Simulado feito!'],
  ])('11. %s', async (_nome, disciplinas, letras, fala) => {
    for (const isExamMode of [true, false]) {
      await abrirSimulado(isExamMode, disciplinas);
      await percorrer(letras, isExamMode);
      if (isExamMode) expect(falas()).toEqual([]);
      await finalizar();

      expect([isExamMode, falas()]).toEqual([isExamMode, [fala]]);
      const resultado = document.querySelector('[data-fala-da-higia]')!;
      expect(resultado.querySelector('[data-higia="explicando"]')).toBeTruthy();
      expect(resultado.closest('[id^="question-"]')).toBeNull();
      // Nas questões depois do fim, o cartão não traz a Hígia, e a errada mostra a frase do caderno.
      const primeiraErrada = letras.indexOf('A');
      if (primeiraErrada >= 0) {
        await irPara(primeiraErrada + 1);
        expect(falas()).toEqual([fala]);
        expect(tem(CADERNO)).toBe(true);
      }
      cleanup();
    }
  });

  it('11. Modo Estudos: erro em andamento fala no cartão; ao concluir com ele aberto, a fala passa ao resultado', async () => {
    await abrirSimulado(false, ['car', 'ped']);
    await percorrer(['A'], false);
    expect(falas()).toEqual([COMENTA]);
    expect(tem(CADERNO)).toBe(false);
    await finalizar();

    expect(falas()).toEqual([FEITO('Cardiologia')]);
    expect(tem(CADERNO)).toBe(true);
  });

  it('10. Modo Estudos: voltar à questão mostra o quadro sem Hígia, sem rolagem e com a frase do caderno', async () => {
    await abrirSimulado(false, ['car', 'ped']);
    await percorrer(['A'], false);
    expect(rolagens()).toHaveLength(1);
    await irPara(2);
    expect(falas()).toEqual([]);
    await irPara(1);

    expect(quadro('errada')).toBeTruthy();
    expect(falas()).toEqual([]);
    expect(tem(CADERNO)).toBe(true);
    expect(rolagens()).toHaveLength(1);
  });

  it('10. Modo Estudos: correção que chega com a outra questão aberta não aparece em nenhuma', async () => {
    let soltar: () => void = () => {};
    await abrirSimulado(false, ['car', 'ped']);
    h.recordAnswer.mockImplementation(
      () =>
        new Promise((r) => {
          soltar = () =>
            r({ status: 'confirmed', clientOpId: 'local-q1', serverClientOpId: 'op-q1', review: gabarito('A') });
        })
    );
    fireEvent.click(alternativa('A'));
    fireEvent.click(confirmar());
    await assentar();
    await irPara(2);
    await act(async () => soltar());
    await assentar();
    expect(falas()).toEqual([]);
    await irPara(1);

    expect(quadro('errada')).toBeTruthy();
    expect(falas()).toEqual([]);
    expect(rolagens()).toEqual([]);
  });

  it('6. Hígia escondida: no erro em andamento, sem fala e com a frase do caderno', async () => {
    ESCONDER();
    await abrirSimulado(false, ['car', 'ped']);
    await percorrer(['A'], false);

    expect(falas()).toEqual([]);
    expect(tem(CADERNO)).toBe(true);
  });

  it('6. Modo Estudos: no erro, a fala no lugar da frase do caderno', async () => {
    await abrirSimulado(false, ['car', 'ped']);
    await percorrer(['A'], false);

    expect(quadro('errada').textContent).toContain(COMENTA);
    expect(tem(CADERNO)).toBe(false);
  });

  it('11. pendente e falha na correção: sem a Hígia no resultado', async () => {
    await abrirSimulado(true, ['car']);
    await percorrer(['A'], true);
    h.salvar.mockResolvedValue({ status: 'pending', clientOpId: 'sim-p' });
    await finalizar();

    expect(screen.getByText(/Correção pendente|Falha na correção/)).toBeTruthy();
    expect(falas()).toEqual([]);
  });

  it('11. com a Hígia escondida, o resultado sai sem ela', async () => {
    ESCONDER();
    await abrirSimulado(false, ['car']);
    await percorrer(['A'], false);
    await finalizar();

    expect(falas()).toEqual([]);
  });
});

// A página só desce pela correção do envio que a pessoa acabou de fazer naquele cartão, quando ela volta
// direto (correção da revisão). Qualquer outro caminho até a correção deixa a página onde está.
describe('HIGIA-10b — a rolagem é só do envio feito agora', () => {
  const recusa = { status: 'failed', clientOpId: 'op-r', errorKind: 'validation' };
  const chegou = async (id: string, marcada = 'A') => {
    await act(async () => h.ouvintes.get(id)!({ status: 'confirmed', review: gabarito(marcada) }));
    await assentar();
  };
  const enviarNoSimulado = async () => {
    fireEvent.click(alternativa('A'));
    fireEvent.click(confirmar());
    await assentar();
  };

  it('10. Revisão de hoje e Refazer (cartão às cegas), na hora: um pedido', async () => {
    correcao({});
    await abrirCartao(questao(), { blind: true, hydrated: undefined });
    await marcar('A');

    expect(quadro('errada')).toBeTruthy();
    expect(rolagens()).toHaveLength(1);
  });

  it('10. cartão avulso: recusada, Confirmar de novo e correção na hora: um pedido', async () => {
    correcao({});
    h.recordAnswer.mockResolvedValueOnce(recusa);
    await abrirCartao();
    await marcar('A');
    expect(rolagens()).toEqual([]);

    fireEvent.click(confirmar());
    await assentar();

    expect(quadro('errada')).toBeTruthy();
    expect(rolagens()).toHaveLength(1);
  });

  it('10. Modo Estudos: recusada, Confirmar de novo e correção na hora: um pedido', async () => {
    await abrirSimulado(false, ['car', 'ped']);
    h.recordAnswer.mockResolvedValueOnce(recusa);
    await enviarNoSimulado();
    expect(rolagens()).toEqual([]);

    fireEvent.click(confirmar());
    await assentar();

    expect(quadro('errada')).toBeTruthy();
    expect(rolagens()).toHaveLength(1);
  });

  it('10. Modo Estudos: pendente que vira corrigida não move a página', async () => {
    await abrirSimulado(false, ['car', 'ped']);
    h.recordAnswer.mockResolvedValueOnce({ status: 'pending', clientOpId: 'op-p' });
    await enviarNoSimulado();
    await chegou('op-p');

    expect(falas()).toEqual([COMENTA]);
    expect(rolagens()).toEqual([]);
  });

  it('10. Modo Estudos: voltar à questão ainda em envio não move a página quando a correção chega', async () => {
    let soltar: () => void = () => {};
    await abrirSimulado(false, ['car', 'ped']);
    h.recordAnswer.mockImplementation(
      () =>
        new Promise((r) => {
          soltar = () =>
            r({ status: 'confirmed', clientOpId: 'local-q1', serverClientOpId: 'op-q1', review: gabarito('A') });
        })
    );
    await enviarNoSimulado();
    await irPara(2);
    await irPara(1);
    await act(async () => soltar());
    await assentar();

    expect(quadro('errada')).toBeTruthy();
    expect(rolagens()).toEqual([]);
  });

  it.each([
    ['Prova', true],
    ['Estudos', false],
  ])('10. Modo %s terminado: a correção que chega depois não move a página', async (_nome, isExamMode) => {
    await abrirSimulado(isExamMode, ['car']);
    h.recordAnswer.mockResolvedValue({ status: 'pending', clientOpId: 'op-p' });
    h.salvar.mockResolvedValue({ status: 'pending', clientOpId: 'sim-p' });
    fireEvent.click(alternativa('A'));
    if (!isExamMode) fireEvent.click(confirmar());
    await assentar();
    await finalizar();
    await chegou('op-p');

    expect(quadro('errada')).toBeTruthy();
    expect(rolagens()).toEqual([]);
  });

  it('10. sessão em andamento: recusada que o reenvio entrega depois não move a página; o envio direto move', async () => {
    const onConfirm = vi.fn();
    const cartaoDaSessao = (status: 'open' | 'sending' | 'pending' | 'failed' | 'confirmed') => (
      <QuestionCard
        question={questao()}
        discipline={CARDIO}
        onOpenCompendium={() => {}}
        studySession={{
          selectedOption: 'A',
          status,
          review: status === 'confirmed' ? gabarito('A') : null,
          isClosed: status === 'failed',
          announces: true,
          isFinishing: false,
          onSelect: () => {},
          onConfirm,
        }}
      />
    );
    const view = render(cartaoDaSessao('open'));
    await assentar();
    fireEvent.click(confirmar());
    expect(onConfirm).toHaveBeenCalledTimes(1);
    for (const status of ['sending', 'pending', 'failed', 'confirmed'] as const) {
      view.rerender(cartaoDaSessao(status));
      await assentar();
    }
    expect(quadro('errada')).toBeTruthy();
    expect(rolagens()).toEqual([]);
    cleanup();

    const outra = render(cartaoDaSessao('open'));
    await assentar();
    fireEvent.click(confirmar());
    for (const status of ['sending', 'confirmed'] as const) {
      outra.rerender(cartaoDaSessao(status));
      await assentar();
    }
    expect(rolagens()).toHaveLength(1);
  });

  it.each([
    ['Prova', true],
    ['Estudos', false],
  ])('11. Modo %s: com falha na correção da nota, o resultado sai sem Hígia', async (_nome, isExamMode) => {
    await abrirSimulado(isExamMode, ['car']);
    await percorrer(['A'], isExamMode);
    h.salvar.mockResolvedValue({ status: 'failed', clientOpId: 'sim-f' });
    await finalizar();

    expect(screen.getByText('Falha na correção')).toBeTruthy();
    expect(falas()).toEqual([]);
  });

  it.each([
    ['Prova', true],
    ['Estudos', false],
  ])('11. Modo %s: pendente não tem Hígia e, quando vira nota, tem', async (_nome, isExamMode) => {
    await abrirSimulado(isExamMode, ['car']);
    await percorrer(['A'], isExamMode);
    h.salvar.mockResolvedValue({ status: 'pending', clientOpId: 'sim-p' });
    await finalizar();
    expect(screen.getByText('Correção pendente')).toBeTruthy();
    expect(falas()).toEqual([]);

    await act(async () =>
      h.notas.get('sim-p')!({ status: 'confirmed', result: { score: 0, correctCount: 0, totalCount: 1 } })
    );
    await assentar();

    expect(falas()).toEqual([FEITO('Cardiologia')]);
  });
});
