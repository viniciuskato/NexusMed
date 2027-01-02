import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { primeirasTentativas } from '../../src/components/dashboard/painelDados';
import { agendaDeErros } from '../../src/utils/agendaDeErros';
import type { ErrorLogItem, QuestionAttemptSummary } from '../../src/types';

// HIGIA-9 — a agenda dos erros: quando cada questão errada (ou acertada no chute) volta e se já foi
// dominada. Datas em calendário local, com o fuso fixo de São Paulo.

const originalTZ = process.env.TZ;
process.env.TZ = 'America/Sao_Paulo';
afterAll(() => {
  if (originalTZ === undefined) delete process.env.TZ;
  else process.env.TZ = originalTZ;
});
afterEach(() => vi.useRealTimers());

/** Instante local de 2027 (mês 1–12). */
const em = (mes: number, dia: number, hora = 10, minuto = 0) => new Date(2027, mes - 1, dia, hora, minuto);
const jan = (dia: number, hora = 10, minuto = 0) => em(1, dia, hora, minuto);

type Estrategia = QuestionAttemptSummary['answerStrategy'];
const tentativa = (questionId: string, isCorrect: boolean, quando: Date | string, answerStrategy?: Estrategia): QuestionAttemptSummary => ({
  questionId,
  isCorrect,
  timestamp: typeof quando === 'string' ? quando : quando.toISOString(),
  ...(answerStrategy ? { answerStrategy } : {}),
});
const erro = (id: string, quando: Date | string) => tentativa(id, false, quando);
const certo = (id: string, quando: Date | string) => tentativa(id, true, quando);
const chute = (id: string, quando: Date | string) => tentativa(id, true, quando, 'guess');

const entrada = (questionId: string, resolved: boolean, quando: Date): ErrorLogItem => ({
  id: `log-${questionId}-${quando.getTime()}`,
  questionId,
  timestamp: quando.toISOString(),
  selectedOption: 'A',
  correctOption: 'B',
  errorReason: 'lacuna_teorica',
  userNotes: '',
  resolved,
});

const questoesDe = (tentativas: QuestionAttemptSummary[]) =>
  Array.from(new Set(tentativas.map((t) => t.questionId)), (id) => ({ id }));

const agenda = (
  tentativas: QuestionAttemptSummary[],
  dia: Date,
  caderno: ErrorLogItem[] = [],
  questoes: { id: string }[] = questoesDe(tentativas)
) => agendaDeErros(tentativas, questoes, caderno, dia);

/** Situação, data e acertos de uma questão: o que se compara na maioria dos casos. */
const resumo = (tentativas: QuestionAttemptSummary[], dia: Date, caderno: ErrorLogItem[] = [], id = 'q') => {
  const item = agenda(tentativas, dia, caderno).porQuestao[id];
  return item ? [item.situacao, item.data, item.acertosSeguidos] : null;
};

describe('agendaDeErros — intervalos (HIGIA-9, aceite 1)', () => {
  const noDia = [erro('q', jan(1)), certo('q', jan(2)), certo('q', jan(4)), certo('q', jan(9))];

  it('erro dia 1 volta dia 2; acertos nos dias 2, 4 e 9 levam a 4, 9 e dominada', () => {
    expect(resumo(noDia, jan(1))).toEqual(['agendada', '2027-01-02', 0]);
    expect(resumo(noDia.slice(0, 1), jan(2))).toEqual(['hoje', '2027-01-02', 0]);
    expect(resumo(noDia, jan(2))).toEqual(['agendada', '2027-01-04', 1]);
    expect(resumo(noDia, jan(4))).toEqual(['agendada', '2027-01-09', 2]);
    expect(resumo(noDia, jan(9))).toEqual(['dominada', null, 3]);
  });

  it('acerto atrasado conta do dia do acerto, não da data marcada', () => {
    const atrasado = [erro('q', jan(1)), certo('q', jan(5)), certo('q', jan(10))];
    expect(resumo(atrasado, jan(5))).toEqual(['agendada', '2027-01-07', 1]);
    expect(resumo(atrasado, jan(10))).toEqual(['agendada', '2027-01-15', 2]);
  });
});

