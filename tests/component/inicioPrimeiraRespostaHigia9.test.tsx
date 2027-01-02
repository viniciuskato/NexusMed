import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { Discipline, Question, QuestionAnswerRecord, QuestionAttemptSummary } from '../../src/types';

// HIGIA-9 — o acerto do Início (geral, por disciplina e por banca) conta só a primeira resposta de
// cada questão; o gráfico por semana segue contando todas as tentativas.

const getAnswers = vi.fn();
const getAttempts = vi.fn();
vi.mock('../../src/repositories/AnswersRepository', () => ({
  answersRepository: { getAnswers: () => getAnswers(), getAttempts: () => getAttempts() },
}));
vi.mock('../../src/repositories/ErrorNotebookRepository', () => ({
  errorNotebookRepository: { getErrorLogs: async () => [] },
}));
vi.mock('../../src/repositories/ReadingProgressRepository', () => ({
  readingProgressRepository: { getReadingProgress: async () => ({}) },
}));

const { DashboardView } = await import('../../src/components/dashboard/DashboardView');

const disciplinas = [{ id: 'cm', name: 'Clínica Médica' }] as Discipline[];
const questoes = [{ id: 'r1', disciplineId: 'cm', institution: 'ENARE', year: 2024 }] as Question[];
const em = (dia: number) => new Date(2026, 9, dia, 10, 0).toISOString();
// r1: errada em 06/10 e certa em 07/10 (mais novas primeiro, como o servidor entrega).
const tentativas: QuestionAttemptSummary[] = [
  { questionId: 'r1', isCorrect: true, timestamp: em(7) },
  { questionId: 'r1', isCorrect: false, timestamp: em(6) },
];
const ultima: Record<string, QuestionAnswerRecord> = {
  r1: { questionId: 'r1', selectedOption: 'A', isCorrect: true, timestamp: em(7), timeSpentSeconds: 3 },
};

beforeEach(() => {
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo; // jsdom não implementa (useScrollMemory)
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 9, 11, 12, 0));
  getAnswers.mockResolvedValue(ultima);
  getAttempts.mockResolvedValue(tentativas);
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe('Início — acerto pela primeira resposta (HIGIA-9, aceite 8)', () => {
  it('errada na 1ª e certa na 2ª conta errada no geral, na disciplina e na banca; a semana conta as duas', async () => {
    render(
      <DashboardView
        disciplines={disciplinas}
        questions={questoes}
        compendiums={[]}
        lastReadingSession={null}
        onSelectView={vi.fn()}
        onOpenCompendium={vi.fn()}
      />
    );
    await screen.findByText('1 respondida', { selector: '#painel-respondidas' });
    expect(document.getElementById('painel-acerto-geral')?.textContent).toBe('0%');
    expect(Array.from(document.querySelectorAll('[data-acerto-disciplina]'), (li) => li.textContent)).toEqual([
      'Clínica Médica0%1 respondida',
    ]);
    expect(Array.from(document.querySelectorAll('[data-acerto-banca]'), (li) => li.textContent)).toEqual([
      'ENARE1 respondida0%',
    ]);
    expect(document.querySelector('#painel-evolucao [data-semana="2026-10-05"]')?.getAttribute('aria-label')).toBe(
      'Semana de 05/10: 50% de acerto em 2 respondidas'
    );
  });
});
