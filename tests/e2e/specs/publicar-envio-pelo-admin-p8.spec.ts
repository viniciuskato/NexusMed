import { test, expect, type Page } from '@playwright/test';
import {
  MATERIAL_PREFIX,
  createTestUser,
  deleteE2EMaterials,
  deleteTestUser,
  getSeedIds,
  insertPublishedMaterial,
  psqlLocal,
  runCleanup,
  type CreatedTestUser,
} from '../fixtures/localSupabase';
import { loteParaEnvio } from '../fixtures/questoesParaEnvio';

// P8 — o dono publica o envio com um clique, depois do parecer do revisor (que só aconselha). Contra o app real (build
// de teste) e o Supabase local: o texto do envio é lido pelo importador da tela e publicado pela função do banco que só
// o admin executa. Os envios e os pareceres são gravados direto no banco (o revisor local é provado em outro lugar).
//
// QUEST-1 (D-18): o cenário de publicar envio de MATERIAL saiu — a aba Envios não lista mais envios de material
// (interruptor em src/config/materiaisNaTela.ts). Fica o de questões, em que o material é só fixture do vínculo.

async function login(page: Page, user: CreatedTestUser, path = '/') {
  await page.goto(path);
  await page.locator('#auth-email-input').fill(user.email);
  await page.locator('#auth-password-input').fill(user.password);
  await page.locator('#btn-auth-submit').click();
  await expect(page.locator('#btn-user-profile-menu')).toBeVisible({ timeout: 20_000 });
}

function catalogoDoSeed(): { disciplina: string; tema: string; disciplineId: string; themeId: string } {
  const seed = getSeedIds();
  return {
    disciplineId: seed.disciplineId,
    themeId: seed.themeId,
    disciplina: psqlLocal(`select name from public.disciplines where id = '${seed.disciplineId}';`),
    tema: psqlLocal(`select name from public.themes where id = '${seed.themeId}';`),
  };
}

const q = (s: string) => s.replace(/'/g, "''");

/** As questões que a tela publicou para os envios desta pessoa: saem do ar e são apagadas (só o postgres apaga questão publicada). */
function apagarQuestoesPublicadasDe(userId: string): void {
  const ids = `(select unnest(published_question_ids) from public.question_submissions where author_id = '${userId}')`;
  psqlLocal(`update public.questions set status = 'draft' where id in ${ids} and status = 'published';`);
  psqlLocal(`delete from public.questions where id in ${ids};`);
}

test.describe('O dono publica o envio pela aba Envios (P8)', () => {
  let cleanup: (() => Promise<void> | void)[] = [];

  test.afterEach(async () => {
    const fns = cleanup;
    cleanup = [];
    await runCleanup(fns);
  });

  async function novoAdmin(prefixo: string) {
    const user = await createTestUser({ emailLocalPart: `${prefixo}-${Date.now()}`, password: 'senha-teste-123', role: 'admin', status: 'active' });
    cleanup.push(() => deleteTestUser(user.id));
    // As questões publicadas saem ANTES de o usuário (e os envios dele) serem apagados.
    cleanup.unshift(() => apagarQuestoesPublicadasDe(user.id));
    return user;
  }

  async function abrirEnvios(page: Page, admin: CreatedTestUser) {
    await login(page, admin, '/#/admin');
    await page.locator('#admin-tab-envios').click();
    await expect(page.locator('#admin-envios-lista')).toBeVisible();
  }

  test('questões: o lote que ainda aguarda a revisão é publicado, ligado ao material, depois da confirmação', async ({ page }) => {
    const destino = catalogoDoSeed();
    const tag = `${Date.now()}`;
    const admin = await novoAdmin('p8-questoes');
    insertPublishedMaterial(`p8q-${tag}`);
    cleanup.push(() => deleteE2EMaterials());
    const tituloDoMaterial = `${MATERIAL_PREFIX}p8q-${tag}`;
    const nome = `Lote P8 ${tag}`;
    const idLote = psqlLocal(
      `insert into public.question_submissions (author_id, title, content_md, material_ids, status) ` +
        `values ('${admin.id}', '${q(nome)}', $md$${loteParaEnvio(2, { disciplina: destino.disciplina, tema: destino.tema, materiais: tituloDoMaterial })}$md$, '{}', 'aguardando_revisao') returning id;`,
    )
      .split('\n')[0]
      .trim();

    await abrirEnvios(page, admin);
    const lote = page.locator('#admin-envios-lista li[data-tipo="questoes"]', { hasText: nome });
    await expect(lote.getByTestId('parecer-do-revisor')).toContainText('ainda sem parecer');
    await lote.getByTestId('publicar-envio').click();
    await expect(lote.getByTestId('confirmar-publicacao')).toBeVisible();
    await lote.getByTestId('confirmar-publicar').click();
    await expect(lote.getByTestId('resultado-da-publicacao')).toHaveText('2 questões publicadas.');
    await expect(lote).toContainText('Publicado');
    expect(
      psqlLocal(`select count(*) from public.questions where status = 'published' and id in (select unnest(published_question_ids) from public.question_submissions where id = '${idLote}');`),
    ).toBe('2');
    expect(
      psqlLocal(
        `select count(*) from public.question_materials qm join public.materials m on m.id = qm.material_id ` +
          `where m.title = '${q(tituloDoMaterial)}' and qm.question_id in (select unnest(published_question_ids) from public.question_submissions where id = '${idLote}');`,
      ),
    ).toBe('2');
    // Sem parecer "apto": nenhuma questão tem a proveniência de IA.
    expect(
      psqlLocal(`select count(*) from public.question_ai_provenance where submission_id = '${idLote}';`),
    ).toBe('0');
    expect(psqlLocal(`select status from public.question_submissions where id = '${idLote}';`)).toBe('publicado');
  });
});
