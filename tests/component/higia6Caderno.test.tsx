import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ErrorLogItem, Question, QuestionAnswerRecord } from '../../src/types';

// HIGIA-6 (R4): o caderno afirmava um motivo de erro que ninguém perguntou. O dado gravado (errorReason) continua
// como está e não aparece. Desde a HIGIA-12a a tela mostra o motivo que a própria pessoa informa; a exportação, não.

const PROIBIDO = /lacuna|pegadinha|distrator|prescri[çc][ãa]o|taxonomia|causa|diagn[óo]stic|dossi[êe]/i;
const NA_EXPORTACAO_TAMBEM = /motivo/i;

function questao(id: string, extra: Partial<Question>): Question {
  return {
    id,
    disciplineId: 'd1',
    themeId: 't1',
    institution: 'USP',
    year: 2024,
    clinicalVignette: '',
    questionStem: `Enunciado ${id}`,
    options: [],
    generalCommentary: '',
    highYieldSummary: '',
    tags: [],
    ...extra,
  } as unknown as Question;
}

// A segunda não tem comentário: a tela não pode preencher o lugar com um texto próprio.
const questions = [
  questao('q-1', { generalCommentary: 'Comentario um', highYieldSummary: 'Fato um' }),
  questao('q-2', {}),
];

const log = (questionId: string, errorReason: ErrorLogItem['errorReason'], userNotes: string): ErrorLogItem => ({
  id: `log-${questionId}`,
  questionId,
  timestamp: '2026-09-20T10:00:00.000Z',
  selectedOption: 'A',
  correctOption: 'B',
  errorReason,
  userNotes,
  resolved: false,
});

const errada = (questionId: string, errorReason: ErrorLogItem['errorReason']): QuestionAnswerRecord => ({
  questionId,
  selectedOption: 'A',
  isCorrect: false,
  timestamp: '2026-09-20T10:00:00.000Z',
  timeSpentSeconds: 10,
  errorReason,
});

let temErros = true;
const updateErrorLog = vi.fn();
vi.mock('../../src/services/storage', () => ({ getStorageUser: () => null }));
vi.mock('../../src/hooks/useScrollMemory', () => ({ useScrollMemory: vi.fn() }));
vi.mock('../../src/repositories/AnswersRepository', () => ({
  answersRepository: {
    getAnswers: async () => (temErros ? { 'q-1': errada('q-1', 'lacuna_teorica'), 'q-2': errada('q-2', 'pegadinha') } : {}),
    getAttempts: async () => (temErros ? [errada('q-1', 'lacuna_teorica'), errada('q-2', 'pegadinha')] : []),
  },
}));
vi.mock('../../src/repositories/ErrorNotebookRepository', () => ({
  errorNotebookRepository: {
    getErrorLogs: async () =>
      temErros ? [log('q-1', 'lacuna_teorica', 'Rever a dose'), log('q-2', 'pegadinha', '')] : [],
    updateErrorLog: (...a: unknown[]) => updateErrorLog(...a),
  },
}));
vi.mock('../../src/repositories/QuestionsRepository', () => ({
  questionsRepository: { getQuestionReview: async (id: string) => ({ questionId: id, isCorrect: false, options: [] }) },
}));

const { IntegratedCadernoErros } = await import('../../src/components/dashboard/IntegratedCadernoErros');

beforeEach(() => {
  temErros = true;
  updateErrorLog.mockReset();
});
afterEach(cleanup);

function montar() {
  render(
    <IntegratedCadernoErros
      questions={questions}
      disciplines={[{ id: 'd1', name: 'Clínica' } as never]}
      themes={[]}
      compendiums={[]}
      onOpenCompendium={() => {}}
      onOpenQuestion={() => {}}
      onStartErrorSimulado={() => {}}
      onUpdate={() => {}}
    />,
  );
}

/** HIGIA-11b: a linha do erro vem fechada; tocar nela abre o detalhe. */
const abrirErro = async (enunciado: string) => {
  const todos = within(await screen.findByRole('region', { name: /^Todos os erros/ }));
  fireEvent.click(todos.getByText(enunciado).closest('button') as HTMLElement);
};

/** Tudo o que a tela diz: o texto e as dicas e rótulos dos elementos. */
function tudoOQueATelaDiz(): string {
  const atributos = Array.from(document.body.querySelectorAll('*')).flatMap((el) =>
    ['title', 'aria-label', 'placeholder', 'alt'].map((a) => el.getAttribute(a) ?? ''),
  );
  return [document.body.textContent ?? '', ...atributos].join('\n');
}

