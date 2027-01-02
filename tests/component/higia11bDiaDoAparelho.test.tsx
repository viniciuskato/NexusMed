import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { useDiaDoAparelho } from '../../src/components/revisao/useDiaDoAparelho';

// HIGIA-11b (C2): com o app à vista, o dia ficava parado no da abertura até a pessoa sair e voltar à aba.

const fusoOriginal = process.env.TZ;
process.env.TZ = 'America/Sao_Paulo';
afterAll(() => {
  if (fusoOriginal === undefined) delete process.env.TZ;
  else process.env.TZ = fusoOriginal;
});

const MINUTO = 60_000;
const passar = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

// 10/01/2027, 23:59, em São Paulo.
beforeEach(() => void vi.useFakeTimers({ now: new Date('2027-01-11T02:59:00.000Z') }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('HIGIA-11b — o dia do aparelho', () => {
  it('vira sozinho à meia-noite, e de novo a cada noite, com um cronômetro só', async () => {
    const { result } = renderHook(() => useDiaDoAparelho());
    expect(result.current).toBe('2027-01-10');
    expect(vi.getTimerCount()).toBe(1);
    await passar(MINUTO - 1);
    expect(result.current).toBe('2027-01-10');
    await passar(1);
    expect(result.current).toBe('2027-01-11');
    await passar(24 * 60 * MINUTO);
    expect(result.current).toBe('2027-01-12');
    expect(vi.getTimerCount()).toBe(1);
  });

  it('continua conferindo quando a pessoa volta à aba, sem somar cronômetros', () => {
    const { result } = renderHook(() => useDiaDoAparelho());
    // O aparelho dormiu: o relógio andou, e o cronômetro não.
    vi.setSystemTime(new Date('2027-01-12T15:00:00.000Z'));
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(result.current).toBe('2027-01-12');
    expect(vi.getTimerCount()).toBe(1);
  });

  it('não deixa cronômetro vivo ao desmontar', () => {
    const { unmount } = renderHook(() => useDiaDoAparelho());
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
