import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, configure, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { reguaDeEstilo } from '../helpers/reguaDeEstilo';
import { reguaDeAlvo } from '../helpers/reguaDeAlvo';
import type { Discipline, Question, Theme } from '../../src/types';

configure({ asyncUtilTimeout: 8000 });
vi.setConfig({ testTimeout: 30000 });

// HIGIA-15d (regressão) — Gerenciar questões e envio: o cabeçalho dizia "Painel Curatorial & CMS
// Editorial", a lista tinha selos de 9 e 10 px, a dificuldade saía como "medio" com cara de botão e
// havia botões de cerca de 26 px.

const EMAIL = 'um.nome.bem.comprido.de.estudante@faculdade-de-medicina.exemplo.test';

const h = vi.hoisted(() => ({
  perfis: [] as unknown[],
  feedback: [] as unknown[],
  erros: [] as unknown[],
  envios: [] as unknown[],
}));

vi.mock('../../src/lib/supabaseClient', () => ({
  isSupabaseConfigured: true,
  supabase: {
    from: (tabela: string) => {
      const resposta = Promise.resolve({ data: tabela === 'profiles' ? h.perfis : [], error: null });
      const consulta = {
        select: () => consulta,
        order: () => consulta,
        then: resposta.then.bind(resposta),
      };
      return consulta;
    },
    rpc: async () => ({ data: null, error: null }),
  },
}));
vi.mock('../../src/repositories/FeedbackRepository', () => ({
  feedbackRepository: { getAllFeedback: async () => h.feedback, updateFeedbackStatus: async () => undefined },
}));
vi.mock('../../src/repositories/MaterialErrorReportsRepository', () => ({
  materialErrorReportsRepository: { listAll: async () => h.erros, resolve: async () => undefined },
}));
vi.mock('../../src/repositories/QuestionSubmissionsRepository', () => ({
  questionSubmissionsRepository: { listAll: async () => h.envios, listMine: async () => h.envios },
}));
vi.mock('../../src/repositories/MaterialSubmissionsRepository', () => ({
  envioDeMaterialDisponivel: true,
  materialSubmissionsRepository: {
    listAll: async () => [],
    listMine: async () => [],
    situacaoDaRevisao: async () => null,
  },
}));
vi.mock('../../src/repositories/QuestionsRepository', () => ({ questionsRepository: {} }));
vi.mock('../../src/repositories/ContentProvenanceRepository', () => ({
  contentProvenanceRepository: {
    getProvenanceStatus: async () => 'em_revisao',
    listRevisions: async () => [{ id: 'rev-1' }],
    listClaims: async () => [
      {
        id: 'c1',
        claimText: 'Afirmação de exemplo',
        claimKind: 'synthesized_claim',
        contentLocator: 'question_stem',
        decision: 'pendente',
        requiresSource: true,
      },
      {
        id: 'c2',
        claimText: 'Outra afirmação de exemplo',
        claimKind: 'inference',
        contentLocator: 'option:A:explanation',
        decision: 'aprovado',
        requiresSource: false,
      },
    ],
    listClaimSources: async (id: string) =>
      id === 'c1'
        ? [{ id: 'cs1', claimId: 'c1', sourceId: 'src-1', evidenceRelation: 'supports', consultationBasis: 'directly_consulted', sourceLocator: 'p. 12' }]
        : [],
    getSourcesByIds: async () => new Map([['src-1', { id: 'src-1', citationText: 'Fonte já vinculada de exemplo', tipo: 'livro_texto', verificacao: 'x' }]]),
    searchSources: async () => [
      { id: 'src-2', citationText: 'Fonte encontrada de exemplo', tipo: 'diretriz_consenso', verificacao: 'x', url: 'https://exemplo.test/diretriz' },
    ],
  },
}));

const { AdminCMSView } = await import('../../src/components/admin/AdminCMSView');
const { EnviarMaterialView } = await import('../../src/components/material/EnviarMaterialView');
const { ComoEscreverQuestoesView } = await import('../../src/components/material/ComoEscreverQuestoesView');
const { StorageService } = await import('../../src/services/storage');
const { MATERIAIS_NA_TELA } = await import('../../src/config/materiaisNaTela');

