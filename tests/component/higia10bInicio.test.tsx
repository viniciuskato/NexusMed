import React from 'react';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import type { Discipline, ErrorLogItem, Question, QuestionAttemptSummary } from '../../src/types';
import type { SyncOp } from '../../src/services/syncQueue';

// HIGIA-10b — a Hígia no Início (ACEITE 1 a 4 e 20). Reais: o Início e a agenda dos erros; falsos: o servidor,
// que é uma lista de tentativas e uma de entradas do caderno, e a fila de envio.
// Relógio: 10/01/2027, 12h, São Paulo.

const fusoOriginal = process.env.TZ;
process.env.TZ = 'America/Sao_Paulo';
afterAll(() => {
  if (fusoOriginal === undefined) delete process.env.TZ;
  else process.env.TZ = fusoOriginal;
});

const h = vi.hoisted(() => ({
  ops: [] as unknown[],
  ouvintes: new Set<() => void>(),
  getAttempts: vi.fn(),
  getErrorLogs: vi.fn(),
}));
vi.mock('../../src/services/syncQueue', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/services/syncQueue')>()),
  getOps: () => h.ops,
  subscribe: (_userId: string, ouvinte: () => void) => {
    h.ouvintes.add(ouvinte);
    return () => h.ouvintes.delete(ouvinte);
  },
}));
vi.mock('../../src/repositories/AnswersRepository', () => ({
  answersRepository: { getAttempts: () => h.getAttempts() },
}));
vi.mock('../../src/repositories/ErrorNotebookRepository', () => ({
  errorNotebookRepository: { getErrorLogs: () => h.getErrorLogs() },
}));
vi.mock('../../src/repositories/ReadingProgressRepository', () => ({
  readingProgressRepository: { getReadingProgress: async () => ({}) },
}));

const { DashboardView } = await import('../../src/components/dashboard/DashboardView');

const disciplinas = [
  { id: 'car', name: 'Cardiologia' },
  { id: 'ped', name: 'Pediatria' },
] as Discipline[];

let questoes: Question[] = [];
let tentativas: QuestionAttemptSummary[] = [];
let caderno: ErrorLogItem[] = [];

/** Hora de São Paulo. */
const em = (dia: string, hora = '09:00') => new Date(`${dia}T${hora}:00-03:00`).toISOString();
const jan = (dia: number) => `2027-01-${String(dia).padStart(2, '0')}`;

let seq = 0;
/** Uma questão nova daquela disciplina, com as respostas dadas nela. */
function questao(
  disciplineId: string,
  respostas: { quando: string; certa?: boolean; chute?: boolean }[] = [],
  extra: { dominada?: boolean; institution?: string; id?: string } = {}
): string {
  const id = extra.id ?? `q${String(++seq).padStart(3, '0')}`;
  questoes.push({
    id, disciplineId, themeId: 't', institution: extra.institution ?? 'USP', year: 2024, questionStem: id,
  } as Question);
  for (const { quando, certa = false, chute } of respostas) {
    tentativas.push({ questionId: id, isCorrect: certa, timestamp: quando, ...(chute ? { answerStrategy: 'guess' as const } : {}) });
    if (certa) continue;
    caderno.push({
      id: `log-${id}-${quando}`, questionId: id, timestamp: quando, selectedOption: 'A', correctOption: 'B',
      errorReason: 'lacuna_teorica', userNotes: '', resolved: extra.dominada ?? false,
    });
  }
  return id;
}
const errou = (disciplineId: string, dia: string, hora?: string) => questao(disciplineId, [{ quando: em(dia, hora) }]);

const onSelectView = vi.fn();
const renderInicio = (props: Partial<React.ComponentProps<typeof DashboardView>> = {}) => {
  const no = (
    <DashboardView
      userId="u"
      disciplines={disciplinas}
      questions={questoes.filter((q) => q.institution !== '')}
      compendiums={[]}
      lastReadingSession={null}
      onSelectView={onSelectView}
      onOpenCompendium={vi.fn()}
      {...props}
    />
  );
  return render(no);
};
const carregado = async () => {
  await waitFor(() => expect(document.getElementById('painel-erros-total')).toBeTruthy());
};
const inicio = async (props: Partial<React.ComponentProps<typeof DashboardView>> = {}) => {
  const r = renderInicio(props);
  await carregado();
  return r;
};

const falas = () => [...document.querySelectorAll('[data-fala-da-higia]')].map((n) => n.textContent);
const cartaoDaFala = () => document.querySelector('[data-fala-da-higia]')?.closest('[data-painel-bloco]')?.getAttribute('data-painel-bloco');
const ordem = () => [...document.querySelectorAll('[data-painel-bloco]')].map((n) => n.getAttribute('data-painel-bloco'));
const total = () => document.getElementById('painel-erros-total')?.textContent;
const botao = (name: string) => screen.getByRole('button', { name });
const cheio = (name: string) => botao(name).className.includes('bg-[#0f766e]');
const depoisDe = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

