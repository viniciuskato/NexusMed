import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SyncOp } from '../../src/services/syncQueue';

// ============================================================================
// HIGIA-14 (NexusMed#166): a fila nunca reenvia sem espera.
//
// Defeito: depois da 8ª falha a operação ficava sem `nextRetryAt` e toda
// passada a reenviava (324 reenvios em 20 s, com outro envio esperando).
//
// Real: a fila inteira (batimento de 60 s, `online`, `visibilitychange`,
// localStorage do jsdom) e, no 5b, `connectivity.onReconnect`. Falso: o relógio,
// o handler (que conta os envios) e a sessão do Supabase. Cada teste carrega o
// módulo de novo e usa o seu UID: os ouvintes dos módulos antigos continuam
// pendurados no `window`, mas não conhecem o usuário do teste atual.
// ============================================================================

const sessao = vi.hoisted(() => ({ uid: '' }));

vi.mock('../../src/lib/supabaseClient', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: { getSession: async () => ({ data: { session: { user: { id: sessao.uid } } }, error: null }) },
  },
}));
vi.mock('../../src/services/legacyRecovery', () => ({ recoverLegacyLocalProgress: async () => {} }));

const T0 = Date.UTC(2027, 0, 1, 12, 0, 0);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const rede = () => new TypeError('Failed to fetch');
const desconhecido = () => new Error('algo nunca visto');

/** Cada chamada do handler: qual operação e em que segundo do relógio. */
let envios: { tag: string; t: number; clientOpId: string }[];
/** O que o servidor devolve a cada operação; `null` = aceita. */
let falhaDe: (tag: string) => unknown;
/** Operações cujo próximo envio fica preso, e como soltar (falhando por rede). */
let prender: Set<string>;
let presos: Map<string, () => void>;

const handler = (payload: unknown, clientOpId: string): Promise<unknown> => {
  const { tag } = payload as { tag: string };
  envios.push({ tag, t: (Date.now() - T0) / 1000, clientOpId });
  if (prender.delete(tag)) return new Promise((_resolve, reject) => presos.set(tag, () => reject(rede())));
  const falha = falhaDe(tag);
  return falha ? Promise.reject(falha) : Promise.resolve('ok');
};

const segundosDe = (tag: string) => envios.filter((e) => e.tag === tag).map((e) => e.t);
const vezes = (tag: string) => segundosDe(tag).length;

async function abrir() {
  vi.resetModules();
  const sq = await import('../../src/services/syncQueue');
  sq.registerHandler('teste_espera', handler);
  return sq;
}
type Fila = Awaited<ReturnType<typeof abrir>>;

const enfileirar = (sq: Fila, tag: string) => sq.enqueue(sessao.uid, 'teste_espera', { tag });
const opDe = (sq: Fila, tag: string): SyncOp => sq.getOps(sessao.uid).find((op) => (op.payload as { tag: string }).tag === tag)!;

/** Deixa correr tudo o que não depende do relógio andar. */
const assentar = () => vi.advanceTimersByTimeAsync(0);
/** Anda o relógio até o segundo `s` contado do início do teste. */
const ate = (s: number) => vi.advanceTimersByTimeAsync(T0 + s * 1000 - Date.now());

const voltaDaRede = () => window.dispatchEvent(new Event('online'));
const voltaDaAba = () => document.dispatchEvent(new Event('visibilitychange'));

/** A operação `a` enfileirada na carga do módulo e levada à 8ª falha (1620 s). */
async function ateAOitavaFalha() {
  const sq = await abrir();
  falhaDe = () => rede();
  enfileirar(sq, 'a');
  await ate(1620);
  expect(opDe(sq, 'a')).toMatchObject({ state: 'failed', attempts: 8, lastError: { kind: 'network' } });
  return sq;
}

