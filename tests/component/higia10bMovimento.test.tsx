import React from 'react';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReacaoDaHigia } from '../../src/utils/falaDaHigia';

// HIGIA-10b — o movimento da Hígia (ACEITE 13): a parada primeiro, a animação só quando ela está na tela, uma vez, e
// nunca com "menos movimento" ou economia de dados.

const REPETIR = 'Repetir o movimento da Hígia';
const pedidos = vi.fn();
let observados: (() => void)[] = [];
let blobs = 0;
const revogados: string[] = [];

/** Um módulo novo a cada caso: é o "abriu o site agora". */
async function abrirSite() {
  vi.resetModules();
  const { Higia } = await import('../../src/components/higia/Higia');
  const { FalaDaHigia } = await import('../../src/components/higia/FalaDaHigia');
  return { Higia, FalaDaHigia };
}
const imagem = () => document.querySelector('img') as HTMLImageElement;
const src = () => imagem().getAttribute('src')!;
const naTela = () => act(async () => observados.splice(0).forEach((aparecer) => aparecer()));
const passar = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  vi.useFakeTimers();
  observados = [];
  blobs = 0;
  revogados.length = 0;
  pedidos.mockReset().mockResolvedValue({ ok: true, blob: async () => new Blob(['x']) });
  vi.stubGlobal('fetch', pedidos);
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private aoVer: (entradas: { isIntersecting: boolean }[]) => void) {}
      observe() {
        observados.push(() => this.aoVer([{ isIntersecting: true }]));
      }
      disconnect() {}
    }
  );
  URL.createObjectURL = () => `blob:${++blobs}`;
  URL.revokeObjectURL = (url: string) => void revogados.push(url);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete (window as { matchMedia?: unknown }).matchMedia;
  delete (navigator as { connection?: unknown }).connection;
});

describe('HIGIA-10b — o movimento', () => {
  it.each([
    ['recebendo', 3000],
    ['comemorando', 2400],
    ['consolando', 2300],
  ] as [ReacaoDaHigia, number][])('13. %s: parada, uma animação ao aparecer, e outra a cada toque', async (reacao, ms) => {
    const { Higia } = await abrirSite();
    render(<Higia reacao={reacao} tamanho="pequena" />);

    expect(src()).toContain(`${reacao}-parada`);
    expect(imagem().getAttribute('alt')).toBe('');
    expect(pedidos).not.toHaveBeenCalled();

    await naTela();
    expect(pedidos).toHaveBeenCalledTimes(1);
    expect(String(pedidos.mock.calls[0][0])).toContain(`${reacao}.webp`);
    expect(src()).toBe('blob:1');

    await passar(ms - 1);
    expect(src()).toBe('blob:1');
    await passar(1);
    expect(src()).toContain(`${reacao}-parada`);
    expect(revogados).toEqual(['blob:1']);

    await act(async () => void fireEvent.click(screen.getByRole('button', { name: REPETIR })));
    expect(pedidos).toHaveBeenCalledTimes(2);
    expect(src()).toBe('blob:2');
  });

  it.each([
    [
      '"menos movimento"',
      () => {
        window.matchMedia = ((q: string) => ({ matches: q.includes('reduce') })) as unknown as typeof window.matchMedia;
      },
    ],
    [
      'economia de dados',
      () => Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true }),
    ],
  ])('13. com %s: nenhum pedido, nenhum aceno, e o toque não faz nada', async (_nome, ligar) => {
    ligar();
    const { Higia } = await abrirSite();
    for (const reacao of ['recebendo', 'comemorando', 'consolando', 'explicando'] as ReacaoDaHigia[]) {
      render(<Higia reacao={reacao} tamanho="media" />);
      await naTela();
      expect(screen.queryByRole('button', { name: REPETIR })).toBeNull();
      fireEvent.click(imagem());
      await passar(1000);
      expect(imagem().className).not.toContain('higia-aceno');
      expect(src()).toContain(reacao === 'explicando' ? 'explicando' : `${reacao}-parada`);
      cleanup();
    }
    expect(pedidos).not.toHaveBeenCalled();
  });

  it.each([
    ['a rede cai', () => pedidos.mockRejectedValue(new TypeError('Failed to fetch'))],
    ['o servidor recusa', () => pedidos.mockResolvedValue({ ok: false })],
  ])('13. a animação não baixa (%s): fica a parada', async (_nome, quebrar) => {
    quebrar();
    const { Higia } = await abrirSite();
    render(<Higia reacao="consolando" tamanho="pequena" />);
    await naTela();

    expect(src()).toContain('consolando-parada');
  });

  it('13. a animação baixa e não abre: volta a parada', async () => {
    const { Higia } = await abrirSite();
    render(<Higia reacao="consolando" tamanho="pequena" />);
    await naTela();
    expect(src()).toBe('blob:1');
    fireEvent.error(imagem());

    expect(src()).toContain('consolando-parada');
  });

  it('13. a parada não baixa: fica só a fala', async () => {
    const { FalaDaHigia } = await abrirSite();
    render(<FalaDaHigia fala={{ reacao: 'recebendo', texto: 'Que bom te ver.' }} disposicao="acima" tamanho="grande" />);
    fireEvent.error(imagem());

    expect(document.querySelector('img')).toBeNull();
    expect(screen.queryByRole('button', { name: REPETIR })).toBeNull();
    expect(screen.getByText('Que bom te ver.')).toBeTruthy();
  });

  it('13. no Início toca sozinha uma vez por abertura; voltando, fica parada, e o toque repete', async () => {
    const { Higia } = await abrirSite();
    const primeira = render(<Higia reacao="recebendo" tamanho="grande" umaVezPorAbertura />);
    await naTela();
    primeira.unmount();
    render(<Higia reacao="recebendo" tamanho="grande" umaVezPorAbertura />);
    await naTela();

    expect(pedidos).toHaveBeenCalledTimes(1);
    expect(src()).toContain('recebendo-parada');
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: REPETIR })));
    expect(pedidos).toHaveBeenCalledTimes(2);
  });

  it('13. "explicando" não baixa nada: faz um aceno de menos de 1 s, e outro ao toque', async () => {
    const { Higia } = await abrirSite();
    render(<Higia reacao="explicando" tamanho="media" />);
    await naTela();
    const primeira = imagem();
    expect(primeira.className).toContain('higia-aceno');
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: REPETIR })));

    // Nó novo: a animação do CSS recomeça.
    expect(imagem()).not.toBe(primeira);
    expect(pedidos).not.toHaveBeenCalled();
    const segundos = /\.higia-aceno \{\s*animation: higia-aceno ([\d.]+)s/.exec(readFileSync('src/index.css', 'utf8'));
    expect(Number(segundos![1])).toBeLessThan(1);
  });
});
