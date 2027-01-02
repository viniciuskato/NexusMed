import { test, expect, type Locator, type Page, type TestInfo } from '@playwright/test';
import { createTestUser, deleteTestUser, getSeedIds, psqlLocal, runCleanup, type CreatedTestUser } from '../fixtures/localSupabase';
import { medirTela, telaAssentada, TELA_SEM_ACUSACOES } from '../fixtures/medirTela';

// HIGIA-12b, ACEITE 22 — contra o Supabase local (com a migration da HIGIA-8): colar uma prova, completar a
// questão, salvar e publicar; ela aparece em Questões. Em cada largura, claro e escuro, sem nada para o lado,
// com "Salvar" à vista e botões de 44 px.

const MARCA = 'e2e-higia12b';
const BANCA = 'E2E-HIGIA12B';

let cleanup: (() => Promise<void> | void)[] = [];
test.afterEach(async () => {
  const fns = cleanup;
  cleanup = [];
  await runCleanup(fns);
});

function apagarQuestoes(): void {
  psqlLocal(`update public.questions set status = 'draft' where question_stem like '${MARCA}%' and status = 'published';`);
  psqlLocal(`delete from public.questions where question_stem like '${MARCA}%';`);
}

async function login(page: Page, user: CreatedTestUser) {
  await page.goto('/');
  await page.locator('#auth-email-input').fill(user.email);
  await page.locator('#auth-password-input').fill(user.password);
  await page.locator('#btn-auth-submit').click();
  await expect(page.locator('#btn-user-profile-menu')).toBeVisible({ timeout: 20_000 });
}

async function foto(page: Page, testInfo: TestInfo, tela: string) {
  await telaAssentada(page);
  const path = testInfo.outputPath(`${tela}.png`);
  await page.screenshot({ path });
  await testInfo.attach(tela, { path, contentType: 'image/png' });
}

async function alto(alvo: Locator, nome: string) {
  const caixa = (await alvo.boundingBox())!;
  expect(caixa.height, `altura de ${nome}`).toBeGreaterThanOrEqual(43.95);
  expect(caixa.width, `largura de ${nome}`).toBeGreaterThanOrEqual(43.95);
  expect(caixa.x, `${nome} saindo pela esquerda`).toBeGreaterThanOrEqual(0);
  expect(caixa.x + caixa.width, `${nome} saindo pela direita`).toBeLessThanOrEqual(alvo.page().viewportSize()!.width + 0.5);
}

/** Na tela, abaixo do topo do app e sem nada por cima (o topo, a barra de baixo ou outro pedaço da tela). */
async function aDescoberto(alvo: Locator, nome: string) {
  await expect(alvo, nome).toBeInViewport({ ratio: 1 });
  const caixa = (await alvo.boundingBox())!;
  const topo = (await alvo.page().locator('header').first().boundingBox())!;
  expect(caixa.y, `${nome} embaixo do topo do app`).toBeGreaterThanOrEqual(topo.y + topo.height - 1);
  const coberto = await alvo.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return [r.top + 2, r.top + r.height / 2, r.bottom - 2].some(
      (y) => !el.contains(document.elementFromPoint(r.left + r.width / 2, y))
    );
  });
  expect(coberto, `${nome} coberto`).toBe(false);
}

/** Letra a 200%, no fim da tela: nada para o lado, e a barra inteira nos botões, a descoberto. */
async function comLetra200(page: Page, testInfo: TestInfo, tela: string, botoes: [Locator, string][]) {
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '32px';
  });
  await telaAssentada(page);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await foto(page, testInfo, tela);
  for (const [alvo, nome] of botoes) await aDescoberto(alvo, `${nome} com a letra a 200%`);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
    'rolagem para o lado com a letra a 200%'
  ).toBeLessThanOrEqual(0);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '';
    window.scrollTo(0, 0);
  });
  await telaAssentada(page);
}