describe('agendaDeErros — o que não conta (HIGIA-9, aceites 2 e 3)', () => {
  it('segundo acerto no mesmo dia não conta', () => {
    const t = [erro('q', jan(1)), certo('q', jan(2, 9)), certo('q', jan(2, 20))];
    expect(resumo(t, jan(2))).toEqual(['agendada', '2027-01-04', 1]);
  });

  it('acerto antes da data marcada não muda nada', () => {
    const t = [erro('q', jan(1)), certo('q', jan(2)), certo('q', jan(3))];
    expect(resumo(t, jan(3))).toEqual(['agendada', '2027-01-04', 1]);
  });

  it('acerto de questão fora da fila não a põe na fila', () => {
    const a = agenda([certo('q', jan(1)), certo('q', jan(3))], jan(3));
    expect(a.porQuestao).toEqual({});
    expect(a.totais).toEqual({ hoje: 0, naFila: 0, agendadas: 0, dominadas: 0 });
  });

  it('erro depois de 2 acertos volta a 0 acertos e ao dia seguinte', () => {
    const t = [erro('q', jan(1)), certo('q', jan(2)), certo('q', jan(4)), erro('q', jan(6))];
    expect(resumo(t, jan(6))).toEqual(['agendada', '2027-01-07', 0]);
  });

  it('dominada que volta a ter erro recomeça', () => {
    const t = [erro('q', jan(1)), certo('q', jan(2)), certo('q', jan(4)), certo('q', jan(9)), erro('q', jan(20))];
    expect(resumo(t, jan(20))).toEqual(['agendada', '2027-01-21', 0]);
    expect(agenda(t, jan(20)).porQuestao.q.dominadaPor).toBeNull();
  });
});

describe('agendaDeErros — chute (HIGIA-9, aceite 4)', () => {
  it('primeira resposta certa no chute entra, volta no dia seguinte e fica marcada como chute', () => {
    const item = agenda([chute('q', jan(1))], jan(1)).porQuestao.q;
    expect(item).toEqual({
      questionId: 'q',
      situacao: 'agendada',
      data: '2027-01-02',
      acertosSeguidos: 0,
      entrouPorChute: true,
      dominadaPor: null,
    });
  });

  it('certa sem chute não entra; outra estratégia não é chute', () => {
    const t = [tentativa('q', true, jan(1), 'elimination'), certo('r', jan(1))];
    expect(agenda(t, jan(1)).porQuestao).toEqual({});
  });

  it('chute no dia marcado não conta como acerto: recomeça', () => {
    const t = [erro('q', jan(1)), certo('q', jan(2)), chute('q', jan(4))];
    expect(resumo(t, jan(4))).toEqual(['agendada', '2027-01-05', 0]);
    expect(agenda(t, jan(4)).porQuestao.q.entrouPorChute).toBe(true);
  });

  it('chute errado é erro; erro depois de um chute não fica marcado como chute', () => {
    const t = [tentativa('q', false, jan(1), 'guess'), chute('r', jan(1)), erro('r', jan(2))];
    const { porQuestao } = agenda(t, jan(2));
    expect(porQuestao.q.entrouPorChute).toBe(false);
    expect(porQuestao.r.entrouPorChute).toBe(false);
  });
});

const n = (i: number) => String(i).padStart(2, '0');
/** 43 erros de questões diferentes, q01 o mais antigo: um por minuto, no dia 1. */
const quarentaETres = () => Array.from({ length: 43 }, (_, i) => erro(`q${n(i + 1)}`, jan(1, 8, i)));
const faixa = (de: number, ate: number) => Array.from({ length: ate - de + 1 }, (_, i) => `q${n(de + i)}`);
const ids = (lista: { questionId: string }[]) => lista.map((i) => i.questionId);

