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

// HIGIA-11b — os erros de ontem voltam hoje: do Início ao caderno, à revisão do dia e ao fim, contra o Supabase
// local de verdade, em tela de celular, no claro e no escuro.

const STEM = 'e2e-higia11b-questao';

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

async function alto(alvo: Locator, nome: string) {
  const caixa = (await alvo.boundingBox())!;
  expect(caixa.height, `altura de ${nome}`).toBeGreaterThanOrEqual(43.95);
  expect(caixa.width, `largura de ${nome}`).toBeGreaterThanOrEqual(43.95);
}

async function semSobra(page: Page, testInfo: TestInfo, tela: string) {
  await telaAssentada(page);
  await testInfo.attach(tela, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
  const sobra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(sobra, `rolagem para o lado em ${tela}`).toBeLessThanOrEqual(0);
}

for (const viewport of [{ width: 375, height: 812 }, { width: 320, height: 640 }]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test.describe(`HIGIA-11b — ${viewport.width}×${viewport.height}, ${colorScheme}`, () => {
      test.use({ viewport, colorScheme });

      test('do Início ao fim da revisão', async ({ page }, testInfo) => {
        const user = await createTestUser({
          emailLocalPart: `e2e-higia11b-${Date.now()}`,
          password: 'senha-teste-123',
          role: 'student',
          status: 'active',
        });
        cleanup.push(() => apagarQuestoes());
        cleanup.push(() => deleteTestUser(user.id));
        await errarOntem(user, [inserirQuestao('um'), inserirQuestao('dois')]);

        await page.goto('/');
        await page.locator('#auth-email-input').fill(user.email);
        await page.locator('#auth-password-input').fill(user.password);
        await page.locator('#btn-auth-submit').click();
        await expect(page.locator('#painel-erros-total')).toHaveText('2 erros para revisar hoje', { timeout: 20_000 });

        await page.getByRole('button', { name: 'Abrir caderno de erros' }).click();
        const hoje = page.getByRole('region', { name: 'Para revisar hoje' });
        const todos = page.getByRole('region', { name: /^Todos os erros · 2$/ });
        const comecar = page.getByRole('button', { name: 'Começar revisão' });
        await expect(hoje.getByRole('listitem')).toHaveCount(2);
        await expect(todos.getByRole('listitem')).toHaveCount(2);
        await semSobra(page, testInfo, 'caderno');
        await alto(comecar, 'Começar revisão');
        await alto(page.getByRole('button', { name: 'Filtrar' }), 'Filtrar');
        for (const linha of [...(await hoje.getByRole('listitem').getByRole('button').all()), ...(await todos.getByRole('listitem').getByRole('button').all())]) {
          await alto(linha, 'linha');
        }
        for (const regiao of ['caderno-hoje-titulo', 'caderno-todos-titulo', 'caderno-numeros-titulo']) {
          expect.soft(await medirTela(page, `[aria-labelledby="${regiao}"]`), regiao).toEqual(TELA_SEM_ACUSACOES);
        }
        // O último botão da tela não fica atrás da barra de baixo nem do Pomodoro.
        expect(await alcancavelPorRolagem(page.getByRole('button', { name: 'Baixar meus erros' }))).toBe(true);

        await comecar.click();
        for (const n of [1, 2]) {
          await expect(page.getByText(`Questão ${n} de 2`)).toBeVisible();
          await page.getByText(n === 1 ? 'Alternativa errada' : 'Alternativa certa', { exact: true }).click();
          const confirmar = page.getByRole('button', { name: 'Confirmar Resposta' });
          await expect(confirmar).toBeEnabled();
          expect(await alcancavelPorRolagem(confirmar), 'Confirmar Resposta acima da barra de baixo').toBe(true);
          await confirmar.click();
          await expect(page.getByText(n === 1 ? 'Ela volta a partir de amanhã.' : /^Ela volta a partir de \d\d\/\d\d, daqui a 2 dias\.$/)).toBeVisible({
            timeout: 15_000,
          });
          await semSobra(page, testInfo, `questão ${n} corrigida`);
          const seguir = page.getByRole('button', { name: n === 1 ? 'Próxima questão' : 'Terminar' });
          expect(await alcancavelPorRolagem(seguir), 'botão de seguir acima da barra de baixo').toBe(true);
          await seguir.click();
        }

        await expect(page.getByRole('heading', { name: 'Revisão feita.' })).toBeVisible();
        await expect(page.getByText('1 certa e 1 errada')).toBeVisible();
        await expect(page.getByText('Próxima revisão: amanhã, 1 questão.')).toBeVisible();
        await semSobra(page, testInfo, 'fim');
        await page.getByRole('button', { name: 'Voltar ao caderno' }).click();
        await expect(page.getByText('Nada para hoje.')).toBeVisible();
        await semSobra(page, testInfo, 'nada para hoje');
      });
    });
  }
}
