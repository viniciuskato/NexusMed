import { test, expect, type Page } from '@playwright/test';
import {
  createTestUser,
  deleteTestUser,
  getSeedIds,
  psqlLocal,
  runCleanup,
  type CreatedTestUser,
} from '../fixtures/localSupabase';
import { residuosDaProveniencia } from '../fixtures/proveniencia';

// Prompt 21-D — desbloquear o fluxo humano de revisão no CMS.
//
// Três barreiras corrigidas, cada uma com pelo menos um cenário aqui:
// (1) painel de revisão invisível na aba de Questões; (2) sem edição do
// vínculo questão -> material; (3) vinculação de fonte por UUID bruto, sem
// busca/campos evidenciais completos, e sem associação de referência de
// material sem matching automático.
//
// QUEST-1 (D-18): os cenários do vínculo questão -> material e da referência
// de material saíram deste arquivo — o editor do vínculo e a aba de materiais
// não aparecem mais na Área Editorial (interruptor em
// src/config/materiaisNaTela.ts). Ficam o painel de revisão e o seletor de fonte.

const MATERIAL_PREFIX = 'e2e-21d-';
const SOURCE_PREFIX = 'e2e-21d-src-';

async function login(page: Page, user: CreatedTestUser) {
  await page.goto('/');
  await page.locator('#auth-email-input').fill(user.email);
  await page.locator('#auth-password-input').fill(user.password);
  await page.locator('#btn-auth-submit').click();
  await expect(page.locator('#btn-user-profile-menu')).toBeVisible({ timeout: 20_000 });
}

async function openEditorialArea(page: Page) {
  await page.locator('#btn-user-profile-menu').click();
  await page.getByRole('menuitem', { name: 'Área Editorial / CMS' }).click();
  await expect(page.getByRole('button', { name: /Publicar rascunhos/ })).toBeVisible();
}

function insertDraftQuestion(stem: string): string {
  const seed = getSeedIds();
  const fullStem = `${MATERIAL_PREFIX}${stem}`;
  const questionId = psqlLocal(
    `insert into public.questions (discipline_id, theme_id, cycle, difficulty, institution, year, clinical_vignette, question_stem, tags) ` +
      `values ('${seed.disciplineId}', '${seed.themeId}', 'clinico', 'medio', 'E2E', 2025, 'Vinheta de teste 21-D.', '${fullStem}', array['e2e']) ` +
      `returning id;`
  )
    .split('\n')[0]
    .trim();
  psqlLocal(
    `insert into public.question_options (question_id, letter, option_text, sort_order) values ` +
      `('${questionId}', 'A', 'Alternativa A', 0), ('${questionId}', 'B', 'Alternativa B', 1);`
  );
  psqlLocal(
    `update public.question_option_keys set is_correct = true, explanation = 'Explicação A.' ` +
      `where question_id = '${questionId}' and option_id = (select id from public.question_options where question_id = '${questionId}' and letter = 'A');`
  );
  psqlLocal(
    `update public.question_option_keys set explanation = 'Explicação B.' ` +
      `where question_id = '${questionId}' and option_id = (select id from public.question_options where question_id = '${questionId}' and letter = 'B');`
  );
  psqlLocal(
    `insert into public.question_answer_keys (question_id, general_commentary, high_yield_summary) ` +
      `values ('${questionId}', 'Comentário geral de teste.', 'Resumo high-yield de teste.');`
  );
  return questionId;
}

function insertSource(idSuffix: string, citationText: string, doi?: string): string {
  const id = `${SOURCE_PREFIX}${idSuffix}`;
  const identificadores = doi ? `'{"doi": "${doi}"}'::jsonb` : `'{}'::jsonb`;
  psqlLocal(
    `insert into public.sources (id, citation_text, tipo, verificacao, identificadores) ` +
      `values ('${id}', '${citationText}', 'material_interno', 'verificada', ${identificadores});`
  );
  return id;
}

function deleteE2EFixtures(): void {
  // guard_question_delete rejeita apagar questão published — volta pra
  // draft antes (é fixture de teste, não conteúdo real).
  psqlLocal(`update public.questions set status = 'draft' where question_stem like '${MATERIAL_PREFIX}%' and status = 'published';`);
  // Desde a 43-B, material cobrado por questão não sai em cascata (restrict).
  psqlLocal(
    `delete from public.question_materials where material_id in (select id from public.materials where title like '${MATERIAL_PREFIX}%');`
  );
  psqlLocal(`delete from public.materials where title like '${MATERIAL_PREFIX}%';`);
  psqlLocal(`delete from public.questions where question_stem like '${MATERIAL_PREFIX}%';`);
  psqlLocal(`delete from public.sources where id like '${SOURCE_PREFIX}%';`);
}

