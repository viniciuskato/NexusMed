import type { ErrorLogItem, Question, QuestionAttemptSummary } from '../types';
import { diaLocal } from './diaLocal';

// HIGIA-9 — a agenda dos erros: para cada questão errada (ou acertada no chute), quando ela volta e se
// já foi dominada. Tudo sai do que já está gravado: o histórico de tentativas, as questões no ar e o
// caderno de erros. Os dias são os do calendário local, e o dia de referência vem de quem chama (a
// função nunca lê o relógio do aparelho).

/** Dias até voltar depois do 1º e do 2º acerto no dia certo; o acerto seguinte tira da fila. */
const DIAS_APOS_ACERTO = [2, 5];
const ACERTOS_PARA_DOMINAR = DIAS_APOS_ACERTO.length + 1;
/** Quantas questões, no máximo, ficam na vez num dia. */
const LIMITE_POR_DIA = 20;

export type SituacaoNaAgenda = 'hoje' | 'na fila' | 'agendada' | 'dominada';
export type MotivoDaDominada = '3 acertos' | 'à mão';

export interface QuestaoNaAgenda {
  questionId: string;
  situacao: SituacaoNaAgenda;
  /** Dia em que volta (AAAA-MM-DD, calendário local); nulo na dominada. */
  data: string | null;
  /** Acertos no dia certo desde o último erro ou chute. */
  acertosSeguidos: number;
  /** O que a pôs na fila por último foi um acerto no chute. */
  entrouPorChute: boolean;
  /** Nulo se não está dominada. */
  dominadaPor: MotivoDaDominada | null;
}

export interface AgendaDeErros {
  /** Só as questões que estão na agenda: as outras não têm entrada. */
  porQuestao: Record<string, QuestaoNaAgenda>;
  /** As de hoje, da data mais antiga para a mais nova. */
  hoje: QuestaoNaAgenda[];
  /** Vencidas que passaram do limite do dia, na mesma ordem. */
  naFila: QuestaoNaAgenda[];
  totais: { hoje: number; naFila: number; agendadas: number; dominadas: number };
}

/** O trecho atual da questão na fila: começa no último erro ou chute. */
interface Ciclo {
  entrouEm: number;
  porChute: boolean;
  acertos: number;
  /** Nulo depois do último acerto: saiu da fila. */
  data: string | null;
}

const diaMais = (quando: Date, dias: number) =>
  diaLocal(new Date(quando.getFullYear(), quando.getMonth(), quando.getDate() + dias));

export function agendaDeErros(
  tentativas: QuestionAttemptSummary[],
  questions: Pick<Question, 'id'>[],
  entradasDoCaderno: ErrorLogItem[],
  dia: Date
): AgendaDeErros {
  const diaDeReferencia = diaLocal(dia);
  const noAr = new Set(questions.map((q) => q.id));

  // Em ordem de tempo; no mesmo instante o erro fica por último, para valer.
  const historico = tentativas
    .map((tentativa) => {
      const quando = new Date(tentativa.timestamp);
      return { ...tentativa, quando, dia: diaLocal(quando) };
    })
    .filter((t) => noAr.has(t.questionId) && t.dia !== '' && t.dia <= diaDeReferencia)
    .sort((a, b) => a.quando.getTime() - b.quando.getTime() || Number(b.isCorrect) - Number(a.isCorrect));

  const ciclos = new Map<string, Ciclo>();
  const ultimoErro = new Map<string, number>();
  const refeitasNoDia = new Set<string>();
  for (const t of historico) {
    const ciclo = ciclos.get(t.questionId);
    const naVez = ciclo !== undefined && ciclo.data !== null && t.dia >= ciclo.data;
    if (naVez && t.dia === diaDeReferencia) refeitasNoDia.add(t.questionId);
    if (!t.isCorrect) ultimoErro.set(t.questionId, t.quando.getTime());

    if (!t.isCorrect || t.answerStrategy === 'guess') {
      ciclos.set(t.questionId, { entrouEm: t.quando.getTime(), porChute: t.isCorrect, acertos: 0, data: diaMais(t.quando, 1) });
    } else if (naVez) {
      const acertos = ciclo.acertos + 1;
      const data = acertos < ACERTOS_PARA_DOMINAR ? diaMais(t.quando, DIAS_APOS_ACERTO[acertos - 1]) : null;
      ciclos.set(t.questionId, { ...ciclo, acertos, data });
    }
  }

  // "Dominada" à mão: vale a entrada mais recente do caderno, e só até um erro mais novo que ela
  // (a entrada e a tentativa do mesmo erro têm o mesmo horário).
  const entradas = new Map<string, { resolved: boolean; quando: number }>();
  for (const entrada of entradasDoCaderno) {
    if (!noAr.has(entrada.questionId)) continue;
    const quando = Date.parse(entrada.timestamp) || 0;
    const atual = entradas.get(entrada.questionId);
    if (!atual || quando > atual.quando) entradas.set(entrada.questionId, { resolved: entrada.resolved, quando });
  }
  const marcadasAMao = new Set<string>();
  for (const [questionId, entrada] of entradas) {
    if (entrada.resolved && (ultimoErro.get(questionId) ?? 0) <= entrada.quando) marcadasAMao.add(questionId);
  }

  const porQuestao: Record<string, QuestaoNaAgenda> = {};
  const vencidas: { item: QuestaoNaAgenda; data: string; entrouEm: number }[] = [];
  const totais = { hoje: 0, naFila: 0, agendadas: 0, dominadas: 0 };
  for (const questionId of new Set([...ciclos.keys(), ...marcadasAMao])) {
    const ciclo = ciclos.get(questionId);
    const dominadaPor: MotivoDaDominada | null =
      ciclo?.data === null ? '3 acertos' : marcadasAMao.has(questionId) ? 'à mão' : null;
    const data = dominadaPor ? null : (ciclo?.data ?? null);
    const item: QuestaoNaAgenda = {
      questionId,
      situacao: data === null ? 'dominada' : data > diaDeReferencia ? 'agendada' : 'hoje',
      data,
      acertosSeguidos: ciclo?.acertos ?? 0,
      entrouPorChute: ciclo?.porChute ?? false,
      dominadaPor,
    };
    porQuestao[questionId] = item;
    if (item.situacao === 'dominada') totais.dominadas += 1;
    else if (item.situacao === 'agendada') totais.agendadas += 1;
    else vencidas.push({ item, data: data!, entrouEm: ciclo!.entrouEm });
  }

  vencidas.sort(
    (a, b) => a.data.localeCompare(b.data) || a.entrouEm - b.entrouEm || a.item.questionId.localeCompare(b.item.questionId)
  );
  const corte = Math.max(0, LIMITE_POR_DIA - refeitasNoDia.size);
  const hoje = vencidas.slice(0, corte).map((v) => v.item);
  const naFila = vencidas.slice(corte).map((v) => v.item);
  for (const item of naFila) item.situacao = 'na fila';
  totais.hoje = hoje.length;
  totais.naFila = naFila.length;

  return { porQuestao, hoje, naFila, totais };
}
