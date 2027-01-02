import { test, expect, type Locator, type Page, type TestInfo } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import {
  createTestUser,
  deleteTestUser,
  getLocalConfig,
  psqlLocal,
  runCleanup,
  type CreatedTestUser,
} from '../fixtures/localSupabase';
import { telaAssentada } from '../fixtures/medirTela';

// HIGIA-10b — a Hígia no navegador de verdade, contra o Supabase local: depois de errar, o título, a fala e o
// começo da explicação ficam à vista entre o que está preso em cima e a barra de baixo; e nada corta nem rola
// para o lado com nome comprido e letra grande.

const STEM = 'e2e-higia10b-questao';
const CODIGO = 'E2E10B';
const DISCIPLINA = 'Ginecologia, Obstetrícia e Saúde Reprodutiva';
const COMENTA = 'Foi para o seu caderno. O comentário explica.';
const EXPLICACAO = 'Explicação de teste da alternativa errada, comprida de propósito para ocupar várias linhas. '.repeat(4);

let cleanup: (() => Promise<void> | void)[] = [];
test.afterEach(async () => {
  const fns = cleanup;
  cleanup = [];
  await runCleanup(fns);
});

const umaLinha = (sql: string) => psqlLocal(sql).split('\n')[0].trim();

function apagarConteudo(): void {
  psqlLocal(`update public.questions set status = 'draft' where question_stem like '${STEM}%' and status = 'published';`);
  psqlLocal(`delete from public.questions where question_stem like '${STEM}%';`);
  psqlLocal(`delete from public.disciplines where code = '${CODIGO}';`);
}

/** Uma disciplina de nome comprido com três questões publicadas, de gabarito A. */
function publicar(): { questionId: string; erradaId: string }[] {
  apagarConteudo();
  const disciplinaId = umaLinha(
    `insert into public.disciplines (name, code, cycle) values ('${DISCIPLINA}', '${CODIGO}', 'clinico') returning id;`
  );
  const temaId = umaLinha(
    `insert into public.themes (discipline_id, name) values ('${disciplinaId}', 'Tema de teste') returning id;`
  );
  return ['um', 'dois', 'tres'].map((sufixo) => {
    const questionId = umaLinha(
      `insert into public.questions (discipline_id, theme_id, cycle, difficulty, institution, year, clinical_vignette, question_stem, tags) ` +
        `values ('${disciplinaId}', '${temaId}', 'clinico', 'medio', 'E2E', 2026, 'Vinheta de teste.', '${STEM}-${sufixo}', array['e2e']) returning id;`
    );
    psqlLocal(
      `insert into public.question_options (question_id, letter, option_text, sort_order) values ('${questionId}', 'A', 'Alternativa certa', 0), ('${questionId}', 'B', 'Alternativa errada', 1);`
    );
    for (const [letra, certa, texto] of [['A', true, 'Certa.'], ['B', false, EXPLICACAO]] as const) {
      psqlLocal(
        `update public.question_option_keys set is_correct = ${certa}, explanation = '${texto}' where option_id = (select id from public.question_options where question_id = '${questionId}' and letter = '${letra}');`
      );
    }
    psqlLocal(
      `insert into public.question_answer_keys (question_id, general_commentary, high_yield_summary) values ('${questionId}', 'Comentário de teste.', 'Resumo de teste.');`
    );
    psqlLocal(`update public.questions set status = 'published' where id = '${questionId}';`);
    return {
      questionId,
      erradaId: umaLinha(`select id from public.question_options where question_id = '${questionId}' and letter = 'B';`),
    };
  });
}

async function preparar(): Promise<{ user: CreatedTestUser; questoes: { questionId: string; erradaId: string }[] }> {
  const user = await createTestUser({
    emailLocalPart: `e2e-higia10b-${Date.now()}`,
    password: 'senha-teste-123',
    role: 'student',
    status: 'active',
  });
  // Na ordem: o usuário leva o histórico junto, e só então o conteúdo pode sair.
  cleanup.push(() => deleteTestUser(user.id));
  cleanup.push(() => apagarConteudo());
  return { user, questoes: publicar() };
}