let usuario = 0;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  localStorage.clear();
  sessao.uid = `higia14-fila-${(usuario += 1)}`;
  envios = [];
  falhaDe = () => null;
  prender = new Set();
  presos = new Map();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('HIGIA-14 — toda falha que a fila reenvia sozinha tem espera', () => {
  it.each([
    ['unknown', desconhecido],
    ['network', rede],
  ])('1 (regressão, #166). %s: 11 envios em 57 min, e um a cada 10 min depois da 8ª falha', async (kind, falha) => {
    const sq = await abrir();
    falhaDe = () => falha();
    enfileirar(sq, 'a');
    await ate(57 * 60);

    expect(segundosDe('a')).toEqual([0, 60, 120, 180, 300, 540, 1020, 1620, 2220, 2820, 3420]);
    expect(opDe(sq, 'a')).toMatchObject({ state: 'failed', attempts: 11, lastError: { kind } });
    expect(Date.parse(opDe(sq, 'a').nextRetryAt!)).toBe(T0 + 4020 * 1000);
  });

  it('2 (regressão, #166). outro envio esperando 20 s não reenvia a operação que já passou da 8ª falha', async () => {
    const sq = await ateAOitavaFalha();
    envios = [];
    falhaDe = (tag) => (tag === 'a' ? rede() : desconhecido());

    const espera = sq.enqueueAndTryTracked(sessao.uid, 'teste_espera', { tag: 'b' });
    await vi.advanceTimersByTimeAsync(20_100);
    await espera;

    expect(vezes('a')).toBe(0);
    expect(segundosDe('b')).toEqual([1620, 1635]);
  });

  it('3. operação antiga `failed` e sem `nextRetryAt`: um envio ao abrir e o seguinte só aos 600 s, sem mudar o que está guardado', async () => {
    const chave = `synapse_${sessao.uid}_sync_queue_v1`;
    const antiga = {
      id: '00000000-0000-4000-8000-000000000001',
      clientOpId: '00000000-0000-4000-8000-000000000001',
      userId: sessao.uid,
      category: 'teste_espera',
      payload: { tag: 'a', extra: 'intocado' },
      createdAt: new Date(T0 - 86_400_000).toISOString(),
      updatedAt: new Date(T0 - 86_400_000).toISOString(),
      state: 'failed',
      attempts: 8,
      lastError: { kind: 'network', message: 'Failed to fetch' },
    };
    localStorage.setItem(chave, JSON.stringify([antiga]));
    falhaDe = () => rede();

    const sq = await abrir();
    sq.subscribe(sessao.uid, () => {});
    await ate(599);
    expect(vezes('a')).toBe(1);
    await ate(600);
    expect(vezes('a')).toBe(2);

    const guardada = JSON.parse(localStorage.getItem(chave)!) as SyncOp[];
    expect(guardada).toHaveLength(1);
    expect(guardada[0]).toMatchObject({ id: antiga.id, clientOpId: antiga.clientOpId, payload: antiga.payload });
  });

  it.each([
    ['online', voltaDaRede],
    ['visibilitychange', voltaDaAba],
  ])('4. %s no meio da espera, com o servidor de volta: envia na hora', async (_nome, sinal) => {
    const sq = await ateAOitavaFalha();
    await ate(1710);
    envios = [];
    falhaDe = () => null;

    sinal();
    await assentar();

    expect(segundosDe('a')).toEqual([1710]);
    expect(opDe(sq, 'a').state).toBe('synced');
  });

  it.each([
    ['online', voltaDaRede],
    ['visibilitychange', voltaDaAba],
  ])('4. %s no meio da espera, com o servidor ainda fora: um envio, e o seguinte só aos 2340 s', async (_nome, sinal) => {
    await ateAOitavaFalha();
    await ate(1710);
    envios = [];

    sinal();
    await assentar();
    expect(segundosDe('a')).toEqual([1710]);
    await ate(2339);
    expect(segundosDe('a')).toEqual([1710]);
    await ate(2340);
    expect(segundosDe('a')).toEqual([1710, 2340]);
  });
});

