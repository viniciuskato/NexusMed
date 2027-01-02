import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { Compendium, Discipline, LastReadingSession, Question } from '../../src/types';

// QUEST-1 (D-18) — com os materiais fora das telas, o Início não tem "Continuar lendo", "Minha
// leitura" nem "Testar o que li", mesmo com uma leitura guardada, progresso de leitura e o atalho
// oferecido pelo App. Os blocos de questões e de erros continuam.

const getAnswers = vi.fn();
const getAttempts = vi.fn();
const getErrorLogs = vi.fn();
const getReadingProgress = vi.fn();
vi.mock('../../src/repositories/AnswersRepository', () => ({
  answersRepository: { getAnswers: () => getAnswers(), getAttempts: () => getAttempts() },
}));
vi.mock('../../src/repositories/ErrorNotebookRepository', () => ({
  errorNotebookRepository: { getErrorLogs: () => getErrorLogs() },
}));
vi.mock('../../src/repositories/ReadingProgressRepository', () => ({
  readingProgressRepository: { getReadingProgress: () => getReadingProgress() },
}));

const { DashboardView } = await import('../../src/components/dashboard/DashboardView');

const disciplinas = [{ id: 'cm', name: 'Clínica Médica' }] as Discipline[];
const questoes = [
  { id: 'r1', disciplineId: 'cm', institution: 'ENARE', year: 2024, themeId: 't1', questionStem: 'Questão r1' },
] as Question[];
const materiais = [
  { id: 'b', disciplineId: 'cm', title: 'Material B', sections: [{ id: 'b1', title: 'Seção b1' }, { id: 'b2', title: 'Seção b2' }] },
] as unknown as Compendium[];
const sessao: LastReadingSession = { compendiumId: 'b', sectionId: 'b2', compendiumTitle: 'Material B', updatedAt: 1 };

beforeEach(() => {
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo; // jsdom não implementa (useScrollMemory)
  getAnswers.mockResolvedValue({});
  getAttempts.mockResolvedValue([]);
  getErrorLogs.mockResolvedValue([]);
  getReadingProgress.mockResolvedValue({ b: { readSectionIds: ['b1'], percent: 50 } });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('QUEST-1 — o Início sem materiais', () => {
  it('sem "Continuar lendo", sem "Minha leitura" e sem "Testar o que li"; questões, erros e atalhos ficam', async () => {
    render(
      <DashboardView
        disciplines={disciplinas}
        questions={questoes}
        compendiums={materiais}
        lastReadingSession={sessao}
        onSelectView={vi.fn()}
        onOpenCompendium={vi.fn()}
        onTestarOQueLi={vi.fn()}
      />,
    );
    // Espera a carga terminar (o bloco de erros afirma o número só com tudo carregado).
    await screen.findByText('Nenhum erro para revisar hoje.');
    expect(document.querySelector('[data-painel-bloco="continuar"]')).toBeNull();
    expect(screen.queryByRole('button', { name: /Continuar de onde parei/ })).toBeNull();
    expect(screen.queryByText('Continuar lendo')).toBeNull();
    expect(screen.queryByText('Minha leitura')).toBeNull();
    expect(document.querySelector('[data-painel-bloco="leitura"]')).toBeNull();
    expect(screen.queryByText(/Você leu/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Testar o que li' })).toBeNull();
    expect(document.getElementById('painel-testar-o-que-li')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Material B|Biblioteca/);
    // O resto do Início continua.
    expect(screen.getByRole('button', { name: /Abrir caderno de erros/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Fazer questões/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Simulado/ })).toBeTruthy();
  });
});