/** Erra as questões e leva as tentativas, e as entradas do caderno, para ontem. */
async function errarOntem(user: CreatedTestUser, questoes: { questionId: string; erradaId: string }[]) {
  const cfg = getLocalConfig();
  const client = createClient(cfg.apiUrl, cfg.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: loginError } = await client.auth.signInWithPassword({ email: user.email, password: user.password });
  expect(loginError).toBeNull();
  for (const { questionId, erradaId } of questoes) {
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
  psqlLocal(`update public.question_attempts set answered_at = answered_at - interval '1 day' where user_id = '${user.id}';`);
  psqlLocal(`update public.error_notebook set created_at = created_at - interval '1 day' where user_id = '${user.id}';`);
}

async function entrar(page: Page, user: CreatedTestUser, endereco: string) {
  await page.goto(endereco);
  await page.locator('#auth-email-input').fill(user.email);
  await page.locator('#auth-password-input').fill(user.password);
  await page.locator('#btn-auth-submit').click();
}

async function foto(page: Page, testInfo: TestInfo, nome: string, paginaInteira = false) {
  await telaAssentada(page);
  const path = testInfo.outputPath(`${nome.replace(/\s+/g, '-')}.png`);
  await page.screenshot({ path, fullPage: paginaInteira });
  await testInfo.attach(nome, { path, contentType: 'image/png' });
}

const sobraParaOLado = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** A Hígia desenhada e o balão inteiro: dentro da tela, e sem texto cortado. */
async function falaInteira(page: Page, fala: Locator) {
  await expect.poll(() => fala.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  const balao = await fala.locator('p').evaluate((p) => {
    const caixa = p.getBoundingClientRect();
    return {
      esquerda: caixa.left,
      direita: caixa.right,
      largura: document.documentElement.clientWidth,
      cortaNaLargura: p.scrollWidth - p.clientWidth,
      cortaNaAltura: p.scrollHeight - p.clientHeight,
    };
  });
  expect(balao.esquerda).toBeGreaterThanOrEqual(0);
  expect(balao.direita).toBeLessThanOrEqual(balao.largura + 0.5);
  expect(balao.cortaNaLargura).toBeLessThanOrEqual(1);
  expect(balao.cortaNaAltura).toBeLessThanOrEqual(1);
}

/** Espera a rolagem suave acabar. */
async function paginaParada(page: Page) {
  let anterior = -1;
  await expect
    .poll(
      async () => {
        const atual = await page.evaluate(() => window.scrollY);
        const parou = atual === anterior;
        anterior = atual;
        return parou;
      },
      { intervals: [250] }
    )
    .toBe(true);
}

/**
 * Responde errado no cartão e confere a tela depois de ela descer: título, fala e as 2 primeiras linhas da
 * explicação da marcada, entre o que está preso em cima e a barra de baixo. O foco não vai para o quadro.
 */
async function errarEConferir(page: Page, cartao: Locator, testInfo: TestInfo, nome: string) {
  await cartao.getByText('Alternativa errada', { exact: true }).click();
  await cartao.getByRole('button', { name: 'Confirmar Resposta' }).click();
  const quadro = cartao.locator('[data-quadro="errada"]');
  await expect(quadro.locator('[data-fala-da-higia]')).toHaveText(COMENTA, { timeout: 15_000 });
  await expect(page.getByText(COMENTA)).toHaveCount(1);
  await falaInteira(page, quadro.locator('[data-fala-da-higia]'));
  await paginaParada(page);
  await foto(page, testInfo, nome);

  const medida = await quadro.evaluate((el) => {
    const barras = [...document.querySelectorAll('[data-barra-fixa]')].map((b) => b.getBoundingClientRect().bottom);
    const explicacao = el.querySelector('[data-fala-da-higia] ~ p')!;
    const linha = parseFloat(getComputedStyle(explicacao).lineHeight);
    return {
      cima: Math.max(0, ...barras),
      baixo: document.getElementById('mobile-floating-dock')!.getBoundingClientRect().top,
      titulo: el.querySelector('p')!.getBoundingClientRect().top,
      fala: el.querySelector('[data-fala-da-higia]')!.getBoundingClientRect().bottom,
      duasLinhas: explicacao.getBoundingClientRect().top + 2 * linha,
      focoNoQuadro: el.contains(document.activeElement),
    };
  });
  expect(medida.titulo, 'título abaixo do que está preso em cima').toBeGreaterThanOrEqual(medida.cima - 0.5);
  expect(medida.fala, 'fala acima da barra de baixo').toBeLessThanOrEqual(medida.baixo + 0.5);
  expect(medida.duasLinhas, 'duas linhas da explicação acima da barra de baixo').toBeLessThanOrEqual(medida.baixo + 0.5);
  expect(medida.focoNoQuadro).toBe(false);
  expect(await sobraParaOLado(page)).toBeLessThanOrEqual(0);
}

for (const viewport of [{ width: 375, height: 812 }, { width: 320, height: 640 }]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test.describe(`HIGIA-10b — ${viewport.width}×${viewport.height}, ${colorScheme}`, () => {
      test.use({ viewport, colorScheme });

      test('errar no meio da lista de Questões', async ({ page }, testInfo) => {
        const { user, questoes } = await preparar();
        await entrar(page, user, '/#/questions');
        const cartao = page.locator(`#question-${questoes[1].questionId}`);
        await expect(cartao).toBeVisible({ timeout: 20_000 });
        await errarEConferir(page, cartao, testInfo, 'questões');
      });

      test('errar no Modo Estudos, e o fim do simulado', async ({ page }, testInfo) => {
        const { user } = await preparar();
        await entrar(page, user, '/#/questions');
        await page.getByRole('button', { name: 'Criar Simulado Personalizado' }).click();
        const todas = page.getByRole('button', { name: 'Desmarcar todas' });
        if (!(await todas.isVisible())) await page.getByRole('button', { name: 'Selecionar todas' }).click();
        await todas.click();
        await page.getByRole('button', { name: DISCIPLINA }).click();
        await page.getByRole('button', { name: /Modo Estudos/ }).first().click();
        await page.getByRole('button', { name: 'Iniciar Modo Estudos' }).click();

        const cartao = page.locator('[id^="question-"]').first();
        await expect(cartao).toBeVisible({ timeout: 20_000 });
        await errarEConferir(page, cartao, testInfo, 'modo estudos');

        await page.getByRole('button', { name: /^(Finalizar|Concluir)/ }).first().click();
        const dialogo = page.getByRole('dialog');
        if (await dialogo.isVisible()) await dialogo.getByRole('button', { name: /^(Finalizar|Concluir)/ }).click();
        const fim = page.locator('[data-fala-da-higia]');
        await expect(fim).toHaveText(`Simulado feito! O que mais pediu revisão foi ${DISCIPLINA}.`, { timeout: 20_000 });
        await expect(fim).toHaveCount(1);
        await falaInteira(page, fim);
        expect(await sobraParaOLado(page)).toBeLessThanOrEqual(0);
        await fim.scrollIntoViewIfNeeded();
        await foto(page, testInfo, 'fim do simulado');
      });

      test('do Início à Revisão de hoje, errando', async ({ page }, testInfo) => {
        const { user, questoes } = await preparar();
        await errarOntem(user, questoes.slice(0, 2));
        await entrar(page, user, '/');
        await expect(page.locator('#painel-erros-total')).toHaveText('2 erros para revisar hoje', { timeout: 20_000 });
        const fala = page.locator('[data-fala-da-higia]');
        await expect(fala).toHaveText(`Começamos por ${DISCIPLINA}?`);
        await falaInteira(page, fala);
        expect(await sobraParaOLado(page)).toBeLessThanOrEqual(0);
        await foto(page, testInfo, 'início', true);

        await page.getByRole('button', { name: 'Abrir caderno de erros' }).click();
        await page.getByRole('button', { name: 'Começar revisão' }).click();
        await expect(page.getByText('Questão 1 de 2')).toBeVisible();
        await errarEConferir(page, page.locator('[id^="question-"]').first(), testInfo, 'revisão de hoje');
      });
    });
  }
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`HIGIA-10b — 375×812, ${colorScheme}`, () => {
    test.use({ viewport: { width: 375, height: 812 }, colorScheme });

    test('primeira vez no Início, e o menu da conta', async ({ page }, testInfo) => {
      const { user } = await preparar();
      await entrar(page, user, '/');
      const fala = page.locator('[data-fala-da-higia]');
      await expect(fala).toHaveText('Oi, sou a Hígia. Responda uma questão e eu acompanho.', { timeout: 20_000 });
      await falaInteira(page, fala);
      expect(await sobraParaOLado(page)).toBeLessThanOrEqual(0);
      await foto(page, testInfo, 'início da primeira vez', true);

      await page.locator('#btn-user-profile-menu').click();
      const interruptor = page.getByRole('menuitemcheckbox', { name: 'Mostrar a Hígia' });
      await expect(interruptor).toHaveAttribute('aria-checked', 'true');
      await expect(interruptor).toBeInViewport({ ratio: 1 });
      expect(await sobraParaOLado(page)).toBeLessThanOrEqual(0);
      await foto(page, testInfo, 'menu da conta');
    });

    test('acertar na revisão a questão que errava', async ({ page }, testInfo) => {
      const { user, questoes } = await preparar();
      await errarOntem(user, questoes.slice(0, 1));
      await entrar(page, user, '/');
      await expect(page.locator('#painel-erros-total')).toHaveText('1 erro para revisar hoje', { timeout: 20_000 });
      await page.getByRole('button', { name: 'Abrir caderno de erros' }).click();
      await page.getByRole('button', { name: 'Começar revisão' }).click();

      const cartao = page.locator('[id^="question-"]').first();
      await cartao.getByText('Alternativa certa', { exact: true }).click();
      await cartao.getByRole('button', { name: 'Confirmar Resposta' }).click();
      const fala = cartao.locator('[data-quadro="certa"] [data-fala-da-higia]');
      await expect(fala).toHaveText('Essa você errava. Hoje, não.', { timeout: 15_000 });
      await falaInteira(page, fala);
      expect(await sobraParaOLado(page)).toBeLessThanOrEqual(0);
      await paginaParada(page);
      await foto(page, testInfo, 'acerto com fala');
    });
  });
}

