import { test, expect, type Page, type TestInfo } from '@playwright/test';
import { createTestUser, deleteTestUser, getSeedIds, psqlLocal, runCleanup } from '../fixtures/localSupabase';
import { alcancavelPorRolagem, medirTela, telaAssentada, TELA_SEM_ACUSACOES } from '../fixtures/medirTela';

// HIGIA-15b — letra, alvo, corte, contraste e largura de verdade, no navegador,
// em Questões, Simulados e na busca global.
//
// Fora da conta, de propósito:
// - o cartão da questão (`#questions-lista`), que não é desta ordem;
// - o Plantão de Foco e a barra de baixo, que flutuam sobre qualquer tela;
// - o rolar para o lado das linhas de situação e de banca abaixo de 640 px
//   (R3): a linha é conferida inteira dentro da tela, e depois os botões são
//   medidos com ela quebrando, para nenhum ficar sem medida.

const MARCA = 'e2e-higia15b';
const BANCA_LONGA = 'Associação Médica do Rio Grande do Sul Hospitalar-Universitária';
const FORA_DA_CONTA = '#questions-lista, #mobile-floating-dock, aside[aria-label="Plantão de Foco"] { display: none !important }';
const LINHAS_QUEBRANDO = '[data-linha-de-filtro] { flex-wrap: wrap !important; overflow-x: visible !important }';
const BUSCA = '[role="dialog"]';

let cleanup: (() => Promise<void> | void)[] = [];
test.afterEach(async () => {
  const fns = cleanup;
  cleanup = [];
  await runCleanup(fns);
});

function publicarQuestao(stem: string, banca: string, dificuldade: string): string {
  const seed = getSeedIds();
  const id = psqlLocal(
    `insert into public.questions (discipline_id, theme_id, cycle, difficulty, institution, year, clinical_vignette, question_stem, tags) ` +
      `values ('${seed.disciplineId}', '${seed.themeId}', 'clinico', '${dificuldade}', '${banca}', 2024, 'Vinheta fictícia.', '${stem}', array['${MARCA}']) returning id;`
  )
    .split('\n')[0]
    .trim();
  psqlLocal(
    `insert into public.question_options (question_id, letter, option_text, sort_order) values ('${id}', 'A', 'Certa', 0), ('${id}', 'B', 'Errada', 1);`
  );
  psqlLocal(
    `update public.question_option_keys set is_correct = true where option_id = (select id from public.question_options where question_id = '${id}' and letter = 'A');`
  );
  psqlLocal(`insert into public.question_answer_keys (question_id, general_commentary, high_yield_summary) values ('${id}', 'c', 'Resumo fictício.');`);
  psqlLocal(`update public.questions set status = 'published' where id = '${id}';`);
  return id;
}

function apagarQuestoes(): void {
  psqlLocal(`update public.questions set status = 'draft' where question_stem like '${MARCA}%' and status = 'published';`);
  psqlLocal(`delete from public.questions where question_stem like '${MARCA}%';`);
}

/** Estudante com duas questões de residência e um simulado no histórico, já em Questões. */
async function entrarEmQuestoes(page: Page) {
  const user = await createTestUser({
    emailLocalPart: `higia15b-${Date.now()}`,
    password: 'senha-teste-123',
    role: 'student',
    status: 'active',
  });
  // Na ordem: o usuário leva o histórico junto, e só então as questões podem sair.
  cleanup.push(() => deleteTestUser(user.id));
  cleanup.push(apagarQuestoes);
  const questao = publicarQuestao(`${MARCA}-um girassol de exemplo completa o enunciado fictício`, BANCA_LONGA, 'medio');
  publicarQuestao(`${MARCA}-dois girassol de outro exemplo fictício`, 'AMRIGS', 'dificil');
  const simulado = psqlLocal(
    `insert into public.simulations (user_id, name, config, completed_at, score, total_time_seconds) ` +
      `values ('${user.id}', 'Simulado de exemplo', '{"name":"Simulado de exemplo","isExamMode":true}'::jsonb, now(), 60, 65) returning id;`
  )
    .split('\n')[0]
    .trim();
  psqlLocal(`insert into public.simulation_questions (simulation_id, question_id, position) values ('${simulado}', '${questao}', 0);`);

  await page.goto('/#/questions');
  await page.locator('#auth-email-input').fill(user.email);
  await page.locator('#auth-password-input').fill(user.password);
  await page.locator('#btn-auth-submit').click();
  await expect(page.getByRole('heading', { name: 'Banco de Questões Médicas' })).toBeVisible({ timeout: 20_000 });
}

const semSobraNaPagina = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

async function conferirLinhas(page: Page) {
  const largura = page.viewportSize()!.width;
  const linhas = page.locator('[data-linha-de-filtro]');
  await expect(linhas).toHaveCount(2);
  if (largura >= 640) return;
  for (const linha of await linhas.all()) {
    const nome = await linha.getAttribute('data-linha-de-filtro');
    const caixa = (await linha.boundingBox())!;
    expect(caixa.x).toBeGreaterThanOrEqual(0);
    expect(caixa.x + caixa.width).toBeLessThanOrEqual(largura + 0.5);
    // A linha rola por dentro (R3): sem isso o fim dela fica inalcançável.
    await expect.soft(linha, `linha de ${nome}`).toHaveCSS('overflow-x', 'auto');
    const ultimoAlcancado = await linha.evaluate((el) => {
      const antes = el.scrollLeft;
      el.scrollLeft = el.scrollWidth;
      const botoes = el.querySelectorAll('button');
      const botao = botoes[botoes.length - 1].getBoundingClientRect();
      const dentro = el.getBoundingClientRect();
      el.scrollLeft = antes;
      return botao.left >= dentro.left - 1 && botao.right <= dentro.right + 1;
    });
    expect.soft(ultimoAlcancado, `último botão da linha de ${nome}`).toBe(true);
  }
}

