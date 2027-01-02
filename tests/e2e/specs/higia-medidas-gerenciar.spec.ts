import { test, expect, type Locator, type Page, type TestInfo } from '@playwright/test';
import {
  MATERIAL_PREFIX,
  createTestUser,
  deleteE2EMaterials,
  deleteTestUser,
  getSeedIds,
  insertPublishedMaterial,
  psqlLocal,
  runCleanup,
} from '../fixtures/localSupabase';
import { loteParaEnvio } from '../fixtures/questoesParaEnvio';
import { medirTela, telaAssentada, TELA_SEM_ACUSACOES } from '../fixtures/medirTela';

// HIGIA-15d — letra, alvo, contraste e largura de verdade, no navegador, nas telas do dono:
// cada aba de "Gerenciar questões", o formulário, a revisão, a importação, o envio e
// "Como escrever questões".
//
// Fora da conta, de propósito:
// - o botão do Pomodoro e a barra de baixo, que flutuam sobre qualquer tela;
// - a linha das abas rola para o lado (R3): ela é conferida com a aberta à vista, e depois
//   as abas são medidas com a linha quebrando, para nenhuma ficar sem medida;
// - o enunciado da questão publicada na lista, cortado numa linha como hoje: dali não há
//   caminho para o texto inteiro, então ele não se declara com `data-corte-permitido`.

