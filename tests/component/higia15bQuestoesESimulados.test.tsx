import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { readFileSync } from 'node:fs';
import { reguaDeEstilo } from '../helpers/reguaDeEstilo';
import { reguaDeAlvo } from '../helpers/reguaDeAlvo';
import type { Question, SimuladoSessionData } from '../../src/types';

// HIGIA-15b — Questões, Simulados e a busca global com a cara do Início e as
// medidas da 15a. (Regressão: filtros de 11 e 12 px, botões de banca com cerca
// de 26 px, o filtro ligado escondido à direita e "Exibindo 1 questões".)

const h = vi.hoisted(() => ({
  materiais: false,
  guardado: {} as Record<string, unknown>,
  historico: [] as unknown[],
}));

vi.mock('../../src/config/materiaisNaTela', () => ({
  get MATERIAIS_NA_TELA() {
    return h.materiais;
  },
}));
vi.mock('../../src/services/storage', () => ({
  StorageService: {
    getUIState: (k: string, d: unknown) => (k in h.guardado ? h.guardado[k] : d),
    setUIState: (k: string, v: unknown) => {
      h.guardado[k] = v;
    },
  },
}));
vi.mock('../../src/hooks/useScrollMemory', () => ({ useScrollMemory: () => undefined }));
vi.mock('../../src/repositories/AnswersRepository', () => ({ answersRepository: { getAnswers: async () => ({}) } }));
vi.mock('../../src/repositories/BookmarksRepository', () => ({
  bookmarksRepository: { getBookmarks: async () => ({ questions: [], compendiums: [], flashcards: [] }) },
}));
vi.mock('../../src/repositories/QuestionReactionsRepository', () => ({
  questionReactionsRepository: { getMyReactions: async () => ({}) },
}));
vi.mock('../../src/repositories/SimuladosRepository', () => ({
  simuladosRepository: { getSimuladoHistory: async () => h.historico },
}));
vi.mock('../../src/repositories/MaterialSearchRepository', () => ({
  searchMaterials: async () => [
    {
      materialId: 'm1',
      title: 'Material fictício',
      titleMarked: 'Material fictício',
      status: 'draft',
      disciplineId: 'd1',
      disciplineName: 'Alfa',
      treePath: ['Alfa', 'Tema fictício'],
      sectionId: 's1',
      sectionTitleMarked: 'Parte fictícia',
      snippet: 'Trecho fictício.',
      estimatedReadTimeMinutes: 3,
    },
  ],
}));
// O cartão da questão não é desta ordem.
vi.mock('../../src/components/questions/QuestionCard', () => ({
  QuestionCard: ({ question }: { question: Question }) => <div data-testid="cartao">{question.questionStem}</div>,
}));

const { QuestionsView } = await import('../../src/components/questions/QuestionsView');
const { SimuladosView } = await import('../../src/components/simulados/SimuladosView');
const { GlobalSearchModal } = await import('../../src/components/GlobalSearchModal');

const ARQUIVOS = [
  'src/components/questions/QuestionsView.tsx',
  'src/components/simulados/SimuladosView.tsx',
  'src/components/GlobalSearchModal.tsx',
];

const DISCIPLINAS = [{ id: 'd1', name: 'Alfa' }] as never[];
const TEMAS = [{ id: 't1', disciplineId: 'd1', name: 'Tema fictício' }] as never[];

const questao = (id: string, institution = 'USP', difficulty = 'medio'): Question =>
  ({
    id,
    disciplineId: 'd1',
    themeId: 't1',
    compendiumRefId: '',
    materialLinks: [],
    cycle: 'clinico',
    difficulty,
    institution,
    year: 2024,
    clinicalVignette: '',
    questionStem: `Enunciado girassol ${id}`,
    options: [],
    generalCommentary: '',
    highYieldSummary: 'Resumo fictício.',
    tags: [],
  }) as unknown as Question;

const sessao = (id: string, score: number): SimuladoSessionData =>
  ({
    id,
    config: { id, name: `Prova ${id}`, isExamMode: true, questionCount: 1 },
    questionIds: ['q1'],
    userAnswers: {},
    score,
    totalTimeSeconds: 65,
    startedAt: '2026-05-10T12:00:00.000Z',
  }) as unknown as SimuladoSessionData;

const assentar = () => act(async () => undefined);