const DISCIPLINAS = [{ id: 'd1', name: 'Disciplina de exemplo' }] as unknown as Discipline[];
const TEMAS = [{ id: 't1', disciplineId: 'd1', name: 'Tema de exemplo', order: 1 }] as unknown as Theme[];

const questao = (id: string, extra: Partial<Question> = {}): Question =>
  ({
    id,
    disciplineId: 'd1',
    themeId: 't1',
    compendiumRefId: '',
    cycle: 'internato_residencia',
    difficulty: 'medio',
    institution: 'Banca Exemplo',
    year: 2024,
    clinicalVignette: '',
    questionStem: `Enunciado ${id}`,
    options: [
      { letter: 'A', text: 'Certa', isCorrect: true, explanation: 'Por quê.' },
      { letter: 'B', text: 'Errada', isCorrect: false, explanation: 'Por quê.' },
    ],
    generalCommentary: 'Comentário.',
    highYieldSummary: 'Resumo.',
    tags: ['Admin', 'CMS', 'Custom'],
    publicationStatus: 'draft',
    ...extra,
  }) as unknown as Question;

const PUBLICADA = questao('q-publicada', { publicationStatus: 'published', difficulty: 'facil' });
const INCOMPLETA = questao('q-incompleta', {
  options: [
    { letter: 'A', text: 'Certa', isCorrect: true, explanation: 'Por quê.' },
    { letter: 'B', text: 'Errada', isCorrect: false, explanation: '' },
  ] as Question['options'],
});
const COMPLETA = questao('q-completa', { difficulty: 'expert' as Question['difficulty'] });
/** Sem gabarito: não se completa pela tela (não há "Completar" nem "Editar"). */
const COM_PROBLEMA = questao('q-problema', {
  options: [{ letter: 'A', text: 'Só uma', isCorrect: false, explanation: '' }] as Question['options'],
});

const ABAS: [nome: RegExp, pronto: () => Promise<unknown>][] = [
  [/^Questões Comentadas/, () => screen.findByText('Banco de Questões Cadastradas')],
  [/^Usuários/, () => screen.findByText(EMAIL)],
  [/^Feedback/, () => screen.findByText('Descrição do relato de exemplo')],
  [/^Envios de questões/, () => screen.findByText('Lote de exemplo recusado')],
  [/^Erros reportados/, () => screen.findByText('Texto do erro apontado')],
];

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '#/admin');
  Element.prototype.scrollIntoView = vi.fn();
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  h.perfis = [
    { id: 'u1', email: EMAIL, display_name: 'Maria Aparecida dos Santos Albuquerque', role: 'student', status: 'pending', created_at: '2026-01-01' },
    { id: 'u2', email: 'dono@exemplo.test', display_name: null, role: 'admin', status: 'active', created_at: '2026-01-01' },
    { id: 'u3', email: 'bloqueado@exemplo.test', display_name: null, role: 'student', status: 'blocked', created_at: '2026-01-01' },
  ];
  h.feedback = [
    { id: 'f1', type: 'problema', title: 'Relato de exemplo', description: 'Descrição do relato de exemplo', createdAt: '2026-01-01T10:00:00Z', userEmail: EMAIL, questionId: 'q-publicada', status: 'pendente' },
    { id: 'f2', type: 'sugestao', title: 'Sugestão de exemplo', description: 'Outra descrição', createdAt: '2026-01-01T10:00:00Z', status: 'resolvido' },
  ];
  h.erros = [
    { id: 'e1', materialId: null, questionId: 'q-publicada', materialTitle: 'Questão de exemplo', description: 'Texto do erro apontado', excerpt: 'Trecho de exemplo', status: 'aberto', createdAt: '2026-01-01T10:00:00Z', resolvedAt: null, reporter: { id: 'u1', name: '', email: EMAIL } },
  ];
  h.envios = [
    {
      kind: 'questoes', id: 's1', title: 'Lote de exemplo recusado', status: 'nao_apto', createdAt: '2026-01-02T10:00:00Z', updatedAt: '2026-01-02T10:00:00Z', materialIds: [],
      publicationNote: 'Recado longo do servidor sobre o lote.', author: { id: 'u1', name: '', email: EMAIL },
      review: { verdict: 'nao_apto', findingsText: '- Achado de exemplo', correctionBlock: 'Corrija a questão 1.' },
    },
    {
      kind: 'questoes', id: 's2', title: 'Lote de exemplo publicado', status: 'publicado', createdAt: '2026-01-01T10:00:00Z', updatedAt: '2026-01-01T10:00:00Z', materialIds: [],
      publishedQuestionIds: ['q-publicada'], author: null, review: null,
    },
  ];
});