async function foto(page: Page, testInfo: TestInfo, tela: string) {
  await telaAssentada(page);
  await testInfo.attach(tela, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
}

async function abrirSimulados(page: Page) {
  await page.locator('#questoes-abrir-simulados').click();
  await expect(page.getByRole('button', { name: 'Refazer' })).toBeVisible({ timeout: 15_000 });
}

async function abrirBusca(page: Page) {
  await page.keyboard.press('Control+k');
  await page.locator('#global-search-input').fill('girassol');
  await expect(page.locator(BUSCA).getByText(`${BANCA_LONGA} 2024`)).toBeVisible();
}

for (const viewport of [
  { width: 320, height: 640 },
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test.describe(`HIGIA-15b — ${viewport.width}×${viewport.height}, ${colorScheme}`, () => {
      test.use({ viewport, colorScheme });

      test('Questões, Simulados e busca com resultado', async ({ page }, testInfo) => {
        await entrarEmQuestoes(page);
        await expect(page.locator('html.dark')).toHaveCount(colorScheme === 'dark' ? 1 : 0);
        await foto(page, testInfo, 'questões');
        expect(await semSobraNaPagina(page), 'a linha de bancas empurra a página').toBeLessThanOrEqual(0);
        await conferirLinhas(page);
        if (viewport.width < 640) {
          // O exemplo do campo de busca cabe inteiro (em 320 e 375 saía cortado).
          const sobra = await page.getByPlaceholder('Buscar por banca ou palavra').evaluate((el) => {
            const campo = el as HTMLInputElement;
            const estilo = getComputedStyle(campo);
            const tinta = document.createElement('canvas').getContext('2d')!;
            tinta.font = `${estilo.fontWeight} ${estilo.fontSize} ${estilo.fontFamily}`;
            const cabe = campo.clientWidth - parseFloat(estilo.paddingLeft) - parseFloat(estilo.paddingRight);
            return tinta.measureText(campo.placeholder).width - cabe;
          });
          expect(sobra, 'exemplo do campo cortado').toBeLessThanOrEqual(0);
        }
        const estilos = await page.addStyleTag({ content: `${FORA_DA_CONTA} ${LINHAS_QUEBRANDO}` });
        expect.soft(await medirTela(page, '#questions-view'), 'questões').toEqual(TELA_SEM_ACUSACOES);
        await estilos.evaluate((el) => (el as Element).remove());

        await abrirSimulados(page);
        await foto(page, testInfo, 'simulados');
        await page.addStyleTag({ content: FORA_DA_CONTA });
        expect.soft(await medirTela(page, '#simulados-view'), 'simulados').toEqual(TELA_SEM_ACUSACOES);

        await abrirBusca(page);
        await foto(page, testInfo, 'busca');
        await expect(page.locator(BUSCA).getByText('Dificuldade: Médio')).toBeVisible();
        expect.soft(await medirTela(page, BUSCA), 'busca').toEqual(TELA_SEM_ACUSACOES);
      });
    });
  }
}

test.describe('HIGIA-15b — 320×640', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('a banca guardada fica à vista ao abrir, sem mover a página', async ({ page }, testInfo) => {
    await entrarEmQuestoes(page);
    await page.addStyleTag({ content: FORA_DA_CONTA });
    const escolha = page.getByRole('button', { name: 'AMRIGS', exact: true });
    await escolha.click();
    await expect(escolha).toHaveAttribute('aria-pressed', 'true');
    // Recarrega do topo: a rolagem que o clique fez não é o que se mede.
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.reload();
    const banca = page.getByRole('button', { name: 'AMRIGS', exact: true });
    await expect(banca).toHaveAttribute('aria-pressed', 'true', { timeout: 20_000 });
    await expect
      .poll(() =>
        banca.evaluate((el) => {
          const linha = el.closest('[data-linha-de-filtro]')!.getBoundingClientRect();
          const botao = el.getBoundingClientRect();
          return botao.left >= linha.left - 1 && botao.right <= linha.right + 1;
        })
      )
      .toBe(true);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await foto(page, testInfo, 'banca guardada');
  });

  test('letra a 200%: a mesma medida e o fim alcançável', async ({ page }, testInfo) => {
    const dobrarLetra = () =>
      page.evaluate(() => {
        document.documentElement.style.fontSize = '32px';
      });
    const conferir = async (tela: string, raiz: string) => {
      await foto(page, testInfo, `${tela} 200%`);
      expect.soft(await medirTela(page, raiz), tela).toEqual(TELA_SEM_ACUSACOES);
    };

    await entrarEmQuestoes(page);
    await dobrarLetra();
    expect(await semSobraNaPagina(page)).toBeLessThanOrEqual(0);
    await conferirLinhas(page);
    await page.addStyleTag({ content: FORA_DA_CONTA });
    const linhasQuebrando = await page.addStyleTag({ content: LINHAS_QUEBRANDO });
    await conferir('questões', '#questions-view');
    await linhasQuebrando.evaluate((el) => (el as Element).remove());

    await abrirSimulados(page);
    await conferir('simulados', '#simulados-view');
    expect(await alcancavelPorRolagem(page.getByRole('button', { name: 'Refazer' }))).toBe(true);

    await abrirBusca(page);
    await conferir('busca', BUSCA);
    expect(await alcancavelPorRolagem(page.locator(`${BUSCA} kbd`))).toBe(true);
    expect(await alcancavelPorRolagem(page.getByRole('button', { name: 'ESC', exact: true }))).toBe(true);
  });
});
