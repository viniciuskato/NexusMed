// HIGIA-12b — o que falta para uma questão em rascunho poder ser publicada, e a conta da edição dela.
// Funções puras: a lista da área de gestão, "Publicar rascunhos" e a tela "Completar questão" usam as mesmas.
import type { Question, QuestionOption, Theme } from '../types';
import { DEFAULT_GENERAL_COMMENTARY, DEFAULT_HIGH_YIELD_SUMMARY } from './questionsImport';

export type ItemQueFalta =
  | { tipo: 'explicacao'; letra: string }
  | { tipo: 'comentario' }
  | { tipo: 'resumo' }
  | { tipo: 'tema' };

const TEXTOS_PADRAO: string[] = [DEFAULT_GENERAL_COMMENTARY, DEFAULT_HIGH_YIELD_SUMMARY];

/** Falta = vazio, só espaços ou, aparadas as pontas, igual a um texto padrão. */
export function textoPendente(texto: string): boolean {
  const aparado = texto.trim();
  return aparado === '' || TEXTOS_PADRAO.includes(aparado);
}

export function temaDaDisciplina(q: Pick<Question, 'themeId' | 'disciplineId'>, themes: Theme[]): boolean {
  return themes.some((t) => t.id === q.themeId && t.disciplineId === q.disciplineId);
}

/** Na ordem: explicação de cada alternativa (na ordem delas), comentário, "Para lembrar", tema. */
export function faltaParaPublicar(
  q: Pick<Question, 'options' | 'generalCommentary' | 'highYieldSummary' | 'themeId' | 'disciplineId'>,
  themes: Theme[]
): ItemQueFalta[] {
  const falta: ItemQueFalta[] = q.options
    .filter((o) => textoPendente(o.explanation))
    .map((o) => ({ tipo: 'explicacao' as const, letra: o.letter }));
  if (textoPendente(q.generalCommentary)) falta.push({ tipo: 'comentario' });
  if (textoPendente(q.highYieldSummary)) falta.push({ tipo: 'resumo' });
  if (!temaDaDisciplina(q, themes)) falta.push({ tipo: 'tema' });
  return falta;
}

export function rotuloDoItem(item: ItemQueFalta): string {
  if (item.tipo === 'explicacao') return `Explicação ${item.letra}`;
  if (item.tipo === 'comentario') return 'Comentário';
  return item.tipo === 'resumo' ? 'Para lembrar' : 'Tema';
}

const emLista = (partes: string[]) =>
  partes.length < 2 ? (partes[0] ?? '') : `${partes.slice(0, -1).join(', ')} e ${partes[partes.length - 1]}`;

/** A linha da lista: 'Falta: explicação de B, C e D, o comentário e o "Para lembrar".' */
export function linhaDoQueFalta(itens: ItemQueFalta[]): string {
  const letras = itens.flatMap((i) => (i.tipo === 'explicacao' ? [i.letra] : []));
  const partes = letras.length > 0 ? [`explicação de ${emLista(letras)}`] : [];
  for (const item of itens) {
    if (item.tipo === 'comentario') partes.push('o comentário');
    if (item.tipo === 'resumo') partes.push('o "Para lembrar"');
    if (item.tipo === 'tema') partes.push('o tema');
  }
  return `Falta: ${emLista(partes)}.`;
}

/** Problema que a tela de completar não resolve (ela não edita alternativa nem gabarito). */
export function problemaDaQuestao(options: QuestionOption[]): string | null {
  if (options.length < 2) return 'tem menos de 2 alternativas';
  const semTexto = options.find((o) => o.text.trim() === '');
  if (semTexto) return `a alternativa ${semTexto.letter} está sem texto`;
  const certas = options.filter((o) => o.isCorrect).length;
  if (certas === 0) return 'não tem alternativa certa marcada';
  return certas > 1 ? 'tem mais de uma alternativa certa' : null;
}

/** O conteúdo do servidor em que uma edição nasceu: o que a tela mostra, o que vai escondido no envio e o status. */
export type Versao = Pick<
  Question,
  | 'disciplineId'
  | 'themeId'
  | 'cycle'
  | 'difficulty'
  | 'institution'
  | 'year'
  | 'clinicalVignette'
  | 'questionStem'
  | 'tags'
  | 'generalCommentary'
  | 'highYieldSummary'
> & {
  status: NonNullable<Question['publicationStatus']>;
  options: Pick<QuestionOption, 'letter' | 'text' | 'isCorrect' | 'explanation'>[];
};

export function versaoDe(q: Question): Versao {
  return {
    status: q.publicationStatus ?? 'draft',
    disciplineId: q.disciplineId,
    themeId: q.themeId,
    cycle: q.cycle,
    difficulty: q.difficulty,
    institution: q.institution,
    year: q.year,
    clinicalVignette: q.clinicalVignette,
    questionStem: q.questionStem,
    tags: q.tags ?? [],
    generalCommentary: q.generalCommentary,
    highYieldSummary: q.highYieldSummary,
    options: q.options.map(({ letter, text, isCorrect, explanation }) => ({ letter, text, isCorrect, explanation })),
  };
}

// `update_question_draft` apara a banca e o texto de cada alternativa: a diferença de espaços não é mudança.
const comparavel = (v: Versao) =>
  JSON.stringify({ ...v, institution: v.institution.trim(), options: v.options.map((o) => ({ ...o, text: o.text.trim() })) });

export const mesmaVersao = (a: Versao, b: Versao): boolean => comparavel(a) === comparavel(b);

/** O que a pessoa edita na tela. `tema` vazio = o gravado não é da disciplina e ela ainda não escolheu. */
export interface Digitado {
  explicacoes: Record<string, string>;
  comentario: string;
  resumo: string;
  tema: string;
}

// O texto padrão abre o campo vazio, e isso não conta como mudança.
const noCampo = (texto: string) => (textoPendente(texto) ? '' : texto);

export function camposDe(v: Versao, themes: Theme[]): Digitado {
  return {
    explicacoes: Object.fromEntries(v.options.map((o) => [o.letter, noCampo(o.explanation)])),
    comentario: noCampo(v.generalCommentary),
    resumo: noCampo(v.highYieldSummary),
    tema: temaDaDisciplina(v, themes) ? v.themeId : '',
  };
}

/** Espaços das pontas saem ao gravar; por isso também não contam como mudança. */
export function mesmosCampos(a: Digitado, b: Digitado): boolean {
  const aparado = (d: Digitado) =>
    JSON.stringify([
      Object.keys(b.explicacoes).map((letra) => (d.explicacoes[letra] ?? '').trim()),
      d.comentario.trim(),
      d.resumo.trim(),
      d.tema,
    ]);
  return aparado(a) === aparado(b);
}

/** A questão inteira que vai ao servidor (substituição total): o que a tela não edita vai como veio. */
export function montarGravacao(id: string, v: Versao, d: Digitado): Question {
  const { status: _status, options, ...dados } = v;
  return {
    ...dados,
    id,
    themeId: d.tema || v.themeId,
    compendiumRefId: '',
    generalCommentary: d.comentario.trim(),
    highYieldSummary: d.resumo.trim(),
    options: options.map((o) => ({ ...o, explanation: (d.explicacoes[o.letter] ?? '').trim() })),
    publicationStatus: 'draft',
  };
}