afterEach(cleanup);

const renderAdmin = (questoes = [PUBLICADA, INCOMPLETA, COMPLETA]) =>
  render(
    <AdminCMSView
      disciplines={DISCIPLINAS}
      themes={TEMAS}
      questions={questoes}
      compendiums={[]}
      onRefreshData={vi.fn()}
      onOpenCompendium={vi.fn()}
    />,
  );

const clicar = async (nome: string | RegExp, onde: HTMLElement = document.body) => {
  await act(async () => {
    fireEvent.click(within(onde).getByRole('button', { name: nome }));
  });
};

const irPara = async ([nome, pronto]: (typeof ABAS)[number]) => {
  await clicar(nome);
  await pronto();
};

const cartao = (id: string) => document.getElementById(`admin-question-${id}`) as HTMLElement;

/** Letra escrita direto no elemento: `text-xs` fora de `selo`/`bloco` (que trazem `font-bold`) e tamanho em px. */
const letraSolta = (raiz: ParentNode) =>
  Array.from(raiz.querySelectorAll('[class]'))
    .filter((el) => {
      const classes = (el.getAttribute('class') ?? '').split(/\s+/).map((c) => c.split(':').pop()!);
      return classes.some((c) => /^text-\[\d*\.?\d+px\]$/.test(c)) || (classes.includes('text-xs') && !classes.includes('font-bold'));
    })
    .map((el) => `${el.tagName.toLowerCase()} "${(el.textContent ?? '').slice(0, 30)}": ${el.getAttribute('class')}`);

const abrirImportacaoComProva = async () => {
  await clicar('Importar questões');
  const janela = screen.getByRole('dialog');
  return janela;
};

const colarProva = async (janela: HTMLElement) => {
  fireEvent.change(within(janela).getByLabelText('Banca / instituição'), { target: { value: 'Banca Exemplo' } });
  fireEvent.change(within(janela).getByLabelText('Ano'), { target: { value: '2025' } });
  fireEvent.change(within(janela).getByLabelText('Texto da prova'), {
    target: { value: 'Questão 1\nPergunta um?\nA) Sim\nB) Não\nResposta: B\n' },
  });
  await clicar('Ler texto e ver a prévia', janela);
};

it('os materiais seguem fora da tela (é o estado medido aqui)', () => {
  expect(MATERIAIS_NA_TELA).toBe(false);
});

