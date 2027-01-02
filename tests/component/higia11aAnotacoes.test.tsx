import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ErrorLogItem, Question, QuestionAnswerRecord } from '../../src/types';

// HIGIA-11a: refazer e errar cria uma entrada nova no caderno, sem anotação, e a tela lia só a mais recente: a
// anotação que a pessoa escreveu sumia da tela e da exportação. Caderno e exportação reais; repositório simulado.

const questao = (id: string): Question =>
  ({
    id, disciplineId: 'd1', themeId: 't1', institution: 'USP', year: 2024, clinicalVignette: '',
    questionStem: `Enunciado ${id}`, options: [], generalCommentary: '', highYieldSummary: '', tags: [],
  }) as unknown as Question;
const questions = [questao('q-1'), questao('q-2')];

const errada = (questionId: string): QuestionAnswerRecord => ({
  questionId, selectedOption: 'A', isCorrect: false, timestamp: '2026-09-20T10:00:00.000Z', timeSpentSeconds: 10,
});
const entrada = (id: string, questionId: string, userNotes: string, resolved = false): ErrorLogItem => ({
  id, questionId, timestamp: '2026-09-20T10:00:00.000Z', selectedOption: 'A', correctOption: 'B',
  errorReason: 'lacuna_teorica', userNotes, resolved,
});

/** O que o servidor guarda: da entrada mais nova para a mais velha, como ele devolve. */
let guardadas: ErrorLogItem[] = [];
let falhaEm: string | null = null;
const updateErrorLog = vi.fn(async (item: ErrorLogItem) => {
  if (item.id === falhaEm) throw new Error('falhou');
  guardadas = guardadas.map((l) => (l.id === item.id ? item : l));
});
vi.mock('../../src/services/storage', () => ({ getStorageUser: () => null }));
vi.mock('../../src/hooks/useScrollMemory', () => ({ useScrollMemory: vi.fn() }));
vi.mock('../../src/repositories/AnswersRepository', () => ({
  answersRepository: { getAnswers: async () => ({ 'q-1': errada('q-1'), 'q-2': errada('q-2') }), getAttempts: async () => [errada('q-1'), errada('q-2')] },
}));
vi.mock('../../src/repositories/ErrorNotebookRepository', () => ({
  errorNotebookRepository: {
    getErrorLogs: async () => guardadas,
    updateErrorLog: (item: ErrorLogItem) => updateErrorLog(item),
  },
}));
vi.mock('../../src/repositories/QuestionsRepository', () => ({
  questionsRepository: { getQuestionReview: async (id: string) => ({ questionId: id, isCorrect: false, options: [] }) },
}));
const { IntegratedCadernoErros } = await import('../../src/components/dashboard/IntegratedCadernoErros');

beforeEach(() => {
  falhaEm = null;
  updateErrorLog.mockClear();
});
afterEach(cleanup);

const SEM_NOTA = /Nenhuma reflexão registrada ainda/;
/** A linha de uma questão em "Todos os erros", que vem fechada (HIGIA-11b). */
const linha = (id: string) =>
  within(screen.getByRole('region', { name: /^Todos os erros/ })).getByText(`Enunciado ${id}`).closest('li') as HTMLElement;
const abrirLinha = (id: string) => void fireEvent.click(linha(id).querySelector('button')!);
async function abrir() {
  cleanup();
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
  await screen.findByRole('region', { name: /^Todos os erros/ });
  abrirLinha('q-1');
  await act(async () => void (await new Promise((r) => setTimeout(r, 10))));
}
/** O quadro da primeira questão. */
const quadro = () => within(linha('q-1'));
const contagem = () => screen.getByText('com anotação').parentElement!.querySelector('span')!.textContent;
const editor = () => quadro().queryByRole('textbox') as HTMLTextAreaElement | null;
const clicar = (el: HTMLElement) => void fireEvent.click(el);
async function escrever(texto: string) {
  clicar(quadro().getByRole('button', { name: /^(Editar|Escrever)$/ }));
  fireEvent.change(editor()!, { target: { value: texto } });
  clicar(quadro().getByRole('button', { name: 'Salvar Reflexão' }));
  await act(async () => void (await new Promise((r) => setTimeout(r, 10))));
}
/** As anotações que a prévia e o texto copiado levam, só com "Apenas com anotações" marcado. */
async function exportadas() {
  const writeText = vi.fn(async (_t: string) => {});
  Object.defineProperty(globalThis.navigator, 'clipboard', { configurable: true, value: { writeText } });
  clicar(screen.getByRole('button', { name: 'Baixar meus erros' }));
  const janela = within(screen.getByRole('dialog', { name: 'Baixar meus erros' }));
  clicar(janela.getByRole('checkbox', { name: 'Apenas com anotações de estudo' }));
  const previa = janela.queryAllByText('Minha anotação:').map((e) => e.parentElement!.textContent!.replace('Minha anotação:', ''));
  const copiar = janela.getByRole('button', { name: /Copiar Markdown/ }) as HTMLButtonElement;
  let copiado: string[] = [];
  if (!copiar.disabled) {
    clicar(copiar);
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    copiado = Array.from(writeText.mock.calls[0][0].matchAll(/\*\*Minha anotação:\*\* (.*)\n/g), (m) => m[1]);
  }
  expect(copiado).toEqual(previa);
  return previa;
}
const textos = () => guardadas.filter((l) => l.questionId === 'q-1').map((l) => l.userNotes);

