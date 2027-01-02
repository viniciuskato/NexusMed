import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  assinarPomodoro,
  escolherPomodoro,
  iniciarPomodoro,
  obterBlocosDoPomodoro,
  obterPomodoro,
  pausarPomodoro,
  pomodoroEmPausa,
  reiniciarPomodoro,
  tempoDoPomodoro,
  zerarPomodoro,
} from '../../src/utils/pomodoro';

// HIGIA-15c — o cronômetro do Pomodoro vive fora do componente: sem a barra montada,
// outra tela (Configurações, 15f) lê o tempo, pausa e retoma, e quem assina é avisado.

const guardado = new Map<string, string>();

beforeEach(() => {
  guardado.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => guardado.get(k) ?? null,
    setItem: (k: string, v: string) => void guardado.set(k, v),
  });
  vi.useFakeTimers();
});
afterEach(() => {
  zerarPomodoro();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const segundos = (s: number) => vi.advanceTimersByTime(s * 1000);

describe('HIGIA-15c — módulo do Pomodoro', () => {
  it('inicia, lê o tempo, pausa e retoma por fora, e avisa quem assina', () => {
    const avisos = vi.fn();
    const desassinar = assinarPomodoro(avisos);
    expect(tempoDoPomodoro(obterPomodoro().restante)).toBe('25:00');
    expect(pomodoroEmPausa(obterPomodoro())).toBe(false);

    iniciarPomodoro();
    expect(obterPomodoro().rodando).toBe(true);
    avisos.mockClear();
    segundos(3);
    expect(tempoDoPomodoro(obterPomodoro().restante)).toBe('24:57');
    expect(avisos).toHaveBeenCalledTimes(3);

    pausarPomodoro();
    expect(pomodoroEmPausa(obterPomodoro())).toBe(true);
    segundos(10);
    expect(obterPomodoro().restante).toBe(1497);

    iniciarPomodoro();
    segundos(1);
    expect(obterPomodoro().restante).toBe(1496);

    desassinar();
    avisos.mockClear();
    segundos(1);
    expect(avisos).not.toHaveBeenCalled();
  });

  it('iniciar duas vezes não liga dois relógios', () => {
    iniciarPomodoro();
    iniciarPomodoro();
    segundos(2);
    expect(obterPomodoro().restante).toBe(1498);
    expect(vi.getTimerCount()).toBe(1);
  });

  it('zerar para o relógio e volta ao começo; o número de blocos continua guardado', () => {
    guardado.set('nexusmed_pomodoro_cycles', '2');
    escolherPomodoro('focus', 50);
    iniciarPomodoro();
    segundos(5);
    zerarPomodoro();
    expect(vi.getTimerCount()).toBe(0);
    expect(obterPomodoro()).toMatchObject({ minutos: 25, restante: 1500, rodando: false, som: true });
    expect(obterBlocosDoPomodoro()).toBe(2);
  });

  it('o bloco de foco que termina conta um e só um; a pausa não conta', () => {
    escolherPomodoro('focus', 50);
    iniciarPomodoro();
    segundos(3000);
    expect(obterPomodoro()).toMatchObject({ modo: 'break', minutos: 5, restante: 300, rodando: false });
    expect(obterBlocosDoPomodoro()).toBe(1);
    expect(guardado.get('nexusmed_pomodoro_cycles')).toBe('1');
    expect(vi.getTimerCount()).toBe(0);
    iniciarPomodoro();
    segundos(300);
    expect(obterPomodoro()).toMatchObject({ modo: 'focus', minutos: 25, restante: 1500 });
    expect(obterBlocosDoPomodoro()).toBe(1);
  });

  it('com o aparelho recusando gravar, o bloco conta na tela até zerar', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        throw new Error('cheio');
      },
    });
    escolherPomodoro('focus', 25);
    iniciarPomodoro();
    segundos(1500);
    expect(obterBlocosDoPomodoro()).toBe(1);
    zerarPomodoro();
    expect(obterBlocosDoPomodoro()).toBe(0);
  });

  it.each([
    ['fecha o áudio', () => Promise.resolve()],
    ['sem promessa solta quando fechar falha', () => Promise.reject(new Error('não fechou'))],
  ])('terminado o som do toque, %s', async (_caso, resposta) => {
    const close = vi.fn(resposta);
    let osc: { onended?: () => void } = {};
    vi.stubGlobal(
      'AudioContext',
      class {
        currentTime = 0;
        destination = {};
        close = close;
        createOscillator() {
          const frequency = { setValueAtTime() {}, exponentialRampToValueAtTime() {} };
          osc = { type: '', frequency, connect() {}, start() {}, stop() {} } as typeof osc;
          return osc;
        }
        createGain() {
          return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} };
        }
      }
    );
    const soltas = vi.fn();
    process.on('unhandledRejection', soltas);

    escolherPomodoro('break', 5);
    iniciarPomodoro();
    segundos(300);
    // Enquanto o som toca, o áudio segue aberto.
    expect(close).not.toHaveBeenCalled();
    osc.onended?.();
    vi.useRealTimers();
    await new Promise((resolver) => setTimeout(resolver, 10));
    process.off('unhandledRejection', soltas);

    expect(close).toHaveBeenCalledTimes(1);
    expect(soltas).not.toHaveBeenCalled();
  });

  it('reiniciar volta à duração escolhida, parado', () => {
    escolherPomodoro('focus', 50);
    iniciarPomodoro();
    segundos(7);
    reiniciarPomodoro();
    expect(obterPomodoro()).toMatchObject({ minutos: 50, restante: 3000, rodando: false });
    expect(tempoDoPomodoro(3000)).toBe('50:00');
    expect(vi.getTimerCount()).toBe(0);
  });
});
