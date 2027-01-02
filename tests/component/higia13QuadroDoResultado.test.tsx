import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Question, QuestionReviewResult, SimuladoConfig } from '../../src/types';
import { DEFAULT_GENERAL_COMMENTARY, DEFAULT_HIGH_YIELD_SUMMARY } from '../../src/utils/questionsImport';
import { reguaDeAlvo } from '../helpers/reguaDeAlvo';
import { reguaDeEstilo } from '../helpers/reguaDeEstilo';

// HIGIA-13: depois de responder, o quadro explica a alternativa marcada e a certa, sem repetir texto.
// QuestionCard e SimuladoSession reais; só os repositórios são falsos.

const h = vi.hoisted(() => ({
  recordAnswer: vi.fn(),
  getQuestionReview: vi.fn(),
  save: vi.fn(),
  ouvintes: new Map<string, (c: unknown) => void>(),
}));

vi.mock('../../src/repositories/AnswersRepository', () => ({
  answersRepository: {
    recordAnswer: (...args: unknown[]) => h.recordAnswer(...args),
    getAnswers: async () => ({}),
    getAttempts: async () => [],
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
    saveSimuladoSession: (...args: unknown[]) => h.save(...args),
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

const { QuestionCard } = await import('../../src/components/questions/QuestionCard');
const { SimuladoSession } = await import('../../src/components/questions/SimuladoSession');

const LETRAS = 'ABCDEFG'.split('');

const questao = (n = 4, extra: Partial<Question> = {}, mecanismos: Record<string, string> = {}, id = 'q') =>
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
    options: LETRAS.slice(0, n).map((letter) => ({
      letter,
      text: `Alternativa ${letter}`,
      explanation: '',
      mechanismReference: mecanismos[letter],
    })),
    generalCommentary: '',
    highYieldSummary: '',
    tags: [],
    ...extra,
  }) as unknown as Question;

interface Gabarito {
  n?: number;
  certa?: string;
  isCorrect?: boolean;
  exp?: Record<string, string>;
  comentario?: string;
  resumo?: string;
  semAlternativas?: boolean;
  fontes?: QuestionReviewResult['references'];
}
const gabarito = (marcada: string, g: Gabarito = {}): QuestionReviewResult => {
  const certa = g.certa ?? 'B';
  return {
    isCorrect: g.isCorrect ?? marcada === certa,
    correctOptionId: `id-${certa}`,
    generalCommentary: g.comentario ?? 'COMENT',
    highYieldSummary: g.resumo ?? 'RESUMO',
    options: g.semAlternativas
      ? []
      : LETRAS.slice(0, g.n ?? 4).map((letter) => ({
          optionId: `id-${letter}`,
          letter,
          isCorrect: letter === certa,
          explanation: g.exp?.[letter] ?? `EXP-${letter}`,
        })),
    references: g.fontes ?? [],
  };
};

const assentar = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
const alternativa = (letra: string) =>
  screen.getByText(`Alternativa ${letra}`, { selector: 'span' }).closest('[role="button"]') as HTMLElement;
const confirmar = () => screen.queryByRole('button', { name: 'Confirmar Resposta' }) as HTMLButtonElement | null;

/** Responde agora, no cartão avulso. */
async function responder(marcada: string, g: Gabarito = {}, pergunta = questao(g.n)) {
  h.recordAnswer.mockResolvedValue({ status: 'confirmed', clientOpId: 'op', review: gabarito(marcada, g) });
  const view = render(<QuestionCard question={pergunta} onOpenCompendium={() => {}} />);
  await assentar();
  fireEvent.click(alternativa(marcada));
  fireEvent.click(confirmar()!);
  await assentar();
  return view;
}

/** Abre uma questão já respondida antes. */
async function reabrir(marcada: string, g: Gabarito = {}, pergunta = questao(g.n)) {
  const revisao = gabarito(marcada, g);
  h.getQuestionReview.mockResolvedValue(revisao);
  const view = render(
    <QuestionCard
      question={pergunta}
      onOpenCompendium={() => {}}
      hydrated={{
        answer: {
          questionId: pergunta.id,
          selectedOption: marcada,
          isCorrect: revisao.isCorrect,
          timestamp: '2026-12-01T00:00:00Z',
        } as never,
        bookmarked: false,
        reaction: null,
        known: true,
      }}
    />
  );
  await assentar();
  return view;
}

/** Como no navegador: o clique leva o foco junto, e a tecla vai para quem está com ele. */
const clicarComFoco = (no: HTMLElement) => {
  act(() => no.focus());
  fireEvent.click(no);
};
async function teclar(key: string) {
  fireEvent.keyDown(document.activeElement ?? document.body, { key });
  await assentar();
}
const enviadas = () => h.recordAnswer.mock.calls.map(([registro]) => registro.selectedOption);
const marcada = () => LETRAS.slice(0, 4).filter((l) => alternativa(l).getAttribute('aria-pressed') === 'true');

const vezes = (texto: string) => document.body.textContent!.split(texto).length - 1;
const tem = (texto: string) => screen.queryByText(texto, { exact: true }) !== null;
const quadro = (titulo: string) => screen.getByText(titulo, { exact: true }).closest('[data-quadro]') as HTMLElement;
const botaoDasOutras = () => screen.queryByRole('button', { name: /^Explicação de / });
const votos = () => screen.getByTitle('Explicação útil');
const antesDe = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

const ERRADA = 'Por que a sua está errada';
const POR_QUE_CERTA = 'Por que esta é a certa';
const INCORRETA = 'Resposta incorreta';
const CORRETA = 'Resposta correta';
const LEMBRAR = 'Para lembrar';
const COMENTARIO = 'Comentário da questão';
const AMANHA = 'Ela volta a partir de amanhã.';
const CADERNO = 'Esta questão foi para o seu caderno de erros.';
const MUDOU = 'O gabarito desta questão mudou depois da sua resposta.';
const SELECIONE = 'Selecione uma alternativa para responder.';
const PENDENTE = 'Resposta guardada. Aguardando o servidor confirmar o gabarito.';
const TITULOS = [ERRADA, POR_QUE_CERTA, INCORRETA, CORRETA, LEMBRAR, COMENTARIO, MUDOU];
const semNadaDoQuadro = () => {
  for (const titulo of TITULOS) expect([titulo, tem(titulo)]).toEqual([titulo, false]);
  expect(document.body.textContent).not.toMatch(/EXP-|COMENT|RESUMO|Resposta certa:|Explicação de/);
  expect(tem(CADERNO)).toBe(false);
};

beforeEach(() => {
  localStorage.clear();
  // HIGIA-10b: desligada, o quadro traz só o que estes casos medem, sem a fala da Hígia.
  localStorage.setItem('synapse_ui_mostrar_higia_v1', 'false');
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  h.ouvintes.clear();
  h.recordAnswer.mockReset();
  h.getQuestionReview.mockReset();
  h.save.mockReset();
});
afterEach(cleanup);

describe('HIGIA-13 — o quadro do resultado', () => {
  it('1. regressão HIGIA-13: no erro, resumo e comentário aparecem uma vez e os títulos antigos saem', async () => {
    await responder('A');
    expect(vezes('RESUMO')).toBe(1);
    expect(vezes('COMENT')).toBe(1);
    expect(document.body.textContent).not.toMatch(
      /Ponto-chave|Mecanismo Negligenciado|Distrator|Pérola High-Yield|Por que está correta|Por que está incorreta/i
    );
  });

  it('2. erro em A: a sua e a certa, cada uma no seu quadro, uma vez, na ordem', async () => {
    await responder('A');
    expect(quadro(ERRADA).textContent).toContain('EXP-A');
    expect(quadro(ERRADA).textContent).not.toContain('EXP-B');
    expect(quadro(POR_QUE_CERTA).textContent).toContain('EXP-B');
    expect(quadro(POR_QUE_CERTA).textContent).not.toContain('EXP-A');
    expect(vezes('EXP-A')).toBe(1);
    expect(vezes('EXP-B')).toBe(1);
    const ordem = [
      quadro(ERRADA),
      quadro(POR_QUE_CERTA),
      screen.getByText(AMANHA),
      screen.getByText(LEMBRAR),
      screen.getByText(COMENTARIO),
      botaoDasOutras()!,
      votos(),
    ];
    ordem.slice(1).forEach((no, i) => expect([i, antesDe(ordem[i], no)]).toEqual([i, true]));
  });

  it('3. erro em D: as outras ficam fora da página até o toque, cada uma com a sua letra', async () => {
    await responder('D');
    const botao = botaoDasOutras()!;
    expect(botao.textContent).toBe('Explicação de A e C');
    expect(botao.getAttribute('aria-expanded')).toBe('false');
    expect(document.body.innerHTML).not.toMatch(/EXP-A|EXP-C/);

    for (let volta = 0; volta < 3; volta++) {
      fireEvent.click(botao);
      expect(botao.getAttribute('aria-expanded')).toBe('true');
      expect(botao.textContent).toBe('Explicação de A e C');
      expect(screen.getByText('Alternativa A', { selector: ':not(span)' }).parentElement!.textContent).toBe('Alternativa AEXP-A');
      expect(screen.getByText('Alternativa C', { selector: ':not(span)' }).parentElement!.textContent).toBe('Alternativa CEXP-C');
      expect([vezes('EXP-A'), vezes('EXP-C')]).toEqual([1, 1]);
      fireEvent.click(botao);
      expect(botao.getAttribute('aria-expanded')).toBe('false');
      expect(document.body.innerHTML).not.toMatch(/EXP-A|EXP-C/);
    }
  });

  it('4. acerto em B: um quadro verde só, comentário e resumo uma vez', async () => {
    await responder('B');
    expect(quadro(CORRETA).textContent).toContain('EXP-B');
    expect(document.querySelectorAll('[data-quadro]')).toHaveLength(1);
    expect(tem(ERRADA)).toBe(false);
    expect(tem(POR_QUE_CERTA)).toBe(false);
    expect(botaoDasOutras()!.textContent).toBe('Explicação de A, C e D');
    expect([vezes('EXP-B'), vezes('COMENT'), vezes('RESUMO')]).toEqual([1, 1, 1]);
  });

  /** As marcas que estão na tela, com a letra da alternativa de cada uma. */
  const marcas = () =>
    screen
      .queryAllByText(/^(Sua resposta|Certa|Sua resposta, certa)$/)
      .map((no) => `${no.closest('[role="button"]')!.textContent!.match(/Alternativa ([A-G])/)![1]}: ${no.textContent}`);

  it('5. marcas no erro e no acerto, e nenhuma antes de responder', async () => {
    h.recordAnswer.mockResolvedValue({ status: 'confirmed', clientOpId: 'op', review: gabarito('A') });
    render(<QuestionCard question={questao()} onOpenCompendium={() => {}} />);
    await assentar();
    fireEvent.click(alternativa('A'));
    expect(marcas()).toEqual([]);
    cleanup();

    await responder('A');
    expect(marcas()).toEqual(['A: Sua resposta', 'B: Certa']);
    cleanup();

    await responder('B');
    expect(marcas()).toEqual(['B: Sua resposta, certa']);
  });

  it('5. correção pendente: nada do quadro nem marca; quando ela chega, o quadro aparece sozinho', async () => {
    h.recordAnswer.mockResolvedValue({ status: 'pending', clientOpId: 'op' });
    render(<QuestionCard question={questao()} onOpenCompendium={() => {}} />);
    await assentar();
    fireEvent.click(alternativa('A'));
    fireEvent.click(confirmar()!);
    await assentar();
    expect(marcas()).toEqual([]);
    expect(screen.getByText(PENDENTE)).toBeTruthy();
    semNadaDoQuadro();

    act(() => h.ouvintes.get('op')!({ status: 'confirmed', review: gabarito('A') }));
    await assentar();
    expect(quadro(ERRADA).textContent).toContain('EXP-A');
    expect(marcas()).toEqual(['A: Sua resposta', 'B: Certa']);
  });

  it('5. gabarito que não carregou: só o aviso de conexão', async () => {
    h.getQuestionReview.mockRejectedValue(new TypeError('Failed to fetch'));
    render(
      <QuestionCard
        question={questao()}
        onOpenCompendium={() => {}}
        hydrated={{
          answer: { questionId: 'q', selectedOption: 'A', isCorrect: false, timestamp: '2026-12-01T00:00:00Z' } as never,
          bookmarked: false,
          reaction: null,
          known: true,
        }}
      />
    );
    await screen.findByText(/Sem conex/);
    expect(marcas()).toEqual([]);
    semNadaDoQuadro();
  });

  it('5. alternativa riscada que era a marcada ou a certa perde o risco; a outra continua riscada', async () => {
    h.recordAnswer.mockResolvedValue({ status: 'confirmed', clientOpId: 'op', review: gabarito('A') });
    render(<QuestionCard question={questao()} onOpenCompendium={() => {}} />);
    await assentar();
    const riscar = screen.getAllByTitle('Riscar alternativa');
    for (const i of [0, 1, 2]) fireEvent.click(riscar[i]);
    fireEvent.click(alternativa('A'));
    fireEvent.click(confirmar()!);
    await assentar();

    for (const texto of ['Sua resposta', 'Certa']) {
      for (let no: HTMLElement | null = screen.getByText(texto); no; no = no.parentElement) {
        expect(no.className).not.toMatch(/line-through|opacity-40/);
      }
    }
    expect(alternativa('C').className).toMatch(/opacity-40 line-through/);
    expect(alternativa('D').className).not.toMatch(/line-through/);
  });

  const borda = () => document.querySelector('[data-answer-origin]')!.className;

  it('5b. gabarito mudou para a marcada: vale o atual, com a frase, sem a de quando volta', async () => {
    await reabrir('B', { certa: 'B', isCorrect: false });
    expect(tem(CORRETA)).toBe(true);
    expect([tem(ERRADA), tem(INCORRETA)]).toEqual([false, false]);
    expect(vezes('EXP-B')).toBe(1);
    expect(marcas()).toEqual(['B: Sua resposta, certa']);
    expect(quadro(CORRETA).textContent).toContain(MUDOU);
    expect([tem(CADERNO), tem(AMANHA)]).toEqual([false, false]);
    expect(borda()).toContain('border-emerald-400');
  });

  it('5b. gabarito mudou contra a marcada: erro, com a frase, sem a de quando volta', async () => {
    await reabrir('A', { certa: 'B', isCorrect: true });
    expect(quadro(ERRADA).textContent).toContain('EXP-A');
    expect(quadro(ERRADA).textContent).toContain(MUDOU);
    expect(quadro(POR_QUE_CERTA).textContent).toContain('EXP-B');
    expect(vezes(MUDOU)).toBe(1);
    expect(marcas()).toEqual(['A: Sua resposta', 'B: Certa']);
    expect([tem(CADERNO), tem(AMANHA)]).toEqual([false, false]);
    expect(borda()).toContain('border-rose-400');
  });

  it('5b. respondida agora com a conta discordando: nem a frase de quando volta aparece', async () => {
    await responder('A', { certa: 'B', isCorrect: true });
    expect(tem(MUDOU)).toBe(true);
    expect([tem(CADERNO), tem(AMANHA)]).toEqual([false, false]);
  });

  it.each([
    ['A', 'B'],
    ['B', 'B'],
  ])('5b. conta igual à gravada (marcada %s): sem a frase', async (marcada, certa) => {
    await reabrir(marcada, { certa });
    expect(tem(MUDOU)).toBe(false);
  });

  it.each([
    [2, 'A', null],
    [2, 'B', 'Explicação de A'],
    [4, 'A', 'Explicação de C e D'],
    [5, 'A', 'Explicação de C, D e E'],
    [7, 'B', 'Explicação de A, C, D, E, F e G'],
  ])('6. %i alternativas, marcada %s → %s', async (n, marcada, nome) => {
    await responder(marcada, { n });
    expect(botaoDasOutras()?.textContent ?? null).toBe(nome);
  });

  it('7. sem a explicação da marcada: o vermelho diz só "Resposta incorreta"', async () => {
    await responder('A', { exp: { A: '   ' } });
    expect(quadro(INCORRETA).textContent).toBe(INCORRETA);
    expect(tem(ERRADA)).toBe(false);
    expect(quadro(POR_QUE_CERTA).textContent).toContain('EXP-B');
  });

  it('7. sem a explicação da certa, no erro: "Resposta certa: B"', async () => {
    await responder('A', { exp: { B: '' } });
    expect(screen.getByText('Resposta certa: B').closest('[data-quadro]')!.textContent).toBe('Resposta certa: B');
    expect(tem(POR_QUE_CERTA)).toBe(false);
    expect(tem(ERRADA)).toBe(true);
  });

  it('7. sem a explicação da certa, no acerto: só "Resposta correta"', async () => {
    await responder('B', { exp: { B: ' ' } });
    expect(quadro(CORRETA).textContent).toBe(CORRETA);
  });

  it('7. sem a explicação de uma das outras, ela sai do botão; sem nenhuma, não há botão', async () => {
    await responder('A', { exp: { C: '' } });
    expect(botaoDasOutras()!.textContent).toBe('Explicação de D');
    cleanup();
    await responder('A', { exp: { C: '', D: ' ' } });
    expect(botaoDasOutras()).toBeNull();
  });

  it('7. sem comentário, sem o título dele; sem resumo, sem "Para lembrar"', async () => {
    await responder('A', { comentario: '' });
    expect([tem(COMENTARIO), tem(LEMBRAR)]).toEqual([false, true]);
    cleanup();
    await responder('A', { resumo: '  ' });
    expect([tem(COMENTARIO), tem(LEMBRAR)]).toEqual([true, false]);
  });

  it.each([
    ['A', INCORRETA],
    ['B', CORRETA],
  ])('7. gabarito sem alternativas (marcada %s): só "%s", a certa não é adivinhada', async (marcada, titulo) => {
    await responder(marcada, { semAlternativas: true });
    expect(quadro(titulo).textContent).toBe(titulo);
    expect(document.querySelectorAll('[data-quadro]')).toHaveLength(1);
    expect(document.body.textContent).not.toMatch(/Resposta certa|EXP-/);
    expect(botaoDasOutras()).toBeNull();
    expect(marcas()).toEqual([`${marcada}: ${marcada === 'B' ? 'Sua resposta, certa' : 'Sua resposta'}`]);
  });

  /** Os textos do que vem depois da linha que abre o resultado. */
  const resultado = () => Array.from(votos().closest('.border-t')!.parentElement!.children);

  it('7. tudo faltando de uma vez: só o título, a pergunta do motivo, a frase de quando volta e os votos', async () => {
    await responder('A', { semAlternativas: true, comentario: '', resumo: '' });
    const blocos = resultado();
    expect(blocos).toHaveLength(4);
    expect(blocos[0].textContent).toBe(INCORRETA);
    expect(blocos[1].textContent).toMatch(/^Por que você errou\? \(opcional\)/);
    expect(blocos[2].textContent).toBe(AMANHA);
    expect(blocos[3].contains(votos())).toBe(true);
  });

  it('7. alternativas sem nenhuma explicação: os dois títulos de resultado, sem texto inventado', async () => {
    await responder('A', { exp: { A: '', B: '', C: '', D: '' }, comentario: '', resumo: '' });
    const pergunta = 'Por que você errou? (opcional)Não sabiaConfundiLi rápido';
    expect(resultado().map((b) => b.textContent).slice(0, 4)).toEqual([INCORRETA, 'Resposta certa: B', pergunta, AMANHA]);
    expect(resultado()).toHaveLength(5);
  });

  it.each([
    ['exatos', DEFAULT_GENERAL_COMMENTARY, DEFAULT_HIGH_YIELD_SUMMARY],
    ['com espaço nas pontas', `  ${DEFAULT_GENERAL_COMMENTARY} \n`, ` ${DEFAULT_HIGH_YIELD_SUMMARY}  `],
  ])('8. textos padrão %s contam como falta', async (_n, comentario, resumo) => {
    await reabrir('A', { comentario, resumo });
    expect([tem(COMENTARIO), tem(LEMBRAR)]).toEqual([false, false]);
    expect(vezes(DEFAULT_GENERAL_COMMENTARY)).toBe(0);
    expect(vezes(DEFAULT_HIGH_YIELD_SUMMARY)).toBe(0);
  });

  it('8. a frase padrão no meio de outro texto aparece inteira', async () => {
    const comentario = `Antes. ${DEFAULT_GENERAL_COMMENTARY} Depois.`;
    const resumo = `Antes. ${DEFAULT_HIGH_YIELD_SUMMARY} Depois.`;
    await reabrir('A', { comentario, resumo });
    expect(screen.getByText(comentario)).toBeTruthy();
    expect(screen.getByText(resumo)).toBeTruthy();
  });

  /** "catalogada" em qualquer lugar que não seja o aviso de 3,5 s. */
  const catalogadaForaDoAviso = () =>
    screen.queryAllByText(/catalogada/).filter((no) => !no.textContent!.startsWith('Resposta incorreta.'));

  it('9. erro respondido agora: só a frase de quando volta', async () => {
    await responder('A');
    expect([tem(AMANHA), tem(CADERNO)]).toEqual([true, false]);
    expect(catalogadaForaDoAviso()).toHaveLength(0);
  });

  it('9. questão reaberta: errada mostra só a do caderno; certa, nenhuma das duas', async () => {
    await reabrir('A');
    expect([tem(AMANHA), tem(CADERNO)]).toEqual([false, true]);
    expect(antesDe(screen.getByText(CADERNO), screen.getByText(LEMBRAR))).toBe(true);
    expect(antesDe(quadro(POR_QUE_CERTA), screen.getByText(CADERNO))).toBe(true);
    expect(catalogadaForaDoAviso()).toHaveLength(0);
    cleanup();
    await reabrir('B');
    expect([tem(AMANHA), tem(CADERNO)]).toEqual([false, false]);
  });

  it('11. marcar não acrescenta texto, e o botão segue à direita', async () => {
    render(<QuestionCard question={questao()} onOpenCompendium={() => {}} />);
    await assentar();
    const linha = () => confirmar()!.parentElement!;
    expect(screen.getByText(SELECIONE)).toBeTruthy();
    expect(confirmar()!.className.split(' ')).toContain('ml-auto');
    fireEvent.click(alternativa('B'));
    expect(document.body.textContent).not.toMatch(/selecionada\./);
    // O que sobra do convite não se vê nem é lido; ele só segura o lugar do botão.
    for (const no of Array.from(linha().children)) {
      if (no !== confirmar()) expect(no.className.split(' ')).toContain('invisible');
    }
    expect(confirmar()!.className.split(' ')).toContain('ml-auto');
  });

  it('12. negrito e link nos quadros, na lista aberta, no comentário e no resumo', async () => {
    const rico = (nome: string) => `**negrito ${nome}** [1](#ref-1)`;
    const exp = { A: rico('A'), B: rico('B') };
    const conferir = (bloco: HTMLElement, nome: string) => {
      expect(bloco.querySelector('strong')!.textContent).toBe(`negrito ${nome}`);
      expect(bloco.querySelector('a[href="#ref-1"]')).toBeTruthy();
      expect(bloco.textContent).not.toMatch(/\*|\[|\]/);
    };
    await responder('A', { exp, comentario: rico('com'), resumo: rico('res') });
    conferir(quadro(ERRADA), 'A');
    conferir(quadro(POR_QUE_CERTA), 'B');
    conferir(screen.getByText(COMENTARIO).parentElement!, 'com');
    conferir(screen.getByText(LEMBRAR).parentElement!, 'res');
    cleanup();

    await responder('C', { exp });
    fireEvent.click(botaoDasOutras()!);
    conferir(screen.getByText('Alternativa A', { selector: ':not(span)' }).parentElement!, 'A');
  });

  it('13. o mecanismo acompanha a explicação dele, no quadro ou na lista', async () => {
    await responder('A', {}, questao(4, {}, { A: 'MEC-A', C: 'MEC-C' }));
    expect(quadro(ERRADA).textContent).toContain('Mecanismo: MEC-A');
    expect(document.body.textContent).not.toContain('MEC-C');
    fireEvent.click(botaoDasOutras()!);
    expect(screen.getByText('Alternativa C', { selector: ':not(span)' }).parentElement!.textContent).toBe(
      'Alternativa CEXP-CMecanismo: MEC-C'
    );
  });

  it('13. mecanismo sozinho, sem explicação, conta como texto', async () => {
    await responder('A', { exp: { A: '', B: '', C: '', D: '' } }, questao(4, {}, { A: 'MEC-A', B: 'MEC-B', C: 'MEC-C' }));
    expect(quadro(ERRADA).textContent).toBe(`${ERRADA}Mecanismo: MEC-A`);
    expect(quadro(POR_QUE_CERTA).textContent).toBe(`${POR_QUE_CERTA}Mecanismo: MEC-B`);
    expect(botaoDasOutras()!.textContent).toBe('Explicação de C');
    fireEvent.click(botaoDasOutras()!);
    expect(screen.getByText('Alternativa C', { selector: ':not(span)' }).parentElement!.textContent).toBe(
      'Alternativa CMecanismo: MEC-C'
    );
  });

  it('14. fontes, aviso de erro no gabarito e votos seguem; sem material na tela', async () => {
    await reabrir(
      'A',
      { fontes: [{ sourceId: 's1', citationText: 'Fonte Um.', url: 'https://exemplo.org' }] as never },
      questao(4, { compendiumRefId: 'c1' })
    );
    expect(screen.getByText('Bibliografia & Diretrizes da Questão (ABNT NBR 6023):')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Notou erro no gabarito ou comentário?' })).toBeTruthy();
    expect(screen.getByText('Esta explicação te ajudou?')).toBeTruthy();
    expect(antesDe(botaoDasOutras()!, screen.getByText('Bibliografia & Diretrizes da Questão (ABNT NBR 6023):'))).toBe(true);
    expect(screen.queryByRole('button', { name: 'Reportar Erro' })).toBeNull();
    fireEvent.click(screen.getByTitle('Explicação confusa'));
    await assentar();
    expect(screen.getByRole('button', { name: 'Reportar Erro' })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Biblioteca|Material/);
  });

  it('15. o botão das outras é nativo, com 44 px, e o foco fica nele', async () => {
    await responder('A');
    const botao = botaoDasOutras() as HTMLButtonElement;
    expect([botao.tagName, botao.type]).toEqual(['BUTTON', 'button']);
    expect(botao.className.split(' ')).toContain('min-h-11');
    expect(reguaDeAlvo(botao.parentElement!).filter((a) => a.includes('Explicação de'))).toEqual([]);
    botao.focus();
    for (const aberto of ['true', 'false']) {
      fireEvent.click(botao);
      expect(botao.getAttribute('aria-expanded')).toBe(aberto);
      expect(document.activeElement).toBe(botao);
    }
  });

  it('o arquivo novo segue a régua de estilo', () => {
    expect(reguaDeEstilo(['src/components/questions/QuadroDoResultado.tsx'])).toEqual([]);
  });
});

describe('HIGIA-13 — 17. Enter fora da sessão de estudos', () => {
  async function comBMarcada() {
    h.recordAnswer.mockResolvedValue({ status: 'confirmed', clientOpId: 'op', review: gabarito('B') });
    render(
      <>
        <button type="button">Pomodoro</button>
        <a href="#fora">Link de fora</a>
        <div role="dialog">
          <input type="checkbox" aria-label="fora" />
          <span tabIndex={-1}>Texto da janela</span>
        </div>
        <QuestionCard question={questao()} onOpenCompendium={() => {}} />
      </>
    );
    await assentar();
    fireEvent.mouseEnter(document.querySelector('[data-answer-origin]')!);
    fireEvent.click(alternativa('B'));
  }
  /** `true` quando ninguém cancelou a tecla: o navegador faz o clique do botão focado. */
  async function enter(alvo: () => Element, extra: Record<string, unknown> = {}) {
    let livre = true;
    const no = alvo();
    (no as HTMLElement).focus();
    livre = fireEvent.keyDown(no, { key: 'Enter', ...extra });
    await assentar();
    return livre;
  }

  it.each<[string, () => Element]>([
    ['botão de fora', () => screen.getByRole('button', { name: 'Pomodoro' })],
    ['link de fora', () => screen.getByRole('link', { name: 'Link de fora' })],
    ['janela', () => screen.getByText('Texto da janela')],
    ['"Favoritar" do cartão', () => screen.getByTitle('Favoritar questão')],
    ['"Riscar" de uma alternativa', () => screen.getAllByTitle('Riscar alternativa')[1]],
  ])('foco em %s: não envia, e a tecla segue para o elemento', async (_n, alvo) => {
    await comBMarcada();
    expect(await enter(alvo)).toBe(true);
    expect(h.recordAnswer).toHaveBeenCalledTimes(0);
  });

  it.each<[string, () => Element]>([
    ['na alternativa marcada', () => alternativa('B')],
    ['no corpo da página', () => document.body],
  ])('foco %s: 1 envio', async (_n, alvo) => {
    await comBMarcada();
    await enter(alvo);
    expect(h.recordAnswer).toHaveBeenCalledTimes(1);
    expect(h.recordAnswer.mock.calls[0][0]).toMatchObject({ selectedOption: 'B' });
  });

  it.each<[string, () => Element]>([
    ['na alternativa marcada', () => alternativa('B')],
    ['no corpo da página', () => document.body],
  ])('tecla presa com o foco %s: nenhum envio', async (_n, alvo) => {
    await comBMarcada();
    await enter(alvo, { repeat: true });
    expect(h.recordAnswer).toHaveBeenCalledTimes(0);
  });

  it('foco noutra alternativa: Enter marca essa, sem enviar', async () => {
    await comBMarcada();
    await enter(() => alternativa('C'));
    expect(alternativa('C').getAttribute('aria-pressed')).toBe('true');
    expect(h.recordAnswer).toHaveBeenCalledTimes(0);
  });
});

describe('HIGIA-13 — a tecla confirma o que foi marcado por último (R11, rodada 2)', () => {
  async function abrirCartao(comCursor = true) {
    h.recordAnswer.mockResolvedValue({ status: 'confirmed', clientOpId: 'op', review: gabarito('C') });
    render(<QuestionCard question={questao()} onOpenCompendium={() => {}} />);
    await assentar();
    if (comCursor) fireEvent.mouseEnter(document.querySelector('[data-answer-origin]')!);
  }

  it('18. regressão HIGIA-13: clique em B, tecla C, Enter envia C, e só uma vez', async () => {
    await abrirCartao();
    clicarComFoco(alternativa('B'));
    await teclar('c');
    await teclar('Enter');
    expect(enviadas()).toEqual(['C']);
    await teclar('Enter');
    expect(enviadas()).toEqual(['C']);
  });

  it('19. clique em B, tecla C, tecla B, Enter envia B', async () => {
    await abrirCartao();
    clicarComFoco(alternativa('B'));
    await teclar('c');
    await teclar('b');
    await teclar('Enter');
    expect(enviadas()).toEqual(['B']);
  });

  it('19. B riscada pelo botão, que fica com o foco: tecla C, Enter envia C', async () => {
    await abrirCartao();
    clicarComFoco(screen.getAllByTitle('Riscar alternativa')[1]);
    await teclar('c');
    await teclar('Enter');
    expect(enviadas()).toEqual(['C']);
  });

  it('19. com C marcada, Enter na D (alcançada pelo Tab) marca a D sem enviar', async () => {
    await abrirCartao();
    await teclar('c');
    act(() => alternativa('D').focus());
    await teclar('Enter');
    expect(marcada()).toEqual(['D']);
    expect(enviadas()).toEqual([]);
  });

  it('19. letra com o foco numa janela marca como antes e não tira o foco de lá', async () => {
    h.recordAnswer.mockResolvedValue({ status: 'confirmed', clientOpId: 'op', review: gabarito('C') });
    render(
      <>
        <div role="dialog">
          <span tabIndex={-1}>Texto da janela</span>
        </div>
        <QuestionCard question={questao()} onOpenCompendium={() => {}} />
      </>
    );
    await assentar();
    fireEvent.mouseEnter(document.querySelector('[data-answer-origin]')!);
    const janela = screen.getByText('Texto da janela');
    act(() => janela.focus());
    await teclar('c');
    expect(marcada()).toEqual(['C']);
    expect(document.activeElement).toBe(janela);
    await teclar('Enter');
    expect(enviadas()).toEqual([]);
  });

  it('20. foco na alternativa marcada, sem o cursor sobre o cartão: Enter envia a marcada', async () => {
    await abrirCartao(false);
    clicarComFoco(alternativa('B'));
    await teclar('Enter');
    expect(enviadas()).toEqual(['B']);
  });
});

describe('HIGIA-13 — no simulado', () => {
  const config = (isExamMode: boolean): SimuladoConfig => ({
    id: 'sim-13',
    name: 'Simulado',
    disciplineIds: [],
    themeIds: [],
    difficulties: [],
    cycles: [],
    onlyMistakes: false,
    questionCount: 3,
    timeLimitMinutes: 30,
    isExamMode,
  });
  const marcadas: Record<string, string> = {};

  async function abrir(isExamMode: boolean) {
    h.recordAnswer.mockImplementation(async ({ questionId, selectedOption }) => {
      marcadas[questionId] = selectedOption;
      return {
        status: 'confirmed',
        clientOpId: `local-${questionId}`,
        serverClientOpId: `op-${questionId}`,
        review: gabarito(selectedOption),
      };
    });
    h.getQuestionReview.mockImplementation(async (id: string) => gabarito(marcadas[id] ?? 'A'));
    h.save.mockResolvedValue({ status: 'confirmed', clientOpId: 'sim-op', result: { score: 0, correctCount: 0, totalCount: 3 } });
    render(
      <SimuladoSession
        config={config(isExamMode)}
        questions={['q1', 'q2', 'q3'].map((id) => questao(4, {}, {}, id))}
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
  async function confirmarNoSimulado(letra: string) {
    fireEvent.click(alternativa(letra));
    fireEvent.click(confirmar()!);
    await assentar();
  }

  it('9 e 10. Modo Estudos: a frase do caderno, e o botão volta fechado em cada questão', async () => {
    await abrir(false);
    await confirmarNoSimulado('A');
    await irPara(2);
    await confirmarNoSimulado('C');
    await irPara(1);
    expect([tem(CADERNO), tem(AMANHA)]).toEqual([true, false]);
    fireEvent.click(botaoDasOutras()!);
    expect(botaoDasOutras()!.getAttribute('aria-expanded')).toBe('true');

    await irPara(2);
    expect(botaoDasOutras()!.textContent).toBe('Explicação de A e D');
    expect(botaoDasOutras()!.getAttribute('aria-expanded')).toBe('false');
    expect(vezes('EXP-A')).toBe(0);
    await irPara(1);
    expect(botaoDasOutras()!.textContent).toBe('Explicação de C e D');
    expect(botaoDasOutras()!.getAttribute('aria-expanded')).toBe('false');
    expect(vezes('EXP-C')).toBe(0);
  });

  it('9 e 10. Modo Prova: nada do quadro em andamento; no fim, só a respondida o mostra', async () => {
    await abrir(true);
    fireEvent.click(alternativa('A'));
    marcadas.q1 = 'A';
    await assentar();
    semNadaDoQuadro();

    fireEvent.click(screen.getByRole('button', { name: 'Finalizar Prova' }));
    await assentar();
    await irPara(1);
    expect(quadro(ERRADA).textContent).toContain('EXP-A');
    expect(quadro(POR_QUE_CERTA).textContent).toContain('EXP-B');
    expect([tem(CADERNO), tem(AMANHA)]).toEqual([true, false]);

    await irPara(2);
    semNadaDoQuadro();
    expect(screen.queryByText(/^(Sua resposta|Certa|Sua resposta, certa)$/)).toBeNull();
  });

  it('21. Modo Estudos: clique em B, tecla C, Enter envia C, e só uma vez', async () => {
    await abrir(false);
    clicarComFoco(alternativa('B'));
    await teclar('c');
    await teclar('Enter');
    await teclar('Enter');
    expect(enviadas()).toEqual(['C']);
  });

  it('21. Modo Prova em andamento: clique em B, tecla C, Enter não devolve a marca para B', async () => {
    await abrir(true);
    fireEvent.mouseEnter(document.querySelector('[data-answer-origin]')!);
    clicarComFoco(alternativa('B'));
    await teclar('c');
    await teclar('Enter');
    expect(marcada()).toEqual(['C']);
    expect(enviadas()).toEqual([]);
  });
});
