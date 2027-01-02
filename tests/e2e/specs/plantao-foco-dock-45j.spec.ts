import { test, expect, type Locator, type Page, type TestInfo } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import {
  createTestUser,
  deleteTestUser,
  getLocalConfig,
  getSeedIds,
  psqlLocal,
  runCleanup,
  type CreatedTestUser,
} from '../fixtures/localSupabase';
import { alcancavelPorRolagem, medirTela, telaAssentada, TELA_SEM_ACUSACOES } from '../fixtures/medirTela';

// Unidade 45-J, no desenho da HIGIA-15c: o Pomodoro é um botão à direita das abas, e não mais a pílula flutuante
// "Plantão de Foco" que cobria o fim das telas. O que se mede é quem recebe o toque: cada aba e o botão, com o
// painel fechado e aberto, e o último botão de cada tela no fim da rolagem, que fica acima da barra.

const STEM = 'e2e-higia15c-questao';
const PAINEL = '#painel-pomodoro';

let cleanup: (() => Promise<void> | void)[] = [];
test.afterEach(async () => {
  const fns = cleanup;
  cleanup = [];
  await runCleanup(fns);
});

/** Questão publicada, com gabarito A; devolve também a alternativa errada. */
function inserirQuestao(sufixo: string): { questionId: string; erradaId: string } {
  const seed = getSeedIds();
  const umaLinha = (sql: string) => psqlLocal(sql).split('\n')[0].trim();
  const questionId = umaLinha(
    `insert into public.questions (discipline_id, theme_id, cycle, difficulty, institution, year, clinical_vignette, question_stem, tags) ` +
      `values ('${seed.disciplineId}', '${seed.themeId}', 'clinico', 'medio', 'E2E', 2026, 'Vinheta de teste.', '${STEM}-${sufixo}', array['e2e']) returning id;`
  );
  psqlLocal(
    `insert into public.question_options (question_id, letter, option_text, sort_order) values ('${questionId}', 'A', 'Alternativa certa', 0), ('${questionId}', 'B', 'Alternativa errada', 1);`
  );
  psqlLocal(
    `update public.question_option_keys set is_correct = true, explanation = 'Certa.' where option_id = (select id from public.question_options where question_id = '${questionId}' and letter = 'A');`
  );
  psqlLocal(
    `insert into public.question_answer_keys (question_id, general_commentary, high_yield_summary) values ('${questionId}', 'Comentário de teste.', 'Resumo de teste.');`
  );
  psqlLocal(`update public.questions set status = 'published' where id = '${questionId}';`);
  return { questionId, erradaId: umaLinha(`select id from public.question_options where question_id = '${questionId}' and letter = 'B';`) };
}

function apagarQuestoes(): void {
  psqlLocal(`update public.questions set status = 'draft' where question_stem like '${STEM}%' and status = 'published';`);
  psqlLocal(`delete from public.questions where question_stem like '${STEM}%';`);
}

/** Usuário com dois erros no caderno (há o que rolar em Início, Questões e caderno), já no Início. */
async function entrar(page: Page, role: 'student' | 'admin'): Promise<CreatedTestUser> {
  const user = await createTestUser({
    emailLocalPart: `e2e-higia15c-${role}-${Date.now()}`,
    password: 'senha-teste-123',
    role,
    status: 'active',
  });
  // Na ordem: o usuário leva as tentativas junto, e só então as questões podem sair.
  cleanup.push(() => deleteTestUser(user.id));
  cleanup.push(() => apagarQuestoes());

  const cfg = getLocalConfig();
  const client = createClient(cfg.apiUrl, cfg.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: loginError } = await client.auth.signInWithPassword({ email: user.email, password: user.password });
  expect(loginError).toBeNull();
  for (const { questionId, erradaId } of [inserirQuestao('um'), inserirQuestao('dois')]) {
    const { error } = await client.rpc('submit_question_attempt', {
      p_question_id: questionId,
      p_selected_option_id: erradaId,
      p_time_spent_seconds: 9,
      p_error_reason: null,
      p_user_notes: null,
      p_answer_mode: null,
      p_answer_strategy: null,
      p_client_op_id: randomUUID(),
    });
    expect(error).toBeNull();
  }

  await page.goto('/');
  await page.locator('#auth-email-input').fill(user.email);
  await page.locator('#auth-password-input').fill(user.password);
  await page.locator('#btn-auth-submit').click();
  await expect(page.locator('#btn-user-profile-menu')).toBeVisible({ timeout: 20_000 });
  return user;
}

