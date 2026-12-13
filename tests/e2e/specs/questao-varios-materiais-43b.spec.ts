import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import {
  createTestUser,
  deleteTestUser,
  deleteE2EMaterials,
  getLocalConfig,
  getSeedIds,
  insertPublishedMaterial,
  psqlLocal,
  runCleanup,
  MATERIAL_PREFIX,
} from '../fixtures/localSupabase';

// Unidade 43-B, contra o Supabase local de verdade:
// - o estudante: "Resolver questões" a partir de um material traz as questões
//   que cobram aquele material (uma questão pode cobrar vários); material sem
//   questão vinculada cai no tema, como antes;
// - quem produz: "Materiais cobrados por este lote" na importação vale para
//   todas as questões do arquivo.
//
// QUEST-1 (D-18): esses dois cenários pela tela saíram deste arquivo — o leitor
// (e o "Resolver questões" dele) e a escolha de materiais do lote na importação
// não aparecem mais (interruptor em src/config/materiaisNaTela.ts). Ficam as
// garantias do banco: trocas simultâneas do vínculo e a métrica semanal.

const STEM_PREFIX = 'e2e-43b-';

/** Questão publicada no tema do seed, cobrando os materiais dados (na ordem). */
function insertPublishedQuestion(stem: string, materialIds: string[]): string {
  const seed = getSeedIds();
  const id = psqlLocal(
    `insert into public.questions (discipline_id, theme_id, cycle, difficulty, institution, year, clinical_vignette, question_stem, tags) ` +
      `values ('${seed.disciplineId}', '${seed.themeId}', 'clinico', 'medio', 'E2E', 2026, 'Vinheta 43-B.', '${STEM_PREFIX}${stem}', array['e2e']) returning id;`
  )
    .split('\n')[0]
    .trim();
  psqlLocal(
    `insert into public.question_options (question_id, letter, option_text, sort_order) values ('${id}', 'A', 'A', 0), ('${id}', 'B', 'B', 1);`
  );
  psqlLocal(
    `update public.question_option_keys set is_correct = true where option_id = (select id from public.question_options where question_id = '${id}' and letter = 'A');`
  );
  psqlLocal(`insert into public.question_answer_keys (question_id, general_commentary, high_yield_summary) values ('${id}', 'c', 'h');`);
  materialIds.forEach((m, i) =>
    psqlLocal(`insert into public.question_materials (question_id, material_id, sort_order) values ('${id}', '${m}', ${i});`)
  );
  psqlLocal(`update public.questions set status = 'published' where id = '${id}';`);
  return id;
}

function deleteE2EQuestions(): void {
  psqlLocal(`update public.questions set status = 'draft' where question_stem like '${STEM_PREFIX}%' and status = 'published';`);
  psqlLocal(`delete from public.questions where question_stem like '${STEM_PREFIX}%';`);
}

test.describe('43-B — questão cobre um ou vários materiais', () => {
  let cleanup: (() => Promise<void> | void)[] = [];

  test.afterEach(async () => {
    const fns = cleanup;
    cleanup = [];
    await runCleanup(fns);
  });

  // Revisão do PR #94, item 7: clique duplo em "Salvar vínculo" (ou dois admins
  // ao mesmo tempo) não pode dar erro cru de chave primária.
  test('trocas simultâneas do vínculo não dão erro', async () => {
    const t = `${Date.now()}`;
    const matA = insertPublishedMaterial(`43b-conc-A-${t}`);
    const matB = insertPublishedMaterial(`43b-conc-B-${t}`);
    cleanup.push(() => deleteE2EQuestions());
    cleanup.push(() => deleteE2EMaterials());
    const questionId = insertPublishedQuestion(`concorrencia ${t}`, []);

    const admin = await createTestUser({
      emailLocalPart: `e2e-43b-conc-${Date.now()}`,
      password: 'senha-teste-123',
      role: 'admin',
      status: 'active',
    });
    cleanup.push(() => deleteTestUser(admin.id));

    const cfg = getLocalConfig();
    const client = createClient(cfg.apiUrl, cfg.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error: loginError } = await client.auth.signInWithPassword({ email: admin.email, password: admin.password });
    expect(loginError).toBeNull();

    const links = [
      { material_id: matA, material_section_id: null },
      { material_id: matB, material_section_id: null },
    ];
    const results = await Promise.all(
      Array.from({ length: 8 }, () => client.rpc('set_question_materials', { p_question_id: questionId, p_links: links }))
    );
    expect(results.map((r) => r.error?.message ?? null)).toEqual(Array(8).fill(null));
    expect(psqlLocal(`select count(*) from public.question_materials where question_id = '${questionId}';`)).toBe('2');
  });

  // Revisão do PR #94, item 3: a métrica pela qual a meta de 02/10 é medida lê
  // o vínculo novo, só com material publicado.
  test('métrica semanal conta as questões ligadas pela tabela nova', async () => {
    const sql = readFileSync(path.resolve(process.cwd(), 'scripts/sql/metricas-semanais.sql'), 'utf8')
      .split(/\r?\n/)
      .filter((l) => !l.trim().startsWith('--'))
      .join(' ')
      .replace(/;\s*$/, '');
    const ligadas = () => Number(psqlLocal(`select questoes_ligadas_a_material from (${sql}) m;`));

    const t = `${Date.now()}`;
    const antes = ligadas();
    const publicado = insertPublishedMaterial(`43b-metrica-${t}`);
    cleanup.push(() => deleteE2EQuestions());
    cleanup.push(() => deleteE2EMaterials());
    insertPublishedQuestion(`metrica ${t}`, [publicado]);
    expect(ligadas()).toBe(antes + 1);

    // Ligada só a rascunho não conta: o estudante não alcança.
    const rascunho = psqlLocal(
      `insert into public.materials (discipline_id, theme_id, title) ` +
        `select discipline_id, theme_id, '${MATERIAL_PREFIX}43b-metrica-rasc-${t}' from public.materials where id = '${publicado}' returning id;`
    )
      .split('\n')[0]
      .trim();
    insertPublishedQuestion(`metrica rascunho ${t}`, [rascunho]);
    expect(ligadas()).toBe(antes + 1);
  });
});
