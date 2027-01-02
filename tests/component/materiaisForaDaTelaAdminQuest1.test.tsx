import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Compendium, Discipline, Question, Theme } from '../../src/types';

configure({ asyncUtilTimeout: 8000 });
vi.setConfig({ testTimeout: 30000 });

// QUEST-1 (D-18) — a Área Editorial sem materiais: sem a aba "Conteúdos & Mecanismos" (quem a tinha
// salva cai em Questões), sem "Materiais cobrados" nem o botão "Vínculo" nas questões. Publicar,
// despublicar ou criar questão pela Área Editorial nunca regrava o vínculo de questão com material
// (o vínculo de questão já ligada fica como está no banco).

vi.mock('../../src/repositories/ContentProvenanceRepository', () => ({
  contentProvenanceRepository: {
    getProvenanceStatus: vi.fn().mockResolvedValue('legacy_unmapped'),
    listRevisions: vi.fn().mockResolvedValue([]),
    listClaims: vi.fn().mockResolvedValue([]),
    listClaimSources: vi.fn().mockResolvedValue([]),
    getSourcesByIds: vi.fn().mockResolvedValue(new Map()),
    searchSources: vi.fn().mockResolvedValue([]),
  },
}));

const repoQuestoes = vi.hoisted(() => ({
  publishQuestion: vi.fn(async () => undefined),
  unpublishQuestion: vi.fn(async () => undefined),
  saveCustomQuestion: vi.fn(async (_q: unknown) => undefined),
  saveQuestion: vi.fn(async () => undefined),
  setQuestionMaterialLinks: vi.fn(async () => undefined),
  deleteQuestion: vi.fn(async () => undefined),
}));
vi.mock('../../src/repositories/QuestionsRepository', () => ({ questionsRepository: repoQuestoes }));

import { AdminCMSView } from '../../src/components/admin/AdminCMSView';
import { StorageService } from '../../src/services/storage';

const discipline = { id: 'farmaco', name: 'Farmacologia', code: 'FARM', icon: 'pill', description: '', cycle: 'basico', color: 'teal' } as unknown as Discipline;
const theme: Theme = { id: 'atb', disciplineId: 'farmaco', name: 'Antibióticos', description: '', highYield: false, order: 1 };
const material = {
  id: 'mat-a', disciplineId: 'farmaco', themeId: 'atb', title: 'Material Ligado', subtitle: '', estimatedReadTimeMinutes: 10,
  lastUpdated: '', author: '', publicationStatus: 'published', sections: [{ id: 'sec-a', title: 'Seção A', content: '', keyTakeaways: [] }],
  references: [], referenceSources: [],
} as unknown as Compendium;
const questaoLigada = (status: 'draft' | 'published') =>
  ({
    id: 'q-ligada', disciplineId: 'farmaco', themeId: 'atb', compendiumRefId: 'mat-a', compendiumSectionId: 'sec-a',
    materialLinks: [{ materialId: 'mat-a', sectionId: 'sec-a' }], cycle: 'internato_residencia', difficulty: 'medio',
    institution: 'ENARE', year: 2024, clinicalVignette: '', questionStem: 'Enunciado da questão ligada',
    // HIGIA-12b: "Publicar" só aparece na questão completa.
    options: [
      { letter: 'A', text: 'Certa', isCorrect: true, explanation: 'Por quê.' },
      { letter: 'B', text: 'Errada', isCorrect: false, explanation: 'Por quê.' },
    ],
    generalCommentary: 'Comentário.', highYieldSummary: 'Resumo.', tags: [], publicationStatus: status,
  }) as unknown as Question;

beforeEach(() => {
  localStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  Object.values(repoQuestoes).forEach((f) => f.mockClear());
});
afterEach(() => cleanup());

const renderAdmin = (questao: Question, onRefreshData = vi.fn()) =>
  render(
    <AdminCMSView
      disciplines={[discipline]}
      themes={[theme]}
      questions={[questao]}
      compendiums={[material]}
      onRefreshData={onRefreshData}
      onOpenCompendium={vi.fn()}
    />,
  );