const pomodoro = (page: Page) => page.getByRole('button', { name: /^Pomodoro/ });
const abas = (page: Page) => page.locator('#mobile-floating-dock').getByRole('button');

/** O elemento no topo do centro do alvo é o próprio alvo (ou algo dentro dele)? */
async function recebeToque(alvo: Locator): Promise<boolean> {
  await expect(alvo).toBeVisible();
  return alvo.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const topo = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return topo !== null && el.contains(topo);
  });
}

/** Cada aba e o botão recebem o toque no centro e ficam inteiros na largura, numa linha só. */
async function conferirBarra(page: Page, quantasAbas: number) {
  await expect(abas(page)).toHaveCount(quantasAbas);
  const largura = page.viewportSize()!.width;
  const alvos = [...(await abas(page).all()), pomodoro(page)];
  const meios: number[] = [];
  for (const alvo of alvos) {
    expect(await recebeToque(alvo), `coberto: ${await alvo.textContent()}`).toBe(true);
    const caixa = (await alvo.boundingBox())!;
    expect(caixa.x).toBeGreaterThanOrEqual(0);
    expect(caixa.x + caixa.width).toBeLessThanOrEqual(largura);
    expect(caixa.height).toBeGreaterThanOrEqual(43.95);
    meios.push(caixa.y + caixa.height / 2);
  }
  expect(Math.max(...meios) - Math.min(...meios), 'barra numa linha').toBeLessThanOrEqual(1);
}

/**
 * No fim da rolagem, o último botão da tela está acima da barra e recebe o toque na beirada de baixo.
 * A rolagem faz parte da medida repetida: o caderno mostra os botões do fim antes de ler os erros, e a página
 * cresce quando eles chegam. Só vale a medida da tela já lida e com a página no fim de fato.
 */
async function conferirFim(page: Page, tela: string) {
  await telaAssentada(page);
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const pagina = document.documentElement;
          window.scrollTo(0, pagina.scrollHeight);
          const avisos = Array.from(document.querySelectorAll('main [role="status"]'));
          if (avisos.some((el) => el.textContent?.trim().startsWith('Carregando'))) return 'a tela ainda está carregando';
          const falta = pagina.scrollHeight - (window.scrollY + window.innerHeight);
          if (falta > 1) return `a página parou a ${falta} px do fim`;
          const botoes = Array.from(document.querySelectorAll('main button, main a[href], main [role="button"]')).filter(
            (el) => el.getBoundingClientRect().height > 0 && getComputedStyle(el).visibility !== 'hidden'
          );
          if (botoes.length === 0) return 'sem botão na tela';
          const ultimo = botoes.reduce((a, b) => (b.getBoundingClientRect().bottom > a.getBoundingClientRect().bottom ? b : a));
          const r = ultimo.getBoundingClientRect();
          const barra = document.getElementById('mobile-floating-dock')!.getBoundingClientRect();
          if (r.bottom > barra.top) return `"${ultimo.textContent}" termina em ${r.bottom}, a barra começa em ${barra.top}`;
          const topo = document.elementFromPoint(r.left + r.width / 2, r.bottom - 3);
          return topo && ultimo.contains(topo) ? 'ok' : `"${ultimo.textContent}" coberto`;
        }),
      { message: tela }
    )
    .toBe('ok');
}

async function foto(page: Page, testInfo: TestInfo, nome: string) {
  await telaAssentada(page);
  await testInfo.attach(nome, { body: await page.screenshot(), contentType: 'image/png' });
}

