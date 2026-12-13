import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

import type { Compendium, Discipline, Theme } from '../../src/types';
import type { MaterialSubmission } from '../../src/repositories/MaterialSubmissionsRepository';
import type { QuestionSubmission } from '../../src/repositories/QuestionSubmissionsRepository';
import { questaoParaEnvio } from '../e2e/fixtures/questoesParaEnvio';

// QUEST-1 (D-18) — envio pelo site sem materiais: a tela de envio abre sempre em Questões (mesmo se
// pedirem a aba Material), não tem a escolha Material/Questões e "Meus envios" não lista envios de
// material. A escolha do material que as questões cobrem continua no formulário: o servidor só
// publica questão de envio ligada a material (app.resolver_ligacoes_de_questao), e a QUEST-1 não
// mexe no banco. A aba "Envios" da Área Editorial também não
// lista envios de material. O envio de questões continua.

const repoMaterial = {
  listMine: vi.fn<() => Promise<MaterialSubmission[]>>(),
  listAll: vi.fn<() => Promise<MaterialSubmission[]>>(),
  submit: vi.fn(),
  replaceText: vi.fn(),
  retry: vi.fn(),
  situacaoDaRevisao: vi.fn().mockResolvedValue(null),
};
vi.mock('../../src/repositories/MaterialSubmissionsRepository', async () => {
  const real = await vi.importActual<typeof import('../../src/repositories/MaterialSubmissionsRepository')>(
    '../../src/repositories/MaterialSubmissionsRepository',
  );
  return { ...real, materialSubmissionsRepository: repoMaterial, envioDeMaterialDisponivel: true };
});

const repoQuestoes = {
  listMine: vi.fn<() => Promise<QuestionSubmission[]>>(),
  listAll: vi.fn<() => Promise<QuestionSubmission[]>>(),
  submit: vi.fn<(i: { title: string; contentMd: string; materialIds: string[] }) => Promise<QuestionSubmission>>(),
  replaceText: vi.fn(),
  retry: vi.fn(),
};
vi.mock('../../src/repositories/QuestionSubmissionsRepository', async () => {
  const real = await vi.importActual<typeof import('../../src/repositories/QuestionSubmissionsRepository')>(
    '../../src/repositories/QuestionSubmissionsRepository',
  );
  return { ...real, questionSubmissionsRepository: repoQuestoes };
});

const { EnviarMaterialView } = await import('../../src/components/material/EnviarMaterialView');
const { EnviosDeMaterialAdmin } = await import('../../src/components/admin/EnviosDeMaterialAdmin');

const disciplinas: Discipline[] = [{ id: 'd1', name: 'Pneumologia', code: 'd1', icon: 'book', description: '', cycle: 'basico', color: '#000' }];
const temas: Theme[] = [{ id: 't1', disciplineId: 'd1', name: 'Espirometria', description: '', highYield: false, order: 1 }];
const compendios = [
  { id: 'm-esp', disciplineId: 'd1', themeId: 't1', title: 'Espirometria: como interpretar', publicationStatus: 'published', sections: [] },
] as unknown as Compendium[];

const envioDeQuestoes = (over: Partial<QuestionSubmission> = {}): QuestionSubmission => ({
  kind: 'questoes',
  id: 'q1',
  title: 'Lote de questões enviado',
  status: 'aguardando_revisao',
  createdAt: '2026-09-30T10:00:00.000Z',
  updatedAt: '2026-09-30T10:00:00.000Z',
  materialIds: [],
  ...over,
});
const envioDeMaterial = (over: Partial<MaterialSubmission> = {}): MaterialSubmission => ({
  id: 'm1',
  title: 'Material enviado antes',
  disciplineId: 'd1',
  themeId: 't1',
  parentMaterialId: null,
  status: 'publicado',
  createdAt: '2026-10-01T15:30:00.000Z',
  updatedAt: '2026-10-01T15:30:00.000Z',
  ...over,
});

beforeEach(() => {
  repoMaterial.listMine.mockReset().mockResolvedValue([envioDeMaterial()]);
  repoMaterial.listAll.mockReset().mockResolvedValue([envioDeMaterial()]);
  repoQuestoes.listMine.mockReset().mockResolvedValue([envioDeQuestoes()]);
  repoQuestoes.listAll.mockReset().mockResolvedValue([envioDeQuestoes()]);
  repoQuestoes.submit.mockReset().mockImplementation(async (i) => envioDeQuestoes({ id: 'novo', title: i.title }));
});
afterEach(() => cleanup());

describe('QUEST-1 — "Enviar questões" pelo site', () => {
  it('abre em Questões mesmo pedindo Material; sem a escolha Material/Questões nem link para "Como escrever um material"', async () => {
    const onAbrirComoEscrever = vi.fn();
    render(
      <EnviarMaterialView
        disciplines={disciplinas}
        themes={temas}
        compendiums={compendios}
        modoInicial="material"
        onAbrirComoEscrever={onAbrirComoEscrever}
      />,
    );
    expect(await screen.findByRole('heading', { name: 'Novo envio de questões' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Enviar questões' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Novo envio' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'O que você quer enviar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Material' })).toBeNull();
    expect(screen.queryByRole('button', { name: /como escrever um material/i })).toBeNull();
    expect(onAbrirComoEscrever).not.toHaveBeenCalled();
  });

  it('o envio de questões continua: o arquivo que cita o material é aceito e enviado', async () => {
    render(<EnviarMaterialView disciplines={disciplinas} themes={temas} compendiums={compendios} modoInicial="questoes" />);
    await screen.findByRole('heading', { name: 'Novo envio de questões' });
    // A escolha de material do lote fica (o servidor exige material para publicar a questão do envio).
    expect(screen.getByText(/Material que as questões cobrem/)).toBeTruthy();

    const area = (await screen.findByLabelText('Questões em Markdown (.md)')) as HTMLTextAreaElement;
    fireEvent.change(area, { target: { value: questaoParaEnvio(1) } });
    const enviar = screen.getByRole('button', { name: 'Enviar questões' }) as HTMLButtonElement;
    await vi.waitFor(() => expect(enviar.disabled).toBe(false));
    fireEvent.click(enviar);
    await vi.waitFor(() => expect(repoQuestoes.submit).toHaveBeenCalledTimes(1));
    expect(repoQuestoes.submit.mock.calls[0][0].materialIds).toEqual([]);
  });

  it('"Meus envios" lista só os envios de questões (os de material seguem no banco)', async () => {
    render(<EnviarMaterialView disciplines={disciplinas} themes={temas} compendiums={compendios} modoInicial="questoes" />);
    const lista = await screen.findByText('Lote de questões enviado');
    const ul = lista.closest('ul') as HTMLElement;
    expect(within(ul).getAllByRole('listitem')).toHaveLength(1);
    expect(screen.queryByText('Material enviado antes')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Abrir o material publicado' })).toBeNull();
  });
});

describe('QUEST-1 — aba "Envios" da Área Editorial', () => {
  it('não lista envios de material, nem pede a lista deles; os de questões ficam', async () => {
    render(<EnviosDeMaterialAdmin disciplines={disciplinas} themes={temas} onAbrirMaterial={vi.fn()} />);
    expect(await screen.findByText('Lote de questões enviado')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Envios de questões' })).toBeTruthy();
    expect(screen.queryByText('Material enviado antes')).toBeNull();
    expect(repoMaterial.listAll).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Abrir o material publicado' })).toBeNull();
  });
});