const HOJE_12H = new Date(em(jan(10), '12:00'));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: HOJE_12H });
  localStorage.clear();
  questoes = [];
  tentativas = [];
  caderno = [];
  h.ops = [];
  h.ouvintes.clear();
  h.getAttempts.mockReset().mockImplementation(async () => [...tentativas]);
  h.getErrorLogs.mockReset().mockImplementation(async () => [...caderno]);
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('HIGIA-10b — a Hígia no Início', () => {
  it('1. sem nenhuma resposta: apresenta-se no cartão de questões, acima do texto, com o botão cheio e a ordem de hoje', async () => {
    questao('car');
    await inicio();

    expect(falas()).toEqual(['Oi, sou a Hígia. Responda uma questão e eu acompanho.']);
    expect(cartaoDaFala()).toBe('questoes');
    expect(depoisDe(document.querySelector('[data-fala-da-higia]')!, screen.getByText('Nenhuma questão respondida ainda'))).toBe(true);
    expect(cheio('Responder questões')).toBe(true);
    expect(cheio('Abrir caderno de erros')).toBe(false);
    expect(ordem()).toEqual(['questoes', 'erros', 'atalhos']);
  });

  it('2. sugere a disciplina da lista de hoje, e o cartão de erros passa à frente', async () => {
    errou('ped', jan(7));
    errou('ped', jan(8));
    errou('car', jan(6));
    errou('car', jan(10));
    errou('car', jan(10));
    questao('car', [{ quando: em(jan(5)) }], { dominada: true });
    await inicio();

    expect(total()).toBe('3 erros para revisar hoje');
    expect(falas()).toEqual(['Começamos por Pediatria?']);
    expect(cartaoDaFala()).toBe('erros');
    expect(depoisDe(document.querySelector('[data-fala-da-higia]')!, document.getElementById('painel-erros-total')!)).toBe(true);
    expect(ordem()).toEqual(['erros', 'questoes', 'atalhos']);
    expect(cheio('Abrir caderno de erros')).toBe(true);
  });

  it('2b(i). a questão que aguarda correção sai antes da conta: sobra o empate, e vale o erro mais recente', async () => {
    const aguardando = errou('ped', jan(5));
    errou('ped', jan(6));
    errou('car', jan(8));
    h.ops = [{ category: 'question_attempt', state: 'pending', payload: { questionId: aguardando } } as unknown as SyncOp];
    await inicio();

    expect(total()).toBe('2 erros para revisar hoje');
    expect(falas()).toEqual(['Começamos por Cardiologia?']);
  });

  it('2b(ii). conta só as 20 de hoje, e não as da fila', async () => {
    for (let i = 0; i < 11; i++) errou('car', jan(2));
    for (let i = 0; i < 9; i++) errou('ped', jan(3));
    for (let i = 0; i < 5; i++) errou('ped', jan(8));
    await inicio();

    expect(total()).toBe('20 erros para revisar hoje');
    expect(falas()).toEqual(['Começamos por Cardiologia?']);
  });

  it('2b. um acerto no chute de ontem, sozinho, sugere a disciplina dele', async () => {
    questao('ped', [{ quando: em(jan(9)), certa: true, chute: true }]);
    await inicio();

    expect(total()).toBe('1 erro para revisar hoje');
    expect(falas()).toEqual(['Começamos por Pediatria?']);
  });

  it('3. no empate vale a resposta mais recente entre as de hoje, e não um erro fora de hoje', async () => {
    errou('car', jan(4));
    errou('car', jan(5));
    errou('ped', jan(6));
    errou('ped', jan(8));
    errou('car', jan(10));
    await inicio();

    expect(falas()).toEqual(['Começamos por Pediatria?']);
  });

  it.each([
    ['na ordem da lista', disciplinas],
    ['com a lista ao contrário', [...disciplinas].reverse()],
  ])('3. mesmo número e mesmo instante, %s: ordem alfabética', async (_nome, lista) => {
    errou('ped', jan(6));
    errou('car', jan(6));
    await inicio({ disciplines: lista });

    expect(falas()).toEqual(['Começamos por Cardiologia?']);
  });

  it('disciplina sem nome passa a vez; nenhuma com nome: calada antes de 7 dias e só a saudação depois', async () => {
    errou('sem', jan(6));
    errou('sem', jan(6));
    errou('ped', jan(6));
    const { unmount } = await inicio();
    expect(falas()).toEqual(['Começamos por Pediatria?']);
    unmount();

    await inicio({ disciplines: [] });
    expect(falas()).toEqual([]);
    cleanup();

    vi.setSystemTime(new Date(em(jan(13), '12:00')));
    await inicio({ disciplines: [] });
    expect(falas()).toEqual(['Que bom te ver.']);
    expect(cartaoDaFala()).toBe('erros');
  });

  it.each([
    ['há 6 dias: sem saudação', em(jan(4)), HOJE_12H, 'Começamos por Cardiologia?'],
    ['há 7 dias: com saudação', em(jan(3)), HOJE_12H, 'Que bom te ver. Começamos por Cardiologia?'],
    ['7 dias pelo calendário, menos de 168 horas', em(jan(3), '23:00'), new Date(em(jan(10), '08:00')), 'Que bom te ver. Começamos por Cardiologia?'],
    ['virada de mês', em('2027-01-27', '23:00'), new Date(em('2027-02-03', '08:00')), 'Que bom te ver. Começamos por Cardiologia?'],
    ['virada de ano', em('2026-12-27', '23:00'), new Date(em('2027-01-03', '08:00')), 'Que bom te ver. Começamos por Cardiologia?'],
  ])('4. última resposta %s', async (_nome, quando, agora, fala) => {
    vi.setSystemTime(agora);
    questao('car', [{ quando }]);
    await inicio();

    expect(falas()).toEqual([fala]);
  });

  it('4. uma questão de fora da residência respondida ontem não tira a saudação', async () => {
    questao('car', [{ quando: em(jan(3)) }]);
    questao('ped', [{ quando: em(jan(9)) }], { institution: '' });
    await inicio();

    expect(falas()).toEqual(['Que bom te ver. Começamos por Cardiologia?']);
  });

  it('4. 7 dias sem responder e nenhum erro hoje: a saudação vai no cartão de questões, acima do número', async () => {
    questao('car', [{ quando: em(jan(3)) }], { dominada: true });
    await inicio();

    expect(total()).toBe('Nenhum erro para revisar hoje.');
    expect(falas()).toEqual(['Que bom te ver.']);
    expect(cartaoDaFala()).toBe('questoes');
    expect(depoisDe(document.querySelector('[data-fala-da-higia]')!, document.getElementById('painel-acerto-geral')!)).toBe(true);
    expect(ordem()).toEqual(['questoes', 'erros', 'atalhos']);
    expect(cheio('Abrir caderno de erros')).toBe(false);
  });

  it('4. erro só de hoje (volta amanhã): nenhum erro para revisar, sem a Hígia, na ordem de sempre', async () => {
    errou('car', jan(10));
    await inicio();

    expect(total()).toBe('Nenhum erro para revisar hoje.');
    expect(falas()).toEqual([]);
    expect(ordem()).toEqual(['questoes', 'erros', 'atalhos']);
  });

  it('20. carregando: sem a Hígia', () => {
    errou('car', jan(6));
    h.getAttempts.mockReturnValue(new Promise(() => undefined));
    renderInicio();

    expect(falas()).toEqual([]);
    expect(document.body.textContent).not.toContain('Cardiologia');
  });

  it('20. sem conexão: sem a Hígia', async () => {
    errou('car', jan(6));
    h.getAttempts.mockRejectedValue(new TypeError('Failed to fetch'));
    renderInicio();
    await screen.findByText('Os erros aparecem quando a conexão voltar.');

    expect(falas()).toEqual([]);
    expect(document.body.textContent).not.toContain('Começamos');
  });

  it('20. dados do app ainda não vieram: sem a Hígia', async () => {
    errou('car', jan(6));
    await act(async () => void renderInicio({ dadosProntos: false }));

    expect(falas()).toEqual([]);
  });

  it('20. a releitura falha: a fala não fica de pé sobre a lista antiga', async () => {
    const id = errou('car', jan(6));
    h.ops = [{ category: 'question_attempt', state: 'pending', payload: { questionId: id } } as unknown as SyncOp];
    errou('car', jan(6));
    await inicio();
    expect(falas()).toEqual(['Começamos por Cardiologia?']);

    h.getAttempts.mockRejectedValue(new TypeError('Failed to fetch'));
    await act(async () => {
      h.ops = [];
      h.ouvintes.forEach((ouvinte) => ouvinte());
    });

    await waitFor(() => expect(falas()).toEqual([]));
  });

  it('escondida: nenhuma fala, e a ordem dos cartões e o botão cheio ficam', async () => {
    localStorage.setItem('synapse_ui_mostrar_higia_v1', 'false');
    errou('car', jan(6));
    await inicio();

    expect(falas()).toEqual([]);
    expect(ordem()).toEqual(['erros', 'questoes', 'atalhos']);
    expect(cheio('Abrir caderno de erros')).toBe(true);
  });
});