describe('HIGIA-11a — a anotação não some quando a pessoa refaz e erra de novo', () => {
  it('A1. regressão: com um erro novo por cima, a anotação segue à vista, conta uma vez e sai na exportação', async () => {
    guardadas = [entrada('novo', 'q-1', ''), entrada('velho', 'q-1', 'Rever a dose'), entrada('outra', 'q-2', '')];
    await abrir();
    expect(quadro().getByText('Rever a dose')).toBeTruthy();
    expect(quadro().getByRole('button', { name: 'Editar' })).toBeTruthy();
    expect(contagem()).toBe('1');
    expect(await exportadas()).toEqual(['Rever a dose']);
  });

  it('A2. editar grava uma vez, na entrada mais recente; recarregado, aparece o novo', async () => {
    guardadas = [entrada('novo', 'q-1', ''), entrada('velho', 'q-1', 'Antiga')];
    await abrir();
    clicar(quadro().getByRole('button', { name: 'Editar' }));
    expect(editor()!.value).toBe('Antiga');
    clicar(quadro().getByRole('button', { name: 'Cancelar' }));
    await escrever('  Nova  ');
    expect(updateErrorLog.mock.calls.map(([l]) => [l.id, l.userNotes])).toEqual([['novo', 'Nova']]);
    expect(quadro().getByText('Nova')).toBeTruthy();
    await abrir();
    expect(quadro().getByText('Nova')).toBeTruthy();
    expect(screen.queryByText('Antiga')).toBeNull();
    expect(contagem()).toBe('1');
  });

  it('A3. apagar esvazia todas as entradas com anotação; recarregado, nenhuma antiga volta', async () => {
    guardadas = [
      entrada('n3', 'q-1', ''), entrada('n2', 'q-1', 'Segunda', true), entrada('n1', 'q-1', 'Primeira'),
      entrada('outra', 'q-2', 'De outra questão'),
    ];
    await abrir();
    expect(contagem()).toBe('2');
    await escrever('   ');
    expect(textos()).toEqual(['', '', '']);
    expect(updateErrorLog).toHaveBeenCalledTimes(2);
    // Só o texto muda: a marca de cada entrada é a dela.
    expect(guardadas.map((l) => l.resolved)).toEqual([false, true, false, false]);
    expect(quadro().getByText(SEM_NOTA)).toBeTruthy();
    await abrir();
    expect(quadro().getByText(SEM_NOTA)).toBeTruthy();
    expect(contagem()).toBe('1');
    expect(await exportadas()).toEqual(['De outra questão']);
  });

  it('A4. com duas anotações vale a mais recente; só espaços conta como vazio', async () => {
    guardadas = [
      entrada('n4', 'q-1', ' \n '), entrada('n3', 'q-1', 'Segunda'), entrada('n1', 'q-1', 'Primeira'),
      entrada('outra', 'q-2', '   '),
    ];
    await abrir();
    expect(quadro().getByText('Segunda')).toBeTruthy();
    expect(screen.queryByText('Primeira')).toBeNull();
    abrirLinha('q-2');
    expect(screen.getAllByText(SEM_NOTA)).toHaveLength(1);
    expect(contagem()).toBe('1');
    expect(await exportadas()).toEqual(['Segunda']);
  });

  it('A5. uma gravação do apagar falha: sem "salva", o editor segue aberto e a anotação à vista é a mesma', async () => {
    guardadas = [entrada('n3', 'q-1', ''), entrada('n2', 'q-1', 'Segunda'), entrada('n1', 'q-1', 'Primeira')];
    // Como hoje, a falha ao salvar sobe sem aviso na tela; aqui ela é recolhida para não derrubar a suíte.
    const ouvintes = process.listeners('unhandledRejection');
    process.removeAllListeners('unhandledRejection');
    const erros: unknown[] = [];
    process.on('unhandledRejection', (e) => erros.push(e));
    try {
      falhaEm = 'n2';
      await abrir();
      await escrever('');
      expect(erros).toHaveLength(1);
      expect(screen.queryByText(/salva com sucesso/)).toBeNull();
      expect(editor()!.value).toBe('');
      clicar(quadro().getByRole('button', { name: 'Cancelar' }));
      expect(quadro().getByText('Segunda')).toBeTruthy();
      await abrir();
      expect(quadro().getByText('Segunda')).toBeTruthy();

      // Tentar de novo termina o que faltou.
      falhaEm = null;
      await escrever('');
      expect(textos()).toEqual(['', '', '']);
      expect(quadro().getByText(SEM_NOTA)).toBeTruthy();
    } finally {
      process.removeAllListeners('unhandledRejection');
      ouvintes.forEach((o) => process.on('unhandledRejection', o));
    }
  });
});