const MARCA = 'e2e-higia15d';
const PUBLICADA = `${MARCA}-um curta`;
const INCOMPLETA = `${MARCA}-dois um girassol de exemplo completa este enunciado fictício, comprido de propósito`;
const COMPLETA = `${MARCA}-tres outro girassol de exemplo completa este enunciado fictício, também comprido`;
const BANCA_LONGA = 'Associação Médica do Rio Grande do Sul Hospitalar-Universitária';
const FORA_DA_CONTA = '#mobile-floating-dock, button[aria-label^="Pomodoro"] { display: none !important }';
const ABAS_QUEBRANDO = '[data-linha-de-abas] { flex-wrap: wrap !important; overflow-x: visible !important }';
const TELA = '#gerenciar-questoes';
const JANELA = '[role="dialog"]';
const q = (s: string) => s.replace(/'/g, "''");
const primeiraLinha = (saida: string) => saida.split('\n')[0].trim();

let cleanup: (() => Promise<void> | void)[] = [];
test.afterEach(async () => {
  const fns = cleanup;
  cleanup = [];
  await runCleanup(fns);
});

function criarQuestao(stem: string, banca: string, dificuldade: string, explicacaoB: string, publicar = false): string {
  const seed = getSeedIds();
  const id = primeiraLinha(
    psqlLocal(
      `insert into public.questions (discipline_id, theme_id, cycle, difficulty, institution, year, clinical_vignette, question_stem, tags) ` +
        `values ('${seed.disciplineId}', '${seed.themeId}', 'clinico', '${dificuldade}', '${q(banca)}', 2024, 'Vinheta fictícia.', '${q(stem)}', array['${MARCA}']) returning id;`
    )
  );
  psqlLocal(
    `insert into public.question_options (question_id, letter, option_text, sort_order) values ('${id}', 'A', 'Certa', 0), ('${id}', 'B', 'Errada', 1);`
  );
  for (const [letra, certa, explicacao] of [['A', 'true', 'Porque sim.'], ['B', 'false', explicacaoB]]) {
    psqlLocal(
      `update public.question_option_keys set is_correct = ${certa}, explanation = '${explicacao}' ` +
        `where option_id = (select id from public.question_options where question_id = '${id}' and letter = '${letra}');`
    );
  }
  psqlLocal(`insert into public.question_answer_keys (question_id, general_commentary, high_yield_summary) values ('${id}', 'Comentário fictício.', 'Resumo fictício.');`);
  if (publicar) psqlLocal(`update public.questions set status = 'published' where id = '${id}';`);
  return id;
}

function apagarQuestoes(): void {
  psqlLocal(`update public.questions set status = 'draft' where question_stem like '${MARCA}%' and status = 'published';`);
  psqlLocal(`delete from public.questions where question_stem like '${MARCA}%';`);
}

/** Admin com uma questão publicada, um rascunho incompleto e um completo, e um item em cada aba. */
async function prepararEEntrar(page: Page) {
  const carimbo = Date.now();
  const admin = await createTestUser({ emailLocalPart: `higia15d-admin-${carimbo}`, password: 'senha-teste-123', role: 'admin', status: 'active' });
  const pendente = await createTestUser({
    emailLocalPart: `higia15d-um-nome-bem-comprido-de-estudante-${carimbo}`,
    password: 'senha-teste-123',
    role: 'student',
    status: 'pending',
  });
  // Na ordem: as questões saem antes (a revisão criada pelo admin sai junto), depois as pessoas.
  cleanup.push(apagarQuestoes);
  cleanup.push(() => deleteTestUser(admin.id));
  cleanup.push(() => deleteTestUser(pendente.id));
  cleanup.push(() => deleteE2EMaterials());

  insertPublishedMaterial(`higia15d-${carimbo}`);
  const publicada = criarQuestao(PUBLICADA, BANCA_LONGA, 'facil', 'Porque não.', true);
  criarQuestao(INCOMPLETA, 'AMRIGS', 'medio', '');
  criarQuestao(COMPLETA, 'ENARE', 'dificil', 'Porque não.');

  psqlLocal(
    `insert into public.feedback (user_id, type, title, description, status, question_id) values ` +
      `('${pendente.id}', 'problema', 'Gabarito de exemplo', 'Descrição fictícia de um relato, comprida o bastante para quebrar a linha.', 'pendente', '${publicada}'), ` +
      `('${pendente.id}', 'sugestao', 'Sugestão de exemplo', 'Outra descrição fictícia.', 'resolvido', null);`
  );
  psqlLocal(
    `insert into public.material_error_reports (question_id, reporter_id, description, excerpt) values ` +
      `('${publicada}', '${pendente.id}', 'Texto fictício do erro apontado.', 'Trecho fictício marcado pela pessoa.');`
  );

  const lote = loteParaEnvio(1, { materiais: `${MATERIAL_PREFIX}higia15d-${carimbo}` });
  const envio = (titulo: string, status: string, publicadas = '{}') =>
    primeiraLinha(
      psqlLocal(
        `insert into public.question_submissions (author_id, title, content_md, status, published_question_ids) ` +
          `values ('${admin.id}', '${titulo}', $md$${lote}$md$, '${status}', '${publicadas}') returning id;`
      )
    );
  envio('Lote fictício esperando', 'aguardando_revisao');
  envio('Lote fictício publicado', 'publicado', `{${publicada}}`);
  envio('Lote fictício com erro', 'erro');
  const recusado = envio('Lote fictício recusado', 'nao_apto');
  psqlLocal(
    `insert into public.material_reviews (question_submission_id, content_sha256, status, verdict, findings_text, correction_block, completed_at) ` +
      `select id, content_sha256, 'concluida', 'nao_apto', $a$- Achado fictício do revisor.$a$, $b$Corrija a questão 1.$b$, now() ` +
      `from public.question_submissions where id = '${recusado}';`
  );

  await page.goto('/#/admin');
  await page.locator('#auth-email-input').fill(admin.email);
  await page.locator('#auth-password-input').fill(admin.password);
  await page.locator('#btn-auth-submit').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Gestão de Conteúdo Médico' })).toBeVisible({ timeout: 20_000 });
  return { pendente };
}

const semSobraNaPagina = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

async function preparar(page: Page, letraDobrada: boolean) {
  await page.addStyleTag({ content: FORA_DA_CONTA });
  if (letraDobrada) {
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '32px';
    });
  }
}

/** A aba aberta inteira dentro da linha, e a página sem rolar para o lado. */
async function conferirLinhaDeAbas(page: Page, aba: Locator, nome: string) {
  await expect
    .poll(
      () =>
        aba.evaluate((el) => {
          const linha = el.parentElement!.getBoundingClientRect();
          const botao = el.getBoundingClientRect();
          return botao.left >= linha.left - 1 && botao.right <= linha.right + 1;
        }),
      { message: `aba ${nome} à vista` }
    )
    .toBe(true);
  expect.soft(await semSobraNaPagina(page), `sobra na página, aba ${nome}`).toBeLessThanOrEqual(0);
}