for (const viewport of [
  { width: 320, height: 640 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
]) {
  for (const role of ['student', 'admin'] as const) {
    test.describe(`HIGIA-15c — ${viewport.width}×${viewport.height}, ${role}`, () => {
      test.use({ viewport });
      const quantasAbas = role === 'admin' ? 3 : 2;

      test('abas e botão recebem o toque, fechado e aberto; o fim das telas fica acima da barra', async ({ page }) => {
        await entrar(page, role);
        await expect(page.getByText('Plantão de Foco')).toHaveCount(0);
        if (role === 'admin') await expect(page.locator('#dock-nav-admin')).toHaveText('Gerenciar');

        await conferirBarra(page, quantasAbas);
        await expect(page.getByRole('button', { name: 'Abrir caderno de erros' })).toBeVisible({ timeout: 20_000 });
        await conferirFim(page, 'Início');

        await page.getByRole('button', { name: 'Abrir caderno de erros' }).click();
        await expect(page.getByRole('button', { name: 'Baixar meus erros' })).toBeVisible({ timeout: 20_000 });
        await conferirFim(page, 'caderno');

        await page.locator('#dock-nav-questions').click();
        await expect(page.getByText(`${STEM}-um`)).toBeVisible({ timeout: 20_000 });
        await conferirFim(page, 'Questões');

        // Enter abre com o foco no painel; o painel não cobre a barra; Esc devolve o foco ao botão.
        await pomodoro(page).focus();
        await page.keyboard.press('Enter');
        const painel = page.locator(PAINEL);
        await expect(painel).toBeFocused();
        await conferirBarra(page, quantasAbas);
        const caixaDoPainel = (await painel.boundingBox())!;
        const caixaDoBotao = (await pomodoro(page).boundingBox())!;
        expect(caixaDoPainel.y).toBeGreaterThanOrEqual(0);
        expect(caixaDoPainel.y + caixaDoPainel.height).toBeLessThanOrEqual(caixaDoBotao.y);
        expect(caixaDoPainel.x).toBeGreaterThanOrEqual(0);
        expect(caixaDoPainel.x + caixaDoPainel.width).toBeLessThanOrEqual(viewport.width);
        expect.soft(await medirTela(page, PAINEL), 'painel').toEqual(TELA_SEM_ACUSACOES);
        await page.keyboard.press('Escape');
        await expect(painel).toHaveCount(0);
        await expect(pomodoro(page)).toBeFocused();
      });
    });
  }
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`HIGIA-15c — 320×640, ${colorScheme}`, () => {
    test.use({ viewport: { width: 320, height: 640 }, colorScheme });

    test('o botão mostra o tempo sem mudar de largura', async ({ page }, testInfo) => {
      await entrar(page, 'admin');
      const parado = (await pomodoro(page).boundingBox())!;
      expect(parado.width).toBeCloseTo(52, 0);
      expect(parado.height).toBeCloseTo(60, 0);
      await foto(page, testInfo, 'parado');

      await pomodoro(page).click();
      await foto(page, testInfo, 'painel parado');
      await page.getByRole('button', { name: 'Iniciar', exact: true }).click();
      await expect(pomodoro(page)).toHaveAccessibleName(/^Pomodoro, faltam 24:5\d$/);
      expect((await pomodoro(page).boundingBox())!.width).toBeCloseTo(parado.width, 1);
      await foto(page, testInfo, 'painel rodando');
      await page.locator(PAINEL).getByRole('button', { name: 'Fechar' }).click();
      await foto(page, testInfo, 'rodando');
      await conferirBarra(page, 3);
    });

    test('letra a 200%: barra numa linha, letras até 14 px e o painel rola por dentro', async ({ page }, testInfo) => {
      await entrar(page, 'admin');
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '32px';
      });
      await pomodoro(page).click();
      await page.getByRole('button', { name: 'Iniciar', exact: true }).click();
      await conferirBarra(page, 3);

      const letras = await page
        .locator('#mobile-floating-dock span[data-letra-minima], button[aria-label^="Pomodoro"] span')
        .evaluateAll((els) => els.map((el) => parseFloat(getComputedStyle(el).fontSize)));
      expect(letras).toHaveLength(4);
      for (const px of letras) expect(px).toBeLessThanOrEqual(14);
      // Nenhum nome cortado nem para fora da própria aba.
      for (const aba of await abas(page).all()) {
        expect(await aba.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      }

      const painel = page.locator(PAINEL);
      const rola = await painel.evaluate((el) => ({ cabe: el.clientHeight, tudo: el.scrollHeight, topo: el.getBoundingClientRect().top }));
      expect(rola.tudo).toBeGreaterThan(rola.cabe);
      expect(rola.topo).toBeGreaterThanOrEqual(0);
      expect(await painel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      // Nenhum nome de botão do painel passa da borda do próprio botão.
      for (const botao of await painel.getByRole('button').all()) {
        expect(await botao.evaluate((el) => el.scrollWidth - el.clientWidth), await botao.textContent() ?? '').toBeLessThanOrEqual(0);
      }
      await foto(page, testInfo, 'painel 200%');
      expect(await alcancavelPorRolagem(painel.getByRole('button', { name: /alarme$/ }))).toBe(true);
      expect(await alcancavelPorRolagem(painel.getByRole('button', { name: 'Fechar' }))).toBe(true);
      expect.soft(await medirTela(page, PAINEL), 'painel 200%').toEqual(TELA_SEM_ACUSACOES);
    });
  });
}