describe('agendaDeErros — o que é de hoje e o corte de 20 (HIGIA-9, aceite 5)', () => {
  /** Responde hoje (dia 5) as `k` mais atrasadas, metade certas e metade erradas. */
  const refeitas = (k: number) =>
    Array.from({ length: k }, (_, i) => tentativa(`q${n(i + 1)}`, i % 2 === 0, jan(5, 9, i)));

  it('nenhum erro: listas vazias e totais 0', () => {
    expect(agenda([], jan(5))).toEqual({
      porQuestao: {},
      hoje: [],
      naFila: [],
      totais: { hoje: 0, naFila: 0, agendadas: 0, dominadas: 0 },
    });
  });

  it('43 atrasadas: 20 hoje, as mais atrasadas, e 23 na fila, na mesma ordem', () => {
    const a = agenda([...quarentaETres()].reverse(), jan(5));
    expect(ids(a.hoje)).toEqual(faixa(1, 20));
    expect(ids(a.naFila)).toEqual(faixa(21, 43));
    expect(a.totais).toEqual({ hoje: 20, naFila: 23, agendadas: 0, dominadas: 0 });
    expect(a.porQuestao.q20.situacao).toBe('hoje');
    expect(a.porQuestao.q21.situacao).toBe('na fila');
  });

  it('5 já refeitas hoje (certas e erradas): 15 hoje', () => {
    const a = agenda([...quarentaETres(), ...refeitas(5)], jan(5));
    expect(ids(a.hoje)).toEqual(faixa(6, 20));
    expect(a.totais).toEqual({ hoje: 15, naFila: 23, agendadas: 5, dominadas: 0 });
  });

  it('20 refeitas hoje: 0; com 25, nunca abaixo de 0', () => {
    const vinte = agenda([...quarentaETres(), ...refeitas(20)], jan(5));
    expect(vinte.totais).toEqual({ hoje: 0, naFila: 23, agendadas: 20, dominadas: 0 });
    expect(ids(vinte.naFila)).toEqual(faixa(21, 43));
    const vinteECinco = agenda([...quarentaETres(), ...refeitas(25)], jan(5));
    expect(vinteECinco.totais).toEqual({ hoje: 0, naFila: 18, agendadas: 25, dominadas: 0 });
  });

  it('a mesma questão respondida duas vezes hoje desconta uma só', () => {
    const a = agenda([...quarentaETres(), erro('q01', jan(5, 9)), certo('q01', jan(5, 11))], jan(5));
    expect(a.totais.hoje).toBe(19);
  });

  it('3 questões novas, fora da fila, respondidas hoje não descontam: continua 20', () => {
    const novas = [certo('novo1', jan(5, 9)), erro('novo2', jan(5, 9)), chute('novo3', jan(5, 9))];
    const a = agenda([...quarentaETres(), ...novas], jan(5));
    expect(a.totais).toEqual({ hoje: 20, naFila: 23, agendadas: 2, dominadas: 0 });
  });

  it('responder hoje uma questão agendada para depois não desconta', () => {
    const t = [...quarentaETres(), erro('z', jan(4)), certo('z', jan(5, 7)), certo('z', jan(5, 8)), erro('y', jan(5, 7)), certo('y', jan(5, 8))];
    // z estava na vez na primeira resposta de hoje (desconta 1); y entrou hoje e não estava na vez.
    expect(agenda(t, jan(5)).totais.hoje).toBe(19);
  });

  it('empate na data: quem entrou antes no ciclo atual da fila; no mesmo instante, pelo id', () => {
    const t = [erro('b', jan(1, 12)), erro('c', jan(1, 9)), erro('a', jan(1, 12)), erro('d', jan(1, 7)), erro('d', jan(1, 18))];
    expect(ids(agenda(t, jan(2)).hoje)).toEqual(['c', 'a', 'b', 'd']);
  });

  it('a data mais antiga vem antes, mesmo de quem entrou na fila depois', () => {
    // x: erro dia 1, acerto dia 2, volta dia 4. y: erro dia 2, volta dia 3.
    const t = [erro('x', jan(1)), certo('x', jan(2)), erro('y', jan(2, 11))];
    expect(ids(agenda(t, jan(6)).hoje)).toEqual(['y', 'x']);
  });
});

