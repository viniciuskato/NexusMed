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
import { medirTela, telaAssentada, TELA_SEM_ACUSACOES } from '../fixtures/medirTela';

// HIGIA-12a — errar, dizer "Confundi" e ver o motivo no caderno (no erro, em "Por motivo" e no filtro), contra o
// Supabase local de verdade: em 320 e 375, no claro e no escuro, e com a letra a 200%.

const STEM = 'e2e-higia12a-questao';

let cleanup: (() => Promise<void> | void)[] = [];
test.afterEach(async () => {
  const fns = cleanup;
  cleanup = [];
  await runCleanup(fns);
});

const umaLinha = (sql: string) => psqlLocal(sql).split('\n')[0].trim();

/** Questão publicada, com gabarito A; devolve também a alternativa errada. */
function inserirQuestao(sufixo: string): { questionId: string; erradaId: string } {
  const seed = getSeedIds();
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

/** Erra por fora da tela: a entrada fica sem motivo. */
async function errarPorFora(user: CreatedTestUser, questao: { questionId: string; erradaId: string }) {
  const cfg = getLocalConfig();
  const client = createClient(cfg.apiUrl, cfg.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: loginError } = await client.auth.signInWithPassword({ email: user.email, password: user.password });
  expect(loginError).toBeNull();
  const { error } = await client.rpc('submit_question_attempt', {
    p_question_id: questao.questionId,
    p_selected_option_id: questao.erradaId,
    p_time_spent_seconds: 9,
    p_error_reason: null,
    p_user_notes: null,
    p_answer_mode: null,
    p_answer_strategy: null,
    p_client_op_id: randomUUID(),
  });
  expect(error).toBeNull();
}

const sobraParaOLado = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const aoCentro = (alvo: Locator) => alvo.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));

/** Foto do que está na tela, com `alvo` no meio, e a conferência de que nada rola para o lado. */
async function foto(page: Page, testInfo: TestInfo, nome: string, alvo: Locator) {
  await telaAssentada(page);
  await aoCentro(alvo);
  const path = testInfo.outputPath(`${nome}.png`);
  await page.screenshot({ path });
  await testInfo.attach(nome, { path, contentType: 'image/png' });
  expect.soft(await sobraParaOLado(page), `rolagem para o lado em ${nome}`).toBeLessThanOrEqual(0);
}

/** Os três botões lado a lado, ou um por linha; todos com pelo menos 44 px. */
async function conferirBotoes(grupo: Locator, umPorLinha: boolean, onde: string) {
  const caixas = await grupo.getByRole('button').evaluateAll((botoes) =>
    botoes.map((b) => {
      const r = b.getBoundingClientRect();
      return { y: Math.round(r.y), altura: r.height, largura: r.width };
    })
  );
  expect(caixas).toHaveLength(3);
  expect.soft(new Set(caixas.map((c) => c.y)).size, `linhas de botões em ${onde}`).toBe(umPorLinha ? 3 : 1);
  for (const c of caixas) {
    expect.soft(c.altura, `altura em ${onde}`).toBeGreaterThanOrEqual(43.95);
    expect.soft(c.largura, `largura em ${onde}`).toBeGreaterThanOrEqual(43.95);
  }
}

const CENARIOS = [
  ...[375, 320].flatMap((largura) =>
    (['light', 'dark'] as const).map((tema) => ({ largura, altura: largura === 375 ? 812 : 640, tema, letra: 16 }))
  ),
  { largura: 375, altura: 812, tema: 'light' as const, letra: 32 },
];