/** Percorre todas as telas, medindo e fotografando cada uma. */
async function percorrer(page: Page, testInfo: TestInfo, marca: string, letraDobrada: boolean) {
  const { pendente } = await prepararEEntrar(page);
  await preparar(page, letraDobrada);

  const conferir = async (tela: string, raiz: string) => {
    await telaAssentada(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    const arquivo = testInfo.outputPath(`${marca}-${tela.replace(/[^a-z0-9]+/gi, '-')}.png`);
    if (raiz === JANELA) {
      // A janela rola por dentro: a tela estica só para a foto sair inteira.
      const tamanho = page.viewportSize()!;
      const caixa = (await page.locator(raiz).boundingBox())!;
      await page.setViewportSize({ width: tamanho.width, height: Math.max(tamanho.height, Math.ceil(caixa.height) + 100) });
      await page.screenshot({ path: arquivo });
      await page.setViewportSize(tamanho);
      await telaAssentada(page);
    } else await page.screenshot({ path: arquivo, fullPage: true });
    const medida = await medirTela(page, raiz);
    medida.textosCortados = medida.textosCortados.filter((t) => !t.startsWith(`p "${PUBLICADA}`));
    expect.soft(medida, tela).toEqual(TELA_SEM_ACUSACOES);
  };

  const abas: [string, () => Promise<void>][] = [
    ['Questões Comentadas', () => expect(page.getByText(INCOMPLETA)).toBeVisible()],
    ['Usuários', () => expect(page.getByText(pendente.email).first()).toBeVisible()],
    ['Feedback', () => expect(page.getByText('Gabarito de exemplo')).toBeVisible()],
    [
      'Envios de questões',
      async () => {
        await expect(page.locator('#admin-envios-lista')).toContainText('Lote fictício recusado');
        // Fechada, a revisão ainda tem caixa no Chromium e o medidor a contaria como coberta: mede aberta.
        await page.locator('#admin-envios-lista summary', { hasText: 'Ver a revisão' }).click();
        await expect(page.getByTestId('revisao-do-envio')).toBeVisible();
      },
    ],
    ['Erros reportados', () => expect(page.getByText('Texto fictício do erro apontado.')).toBeVisible()],
  ];
  for (const [nome, pronta] of abas) {
    const aba = page.locator('[data-linha-de-abas] button', { hasText: nome });
    await aba.click();
    // Com a busca, a lista mostra só as questões deste teste.
    if (nome === 'Questões Comentadas') await page.getByPlaceholder(/Buscar por enunciado/).fill(MARCA);
    await pronta();
    await conferirLinhaDeAbas(page, aba, nome);
    const quebrando = await page.addStyleTag({ content: ABAS_QUEBRANDO });
    await conferir(`aba ${nome}`, TELA);
    await quebrando.evaluate((el) => (el as Element).remove());
    // A foto da tela como ela é: a linha de abas numa só, com a aberta à vista.
    await aba.evaluate((el) => el.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
    await page.screenshot({ path: testInfo.outputPath(`${marca}-linha-${nome.replace(/[^a-z0-9]+/gi, '-')}.png`) });
  }

  // Envios: a confirmação de publicar.
  await page.locator('#admin-tab-envios').click();
  const esperando = page.locator('#admin-envios-lista li', { hasText: 'Lote fictício esperando' });
  await esperando.getByTestId('publicar-envio').click();
  await expect(esperando.getByTestId('confirmar-publicacao')).toBeVisible();
  let quebrando = await page.addStyleTag({ content: ABAS_QUEBRANDO });
  await page.locator('#admin-envios-lista summary', { hasText: 'Ver a revisão' }).click();
  await expect(page.getByTestId('revisao-do-envio')).toBeVisible();
  await conferir('envios confirmando', TELA);
  await quebrando.evaluate((el) => (el as Element).remove());
  await esperando.getByTestId('cancelar-publicar').click();

  await page.locator('[data-linha-de-abas] button', { hasText: 'Questões Comentadas' }).click();
  await page.getByPlaceholder(/Buscar por enunciado/).fill(MARCA);
  quebrando = await page.addStyleTag({ content: ABAS_QUEBRANDO });

  await page.getByRole('button', { name: 'Nova Questão' }).click();
  await page.getByRole('button', { name: 'Prévia', exact: true }).click();
  await conferir('questão nova', TELA);
  await page.getByRole('button', { name: 'Fechar Formulário' }).click();

  await page.locator('[id^="admin-question-"]', { hasText: COMPLETA }).getByRole('button', { name: 'Revisão' }).click();
  const painel = page.locator('#provenance-review-panel');
  await painel.getByRole('button', { name: 'Criar primeira revisão' }).click();
  await expect(painel.getByText('Claims desta revisão')).toBeVisible();
  await painel.locator('form select').first().selectOption('question_stem');
  await painel.getByRole('button', { name: 'Adicionar' }).click();
  await expect(painel.getByRole('button', { name: 'Inferência aceita' })).toBeVisible();
  await painel.getByRole('button', { name: 'Ver conteúdo' }).click();
  await conferir('revisão', TELA);
  await page.locator('#provenance-review-close').click();

  await page.getByRole('button', { name: 'Importar questões' }).click();
  const janela = page.locator(JANELA);
  await expect(janela).toBeVisible();
  await conferir('importar', JANELA);
  await janela.getByLabel('Banca / instituição').fill(BANCA_LONGA);
  await janela.getByLabel('Ano').fill('2025');
  await janela
    .getByLabel('Texto da prova')
    .fill('Questão 1\nUma pergunta fictícia de exemplo?\nA) Primeira alternativa\nB) Segunda alternativa\nResposta: B\n');
  await janela.getByRole('button', { name: 'Ler texto e ver a prévia' }).click();
  await expect(janela.getByTestId('import-questions-row-1')).toBeVisible();
  await janela.getByText('Ver enunciado e alternativas').click();
  await conferir('importar prévia', JANELA);
  await janela.getByRole('button', { name: 'Cancelar' }).click();
  await quebrando.evaluate((el) => (el as Element).remove());

  await page.goto('/#/enviar-material');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Enviar questões' })).toBeVisible({ timeout: 20_000 });
  await preparar(page, letraDobrada);
  await page.locator('#envio-questoes-texto').fill(loteParaEnvio(2, { materiais: 'Material que não existe' }));
  await expect(page.locator('#envio-questoes-pendencias')).toBeVisible();
  await expect(page.locator('#meus-envios-lista')).toContainText('Lote fictício recusado');
  await page.locator('#meus-envios-lista summary', { hasText: 'Ver a revisão' }).click();
  await conferir('enviar', '#enviar-material-view');

  await page.goto('/#/como-escrever-questoes');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Como escrever questões' })).toBeVisible({ timeout: 20_000 });
  await preparar(page, letraDobrada);
  await page.getByText('Ver o texto do prompt').first().click();
  await page.locator('#como-escrever-questoes-materiais-lista summary').first().click();
  await conferir('como escrever', '#como-escrever-questoes-view');
}

for (const [largura, altura] of [
  [320, 640],
  [375, 812],
  [768, 1024],
  [1280, 800],
] as const) {
  for (const tema of ['light', 'dark'] as const) {
    test.describe(`HIGIA-15d — ${largura}×${altura} ${tema}`, () => {
      test.use({ viewport: { width: largura, height: altura }, colorScheme: tema });

      test('as telas do dono dentro das regras', async ({ page }, testInfo) => {
        test.setTimeout(240_000);
        await percorrer(page, testInfo, `${largura}-${tema}`, false);
        expect(await page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(tema === 'dark');
      });
    });
  }
}

test.describe('HIGIA-15d — 320×640 com letra a 200%', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('as telas do dono dentro das regras', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await percorrer(page, testInfo, '320-letra-200', true);
  });
});