for (const viewport of [
  { width: 320, height: 640 },
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test.describe(`HIGIA-12b — ${viewport.width}×${viewport.height}, ${colorScheme}`, () => {
      test.use({ viewport, colorScheme });

      test('colar, completar, salvar, publicar e achar em Questões', async ({ page }, testInfo) => {
        const t = `${Date.now()}`;
        const stem = `${MARCA}-${t} Sobre a higiene das mãos, assinale a correta.`;
        // Na ordem: as questões antes de quem as criou (AGENTS.md, itens 12 e 18).
        cleanup.push(apagarQuestoes);
        const admin = await createTestUser({
          emailLocalPart: `${MARCA}-${t}`,
          password: 'senha-teste-123',
          role: 'admin',
          status: 'active',
        });
        cleanup.push(() => deleteTestUser(admin.id));
        const seed = getSeedIds();
        const disciplina = psqlLocal(`select name from public.disciplines where id = '${seed.disciplineId}';`);
        const tema = psqlLocal(`select name from public.themes where id = '${seed.themeId}';`);

        await login(page, admin);
        await page.locator('#btn-user-profile-menu').click();
        await page.getByRole('menuitem', { name: 'Área Editorial / CMS' }).click();
        await page.getByRole('button', { name: 'Questões Comentadas', exact: false }).click();

        // Colar a prova.
        await page.getByRole('button', { name: /Importar questões/ }).click();
        const modal = page.getByTestId('import-questions-modal');
        await modal.getByLabel('Banca / instituição').fill(BANCA);
        await modal.getByLabel('Ano').fill('2025');
        await modal
          .getByLabel('Texto da prova')
          .fill(
            `1. ${stem}\nA) É dispensável com luvas.\nB) Deve ser feita antes e depois de cada contato.\nC) Só no fim do plantão.\nD) Só se houver sujeira visível.\n\nGabarito\n1-B\n`
          );
        await modal.getByRole('button', { name: 'Ler texto e ver a prévia' }).click();
        await modal.getByLabel('Disciplina para todas').selectOption({ label: disciplina });
        await modal.getByLabel('Tema para todas').selectOption({ label: tema });
        await modal.getByRole('button', { name: 'Aplicar a todas', exact: true }).click();
        await modal.getByRole('button', { name: /Importar 1 rascunho/ }).click();
        await expect(modal.getByText(/1 de 1 rascunho\(s\) criado\(s\) com sucesso/)).toBeVisible({ timeout: 15_000 });
        await modal.getByRole('button', { name: 'Fechar' }).last().click();

        // Na lista: o que falta e "Completar", sem "Publicar".
        const linha = page.locator('[id^="admin-question-"]').filter({ hasText: stem });
        await expect(linha.getByText('Falta: explicação de A, B, C e D, o comentário e o "Para lembrar".')).toBeVisible();
        await expect(linha.getByRole('button', { name: 'Publicar', exact: true })).toHaveCount(0);
        const completar = linha.getByRole('button', { name: 'Completar' });
        await completar.scrollIntoViewIfNeeded();
        await alto(completar, 'Completar');
        await alto(linha.getByRole('button', { name: 'Revisão' }), 'Revisão');
        await alto(linha.getByRole('button', { name: 'Excluir questão' }), 'Excluir questão');
        await foto(page, testInfo, '1-lista');
        await completar.click();

        const titulo = page.getByRole('heading', { name: 'Completar questão' });
        const salvar = page.getByRole('button', { name: 'Salvar', exact: true });
        await expect(titulo).toBeVisible();
        await expect(page.getByText('Falta para publicar: 6')).toBeVisible();
        await expect(salvar).toBeDisabled();
        expect.soft(await medirTela(page, '#completar-questao'), 'completar, vazia').toEqual(TELA_SEM_ACUSACOES);
        await page.evaluate(() => window.scrollTo(0, 0));
        await foto(page, testInfo, '2-completar');

        const voltar = page.getByRole('button', { name: 'Voltar à lista' });
        await comLetra200(page, testInfo, '2-completar-letra-200', [
          [salvar, 'Salvar'],
          [voltar, 'Voltar à lista'],
        ]);

        const campos = [
          page.getByRole('textbox', { name: 'Explicação da alternativa A' }),
          page.getByRole('textbox', { name: 'Explicação da alternativa B' }),
          page.getByRole('textbox', { name: 'Explicação da alternativa C' }),
          page.getByRole('textbox', { name: 'Explicação da alternativa D' }),
          page.getByRole('textbox', { name: 'Comentário da questão' }),
          page.getByRole('textbox', { name: 'Para lembrar' }),
        ];
        // A borda do campo vazio tem outra cor (âmbar), não só o tracejado.
        const borda = (campo: Locator) => campo.evaluate((el) => getComputedStyle(el).borderTopColor);
        const bordaVazia = await borda(campos[1]);
        await campos[0].fill('Luva não substitui a higiene das mãos.');

        // Voltar do navegador sai para a lista; reabrir e recarregar trazem o texto de volta.
        await page.goBack();
        await expect(linha.getByRole('button', { name: 'Completar' })).toBeVisible();
        await expect(page).toHaveURL(/#\/admin$/);
        await linha.getByRole('button', { name: 'Completar' }).click();
        await expect(page.getByText('Recuperamos o que você não tinha salvado.')).toBeVisible();
        await page.reload();
        await expect(page.getByText('Recuperamos o que você não tinha salvado.')).toBeVisible({ timeout: 20_000 });
        await expect(campos[0]).toHaveValue('Luva não substitui a higiene das mãos.');

        for (const [i, campo] of campos.entries()) {
          if (i > 0) await campo.fill(`Texto fictício ${i}.`);
        }
        // No fim da tela, "Salvar" continua à vista, abaixo do topo do app.
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        await aDescoberto(salvar, 'Salvar');
        await alto(salvar, 'Salvar');
        expect(await borda(campos[1]), 'borda do campo preenchido igual à do vazio').not.toBe(bordaVazia);
        await expect(page.getByText('Nada falta. Salve para poder publicar.')).toHaveCount(1);
        await foto(page, testInfo, '3-preenchida');

        await salvar.click();
        await expect(page.getByText('Salvo.', { exact: true })).toBeVisible();
        const publicar = page.getByRole('button', { name: 'Publicar', exact: true });
        await expect(publicar).toBeVisible();
        await alto(publicar, 'Publicar');
        await alto(voltar, 'Voltar à lista');
        await page.evaluate(() => window.scrollTo(0, 0));
        await expect(page.getByText('Questão completa.')).toBeVisible();
        await comLetra200(page, testInfo, '4-completa-letra-200', [
          [publicar, 'Publicar'],
          [salvar, 'Salvar'],
          [voltar, 'Voltar à lista'],
        ]);
        expect.soft(await medirTela(page, '#completar-questao'), 'completar, completa').toEqual(TELA_SEM_ACUSACOES);
        await page.evaluate(() => window.scrollTo(0, 0));
        await foto(page, testInfo, '4-completa');
        await publicar.click();

        await expect(page.getByText('Questão publicada — visível para estudantes agora.')).toBeVisible();
        await expect(linha.getByRole('button', { name: 'Despublicar' })).toBeVisible();
        expect(psqlLocal(`select status from public.questions where question_stem like '${MARCA}-${t}%';`)).toBe('published');

        // Aparece em Questões.
        await page.getByRole('button', { name: 'Questões', exact: true }).filter({ visible: true }).first().click();
        await page.getByPlaceholder('Buscar por banca ou palavra').fill(`${MARCA}-${t}`);
        await expect(page.getByText(stem).first()).toBeVisible();
        await foto(page, testInfo, '5-em-questoes');
      });
    });
  }
}
