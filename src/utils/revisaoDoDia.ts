import type { ErrorLogItem, Question, QuestionAttemptSummary } from '../types';
import { agendaDeErros, type AgendaDeErros, type QuestaoNaAgenda } from './agendaDeErros';
import { diaLocal } from './diaLocal';

// HIGIA-11b — o que o Início, o caderno de erros, a revisão do dia e o cartão da questão dizem sobre quando um
// erro volta. Nenhuma conta mora aqui: situação, data, ordem e total vêm de `agendaDeErros`; este arquivo só
// tira da vez o que ainda espera correção neste aparelho e escreve os textos.
// Os dias são AAAA-MM-DD do calendário do aparelho (`diaLocal`), e o de hoje vem de quem chama.

export interface DadosDaAgenda {
  tentativas: QuestionAttemptSummary[];
  questions: Pick<Question, 'id'>[];
  caderno: ErrorLogItem[];
}

const comoData = (dia: string) => new Date(`${dia}T12:00:00`);
/** De um dia a outro; negativo se o segundo já passou. */
const diasEntre = (de: string, ate: string) => Math.round((Date.parse(ate) - Date.parse(de)) / 86_400_000);
const diaEMes = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;

export interface RevisaoDoDia {
  agenda: AgendaDeErros;
  /** As que se pode refazer hoje. */
  hoje: QuestaoNaAgenda[];
  /** As que passaram do limite do dia. */
  naFila: QuestaoNaAgenda[];
}

/**
 * A agenda do dia, já sem as que têm resposta por corrigir neste aparelho (`aguardando`). Elas saem depois do
 * corte do dia, e a vaga não é reposta: já foram refeitas.
 */
export function revisaoDoDia(dados: DadosDaAgenda, dia: string, aguardando: string[]): RevisaoDoDia {
  const agenda = agendaDeErros(dados.tentativas, dados.questions, dados.caderno, comoData(dia));
  const livre = (item: QuestaoNaAgenda) => !aguardando.includes(item.questionId);
  return { agenda, hoje: agenda.hoje.filter(livre), naFila: agenda.naFila.filter(livre) };
}

/** Todos os erros, na ordem da tela: hoje, na fila, agendadas pela data mais próxima e, no fim, as dominadas. */
export function todosOsErros(agenda: AgendaDeErros): QuestaoNaAgenda[] {
  const resto = Object.values(agenda.porQuestao).sort((a, b) => a.questionId.localeCompare(b.questionId));
  return [
    ...agenda.hoje,
    ...agenda.naFila,
    ...resto.filter((i) => i.situacao === 'agendada').sort((a, b) => a.data!.localeCompare(b.data!)),
    ...resto.filter((i) => i.situacao === 'dominada'),
  ];
}

/**
 * "Próxima revisão: amanhã, 3 questões.", ou nulo sem data nenhuma. Com questão na fila é amanhã; senão, a data
 * agendada mais próxima. A quantidade é a que a agenda dá naquele dia, sem contar as que esperam correção.
 */
export function textoDaProximaRevisao(dados: DadosDaAgenda, dia: string, aguardando: string[]): string | null {
  const { agenda, naFila } = revisaoDoDia(dados, dia, aguardando);
  const datas = Object.values(agenda.porQuestao)
    .filter((i) => i.situacao === 'agendada' && !aguardando.includes(i.questionId))
    .map((i) => i.data!)
    .sort();
  const amanha = new Date(comoData(dia).setDate(comoData(dia).getDate() + 1));
  const quando = naFila.length > 0 ? diaLocal(amanha) : datas[0];
  if (!quando) return null;

  const semAsPendentes = { ...dados, questions: dados.questions.filter((q) => !aguardando.includes(q.id)) };
  const n = revisaoDoDia(semAsPendentes, quando, []).hoje.length;
  const dias = diasEntre(dia, quando);
  return `Próxima revisão: ${dias === 1 ? 'amanhã' : `em ${dias} dias`}, ${n} ${n === 1 ? 'questão' : 'questões'}.`;
}

/** Quando a questão volta, na linha da lista. */
export function quandoVolta(item: QuestaoNaAgenda, dia: string, aguardando: boolean): string {
  if (aguardando) return 'Aguardando correção';
  if (item.situacao === 'hoje') return 'Hoje';
  if (item.situacao === 'na fila') return 'Na fila';
  if (item.situacao === 'dominada') return 'Dominada';
  const dias = diasEntre(dia, item.data!);
  return dias === 1 ? 'Amanhã' : `Em ${dias} dias`;
}

/** O mesmo, por extenso, no erro aberto. */
export function quandoVoltaPorExtenso(item: QuestaoNaAgenda, dia: string, aguardando: boolean): string {
  if (aguardando) return 'Aguardando correção';
  if (item.situacao === 'na fila') return 'Na fila de revisão';
  if (item.dominadaPor === 'à mão') return 'Dominada por você';
  if (item.situacao === 'dominada') return 'Dominada: você acertou 3 vezes no dia certo.';
  return `Volta ${quandoVolta(item, dia, false).toLowerCase()}`;
}

/** Errar, ou acertar no chute, põe a questão na vez do dia seguinte. */
export const VOLTA_AMANHA = 'Ela volta a partir de amanhã.';

/**
 * O que dizer depois de um acerto: compara a agenda sem a tentativa mais recente da questão, que é a resposta
 * dada agora, e com ela. Nulo quando não há o que dizer. `tentativas` e `caderno` são os relidos do servidor.
 */
export function linhaDepoisDoAcerto(
  questionId: string,
  tentativas: QuestionAttemptSummary[],
  caderno: ErrorLogItem[],
  noChute: boolean,
  dia: string
): string | null {
  const daQuestao = tentativas
    .filter((t) => t.questionId === questionId)
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  const naAgenda = (lista: QuestionAttemptSummary[]) =>
    agendaDeErros(lista, [{ id: questionId }], caderno, comoData(dia)).porQuestao[questionId];
  const depois = naAgenda(daQuestao);
  if (noChute) return depois?.situacao === 'dominada' ? null : VOLTA_AMANHA;

  const antes = naAgenda(daQuestao.slice(1));
  if (!antes || antes.situacao === 'dominada' || !depois) return null;
  const respondidaEm = diaLocal(daQuestao[0].timestamp);
  // O relógio do servidor já virou o dia e o do aparelho não: a agenda de hoje ainda não conta esta resposta.
  if (respondidaEm > dia) return null;
  if (depois.acertosSeguidos === antes.acertosSeguidos) {
    return depois.data && `Ainda não era o dia dela: continua marcada para ${diaEMes(depois.data)}.`;
  }
  if (depois.acertosSeguidos < antes.acertosSeguidos) return null;
  if (!depois.data) return 'Dominada: saiu da fila.';
  return `Ela volta a partir de ${diaEMes(depois.data)}, daqui a ${diasEntre(respondidaEm, depois.data)} dias.`;
}

const chave = (t: QuestionAttemptSummary) => `${t.questionId}|${t.timestamp}`;

/** As de `agora` que não estavam na leitura do começo. Nunca pelo relógio: o horário é o do servidor. */
export function tentativasNovas(comeco: QuestionAttemptSummary[], agora: QuestionAttemptSummary[]) {
  const antigas = new Set(comeco.map(chave));
  return agora.filter((t) => !antigas.has(chave(t)));
}
