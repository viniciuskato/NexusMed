import { test, expect, type Page } from '@playwright/test';
import { createTestUser, deleteTestUser, runCleanup, type CreatedTestUser } from '../fixtures/localSupabase';

// 44-E — enviar material pelo site. Contra o app real (build de teste) e o
// Supabase local: o envio é guardado com o autor certo, nasce "aguardando
// revisão", só o autor (e admin) o vê, e nada é publicado nem entra em
// `materials`.
//
// QUEST-1 (D-18): o modo "material" da tela de envio saiu das telas
// (interruptor em src/config/materiaisNaTela.ts); a tela abre sempre em
// questões. Os cenários de enviar material, pendência do padrão, isolamento
// A/B dos envios de material, fila cheia de material e o vaivém com "Como
// escrever um material" saíram deste arquivo. Ficam as portas de acesso.

async function login(page: Page, user: CreatedTestUser, path = '/') {
  await page.goto(path);
  await page.locator('#auth-email-input').fill(user.email);
  await page.locator('#auth-password-input').fill(user.password);
  await page.locator('#btn-auth-submit').click();
  await expect(page.locator('#btn-user-profile-menu')).toBeVisible({ timeout: 20_000 });
}

test.describe('Enviar material (44-E)', () => {
  let cleanup: (() => Promise<void> | void)[] = [];

  test.afterEach(async () => {
    const fns = cleanup;
    cleanup = [];
    await runCleanup(fns);
  });

  async function novoUsuario(prefixo: string, role: 'student' | 'admin' = 'student') {
    const user = await createTestUser({
      emailLocalPart: `${prefixo}-${Date.now()}`,
      password: 'senha-teste-123',
      role,
      status: 'active',
    });
    cleanup.push(() => deleteTestUser(user.id));
    return user;
  }

  test('P6: estudante ativo não vê os menus de envio e não abre as telas de envio, nem pelo endereço direto', async ({ page }) => {
    const amigo = await novoUsuario('envio-amigo');
    await login(page, amigo);
    await page.locator('#btn-user-profile-menu').click();
    await expect(page.locator('#btn-logout')).toBeVisible();
    await expect(page.locator('#nav-enviar-material')).toHaveCount(0);
    await expect(page.locator('#nav-como-escrever-material')).toHaveCount(0);
    await expect(page.locator('#nav-como-escrever-questoes')).toHaveCount(0);

    for (const rota of ['enviar-material', 'como-escrever-material', 'como-escrever-questoes']) {
      await page.goto(`/#/${rota}`);
      await page.reload();
      await expect(page.locator('#btn-user-profile-menu')).toBeVisible({ timeout: 20_000 });
      await expect(page.locator('#enviar-material-view')).toHaveCount(0);
      await expect(page.locator('#como-escrever-material-view')).toHaveCount(0);
      await expect(page.locator('#como-escrever-questoes-view')).toHaveCount(0);
    }
  });

  test('usuário pendente não abre a tela de envio, nem pelo endereço direto', async ({ page }) => {
    const pending = await createTestUser({
      emailLocalPart: `envio-pend-${Date.now()}`,
      password: 'senha-teste-123',
      role: 'student',
      status: 'pending',
    });
    cleanup.push(() => deleteTestUser(pending.id));
    await page.goto('/#/enviar-material');
    await page.locator('#auth-email-input').fill(pending.email);
    await page.locator('#auth-password-input').fill(pending.password);
    await page.locator('#btn-auth-submit').click();
    await expect(page.getByText('Aguardando Aprovação')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#enviar-material-view')).toHaveCount(0);
  });
});