describe('agendaDeErros — caderno, "Dominada" (HIGIA-9, aceites 6 e 6b)', () => {
  it('resolvida à mão é dominada, com data nula', () => {
    const a = agenda([erro('q', jan(1))], jan(5), [entrada('q', true, jan(1))]);
    expect(a.porQuestao.q).toMatchObject({ situacao: 'dominada', data: null, dominadaPor: 'à mão' });
    expect(a.totais).toEqual({ hoje: 0, naFila: 0, agendadas: 0, dominadas: 1 });
    expect(a.hoje).toEqual([]);
  });

  it('erro posterior (entrada nova, não resolvida) traz a questão de volta', () => {
    const caderno = [entrada('q', false, jan(3)), entrada('q', true, jan(1))];
    const t = [erro('q', jan(1)), erro('q', jan(3))];
    expect(resumo(t, jan(5), caderno)).toEqual(['hoje', '2027-01-04', 0]);
    // A ordem em que as entradas chegam não muda quem é a mais recente.
    expect(resumo(t, jan(5), [...caderno].reverse())).toEqual(['hoje', '2027-01-04', 0]);
  });

  it('a marca não vale para erro mais novo que ela, mesmo sem a entrada nova na lista', () => {
    const t = [erro('q', jan(1)), erro('q', jan(3))];
    expect(resumo(t, jan(5), [entrada('q', true, jan(1))])).toEqual(['hoje', '2027-01-04', 0]);
  });

  it('chute posterior não desfaz a marca', () => {
    const a = agenda([erro('q', jan(1)), chute('q', jan(3))], jan(5), [entrada('q', true, jan(1))]);
    expect(a.porQuestao.q).toMatchObject({ situacao: 'dominada', dominadaPor: 'à mão' });
  });

  it('não resolvida com 3 acertos no dia certo é dominada por "3 acertos"', () => {
    const t = [erro('q', jan(1)), certo('q', jan(2)), certo('q', jan(4)), certo('q', jan(9))];
    expect(agenda(t, jan(10), [entrada('q', false, jan(1))]).porQuestao.q.dominadaPor).toBe('3 acertos');
  });

  it('por 3 acertos, à mão e pelos dois juntos: "3 acertos", "à mão", "3 acertos"', () => {
    const tresAcertos = (id: string) => [erro(id, jan(1)), certo(id, jan(2)), certo(id, jan(4)), certo(id, jan(9))];
    const a = agenda(
      [...tresAcertos('acertos'), erro('mao', jan(1)), ...tresAcertos('dois')],
      jan(10),
      [entrada('mao', true, jan(1)), entrada('dois', true, jan(1))]
    );
    expect(['acertos', 'mao', 'dois'].map((id) => a.porQuestao[id].dominadaPor)).toEqual(['3 acertos', 'à mão', '3 acertos']);
    expect(a.totais.dominadas).toBe(3);
  });

  it('refeita hoje e só depois marcada à mão ainda desconta: não passa de 20 no dia', () => {
    const t = [...quarentaETres(), certo('q01', jan(5, 9))];
    const a = agenda(t, jan(5), [entrada('q01', true, jan(1, 8, 0))]);
    expect(a.porQuestao.q01.situacao).toBe('dominada');
    expect(a.totais.hoje).toBe(19);
  });

  it('3 atrasadas entregues fora de ordem saem na ordem da data', () => {
    const t = [erro('c', jan(3)), erro('a', jan(1)), erro('b', jan(2))];
    expect(ids(agenda(t, jan(8)).hoje)).toEqual(['a', 'b', 'c']);
  });

  it('2 erros de hoje: 0 na vez hoje, 2 na vez amanhã, com o relógio do aparelho longe dos dois', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2031, 5, 15, 12, 0));
    const t = [erro('a', jan(5, 9)), erro('b', jan(5, 10))];
    expect(agenda(t, jan(5)).totais).toEqual({ hoje: 0, naFila: 0, agendadas: 2, dominadas: 0 });
    expect(agenda(t, jan(6)).totais).toEqual({ hoje: 2, naFila: 0, agendadas: 0, dominadas: 0 });
    vi.setSystemTime(new Date(2001, 0, 1));
    expect(agenda(t, jan(5)).totais.agendadas).toBe(2);
    expect(agenda(t, jan(6)).totais.hoje).toBe(2);
  });
});

