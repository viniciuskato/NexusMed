import { test, expect, type Page, type TestInfo } from '@playwright/test';
import { createTestUser, deleteTestUser, runCleanup, type CreatedTestUser } from '../fixtures/localSupabase';
import { alcancavelPorRolagem, medirTela, telaAssentada, TELA_SEM_ACUSACOES } from '../fixtures/medirTela';

// HIGIA-15a — letra, alvo, contraste e largura de verdade, no navegador, nas
// telas de entrada, feedback e conta aguardando.

const JANELA_DE_SENHA = '#forgot-password-modal [role="dialog"]';
const JANELA_DE_FEEDBACK = '[aria-labelledby="feedback-modal-title"]';

let cleanup: (() => Promise<void>)[] = [];
test.afterEach(async () => {
  const fns = cleanup;
  cleanup = [];
  await runCleanup(fns);
});

async function entrar(page: Page, status: 'active' | 'pending'): Promise<CreatedTestUser> {
  const user = await createTestUser({
    emailLocalPart: `higia15a-nome-bem-comprido-${Date.now()}`,
    displayName: 'Maria Aparecida dos Santos Albuquerque',
    password: 'senha-teste-123',
    role: 'student',
    status,
  });
  cleanup.push(() => deleteTestUser(user.id));
  await page.goto('/');
  await page.locator('#auth-email-input').fill(user.email);
  await page.locator('#auth-password-input').fill(user.password);
  await page.locator('#btn-auth-submit').click();
  return user;
}

async function abrirFeedback(page: Page) {
  await entrar(page, 'active');
  await page.locator('#header-feedback-btn').click();
  await expect(page.locator(JANELA_DE_FEEDBACK)).toBeVisible();
}

async function conferir(page: Page, testInfo: TestInfo, tela: string, raiz: string) {
  await telaAssentada(page);
  await testInfo.attach(tela, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
  expect.soft(await medirTela(page, raiz), tela).toEqual(TELA_SEM_ACUSACOES);
}

for (const viewport of [{ width: 320, height: 640 }, { width: 375, height: 812 }, { width: 768, height: 1024 }]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test.describe(`HIGIA-15a — ${viewport.width}×${viewport.height}, ${colorScheme}`, () => {
      test.use({ viewport, colorScheme });

      test('entrada, criar conta e esqueci a senha', async ({ page }, testInfo) => {
        await page.goto('/');
        await expect(page.locator('#login-view')).toBeVisible();
        await expect(page.locator('html.dark')).toHaveCount(colorScheme === 'dark' ? 1 : 0);
        await conferir(page, testInfo, 'entrada', '#login-view');
        expect(await alcancavelPorRolagem(page.locator('#btn-google-login'))).toBe(true);

        await page.locator('#tab-register-mode').click();
        await conferir(page, testInfo, 'criar conta', '#login-view');
        expect(await alcancavelPorRolagem(page.locator('#btn-auth-submit'))).toBe(true);

        await page.locator('#tab-login-mode').click();
        await page.getByRole('button', { name: 'Esqueci minha senha' }).click();
        await expect(page.locator(JANELA_DE_SENHA)).toBeVisible();
        await conferir(page, testInfo, 'esqueci a senha', JANELA_DE_SENHA);
        // Regressão HIGIA-15a: em 320 px o título passava por baixo do X de fechar.
        const titulo = (await page.locator('#forgot-password-title').boundingBox())!;
        const fechar = (await page.locator(`${JANELA_DE_SENHA} button`).first().boundingBox())!;
        expect(titulo.x + titulo.width <= fechar.x || titulo.y >= fechar.y + fechar.height, 'título debaixo do X').toBe(true);
        expect(await alcancavelPorRolagem(page.getByRole('button', { name: 'Enviar Link' }))).toBe(true);
      });

      test('feedback pelo topo', async ({ page }, testInfo) => {
        await abrirFeedback(page);
        await conferir(page, testInfo, 'feedback', JANELA_DE_FEEDBACK);
        // Regressão HIGIA-15a: a janela não rolava; o título saía da tela e o botão final ficava cortado.
        expect(await alcancavelPorRolagem(page.getByRole('button', { name: 'Enviar Feedback', exact: true }))).toBe(true);
      });

      test('conta aguardando aprovação', async ({ page }, testInfo) => {
        await entrar(page, 'pending');
        await expect(page.getByText('Aguardando Aprovação')).toBeVisible({ timeout: 15_000 });
        await conferir(page, testInfo, 'conta aguardando', 'body');
        expect(await alcancavelPorRolagem(page.getByRole('button', { name: 'Sair da conta' }))).toBe(true);
      });
    });
  }
}

test('HIGIA-15a — medirTela acusa texto cortado na vertical, menos com data-corte-permitido', async ({ page }) => {
  await page.setContent(`
    <style>
      div { width: 100px; font-size: 16px; line-height: 20px; overflow: hidden }
      .uma { height: 20px }
      .duas { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2 }
    </style>
    <div class="uma">frase cortada pela altura, que pede várias linhas</div>
    <div class="duas">frase cortada em duas linhas, comprida o bastante para passar disso com folga</div>
    <div class="uma" data-corte-permitido>prévia declarada, com o resto em outro lugar</div>
    <div class="uma">cabe</div>`);
  const { textosCortados } = await medirTela(page);
  expect(textosCortados).toHaveLength(2);
  expect(textosCortados.join()).toContain('frase cortada pela altura');
  expect(textosCortados.join()).toContain('frase cortada em duas linhas');
});

test.describe('HIGIA-15a — letra a 200% em 320 px', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  const dobrarLetra = (page: Page) =>
    page.evaluate(() => {
      document.documentElement.style.fontSize = '32px';
    });

  test('entrada: sem sobra para o lado e botão final alcançável', async ({ page }, testInfo) => {
    await page.goto('/');
    await expect(page.locator('#login-view')).toBeVisible();
    await dobrarLetra(page);
    await testInfo.attach('entrada 200%', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
    expect((await medirTela(page, '#login-view')).sobraParaOLado).toEqual([]);
    expect(await alcancavelPorRolagem(page.locator('#btn-google-login'))).toBe(true);
  });

  test('feedback: sem sobra para o lado e botão final alcançável', async ({ page }, testInfo) => {
    await abrirFeedback(page);
    await dobrarLetra(page);
    await testInfo.attach('feedback 200%', { body: await page.screenshot(), contentType: 'image/png' });
    expect((await medirTela(page, JANELA_DE_FEEDBACK)).sobraParaOLado).toEqual([]);
    expect(await alcancavelPorRolagem(page.getByRole('button', { name: 'Enviar Feedback', exact: true }))).toBe(true);
  });
});