const LARGAS = [
  { width: 768, height: 1024, letra: 16 },
  { width: 1280, height: 800, letra: 16 },
  { width: 320, height: 640, letra: 32 },
  { width: 375, height: 812, letra: 32 },
  { width: 1280, height: 800, letra: 32 },
];

for (const { width, height, letra } of LARGAS) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test.describe(`HIGIA-10b — ${width}×${height}, letra ${letra}px, ${colorScheme}`, () => {
      test.use({ viewport: { width, height }, colorScheme });

      test('Início com nome comprido e quadro com fala, sem cortar nem rolar para o lado', async ({ page }, testInfo) => {
        const { user, questoes } = await preparar();
        await errarOntem(user, questoes.slice(0, 1));
        await entrar(page, user, '/');
        await expect(page.locator('#painel-erros-total')).toHaveText('1 erro para revisar hoje', { timeout: 20_000 });
        const dobrar = () =>
          page.evaluate((px) => {
            document.documentElement.style.fontSize = `${px}px`;
          }, letra);
        await dobrar();
        const fala = page.locator('[data-fala-da-higia]');
        await expect(fala).toHaveText(`Começamos por ${DISCIPLINA}?`);
        await falaInteira(page, fala);
        expect(await sobraParaOLado(page)).toBeLessThanOrEqual(0);
        await foto(page, testInfo, 'início', true);

        await page.goto('/#/questions');
        await dobrar();
        const cartao = page.locator(`#question-${questoes[1].questionId}`);
        await expect(cartao).toBeVisible({ timeout: 20_000 });
        await cartao.getByText('Alternativa errada', { exact: true }).click();
        await cartao.getByRole('button', { name: 'Confirmar Resposta' }).click();
        const doQuadro = cartao.locator('[data-quadro="errada"] [data-fala-da-higia]');
        await expect(doQuadro).toHaveText(COMENTA, { timeout: 15_000 });
        await falaInteira(page, doQuadro);
        expect(await sobraParaOLado(page)).toBeLessThanOrEqual(0);
        await paginaParada(page);
        await foto(page, testInfo, 'quadro com fala');
      });
    });
  }
}
