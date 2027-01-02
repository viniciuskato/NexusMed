import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import React from 'react';
import { reguaDeAlvo } from '../helpers/reguaDeAlvo';

// HIGIA-15a — a régua de alvo com um bom e um ruim de cada tipo.

afterEach(cleanup);

const acusacoes = (tela: React.ReactElement) => reguaDeAlvo(render(tela).container);

describe('reguaDeAlvo', () => {
  it.each<[string, React.ReactElement, React.ReactElement]>([
    ['botão', <button className="min-h-11">Salvar</button>, <button className="h-10">Salvar</button>],
    ['botão de ícone', <button className="h-11 w-11" aria-label="Fechar" />, <button className="h-8 w-8" aria-label="Fechar" />],
    ['campo', <input aria-label="E-mail" className="min-h-12" />, <input aria-label="E-mail" className="h-9" />],
    ['texto longo', <textarea aria-label="Detalhes" className="min-h-24" />, <textarea aria-label="Detalhes" rows={4} />],
    ['seletor', <select aria-label="Banca" className="h-11" />, <select aria-label="Banca" />],
    [
      'caixa',
      <label className="flex min-h-11">
        <input type="checkbox" /> Manter
      </label>,
      <label className="min-h-11">
        <input type="checkbox" /> Manter
      </label>,
    ],
    ['aba', <div role="tab" className="min-h-[44px]">Entrar</div>, <div role="tab" className="min-h-[40px]">Entrar</div>],
    ['interruptor', <div role="switch" aria-checked="false" aria-label="Som" style={{ minHeight: 44, minWidth: 44 }} />, <div role="switch" aria-checked="false" aria-label="Som" style={{ minHeight: 24, minWidth: 44 }} />],
    ['item de menu', <div role="menuitem" className="min-h-11">Sair</div>, <div role="menuitem" className="py-2">Sair</div>],
    [
      'link fora de frase',
      <div>
        <a href="#x" className="inline-flex min-h-11">Termos</a>
      </div>,
      <div>
        <a href="#x" className="min-h-11">Termos</a>
      </div>,
    ],
    ['só com prefixo de largura', <button className="min-h-11">A</button>, <button className="sm:min-h-11">A</button>],
    ['variante de largura que reduz', <button className="min-h-11 sm:min-h-12">A</button>, <button className="min-h-11 sm:min-h-9">A</button>],
    ['sm:min-h-0', <button className="min-h-11 sm:min-h-11">A</button>, <button className="min-h-11 sm:min-h-0">A</button>],
    [
      'ícone que encolhe em telas largas',
      <button className="h-11 w-11 sm:h-12 sm:w-12" aria-label="Fechar" />,
      <button className="h-11 w-11 sm:h-8 sm:w-8" aria-label="Fechar" />,
    ],
    ['md:', <button className="h-11 md:h-auto md:min-h-11">A</button>, <button className="h-11 md:h-auto">A</button>],
    ['lg:', <button className="min-h-11 lg:h-8">A</button>, <button className="h-11 lg:h-8">A</button>],
    ['xl:', <button className="h-11 sm:min-h-12 xl:h-8">A</button>, <button className="h-11 xl:h-10">A</button>],
    ['2xl:', <button className="min-h-11 2xl:min-h-[3rem]">A</button>, <button className="min-h-11 2xl:min-h-[40px]">A</button>],
    ['max-*:', <button className="min-h-11 max-sm:min-h-12">A</button>, <button className="min-h-11 max-sm:min-h-9">A</button>],
    [
      'link que aceita altura por estilo',
      <div>
        <a href="#x" style={{ display: 'block', minHeight: 44 }}>Termos</a>
      </div>,
      <div>
        <a href="#x" style={{ minHeight: 44 }}>Termos</a>
      </div>,
    ],
    [
      'link que volta a inline',
      <div>
        <a href="#x" className="block min-h-11 sm:grid">Termos</a>
      </div>,
      <div>
        <a href="#x" className="block min-h-11 sm:inline">Termos</a>
      </div>,
    ],
    [
      'rótulo com inline-block',
      <label className="inline-block min-h-11">
        <input type="radio" /> Sim
      </label>,
      <label className="inline min-h-11">
        <input type="radio" /> Sim
      </label>,
    ],
  ])('%s: aceita o bom e acusa o ruim', (_tipo, bom, ruim) => {
    expect(acusacoes(bom)).toEqual([]);
    cleanup();
    expect(acusacoes(ruim)).toHaveLength(1);
  });

  it('acusa botão de ícone que tem altura e não tem largura', () => {
    expect(
      acusacoes(
        <button className="min-h-11" aria-label="Fechar">
          <svg />
        </button>
      )
    ).toEqual(['button "Fechar" sem 44 px de largura']);
  });

  it('não cobra o link no meio de uma frase', () => {
    expect(
      acusacoes(
        <p>
          Leia os <a href="#x">termos</a> antes.
        </p>
      )
    ).toEqual([]);
  });
});