describe('ACEITE 1 — o cabeçalho diz "Gerenciar questões" e nenhuma aba fala em CMS', () => {
  it('em cada aba', async () => {
    renderAdmin();
    for (const aba of ABAS) {
      await irPara(aba);
      expect(screen.getByText('Gerenciar questões')).toBeTruthy();
      expect(document.body.textContent).not.toMatch(/\bCMS\b|Painel Curatorial|Área Editorial/);
    }
    // O título, a frase e o botão de restaurar ficam como eram (R1).
    expect(screen.getByRole('heading', { level: 1, name: 'Gestão de Conteúdo Médico' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Restaurar Base Padrão' })).toBeTruthy();
  });
});

describe('ACEITE 2 — régua de alvo com cada tela montada', () => {
  it('as cinco abas, com questão publicada, rascunho incompleto e completo', async () => {
    const { container } = renderAdmin([PUBLICADA, INCOMPLETA, COMPLETA, COM_PROBLEMA]);
    for (const aba of ABAS) {
      await irPara(aba);
      expect(reguaDeAlvo(container), String(aba[0])).toEqual([]);
    }
  });

  it('o formulário de questão nova, com a prévia aberta', async () => {
    const { container } = renderAdmin();
    await clicar(/Nova Questão/);
    await clicar('Prévia');
    expect(screen.getByText('Prévia — como aparece para o estudante')).toBeTruthy();
    expect(reguaDeAlvo(container)).toEqual([]);
  });

  it('a revisão da questão, com afirmações, busca de fonte aberta e fonte escolhida', async () => {
    const { container } = renderAdmin([COMPLETA]);
    await clicar('Revisão', cartao('q-completa'));
    await screen.findByText('Afirmação de exemplo');
    expect(screen.getByText('Fonte já vinculada de exemplo')).toBeTruthy();
    expect(reguaDeAlvo(container)).toEqual([]);
    fireEvent.focus(screen.getAllByPlaceholderText(/Buscar fonte/)[0]);
    await screen.findByText('Fonte encontrada de exemplo');
    expect(reguaDeAlvo(container)).toEqual([]);
    await clicar(/Fonte encontrada de exemplo/);
    expect(screen.getByTitle('Trocar fonte')).toBeTruthy();
    expect(reguaDeAlvo(container)).toEqual([]);
  });

  it('a revisão ainda sem nenhuma criada mede o mesmo painel pelo botão', async () => {
    const { container } = renderAdmin([COMPLETA]);
    await clicar('Revisão', cartao('q-completa'));
    await screen.findByText('Afirmação de exemplo');
    await clicar('Ver conteúdo', screen.getByText('Afirmação de exemplo').closest('li') as HTMLElement);
    expect(reguaDeAlvo(container)).toEqual([]);
  });

  it('a importação, no começo e com uma prova colada', async () => {
    const { container } = renderAdmin();
    const janela = await abrirImportacaoComProva();
    expect(reguaDeAlvo(container)).toEqual([]);
    await colarProva(janela);
    expect(within(janela).getByTestId('import-questions-row-1')).toBeTruthy();
    expect(reguaDeAlvo(container)).toEqual([]);
  });

  it('o envio de questões e "Como escrever questões"', async () => {
    const envio = render(<EnviarMaterialView disciplines={DISCIPLINAS} themes={TEMAS} compendiums={[]} onAbrirComoEscreverQuestoes={vi.fn()} />);
    await screen.findByText('Lote de exemplo recusado');
    // O campo de arquivo está escondido (`sr-only`): quem se toca é o botão "Carregar arquivo .md".
    expect(reguaDeAlvo(envio.container).filter((a) => !a.startsWith('input "Arquivo das questões'))).toEqual([]);
    cleanup();

    const como = render(<ComoEscreverQuestoesView disciplines={DISCIPLINAS} themes={TEMAS} compendiums={[]} onAbrirEnvio={vi.fn()} />);
    expect(reguaDeAlvo(como.container)).toEqual([]);
  });
});

describe('ACEITE 3 — nenhuma letra escrita à mão', () => {
  it('régua estática nos arquivos sem trecho de material', () => {
    const pasta = (nome: string) => (arquivo: string) => `src/components/${nome}/${arquivo}.tsx`;
    const arquivos = [
      ...['CompletarQuestao', 'ImportQuestionsModal', 'ProvenanceReviewPanel', 'EnviosDeMaterialAdmin', 'ErrosReportadosAdmin', 'SourceSelector'].map(pasta('admin')),
      ...['EnviarQuestoesForm', 'ListaDeEnvios', 'PublicarEnvioDoAdmin', 'ComoEscreverQuestoesView'].map(pasta('material')),
    ];
    expect(reguaDeEstilo(arquivos).map((a) => `${a.arquivo}:${a.linha} ${a.regra} ${a.trecho}`)).toEqual([]);
  });

  it('gerenciar, montado: cada aba, o formulário, a revisão e a importação', async () => {
    const { container } = renderAdmin([PUBLICADA, INCOMPLETA, COMPLETA, COM_PROBLEMA]);
    for (const aba of ABAS) {
      await irPara(aba);
      expect(letraSolta(container), String(aba[0])).toEqual([]);
    }
    await irPara(ABAS[0]);
    await clicar(/Nova Questão/);
    await clicar('Prévia');
    await clicar('Revisão', cartao('q-completa'));
    await screen.findByText('Afirmação de exemplo');
    await colarProva(await abrirImportacaoComProva());
    expect(letraSolta(container)).toEqual([]);
  });

  it('envio de questões, montado', async () => {
    const { container } = render(<EnviarMaterialView disciplines={DISCIPLINAS} themes={TEMAS} compendiums={[]} />);
    await screen.findByText('Lote de exemplo recusado');
    expect(letraSolta(container)).toEqual([]);
  });
});

describe('ACEITE 4 e R2 — a lista', () => {
  it('a dificuldade sai em texto simples, como se fala, sem cara de botão', async () => {
    renderAdmin([PUBLICADA, INCOMPLETA, COMPLETA]);
    await screen.findByText('Banco de Questões Cadastradas');
    for (const [id, texto] of [['q-incompleta', 'Médio'], ['q-publicada', 'Fácil'], ['q-completa', 'expert']]) {
      const achado = within(cartao(id)).getByText(texto);
      expect(achado.closest('button')).toBeNull();
      expect(achado.getAttribute('class')).not.toMatch(/\bborder\b|\bbg-/);
    }
    expect(screen.queryByText('medio')).toBeNull();
    expect(screen.queryByText('facil')).toBeNull();
  });

  it('enunciado em 16 px numa linha; só leva o corte permitido quem tem onde ler o resto', async () => {
    renderAdmin([PUBLICADA, INCOMPLETA, COMPLETA, COM_PROBLEMA]);
    await screen.findByText('Banco de Questões Cadastradas');
    const enunciado = (id: string) => within(cartao(id)).getByText(`Enunciado ${id}`);
    for (const id of ['q-publicada', 'q-incompleta', 'q-completa', 'q-problema']) {
      expect(enunciado(id).getAttribute('class')).toMatch(/\btext-base\b/);
      expect(enunciado(id).getAttribute('class')).toMatch(/\bline-clamp-1\b/);
    }
    // "Completar" e "Editar" abrem a questão inteira; publicada e sem conserto não têm esse caminho.
    expect(within(cartao('q-incompleta')).getByRole('button', { name: 'Completar' })).toBeTruthy();
    expect(within(cartao('q-completa')).getByRole('button', { name: 'Editar' })).toBeTruthy();
    expect(enunciado('q-incompleta').hasAttribute('data-corte-permitido')).toBe(true);
    expect(enunciado('q-completa').hasAttribute('data-corte-permitido')).toBe(true);
    expect(enunciado('q-publicada').hasAttribute('data-corte-permitido')).toBe(false);
    expect(enunciado('q-problema').hasAttribute('data-corte-permitido')).toBe(false);
  });

  it('lista vazia não inventa cartão', async () => {
    renderAdmin([]);
    await screen.findByText('Banco de Questões Cadastradas');
    expect(document.querySelectorAll('[id^="admin-question-"]')).toHaveLength(0);
  });
});

describe('ACEITE 6 — a aba aberta fica à vista', () => {
  const pedidos = () => {
    const quem: string[] = [];
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
      quem.push(this.textContent ?? '');
    });
    return quem;
  };

  it('ao abrir a tela já em "Erros reportados"', async () => {
    StorageService.setUIState('admin_active_tab', 'erros');
    const quem = pedidos();
    renderAdmin();
    await screen.findByText('Texto do erro apontado');
    expect(quem).toContain('Erros reportados');
  });

  it('ao tocar na aba', async () => {
    const quem = pedidos();
    renderAdmin();
    await screen.findByText('Banco de Questões Cadastradas');
    expect(quem).not.toContain('Erros reportados');
    await clicar('Erros reportados');
    expect(quem).toContain('Erros reportados');
  });
});