describe('agendaDeErros — limites (HIGIA-9, aceite 7)', () => {
  it('erro às 23h59 e acerto às 00h01 do dia seguinte: já conta, mesmo sendo o mesmo dia em UTC', () => {
    // 10/03 23h59 e 11/03 00h01 em São Paulo; os dois são dia 11 em UTC e têm 2 minutos entre si.
    const t = [erro('q', '2027-03-11T02:59:00.000Z'), certo('q', '2027-03-11T03:01:00.000Z')];
    expect(resumo(t, em(3, 11))).toEqual(['agendada', '2027-03-13', 1]);
  });

  it('erro às 20h e acerto às 22h do mesmo dia local não conta, mesmo já sendo outro dia em UTC', () => {
    const t = [erro('q', '2027-03-10T23:00:00.000Z'), certo('q', '2027-03-11T01:00:00.000Z')];
    expect(resumo(t, em(3, 10))).toEqual(['agendada', '2027-03-11', 0]);
  });

  it('virada de mês e de ano', () => {
    const fimDoMes = [erro('q', em(1, 31))];
    expect(resumo(fimDoMes, em(1, 31))).toEqual(['agendada', '2027-02-01', 0]);
    const fimDoAno = [erro('q', new Date(2027, 11, 30, 10)), certo('q', new Date(2027, 11, 31, 10))];
    expect(resumo(fimDoAno, new Date(2027, 11, 31))).toEqual(['agendada', '2028-01-02', 1]);
  });

  it('dois acertos no mesmo dia: só o primeiro conta, em qualquer ordem de entrega', () => {
    const t = [certo('q', jan(4, 22)), certo('q', jan(4, 8)), certo('q', jan(2)), erro('q', jan(1))];
    expect(resumo(t, jan(4))).toEqual(['agendada', '2027-01-09', 2]);
  });

  it('horário inválido: tentativa ignorada', () => {
    const t = [erro('q', jan(1)), certo('q', 'lixo'), erro('r', '')];
    const a = agenda(t, jan(5));
    expect(resumo(t, jan(5))).toEqual(['hoje', '2027-01-02', 0]);
    expect(a.porQuestao.r).toBeUndefined();
  });

  it('depois do fim do dia de referência: ignorada; às 23h59 dele, vale, mesmo com o parâmetro à 00h', () => {
    const t = [erro('a', jan(5, 23, 59)), erro('b', jan(6, 0, 0))];
    const a = agenda(t, jan(5, 0, 0));
    expect(Object.keys(a.porQuestao)).toEqual(['a']);
    expect(a.porQuestao.a.data).toBe('2027-01-06');
  });

  it('questão fora do ar fica fora de tudo, inclusive do desconto de hoje', () => {
    const t = [...quarentaETres(), erro('fora', jan(1)), certo('fora', jan(5))];
    const a = agenda(t, jan(5), [entrada('fora', true, jan(1))], questoesDe(quarentaETres()));
    expect(a.porQuestao.fora).toBeUndefined();
    expect(a.totais).toEqual({ hoje: 20, naFila: 23, agendadas: 0, dominadas: 0 });
  });

  it('mesmo horário em duas tentativas: o erro vence, em qualquer ordem', () => {
    const doisNoMesmoInstante = [chute('q', jan(3)), erro('q', jan(3))];
    for (const t of [doisNoMesmoInstante, [...doisNoMesmoInstante].reverse()]) {
      expect(agenda(t, jan(3)).porQuestao.q).toMatchObject({ data: '2027-01-04', acertosSeguidos: 0, entrouPorChute: false });
    }
    // No dia marcado, o acerto no mesmo instante de um erro não sobra como progresso.
    const noDiaMarcado = [erro('q', jan(1)), erro('q', jan(2)), certo('q', jan(2))];
    for (const t of [noDiaMarcado, [...noDiaMarcado].reverse()]) {
      expect(resumo(t, jan(2))).toEqual(['agendada', '2027-01-03', 0]);
    }
  });
});

describe('primeirasTentativas — a resposta que o acerto conta (HIGIA-9, R6)', () => {
  it('a mais antiga de cada questão; no mesmo instante, o erro; data inválida fica de fora', () => {
    const t = [certo('a', jan(2)), erro('a', jan(1)), certo('b', jan(1)), erro('b', jan(1)), erro('c', 'lixo'), certo('c', jan(3))];
    for (const lista of [t, [...t].reverse()]) {
      const primeiras = primeirasTentativas(lista);
      expect(['a', 'b', 'c'].map((id) => primeiras[id].isCorrect)).toEqual([false, false, true]);
    }
  });
});