describe('HIGIA-6 — o caderno mostra os erros, sem motivo', () => {
  it('não afirma motivo nenhum e mantém os erros, a busca, os filtros, a anotação e "dominada"', async () => {
    montar();
    await abrirErro('Enunciado q-1');
    await screen.findByText('Rever a dose');
    expect(screen.getAllByText('Enunciado q-2').length).toBeGreaterThan(0);

    expect(tudoOQueATelaDiz()).not.toMatch(PROIBIDO);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Caderno de erros');
    // Sem o selo repetido acima do título: "Caderno de erros" aparece uma vez só.
    expect(screen.getAllByText(/caderno de erros/i)).toHaveLength(1);
    for (const texto of ['Todos os erros · 2', 'Números do caderno', 'pendentes', 'com anotação', 'Baixar meus erros']) {
      expect(screen.getByText(texto)).toBeTruthy();
    }
    expect(screen.getByRole('button', { name: 'Baixar meus erros' }).getAttribute('title')).toBe(
      'Baixar para imprimir ou guardar',
    );
    expect(screen.getByText('Comentário da questão')).toBeTruthy();
    expect(screen.getByText('Comentario um')).toBeTruthy();
    expect(screen.getByText('Para lembrar')).toBeTruthy();

    expect(screen.getAllByText('Enunciado q-1').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Filtrar' }));
    expect(screen.getByPlaceholderText(/Buscar por caso clínico/)).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Filtrar por Especialidade Médica' })).toBeTruthy();
    for (const nome of ['Todas (2)', 'Pendentes (2)', 'Dominadas (0)']) {
      expect(screen.getByRole('button', { name: nome })).toBeTruthy();
    }
    fireEvent.click(screen.getByRole('button', { name: 'Marcar como dominada' }));
    // O motivo gravado não muda.
    await waitFor(() =>
      expect(updateErrorLog).toHaveBeenCalledWith(expect.objectContaining({ errorReason: 'lacuna_teorica', resolved: true })),
    );
  });

  it('com os filtros sem resultado, diz o que trocar, ainda sem motivo', async () => {
    montar();
    fireEvent.click(await screen.findByRole('button', { name: 'Filtrar' }));
    fireEvent.change(screen.getByPlaceholderText(/Buscar por caso clínico/), { target: { value: 'zzz' } });
    expect(screen.getByText('Nenhum erro com esses filtros. Troque a disciplina, a situação ou a busca.')).toBeTruthy();
    expect(tudoOQueATelaDiz()).not.toMatch(PROIBIDO);
  });

  it('sem nenhum erro, diz quando ele vai aparecer', async () => {
    temErros = false;
    montar();
    await act(async () => {});
    expect(screen.getByText('Nenhum erro ainda.')).toBeTruthy();
    expect(screen.getByText('Quando você errar uma questão, ela aparece aqui para refazer no dia certo.')).toBeTruthy();
    expect(tudoOQueATelaDiz()).not.toMatch(PROIBIDO);
  });

  it('a prévia (que é o que se imprime) e o texto copiado não levam motivo e usam os rótulos novos', async () => {
    const writeText = vi.fn(async (_texto: string) => {});
    Object.defineProperty(globalThis.navigator, 'clipboard', { configurable: true, value: { writeText } });
    montar();
    await screen.findAllByText('Enunciado q-1');
    fireEvent.click(screen.getByRole('button', { name: 'Baixar meus erros' }));

    const janela = screen.getByRole('dialog', { name: 'Baixar meus erros' });
    const previa = janela.textContent ?? '';
    expect(previa).not.toMatch(/causa|lacuna|pegadinha/i);
    expect(previa).not.toMatch(PROIBIDO);
    expect(previa).not.toMatch(NA_EXPORTACAO_TAMBEM);
    expect(within(janela).getByText('Escolha o que entra e copie ou imprima.')).toBeTruthy();
    expect(within(janela).getByText('Minha anotação:')).toBeTruthy();
    expect(within(janela).getByText('Para lembrar:')).toBeTruthy();

    fireEvent.click(within(janela).getByRole('button', { name: /Copiar Markdown/ }));
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    const copiado = writeText.mock.calls[0][0];
    expect(copiado).not.toMatch(/causa|lacuna|pegadinha/i);
    expect(copiado).not.toMatch(PROIBIDO);
    expect(copiado).not.toMatch(NA_EXPORTACAO_TAMBEM);
    const data = new Date().toLocaleDateString('pt-BR');
    expect(copiado.startsWith(`# Meus erros — Hígia\n*${data}*\n\n`)).toBe(true);
    expect(copiado).toContain('- **Minha anotação:** Rever a dose\n');
    expect(copiado).toContain('- **Para lembrar:** Fato um\n');
  });
});
