import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import {
  createTestUser,
  deleteTestUser,
  getAdminClient,
  getLocalConfig,
  getSeedIds,
  psqlLocal,
  runCleanup,
  type CreatedTestUser,
} from '../fixtures/localSupabase';

// P9 — figuras no material. Contra o app real (build de teste) e o Supabase local: o admin sobe a imagem pelo site,
// recebe o trecho pronto para colar no .md, o arquivo passa pela checagem do padrão, é enviado e publicado, e o aluno
// ativo vê a figura com legenda e fonte. Quem não é ativo, e a figura que nenhum material publicado cita, não leem a imagem.
//
// QUEST-1 (D-18): o cenário pelo site (subir a figura no envio de material, publicar e ler no leitor) saiu — o envio
// de material e o leitor não aparecem mais. Fica a garantia de acesso pela API (RLS e storage), que não depende de tela.

// PNG de 1 x 1 pixel.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const q = (s: string) => s.replace(/'/g, "''");

/** O cliente do Supabase de uma pessoa (a chave anon e a sessão dela): o que o navegador dela enxerga, sem a service role. */
async function clienteDe(user: CreatedTestUser) {
  const cfg = getLocalConfig();
  const client = createClient(cfg.apiUrl, cfg.anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { error } = await client.auth.signInWithPassword({ email: user.email, password: user.password });
  expect(error).toBeNull();
  return client;
}

test.describe('Figuras no material (P9)', () => {
  let cleanup: (() => Promise<void> | void)[] = [];

  test.afterEach(async () => {
    const fns = cleanup;
    cleanup = [];
    await runCleanup(fns);
  });

  async function novoUsuario(prefixo: string, role: 'student' | 'admin', status: 'active' | 'pending' = 'active') {
    const user = await createTestUser({ emailLocalPart: `${prefixo}-${Date.now()}`, password: 'senha-teste-123', role, status });
    cleanup.push(() => deleteTestUser(user.id));
    return user;
  }

  /** Apaga as figuras e os arquivos de uma execução (o app não apaga nada: a figura é imutável). */
  function limparFiguras(ids: string[]) {
    cleanup.unshift(async () => {
      if (ids.length === 0) return;
      await getAdminClient()
        .storage.from('material-figures')
        .remove(ids.flatMap((id) => [`${id}.png`, `${id}.jpg`, `${id}.webp`]));
      psqlLocal(`delete from public.material_figures where id in (${ids.map((i) => `'${i}'`).join(', ')});`);
    });
  }

  test('só usuário ativo lê a imagem, e só a que um material publicado cita', async () => {
    const admin = await novoUsuario('p9-api-admin', 'admin');
    const aluno = await novoUsuario('p9-api-aluno', 'student');
    const pendente = await novoUsuario('p9-api-pendente', 'student', 'pending');
    const seed = getSeedIds();
    const tag = `${Date.now()}`;
    const citada = crypto.randomUUID();
    const naoCitada = crypto.randomUUID();
    limparFiguras([citada, naoCitada]);

    // O admin envia as duas figuras pela API, com a sessão dele (a RLS decide, não a service role).
    const clienteAdmin = await clienteDe(admin);
    for (const figura of [citada, naoCitada]) {
      const { error: erroDoArquivo } = await clienteAdmin.storage.from('material-figures').upload(`${figura}.png`, PNG, { contentType: 'image/png', upsert: false });
      expect(erroDoArquivo).toBeNull();
      const { error: erroDaLinha } = await clienteAdmin
        .from('material_figures')
        .insert({ id: figura, storage_path: `${figura}.png`, mime_type: 'image/png', byte_size: PNG.length, sha256: 'a'.repeat(64) });
      expect(erroDaLinha).toBeNull();
    }

    // Material publicado que cita só a primeira.
    const tituloDoMaterial = `P9 api ${tag}`;
    cleanup.push(() => {
      psqlLocal(`delete from public.materials where title = '${q(tituloDoMaterial)}';`);
    });
    const materialId = psqlLocal(
      `insert into public.materials (discipline_id, theme_id, title, subtitle, mode, estimated_read_time_minutes, author, tags, provenance, source, license) ` +
        `values ('${seed.disciplineId}', '${seed.themeId}', '${q(tituloDoMaterial)}', 'x', 'mecanismos', 3, 'E2E', array['e2e'], 'e2e-p9', 'fixture', 'uso interno') returning id;`,
    )
      .split('\n')[0]
      .trim();
    psqlLocal(
      `insert into public.material_sections (material_id, sort_order, title, mechanism_tag, content, key_takeaways) ` +
        `values ('${materialId}', 1, 'Seção', 'Visão geral', E'![a](figura:${citada})\\n**Figura 1.** L.\\nFonte: F.', array['ponto']);`,
    );
    psqlLocal(`update public.materials set status = 'published' where id = '${materialId}';`);

    const clienteAluno = await clienteDe(aluno);
    // Aluno ativo: a figura citada, sim; a que ninguém cita, não.
    const { data: linhas } = await clienteAluno.from('material_figures').select('id').in('id', [citada, naoCitada]);
    expect((linhas ?? []).map((l) => l.id)).toEqual([citada]);
    const urlOk = await clienteAluno.storage.from('material-figures').createSignedUrl(`${citada}.png`, 60);
    expect(urlOk.error).toBeNull();
    const resposta = await fetch(urlOk.data!.signedUrl);
    expect(resposta.status).toBe(200);
    expect(resposta.headers.get('content-type')).toContain('image/png');
    const urlNegada = await clienteAluno.storage.from('material-figures').createSignedUrl(`${naoCitada}.png`, 60);
    expect(urlNegada.error).not.toBeNull();

    // Usuário pendente e anônimo: nada.
    const clientePendente = await clienteDe(pendente);
    const { data: doPendente } = await clientePendente.from('material_figures').select('id').in('id', [citada, naoCitada]);
    expect(doPendente ?? []).toEqual([]);
    expect((await clientePendente.storage.from('material-figures').createSignedUrl(`${citada}.png`, 60)).error).not.toBeNull();
    const cfg = getLocalConfig();
    const anonimo = createClient(cfg.apiUrl, cfg.anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
    expect((await anonimo.from('material_figures').select('id')).error).not.toBeNull();
    expect((await anonimo.storage.from('material-figures').createSignedUrl(`${citada}.png`, 60)).error).not.toBeNull();

    // O aluno não envia figura nem troca, nem apaga, a que existe.
    const envioDoAluno = await clienteAluno.storage.from('material-figures').upload(`${crypto.randomUUID()}.png`, PNG, { contentType: 'image/png' });
    expect(envioDoAluno.error).not.toBeNull();
    const trocaDoAdmin = await clienteAdmin.storage.from('material-figures').upload(`${citada}.png`, PNG, { contentType: 'image/png', upsert: true });
    expect(trocaDoAdmin.error).not.toBeNull();
    const apagaDoAdmin = await clienteAdmin.storage.from('material-figures').remove([`${citada}.png`]);
    expect(apagaDoAdmin.data ?? []).toEqual([]);
    expect(psqlLocal(`select count(*) from storage.objects where bucket_id = 'material-figures' and name = '${citada}.png';`)).toBe('1');
  });
});
