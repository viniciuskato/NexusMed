import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Question } from '../../src/types';

// HIGIA-6 (R5): o simulado pronto se anunciava "ENARE / USP" e sorteia de qualquer banca. Muda o nome e o
// texto; a seleção continua a mesma.

vi.mock('../../src/repositories/SimuladosRepository', () => ({
  simuladosRepository: { getSimuladoHistory: async () => [] },
}));

const { SimuladosView } = await import('../../src/components/simulados/SimuladosView');

afterEach(cleanup);

const NOMES = ['Alfa', 'Beta', 'Gama', 'Delta'];

function montar(quantas: number) {
  const onStartCustomSimulado = vi.fn();
  render(
    <SimuladosView
      disciplines={NOMES.slice(0, quantas).map((name, i) => ({ id: `d${i + 1}`, name }) as never)}
      themes={[]}
      questions={[{ id: 'q1' } as Question]}
      answers={{}}
      onOpenCreateModal={vi.fn()}
      onStartCustomSimulado={onStartCustomSimulado}
      onUpdate={vi.fn()}
    />,
  );
  return onStartCustomSimulado;
}

const cartao = () => screen.getByText('Simulado médio e difícil').closest('button') as HTMLElement;

describe('HIGIA-6 — o simulado pronto diz o que sorteia', () => {
  it.each([
    [1, 'Até 8 questões médias e difíceis de Alfa, de qualquer banca, do ciclo de internato e residência.'],
    [2, 'Até 8 questões médias e difíceis de Alfa e Beta, de qualquer banca, do ciclo de internato e residência.'],
    [3, 'Até 8 questões médias e difíceis de Alfa, Beta e Gama, de qualquer banca, do ciclo de internato e residência.'],
    [4, 'Até 8 questões médias e difíceis de Alfa, Beta e Gama, de qualquer banca, do ciclo de internato e residência.'],
    [0, 'Até 8 questões médias e difíceis, de qualquer banca, do ciclo de internato e residência.'],
  ])('com %i disciplina(s)', (quantas, texto) => {
    montar(quantas);
    expect(screen.getByText(texto)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/ENARE|USP|Delta/);
    expect(screen.getByText('Escolha as disciplinas, o tempo e a quantidade de questões.')).toBeTruthy();
  });

  it('a seleção é a de antes: só o nome mudou', () => {
    const iniciar = montar(4);
    fireEvent.click(cartao());
    expect(iniciar).toHaveBeenCalledWith({
      id: expect.any(String),
      name: 'Simulado médio e difícil',
      disciplineIds: ['d1', 'd2', 'd3'],
      themeIds: [],
      difficulties: ['medio', 'dificil'],
      cycles: ['internato_residencia'],
      onlyMistakes: false,
      questionCount: 8,
      timeLimitMinutes: 16,
      isExamMode: true,
    });
  });
});