for (const { largura, altura, tema, letra } of CENARIOS) {
  const nome = `${largura}-${tema}${letra === 16 ? '' : '-letra200'}`;
  const umPorLinha = largura < 375 || letra > 16;

  test.describe(`HIGIA-12a — ${nome}`, () => {
    test.use({ viewport: { width: largura, height: altura }, colorScheme: tema });

    test('errar, dizer "Confundi" e ver o motivo no caderno', async ({ page }, testInfo) => {
      const user = await createTestUser({
        emailLocalPart: `e2e-higia12a-${Date.now()}`,
        password: 'senha-teste-123',
        role: 'student',
        status: 'active',
      });
      // Na ordem: o usuário leva o histórico junto, e só então as questões podem sair.
      cleanup.push(() => deleteTestUser(user.id));
      cleanup.push(() => apagarQuestoes());
      const questao = inserirQuestao('um');
      await errarPorFora(user, inserirQuestao('dois'));
      const crescerALetra = () =>
        page.evaluate((px) => {
          document.documentElement.style.fontSize = `${px}px`;
        }, letra);

      await page.goto('/#/questions');
      await page.locator('#auth-email-input').fill(user.email);
      await page.locator('#auth-password-input').fill(user.password);
      await page.locator('#btn-auth-submit').click();
      const cartao = page.locator(`#question-${questao.questionId}`);
      await expect(cartao).toBeVisible({ timeout: 20_000 });
      await crescerALetra();

      await cartao.getByText('Alternativa errada', { exact: true }).click();
      await cartao.getByRole('button', { name: 'Confirmar Resposta' }).click();
      const pergunta = cartao.getByRole('group', { name: 'Por que você errou? (opcional)' });
      await expect(pergunta).toBeVisible({ timeout: 15_000 });
      await expect(pergunta.locator('[aria-pressed="true"]')).toHaveCount(0);
      await conferirBotoes(pergunta, umPorLinha, 'questão');

      const confundi = pergunta.getByRole('button', { name: 'Confundi' });
      // A descida até o quadro é suave: só depois de a página parar se mede se o toque a mexeu.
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
      await aoCentro(confundi);
      const antes = await page.evaluate(() => window.scrollY);
      await confundi.click();
      await expect(confundi).toHaveAttribute('aria-pressed', 'true');
      expect(await page.evaluate(() => window.scrollY), 'o toque não mexe a tela').toBe(antes);
      expect(
        umaLinha(
          `select informed_reason from public.error_notebook where user_id = '${user.id}' and question_id = '${questao.questionId}';`
        )
      ).toBe('confundi');
      await foto(page, testInfo, `${nome}-1-questao`, confundi);
      expect.soft(await medirTela(page, '[data-pergunta-do-motivo]'), 'pergunta').toEqual(TELA_SEM_ACUSACOES);

      // O caderno, lido de novo do servidor.
      await page.goto('/#/errors');
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Caderno de erros', level: 1 })).toBeVisible({ timeout: 20_000 });
      await crescerALetra();
      const todos = page.getByRole('region', { name: /^Todos os erros · 2$/ });
      const linhaDaQuestao = todos.locator('button[aria-expanded]').filter({ hasText: `${STEM}-um` });
      await expect(linhaDaQuestao).toContainText('Motivo: confundi');
      await expect(todos.locator('button[aria-expanded]').filter({ hasText: `${STEM}-dois` })).toContainText(
        'Motivo: não informado'
      );

      await linhaDaQuestao.click();
      const noErro = page.getByRole('group', { name: 'Motivo: confundi' });
      await expect(noErro.getByRole('button', { name: 'Confundi' })).toHaveAttribute('aria-pressed', 'true');
      await conferirBotoes(noErro, umPorLinha, 'erro aberto');
      await foto(page, testInfo, `${nome}-2-erro-aberto`, noErro);
      expect.soft(await medirTela(page, '[data-motivo-do-erro]'), 'erro aberto').toEqual(TELA_SEM_ACUSACOES);
      // Aberto, o começo do enunciado sai do cabeçalho: fecha pelo estado, não pelo texto.
      await todos.locator('button[aria-expanded="true"]').click();
      await expect(linhaDaQuestao).toContainText('Motivo: confundi');

      const porMotivo = page.getByRole('group', { name: 'Por motivo' });
      await expect(porMotivo.locator('> *')).toHaveText(['Não sabia 0', 'Confundi 1', 'Li rápido 0', 'Não informado 1']);
      await foto(page, testInfo, `${nome}-3-por-motivo`, porMotivo);
      expect.soft(await medirTela(page, '[aria-labelledby="caderno-motivos-titulo"]'), 'Por motivo').toEqual(TELA_SEM_ACUSACOES);

      await porMotivo.getByRole('button', { name: 'Confundi' }).click();
      await expect(page.getByRole('button', { name: 'Filtrar (1)' })).toBeVisible();
      const filtro = page.getByRole('group', { name: 'Motivo', exact: true });
      await expect(filtro.getByRole('button', { name: 'Confundi' })).toHaveAttribute('aria-pressed', 'true');
      await expect(todos.getByRole('listitem')).toHaveCount(1);
      // A lista veio até a pessoa: o título dela fica na tela, abaixo do que está preso em cima.
      await expect(page.getByRole('heading', { name: 'Todos os erros · 2' })).toBeInViewport();
      await foto(page, testInfo, `${nome}-4-filtrado`, filtro);
      expect.soft(await medirTela(page, '[aria-labelledby="caderno-filtro-motivo"]'), 'filtro').toEqual(TELA_SEM_ACUSACOES);

      await filtro.getByRole('button', { name: 'Confundi' }).click();
      await expect(todos.getByRole('listitem')).toHaveCount(2);
    });
  });
}
