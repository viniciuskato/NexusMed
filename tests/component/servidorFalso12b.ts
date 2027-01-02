// HIGIA-12b — servidor de questões de mentira, no nível do cliente Supabase: o repositório real roda por cima
// dele. Guarda o que foi gravado e devolve na leitura, como o banco (apara banca e texto das alternativas).
import type { Question } from '../../src/types';

type Erro = { message: string; code: string };
type Resposta = { data: unknown; error: Erro | null };

export const SEM_REDE: Erro = { message: 'TypeError: Failed to fetch', code: '' };

const questoes = new Map<string, Question>();
const falhas = new Map<string, Erro[]>();
const travas = new Map<string, Promise<void>>();

export const servidor = {
  chamadas: [] as { nome: string; params: Record<string, unknown> }[],
  semRede: false,
  reiniciar(iniciais: Question[] = []) {
    questoes.clear();
    falhas.clear();
    travas.clear();
    this.chamadas = [];
    this.semRede = false;
    iniciais.forEach((q) => questoes.set(q.id, structuredClone(q)));
  },
  todas: (): Question[] => structuredClone([...questoes.values()]),
  questao: (id: string) => questoes.get(id),
  /** Outra aba mexeu. */
  alterar(id: string, mudanca: Partial<Question>) {
    questoes.set(id, { ...questoes.get(id)!, ...mudanca });
  },
  apagar: (id: string) => questoes.delete(id),
  falhar(nome: string, erro: Erro) {
    falhas.set(nome, [...(falhas.get(nome) ?? []), erro]);
  },
  /** A próxima resposta de `nome` só chega quando a função devolvida for chamada. */
  segurar(nome: string): () => void {
    let soltar!: () => void;
    travas.set(nome, new Promise<void>((resolve) => (soltar = resolve)));
    return soltar;
  },
  de: (nome: string) => servidor.chamadas.filter((c) => c.nome === nome).map((c) => c.params),
};

type Opcao = { letter: string; text: string; explanation: string; is_correct: boolean };

function gravar(p: Record<string, unknown>, status: Question['publicationStatus']) {
  const id = p.p_id as string;
  questoes.set(id, {
    id,
    disciplineId: p.p_discipline_id as string,
    themeId: p.p_theme_id as string,
    compendiumRefId: '',
    cycle: p.p_cycle as Question['cycle'],
    difficulty: p.p_difficulty as Question['difficulty'],
    institution: ((p.p_institution as string | null) ?? '').trim(),
    year: (p.p_year as number | null) ?? 0,
    clinicalVignette: p.p_clinical_vignette as string,
    questionStem: p.p_question_stem as string,
    generalCommentary: p.p_general_commentary as string,
    highYieldSummary: p.p_high_yield_summary as string,
    tags: p.p_tags as string[],
    options: (p.p_options as Opcao[]).map((o) => ({
      letter: o.letter,
      text: o.text.trim(),
      explanation: o.explanation,
      isCorrect: o.is_correct,
    })),
    publicationStatus: status,
  });
}

function rpc(nome: string, params: Record<string, unknown>): Resposta {
  if (nome === 'update_question_draft') {
    if (questoes.get(params.p_id as string)?.publicationStatus !== 'draft') {
      return { data: null, error: { code: 'P0001', message: 'só é possível editar questão em rascunho' } };
    }
    gravar(params, 'draft');
  } else if (nome === 'import_question_draft') {
    if (questoes.has(params.p_id as string)) return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "questions_pkey"' } };
    gravar(params, 'draft');
  } else if (nome === 'publish_question') {
    servidor.alterar(params.p_question_id as string, { publicationStatus: 'published' });
  }
  return { data: { status: 'draft' }, error: null };
}

function linhas(tabela: string): Record<string, unknown>[] {
  const todas = [...questoes.values()];
  const opcoes = todas.flatMap((q) =>
    q.options.map((o, i) => ({ ...o, id: `${q.id}:${o.letter}`, question_id: q.id, sort_order: i }))
  );
  if (tabela === 'questions') {
    return todas.map((q) => ({
      id: q.id,
      discipline_id: q.disciplineId,
      theme_id: q.themeId,
      cycle: q.cycle,
      difficulty: q.difficulty,
      institution: q.institution || null,
      year: q.year || null,
      clinical_vignette: q.clinicalVignette,
      question_stem: q.questionStem,
      tags: q.tags,
      status: q.publicationStatus,
    }));
  }
  if (tabela === 'question_options') {
    return opcoes.map((o) => ({ id: o.id, question_id: o.question_id, letter: o.letter, option_text: o.text, sort_order: o.sort_order }));
  }
  if (tabela === 'question_option_keys') {
    return opcoes.map((o) => ({ option_id: o.id, question_id: o.question_id, is_correct: o.isCorrect, explanation: o.explanation }));
  }
  if (tabela === 'question_answer_keys') {
    return todas.map((q) => ({ question_id: q.id, general_commentary: q.generalCommentary, high_yield_summary: q.highYieldSummary }));
  }
  return [];
}

async function responder(nome: string, resposta: () => Resposta): Promise<Resposta> {
  const trava = travas.get(nome);
  if (trava) {
    travas.delete(nome);
    await trava;
  }
  const falha = falhas.get(nome)?.shift();
  if (servidor.semRede) return { data: null, error: SEM_REDE };
  return falha ? { data: null, error: falha } : resposta();
}

function consulta(tabela: string) {
  const filtros: [string, unknown][] = [];
  let mudanca: Record<string, unknown> | null = null;
  let apagar = false;
  let uma = false;
  const executar = () =>
    responder(`from:${tabela}`, () => {
      const achadas = linhas(tabela).filter((l) => filtros.every(([col, v]) => l[col] === v));
      if (mudanca) achadas.forEach((l) => servidor.alterar(l.id as string, { publicationStatus: mudanca!.status as 'draft' }));
      if (apagar) achadas.forEach((l) => servidor.apagar(l.id as string));
      return { data: uma ? (achadas[0] ?? null) : achadas, error: null };
    });
  const q = {
    select: () => q,
    order: () => q,
    range: () => q,
    eq: (col: string, v: unknown) => (filtros.push([col, v]), q),
    update: (v: Record<string, unknown>) => ((mudanca = v), q),
    delete: () => ((apagar = true), q),
    upsert: () => q,
    insert: () => q,
    maybeSingle: () => ((uma = true), q),
    then: (ok: (r: Resposta) => unknown, erro?: (e: unknown) => unknown) => executar().then(ok, erro),
  };
  return q;
}

export const supabaseFalso = {
  from: consulta,
  rpc: (nome: string, params: Record<string, unknown>) => {
    servidor.chamadas.push({ nome, params: structuredClone(params) });
    return responder(nome, () => rpc(nome, params));
  },
  auth: { getSession: async () => ({ data: { session: null }, error: null }) },
};
