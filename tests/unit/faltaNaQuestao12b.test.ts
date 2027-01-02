import { describe, expect, it } from 'vitest';
import {
  camposDe,
  faltaParaPublicar,
  linhaDoQueFalta,
  mesmaVersao,
  mesmosCampos,
  montarGravacao,
  problemaDaQuestao,
  rotuloDoItem,
  textoPendente,
  versaoDe,
} from '../../src/utils/faltaNaQuestao';
import type { Question, Theme } from '../../src/types';

// HIGIA-12b, ACEITE 2 — o que falta para publicar (R1) e o problema que a tela não resolve (R2).

const COMENTARIO_PADRAO = 'Comentário cadastrado via Painel Administrativo.';
const RESUMO_PADRAO = 'Conceito chave adicionado pelo autor.';
const temas: Theme[] = [
  { id: 't1', disciplineId: 'd1', name: 'T1', description: '', highYield: false, order: 1 },
  { id: 't3', disciplineId: 'd2', name: 'T3', description: '', highYield: false, order: 1 },
];

const alternativas = (explicacoes: string[], certa = 1) =>
  explicacoes.map((explanation, i) => ({ letter: 'ABCDEF'[i], text: `Alternativa ${i}`, isCorrect: i === certa, explanation }));

const questao = (extra: Partial<Question> = {}): Question => ({
  id: 'q',
  disciplineId: 'd1',
  themeId: 't1',
  compendiumRefId: '',
  cycle: 'internato_residencia',
  difficulty: 'medio',
  institution: 'ENARE',
  year: 2024,
  clinicalVignette: '',
  questionStem: 'Enunciado',
  options: alternativas(['Pronta.', '', '', '']),
  generalCommentary: COMENTARIO_PADRAO,
  highYieldSummary: RESUMO_PADRAO,
  tags: ['Admin'],
  publicationStatus: 'draft',
  ...extra,
});

const rotulos = (q: Question) => faltaParaPublicar(q, temas).map(rotuloDoItem);

describe('R1 — o que falta', () => {
  it('a questão colada: 5 itens, na ordem', () => {
    expect(rotulos(questao())).toEqual(['Explicação B', 'Explicação C', 'Explicação D', 'Comentário', 'Para lembrar']);
    expect(linhaDoQueFalta(faltaParaPublicar(questao(), temas))).toBe('Falta: explicação de B, C e D, o comentário e o "Para lembrar".');
  });

  it('vazio, só espaços e o texto padrão com espaços nas pontas são falta; o padrão no meio de um texto não', () => {
    for (const texto of ['', '  \n ', `  ${RESUMO_PADRAO} `, ` ${COMENTARIO_PADRAO}\n`]) expect(textoPendente(texto)).toBe(true);
    expect(textoPendente(`${RESUMO_PADRAO} Mãos limpas.`)).toBe(false);
    // Ponto ou espaço a mais dentro do texto: só os espaços das pontas são ignorados.
    expect(textoPendente(`${RESUMO_PADRAO}.`)).toBe(false);
  });

  it('com 2 e com 6 alternativas, uma explicação por alternativa', () => {
    const prontos = { generalCommentary: 'c', highYieldSummary: 'r' };
    expect(rotulos(questao({ ...prontos, options: alternativas(['', '']) }))).toEqual(['Explicação A', 'Explicação B']);
    expect(rotulos(questao({ ...prontos, options: alternativas(['a', 'b', 'c', 'd', '', '']) }))).toEqual(['Explicação E', 'Explicação F']);
  });

  it('com comentário próprio, 4 itens; com um só, o texto no singular', () => {
    expect(rotulos(questao({ generalCommentary: 'Comentário meu.' }))).toHaveLength(4);
    const so = (extra: Partial<Question>) =>
      linhaDoQueFalta(faltaParaPublicar(questao({ options: alternativas(['a', 'b']), generalCommentary: 'c', highYieldSummary: 'r', ...extra }), temas));
    expect(so({ options: alternativas(['a', '']) })).toBe('Falta: explicação de B.');
    expect(so({ generalCommentary: '' })).toBe('Falta: o comentário.');
    expect(so({ themeId: 't3' })).toBe('Falta: o tema.');
    expect(so({ themeId: 't3', highYieldSummary: '' })).toBe('Falta: o "Para lembrar" e o tema.');
  });

  it('o tema falta quando é de outra disciplina, e vai por último', () => {
    expect(rotulos(questao({ themeId: 't3' })).at(-1)).toBe('Tema');
    expect(rotulos(questao())).not.toContain('Tema');
  });
});

describe('R2 — o que a tela não resolve', () => {
  it('cada problema tem o seu motivo', () => {
    const boas = alternativas(['', '', '']);
    expect(problemaDaQuestao(boas)).toBeNull();
    expect(problemaDaQuestao(boas.slice(0, 1))).toBe('tem menos de 2 alternativas');
    expect(problemaDaQuestao(boas.map((o) => (o.letter === 'C' ? { ...o, text: '  ' } : o)))).toBe('a alternativa C está sem texto');
    expect(problemaDaQuestao(boas.map((o) => ({ ...o, isCorrect: false })))).toBe('não tem alternativa certa marcada');
    expect(problemaDaQuestao(boas.map((o) => ({ ...o, isCorrect: true })))).toBe('tem mais de uma alternativa certa');
  });
});

describe('edição', () => {
  it('o texto padrão abre o campo vazio e, sem digitar, não há mudança; o envio grava vazio', () => {
    const v = versaoDe(questao());
    const campos = camposDe(v, temas);
    expect(campos).toEqual({ explicacoes: { A: 'Pronta.', B: '', C: '', D: '' }, comentario: '', resumo: '', tema: 't1' });
    expect(mesmosCampos({ ...campos, explicacoes: { ...campos.explicacoes, B: '  ' } }, campos)).toBe(true);
    expect(mesmosCampos({ ...campos, explicacoes: { ...campos.explicacoes, B: 'x' } }, campos)).toBe(false);
    const envio = montarGravacao('q', v, campos);
    expect([envio.generalCommentary, envio.highYieldSummary, envio.themeId, envio.year]).toEqual(['', '', 't1', 2024]);
    expect(envio.tags).toEqual(['Admin']);
  });

  it('espaço que o servidor apara não é mudança; etiqueta, gabarito e status são', () => {
    const v = versaoDe(questao());
    expect(mesmaVersao(v, { ...v, institution: ' ENARE ' })).toBe(true);
    expect(mesmaVersao(v, { ...v, tags: ['Outra'] })).toBe(false);
    expect(mesmaVersao(v, { ...v, status: 'published' })).toBe(false);
    expect(mesmaVersao(v, { ...v, options: v.options.map((o) => ({ ...o, isCorrect: o.letter === 'A' })) })).toBe(false);
  });
});
