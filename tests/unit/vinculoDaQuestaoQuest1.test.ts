import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Question } from '../../src/types';

// ============================================================================
// QUEST-1 (D-18) — com o editor de vínculos escondido, gravar uma questão pela
// Área Editorial não pode apagar nem alterar o vínculo dela com material. O
// vínculo mora em `question_materials` e só muda pela RPC
// `set_question_materials` (43-B). Aqui se prova, no repositório real do
// Supabase (com o cliente simulado), que salvar, publicar e despublicar uma
// questão — mesmo uma questão sem `materialLinks` em memória — nunca tocam em
// `question_materials` nem chamam aquela RPC.
// ============================================================================

const log = vi.hoisted(() => ({ tables: [] as string[], rpcs: [] as string[] }));

vi.mock('../../src/lib/supabaseClient', () => {
  const resposta = (data: unknown) => ({ data, error: null });
  const encadeia = (table: string) => {
    const c: Record<string, unknown> = {};
    for (const m of ['eq', 'in', 'order', 'select', 'update', 'delete', 'upsert', 'insert', 'range']) {
      c[m] = () => c;
    }
    // `question_options` devolve as linhas inseridas; `questions` devolve a linha atualizada (despublicar exige uma).
    c.then = (res: (v: unknown) => unknown) =>
      Promise.resolve(resposta(table === 'question_options' ? [] : [{ id: 'q-ligada' }])).then(res);
    return c;
  };
  return {
    isSupabaseConfigured: () => true,
    supabase: {
      from: (table: string) => {
        log.tables.push(table);
        return encadeia(table);
      },
      rpc: (fn: string) => {
        log.rpcs.push(fn);
        return Promise.resolve(resposta(null));
      },
    },
  };
});

import { SupabaseQuestionsRepository } from '../../src/repositories/SupabaseQuestionsRepository';

const questao: Question = {
  id: 'q-ligada',
  disciplineId: 'd',
  themeId: 't',
  // Em memória sem vínculo (o editor escondido não carrega nem manda vínculo nenhum).
  compendiumRefId: '',
  cycle: 'clinico',
  difficulty: 'medio',
  institution: 'ENARE',
  year: 2024,
  clinicalVignette: '',
  questionStem: 'Pergunta',
  options: [
    { letter: 'A', text: 'a', isCorrect: true, explanation: '' },
    { letter: 'B', text: 'b', isCorrect: false, explanation: '' },
  ],
  generalCommentary: 'c',
  highYieldSummary: 'h',
  tags: [],
};

beforeEach(() => {
  log.tables = [];
  log.rpcs = [];
});

describe('QUEST-1 — gravar a questão não toca no vínculo com material', () => {
  it('saveQuestion (com e sem materialLinks) não grava em question_materials nem chama set_question_materials', async () => {
    const repo = new SupabaseQuestionsRepository();
    await repo.saveQuestion(questao);
    await repo.saveQuestion({ ...questao, materialLinks: [] });
    expect(log.tables).toContain('questions');
    expect(log.tables).not.toContain('question_materials');
    expect(log.rpcs).not.toContain('set_question_materials');
  });

  it('publicar e despublicar também não', async () => {
    const repo = new SupabaseQuestionsRepository();
    await repo.publishQuestion('q-ligada');
    await repo.unpublishQuestion('q-ligada');
    expect(log.rpcs).toEqual(['publish_question']);
    expect(log.tables).not.toContain('question_materials');
  });
});