async function questoes(props: Partial<React.ComponentProps<typeof QuestionsView>> = {}) {
  const tela = render(
    <QuestionsView
      questions={[questao('q1', 'USP', 'facil'), questao('q2', 'ENARE', 'medio')]}
      disciplines={DISCIPLINAS}
      themes={TEMAS}
      onOpenCompendium={vi.fn()}
      onOpenCreateSimulado={vi.fn()}
      onOpenSimulados={vi.fn()}
      {...props}
    />
  );
  await assentar();
  return tela;
}

async function simulados(props: Partial<React.ComponentProps<typeof SimuladosView>> = {}) {
  const handlers = { onOpenCreateModal: vi.fn(), onStartCustomSimulado: vi.fn(), onUpdate: vi.fn() };
  render(
    <SimuladosView disciplines={DISCIPLINAS} themes={TEMAS} questions={[questao('q1')]} answers={{}} {...handlers} {...props} />
  );
  await assentar();
  return handlers;
}

async function busca(texto = '', questions = [questao('q1')]) {
  const handlers = { onClose: vi.fn(), onNavigateToQuestion: vi.fn(), onNavigateToCompendium: vi.fn() };
  render(<GlobalSearchModal isOpen disciplines={DISCIPLINAS} questions={questions} {...handlers} />);
  if (texto) fireEvent.change(screen.getByRole('textbox'), { target: { value: texto } });
  if (texto && h.materiais) await screen.findByText('Trecho fictício.');
  await assentar();
  return handlers;
}

const botao = (nome: string) => screen.getByRole('button', { name: nome });
const clicar = (nome: string) => fireEvent.click(botao(nome));
const cartoes = () => screen.queryAllByTestId('cartao').map((c) => c.textContent);
const textos = (elementos: ArrayLike<Element>) => Array.from(elementos, (e) => e.textContent?.trim() ?? '');

const rolagens: { alvo: string; opcoes: unknown }[] = [];
let rolar: () => void;

beforeEach(() => {
  h.materiais = false;
  h.guardado = {};
  h.historico = [];
  rolagens.length = 0;
  rolar = () => undefined;
  Element.prototype.scrollIntoView = function (this: Element, opcoes?: unknown) {
    rolagens.push({ alvo: this.textContent ?? '', opcoes });
    rolar();
  } as never;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
});

const ESTADOS: [string, () => Promise<unknown>][] = [
  ['questões', () => questoes()],
  [
    'questões com recorte por material, leitura em andamento e filtro',
    async () => {
      h.materiais = true;
      await questoes({
        filterCompendiumId: 'm1',
        onClearScope: vi.fn(),
        returnToCompendiumContext: { compendiumTitle: 'Material fictício', sectionTitle: 'Parte' } as never,
        onReturnToCompendium: vi.fn(),
      });
      clicar('USP');
    },
  ],
  ['questões com recorte por ids', () => questoes({ scopeQuestionIds: ['q1'], onClearScope: vi.fn() })],
  [
    'questões em foco',
    async () => {
      await questoes();
      clicar('Modo Foco Zen');
    },
  ],
  ['questões sem residência', () => questoes({ questions: [] })],
  ['simulados com histórico', () => ((h.historico = [sessao('a', 80)]), simulados({ aviso: 'Aviso fictício.' }))],
  ['simulados sem histórico', () => simulados()],
  ['simulados sem residência', () => simulados({ questions: [] })],
  ['busca vazia', () => busca()],
  ['busca com resultado', () => busca('girassol')],
  ['busca sem resultado', () => busca('zzzz')],
  ['busca com materiais', () => ((h.materiais = true), busca('girassol'))],
];