describe('QUEST-1 — Área Editorial sem materiais', () => {
  it('sem a aba de materiais: abre em Questões (padrão salvo era Conteúdos) e não lista materiais', async () => {
    renderAdmin(questaoLigada('draft'));
    expect(await screen.findByText('Banco de Questões Cadastradas')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Conteúdos & Mecanismos/ })).toBeNull();
    expect(screen.queryByText('ID: mat-a')).toBeNull();
    expect(screen.queryByText('Material Ligado')).toBeNull();
    expect(screen.getByRole('button', { name: 'Envios de questões' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Envios \(material e questões\)/ })).toBeNull();
    // Usuários e importação de questões continuam.
    expect(screen.getByRole('button', { name: /Usuários/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Importar questões/ })).toBeTruthy();
  });

  it('a aba de materiais salva de antes também cai em Questões', async () => {
    StorageService.setUIState('admin_active_tab', 'compendiums');
    renderAdmin(questaoLigada('draft'));
    expect(await screen.findByText('Banco de Questões Cadastradas')).toBeTruthy();
    expect(screen.queryByText('ID: mat-a')).toBeNull();
  });

  it('a questão não mostra o vínculo com material nem o botão "Vínculo"', async () => {
    renderAdmin(questaoLigada('draft'));
    await screen.findByText('Enunciado da questão ligada');
    expect(screen.queryByTestId('admin-question-materials-q-ligada')).toBeNull();
    expect(screen.queryByText(/Materiais cobrados/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Vínculo/ })).toBeNull();
    expect(screen.queryByText(/Material Ligado/)).toBeNull();
  });

  it('publicar e despublicar a questão ligada não regravam o vínculo com material', async () => {
    const { unmount } = renderAdmin(questaoLigada('draft'));
    await screen.findByText('Enunciado da questão ligada');
    fireEvent.click(screen.getByRole('button', { name: 'Publicar' }));
    await waitFor(() => expect(repoQuestoes.publishQuestion).toHaveBeenCalledWith('q-ligada'));
    unmount();

    renderAdmin(questaoLigada('published'));
    await screen.findByText('Enunciado da questão ligada');
    fireEvent.click(screen.getByRole('button', { name: 'Despublicar' }));
    await waitFor(() => expect(repoQuestoes.unpublishQuestion).toHaveBeenCalledWith('q-ligada'));

    expect(repoQuestoes.setQuestionMaterialLinks).not.toHaveBeenCalled();
    expect(repoQuestoes.saveQuestion).not.toHaveBeenCalled();
    expect(repoQuestoes.saveCustomQuestion).not.toHaveBeenCalled();
  });

  it('criar uma questão nova grava outra questão (id novo), nunca a ligada, e não mexe em vínculo nenhum', async () => {
    renderAdmin(questaoLigada('published'));
    await screen.findByText('Enunciado da questão ligada');
    fireEvent.click(screen.getByRole('button', { name: /Nova Questão/ }));
    const enunciado = document.querySelector('textarea[required], input[required]') as HTMLElement | null;
    expect(enunciado).not.toBeNull();
    const form = (enunciado as HTMLElement).closest('form') as HTMLFormElement;
    form.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>('textarea[required], input[required]').forEach((el) => {
      fireEvent.change(el, { target: { value: el.type === 'number' ? '2024' : 'Texto de teste' } });
    });
    fireEvent.submit(form);
    await waitFor(() => expect(repoQuestoes.saveCustomQuestion).toHaveBeenCalledTimes(1));
    const gravada = repoQuestoes.saveCustomQuestion.mock.calls[0][0] as Question;
    expect(gravada.id).not.toBe('q-ligada');
    expect(gravada.compendiumRefId).toBe('');
    expect(gravada.materialLinks).toBeUndefined();
    expect(repoQuestoes.setQuestionMaterialLinks).not.toHaveBeenCalled();
  });
});