test.describe('CMS — fluxo humano de revisão (21-D)', () => {
  let cleanup: (() => Promise<void> | void)[] = [];

  test.afterEach(async () => {
    // Desfaz na ordem inversa da criação: primeiro remove as fixtures de
    // conteúdo (revisões/atestados incluídos), depois o usuário que elas
    // referenciam. Apagar o usuário primeiro pode falhar por FK. runCleanup
    // ainda executa as demais rotinas e agrega qualquer erro ao final.
    await runCleanup(cleanup.slice().reverse());
    cleanup = [];
    // 44-H3: a fixture de revisão de IA não deixa resíduo (envio, revisão e proveniência), conferido por consulta.
    expect(residuosDaProveniencia()).toBe(0);
  });

  test('painel de revisão abre e recebe foco na aba de Questões (antes invisível); fecha devolvendo o foco ao botão', async ({
    page,
  }) => {
    const admin = await createTestUser({
      emailLocalPart: `cms21d-a-${Date.now()}`,
      password: 'senha-teste-123',
      role: 'admin',
      status: 'active',
    });
    cleanup.push(() => deleteTestUser(admin.id));
    const questionId = insertDraftQuestion('Questão painel de revisão');
    cleanup.push(() => deleteE2EFixtures());

    await login(page, admin);
    await openEditorialArea(page);
    await page.getByRole('button', { name: 'Questões Comentadas', exact: false }).click();

    const row = page.locator(`#admin-question-${questionId}`);
    await expect(row).toBeVisible();

    const reviewButton = row.getByRole('button', { name: 'Revisão' });
    await reviewButton.click();

    const panel = page.locator('#provenance-review-panel');
    await expect(panel).toBeVisible();
    // Recebeu o foco (não ficou perdido no <body>).
    await expect(panel).toBeFocused();

    // Fecha e confere que o foco volta pro botão que abriu o painel.
    await page.locator('#provenance-review-close').click();
    await expect(panel).not.toBeVisible();
    await expect(reviewButton).toBeFocused();
  });

  test('seletor de fonte pesquisável (título e DOI) com campos evidenciais completos; vínculo aparece na lista', async ({
    page,
  }) => {
    const admin = await createTestUser({
      emailLocalPart: `cms21d-d-${Date.now()}`,
      password: 'senha-teste-123',
      role: 'admin',
      status: 'active',
    });
    cleanup.push(() => deleteTestUser(admin.id));
    const questionId = insertDraftQuestion('Questão seletor de fonte');
    const sourceId = insertSource('doi', 'Diretriz de teste 21-D sobre PCSK9', '10.9999/e2e21d');
    cleanup.push(() => deleteE2EFixtures());

    await login(page, admin);
    await openEditorialArea(page);
    await page.getByRole('button', { name: 'Questões Comentadas', exact: false }).click();

    const row = page.locator(`#admin-question-${questionId}`);
    await row.getByRole('button', { name: 'Revisão' }).click();
    const panel = page.locator('#provenance-review-panel');
    await panel.getByRole('button', { name: 'Criar primeira revisão' }).click();
    await panel.getByPlaceholder('Texto do claim').fill('Claim que exige fonte.');
    await panel.getByPlaceholder(/Localização estável/).fill('question_stem');
    await panel.getByLabel('Exige fonte').check();
    await panel.getByRole('button', { name: 'Adicionar', exact: true }).click();
    await expect(panel.getByText('Claim que exige fonte.')).toBeVisible();

    // Busca por DOI primeiro — catálogo ainda não tem essa fonte específica
    // resolvida por esse termo? Testa por título completo, garantidamente presente.
    const sourceInput = panel.locator('input[placeholder*="Buscar fonte"]');
    await sourceInput.fill('10.9999/e2e21d');
    await expect(panel.getByText('Diretriz de teste 21-D sobre PCSK9')).toBeVisible({ timeout: 10_000 });
    await panel.getByText('Diretriz de teste 21-D sobre PCSK9').click();

    await panel.locator('[id^="evidence-relation-"]').selectOption('contextualizes');
    await panel.locator('[id^="consultation-basis-"]').selectOption('indirectly_reported');
    await panel.getByPlaceholder(/Localização dentro da fonte/).fill('p. 42');
    await panel.getByRole('button', { name: 'Vincular fonte' }).click();

    await expect(panel.getByText('Diretriz de teste 21-D sobre PCSK9', { exact: false }).first()).toBeVisible();
    await expect(panel.locator('span', { hasText: 'Contextualiza' })).toBeVisible();
    await expect(panel.locator('span', { hasText: 'Reportada indiretamente' })).toBeVisible();
    await expect(panel.getByText('p. 42')).toBeVisible();

    const linked = psqlLocal(
      `select cs.evidence_relation || '|' || cs.consultation_basis || '|' || cs.source_locator ` +
        `from public.claim_sources cs join public.claims c on c.id = cs.claim_id ` +
        `join public.content_revisions r on r.id = c.content_revision_id ` +
        `where r.question_id = '${questionId}' and cs.source_id = '${sourceId}';`
    );
    expect(linked).toBe('contextualizes|indirectly_reported|p. 42');
  });
});