describe('HIGIA-15b — réguas da 15a nas três telas', () => {
  it('a régua estática não acusa nada nos três arquivos', () => {
    expect(reguaDeEstilo(ARQUIVOS)).toEqual([]);
  });

  it.each(ESTADOS)('alvo de 44 px: %s', async (_nome, montar) => {
    await montar();
    expect(reguaDeAlvo(document.body)).toEqual([]);
  });

  it('sem faixa nem cor de enfeite: rose só na nota baixa e no aviso de erro', () => {
    const linhas = ARQUIVOS.flatMap((arquivo) =>
      readFileSync(arquivo, 'utf8')
        .split('\n')
        .filter((linha) => /bg-gradient|blue-|indigo-|cyan-|rose-/.test(linha))
        .map((linha) => `${arquivo.split('/').pop()}: ${linha.trim()}`)
    );
    expect(linhas).toEqual([
      expect.stringMatching(/^SimuladosView\.tsx: .*: 'text-rose-700 dark:text-rose-400'$/),
      expect.stringMatching(/^GlobalSearchModal\.tsx: <p role="alert" className=\{`[^`]*text-rose-700 dark:text-rose-300`\}>$/),
    ]);
  });
});

describe('HIGIA-15b — Questões continua inteira', () => {
  it('título, botões, 5 situações, 3 listas e 8 bancas, na ordem de antes', async () => {
    await questoes();
    expect(screen.getByRole('heading', { level: 1, name: 'Banco de Questões Médicas' })).toBeTruthy();
    expect(textos(screen.getAllByRole('button'))).toEqual([
      'Meus simulados',
      'Criar Simulado Personalizado',
      'Todas as Questões',
      'Não Respondidas',
      'Erros (0)',
      'Acertadas',
      'Favoritas',
      'Todas as Bancas',
      'USP',
      'ENARE',
      'UNIFESP',
      'UNICAMP',
      'SUS-SP',
      'SURCE',
      'AMRIGS',
      'Modo Foco Zen',
    ]);
    const listas = screen.getAllByRole('combobox') as HTMLSelectElement[];
    expect(listas.map((l) => l.options[0].textContent)).toEqual(['Todas', 'Todos os Temas', 'Todas']);
    const blocos = ['Justificativa comentada', 'Banco de Questões Médicas', 'Disciplina:', 'Tema:', 'Dificuldade:', 'Banca Rápida:'].map(
      (texto) => screen.getByText(texto)
    );
    for (let i = 1; i < blocos.length; i++) {
      expect(blocos[i - 1].compareDocumentPosition(blocos[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it('escolher "ENARE" e depois "Limpar Filtros" faz o de antes', async () => {
    await questoes();
    clicar('ENARE');
    expect(cartoes()).toEqual(['Enunciado girassol q2']);
    expect(botao('ENARE').getAttribute('aria-pressed')).toBe('true');
    expect(botao('Todas as Bancas').getAttribute('aria-pressed')).toBe('false');
    clicar('Limpar Filtros');
    expect(cartoes()).toHaveLength(2);
    expect(h.guardado.questions_institution).toBe('all');
    expect(screen.queryByRole('button', { name: 'Limpar Filtros' })).toBeNull();
  });

  it('a frase é a nova, e o exemplo do campo promete só o que a busca lê (C1)', async () => {
    await questoes();
    expect(screen.getByText('Resolva questões de residência e veja a explicação depois de responder.')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/classificação de erros|distratores/);
    expect(screen.getByPlaceholderText('Buscar por banca ou palavra')).toBeTruthy();
  });

  it.each([
    [0, '0 questões'],
    [1, '1 questão'],
    [2, '2 questões'],
  ])('com %i na lista: "Exibindo %s"', async (quantas, texto) => {
    await questoes();
    if (quantas === 0) clicar('SURCE');
    if (quantas === 1) clicar('ENARE');
    expect(screen.getByText('Exibindo', { exact: false }).textContent).toBe(`Exibindo ${texto}`);
  });
});

describe('HIGIA-15b — o filtro escolhido fica à vista ao abrir', () => {
  const pedidos = () => rolagens.map((r) => r.alvo);

  it('banca guardada: o botão dela pede para ficar à vista', async () => {
    h.guardado.questions_institution = 'AMRIGS';
    await questoes();
    expect(pedidos()).toContain('AMRIGS');
    expect(pedidos()).not.toContain('USP');
  });

  it('chegando em "só erradas": o botão de erros pede para ficar à vista', async () => {
    await questoes({ initialStatusFilter: 'incorrect' });
    expect(pedidos()).toContain('Erros (0)');
  });

  it('o pedido não move a página na vertical', async () => {
    h.guardado.questions_institution = 'AMRIGS';
    let y = 0;
    vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => y);
    const voltar = vi.spyOn(window, 'scrollTo').mockImplementation(((opcoes: ScrollToOptions) => {
      y = opcoes.top ?? y;
    }) as never);
    rolar = () => {
      y = 500;
    };
    await questoes();
    expect(rolagens.length).toBeGreaterThan(0);
    expect(y).toBe(0);
    expect(voltar).toHaveBeenLastCalledWith(expect.objectContaining({ top: 0, behavior: 'instant' }));
    for (const r of rolagens) expect(r.opcoes).toEqual({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  });
});

describe('HIGIA-15b — dificuldade escrita como se fala', () => {
  it('a lista tem os nomes novos e os mesmos valores, e filtra por eles', async () => {
    await questoes();
    const lista = screen.getAllByRole('combobox')[2] as HTMLSelectElement;
    expect(Array.from(lista.options, (o) => [o.value, o.textContent])).toEqual([
      ['all', 'Todas'],
      ['facil', 'Fácil'],
      ['medio', 'Médio'],
      ['dificil', 'Difícil'],
    ]);
    fireEvent.change(lista, { target: { value: 'medio' } });
    expect(cartoes()).toEqual(['Enunciado girassol q2']);
  });

  it.each([
    ['medio', 'Dificuldade: Médio'],
    ['expert', 'Dificuldade: expert'],
    ['', null],
  ])('na busca, questão "%s" → %s', async (dificuldade, texto) => {
    await busca('girassol', [questao('q1', 'USP', dificuldade)]);
    expect(screen.queryByText(/^Dificuldade:/)?.textContent ?? null).toBe(texto);
  });
});

describe('HIGIA-15b — busca global', () => {
  it('não promete duas bases, mantém a dica, e ESC e o resultado fazem o de antes', async () => {
    const chamadas = await busca('girassol');
    expect(document.body.textContent).not.toMatch(/2 bases/);
    expect(document.body.textContent).toMatch(/Pressione ESC para fechar/);
    fireEvent.click(screen.getByText('USP 2024').closest('button')!);
    expect(chamadas.onNavigateToQuestion).toHaveBeenCalledWith('q1');
    chamadas.onClose.mockClear();
    clicar('ESC');
    expect(chamadas.onClose).toHaveBeenCalledTimes(1);
  });
});

describe('HIGIA-15b — Simulados continua igual', () => {
  it('os 3 prontos começam os mesmos simulados', async () => {
    const chamadas = await simulados();
    for (const nome of ['Simulado Express Misto', 'Simulado médio e difícil', 'Simulado de Erros Recentes']) {
      fireEvent.click(screen.getByText(nome).closest('button')!);
    }
    expect(screen.getAllByText('Iniciar Agora')).toHaveLength(3);
    expect(chamadas.onStartCustomSimulado.mock.calls.map(([c]) => [c.name, c.questionCount, c.timeLimitMinutes, c.onlyMistakes])).toEqual([
      ['Simulado Express Misto', 5, 10, false],
      ['Simulado médio e difícil', 8, 16, false],
      ['Simulado de Correção de Erros', 5, 10, true],
    ]);
  });

  // C2 (regressão): "1 provas arquivadas" e "1 questões". Simulado sem questão de residência
  // não entra no histórico, então a linha nunca mostra "0 questões".
  it.each([
    [0, '0 provas arquivadas', null],
    [1, '1 prova arquivada', '1 questão'],
    [2, '2 provas arquivadas', '2 questões'],
  ])('histórico com %i: "%s" e, em cada linha, "%s"', async (quantos, arquivadas, naLinha) => {
    const ids = Array.from({ length: quantos }, (_, i) => `q${i + 1}`);
    h.historico = ids.map((_, i) => ({ ...sessao(`p${i}`, 80), questionIds: ids }));
    await simulados({ questions: [questao('q1'), questao('q2')] });
    expect(screen.getByText(/arquivada/).textContent).toBe(arquivadas);
    const linhas = screen
      .queryAllByRole('button', { name: 'Refazer' })
      .map((refazer) => within(refazer.closest('.p-4') as HTMLElement).getByText(/quest/).textContent);
    expect(linhas).toEqual(Array(quantos).fill(naLinha));
  });

  it('histórico: nota em três faixas e "Refazer" com id novo', async () => {
    h.historico = [sessao('a', 80), sessao('b', 60), sessao('c', 40)];
    const chamadas = await simulados();
    expect(screen.getByText('80%').className).toContain('text-emerald-700');
    expect(screen.getByText('60%').className).toContain('text-amber-700');
    expect(screen.getByText('40%').className).toContain('text-rose-700');
    const refazer = screen.getAllByRole('button', { name: 'Refazer' });
    expect(refazer).toHaveLength(3);
    fireEvent.click(refazer[0]);
    const [config] = chamadas.onStartCustomSimulado.mock.calls[0];
    expect(config.name).toBe('Prova a');
    expect(config.id).not.toBe('a');
  });
});