describe('HIGIA-14 — sinal de reconexão com envio em curso não se perde nem se multiplica', () => {
  it('5a. `online` durante um envio comum preso: uma passada forçada a mais', async () => {
    const sq = await abrir();
    prender.add('a');
    enfileirar(sq, 'a');
    await assentar();
    expect(vezes('a')).toBe(1);

    voltaDaRede();
    await assentar();
    presos.get('a')!();
    await assentar();

    expect(vezes('a')).toBe(2);
    expect(opDe(sq, 'a').state).toBe('synced');
  });

  it('5b. dois `online` no mesmo instante, nada em curso: um envio só', async () => {
    const sq = await abrir();
    falhaDe = () => rede();
    enfileirar(sq, 'a');
    await assentar();
    envios = [];

    voltaDaRede();
    voltaDaRede();
    await assentar();

    expect(vezes('a')).toBe(1);
  });

  it('5b. um `online` ouvido pela fila e por `connectivity.onReconnect`: um envio só', async () => {
    const sq = await abrir();
    const { setStorageUser } = await import('../../src/services/storage');
    const { onReconnect } = await import('../../src/services/connectivity');
    setStorageUser(sessao.uid);
    const depois = vi.fn();
    const cancelar = onReconnect(depois);
    falhaDe = () => rede();
    enfileirar(sq, 'a');
    await assentar();
    envios = [];

    voltaDaRede();
    await assentar();
    cancelar();

    expect(vezes('a')).toBe(1);
    expect(depois).toHaveBeenCalledTimes(1);
  });

  /** Operação em espera, um `online` que a manda e o envio forçado preso. */
  async function envioForcadoPreso() {
    const sq = await abrir();
    falhaDe = () => rede();
    enfileirar(sq, 'a');
    await assentar();
    envios = [];
    prender.add('a');
    voltaDaRede();
    await assentar();
    expect(vezes('a')).toBe(1);
    return sq;
  }

  it('5c. outro `online` durante o envio forçado que já saiu: uma passada a mais', async () => {
    const sq = await envioForcadoPreso();

    voltaDaRede();
    await assentar();
    falhaDe = () => null;
    presos.get('a')!();
    await assentar();

    expect(vezes('a')).toBe(2);
    expect(opDe(sq, 'a').state).toBe('synced');
  });

  it('5d. três sinais durante o mesmo envio preso: uma passada a mais, não três', async () => {
    const sq = await envioForcadoPreso();

    voltaDaRede();
    await assentar();
    voltaDaAba();
    await assentar();
    voltaDaRede();
    await assentar();
    presos.get('a')!();
    await assentar();

    expect(vezes('a')).toBe(2);
    expect(opDe(sq, 'a')).toMatchObject({ state: 'pending', attempts: 3 });
  });

  it('5e. sinal e operação nova na mesma passada: vence a forçada, uma só, que leva as três', async () => {
    const sq = await ateAOitavaFalha();
    envios = [];
    prender.add('x');
    enfileirar(sq, 'x');
    await assentar();
    expect(vezes('x')).toBe(1);

    voltaDaRede();
    await assentar();
    enfileirar(sq, 'b');
    falhaDe = () => null;
    presos.get('x')!();
    await assentar();

    expect({ x: vezes('x'), a: vezes('a'), b: vezes('b') }).toEqual({ x: 2, a: 1, b: 1 });
    expect(sq.getOps(sessao.uid).map((op) => op.state)).toEqual(['synced', 'synced', 'synced']);
  });

  it('6. operação nova durante o envio forçado: a passada seguinte não é forçada', async () => {
    const sq = await envioForcadoPreso();

    enfileirar(sq, 'b');
    falhaDe = (tag) => (tag === 'a' ? rede() : null);
    presos.get('a')!();
    await assentar();

    expect({ a: vezes('a'), b: vezes('b') }).toEqual({ a: 1, b: 1 });
    expect(opDe(sq, 'a').state).toBe('pending');
    expect(opDe(sq, 'b').state).toBe('synced');
  });
});

describe('HIGIA-14 — reenvio à mão, recarga, duas abas e falta de crypto', () => {
  it.each<[string, (sq: Fila) => unknown]>([
    ['retryAllFailed', (sq) => sq.retryAllFailed(sessao.uid)],
    ['retryFailedOp', (sq) => sq.retryFailedOp(sessao.uid, opDe(sq, 'a').id)],
  ])('7. %s dentro da espera, duas vezes seguidas: um envio, e recomeça em 15 s', async (_nome, tentarDeNovo) => {
    const sq = await ateAOitavaFalha();
    await ate(1650);
    envios = [];

    const toques = [tentarDeNovo(sq), tentarDeNovo(sq)];
    await Promise.all(toques);
    await assentar();

    expect(segundosDe('a')).toEqual([1650]);
    expect(opDe(sq, 'a')).toMatchObject({ state: 'pending', attempts: 1 });
    expect(Date.parse(opDe(sq, 'a').nextRetryAt!)).toBe(T0 + 1665 * 1000);

    await ate(1660);
    await tentarDeNovo(sq);
    await assentar();
    expect(vezes('a')).toBe(1);
  });

  it('8a. recarga da página: a espera que falta é respeitada', async () => {
    await ateAOitavaFalha();
    await ate(1820);
    vi.clearAllTimers(); // a página antiga some com os relógios dela
    vi.setSystemTime(T0 + 1820 * 1000); // `clearAllTimers` também volta a hora ao começo
    envios = [];

    const nova = await abrir();
    nova.subscribe(sessao.uid, () => {});
    await ate(2239);
    expect(vezes('a')).toBe(0);
    await ate(2240);
    expect(segundosDe('a')).toEqual([2240]);
  });

  it('8b. duas abas sobre o mesmo localStorage: um envio por espera, não um por aba', async () => {
    await ateAOitavaFalha();
    envios = [];
    await ate(1650);
    const segunda = await abrir();
    segunda.subscribe(sessao.uid, () => {});
    await ate(2250);

    expect(segundosDe('a')).toEqual([2220]);
  });

  it('9. sem fonte de crypto: a espera também vale, e a rede de volta envia com uuid', async () => {
    vi.stubGlobal('crypto', {});
    const sq = await abrir();
    enfileirar(sq, 'a');
    await ate(3420);
    expect(opDe(sq, 'a')).toMatchObject({ state: 'failed', attempts: 11, lastError: { kind: 'crypto_unavailable' } });
    expect(envios).toEqual([]);

    vi.unstubAllGlobals();
    voltaDaRede();
    await assentar();

    expect(envios).toHaveLength(1);
    expect(envios[0].clientOpId).toMatch(UUID);
    expect(opDe(sq, 'a').state).toBe('synced');
  });
});
