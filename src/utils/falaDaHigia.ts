import type { Discipline, Question, QuestionAttemptSummary } from '../types';
import { diaLocal } from './diaLocal';
import { textoDaQuestao } from './errosDoCaderno';

// HIGIA-10b — o que a Hígia diz, e quando. Só escolhas e textos: nada aqui lê repositório nem relógio; quem
// chama entrega o que já leu e o dia de hoje (AAAA-MM-DD do calendário do aparelho).

export const PRIMEIRA_VEZ = 'Oi, sou a Hígia. Responda uma questão e eu acompanho.';
export const QUE_BOM_TE_VER = 'Que bom te ver.';
export const RECUPERADA = 'Essa você errava. Hoje, não.';
const FOI_PARA_O_CADERNO = 'Foi para o seu caderno.';
const DIAS_PARA_SAUDAR = 7;
const SEQUENCIA_DA_FALA = 10;

export type ReacaoDaHigia = 'recebendo' | 'comemorando' | 'consolando' | 'explicando';

export interface Fala {
  reacao: ReacaoDaHigia;
  texto: string;
}

interface Disciplina {
  id: string;
  nome: string;
}

/**
 * A disciplina com mais itens; no empate, a de maior `desempate` e, ainda empatadas, a primeira em ordem
 * alfabética. Disciplina sem nome na lista não conta: passa a vez para a seguinte.
 */
function disciplinaComMais(
  itens: { disciplineId: string; desempate: number }[],
  disciplines: Discipline[]
): Disciplina | null {
  const conta = new Map<string, { quantas: number; desempate: number }>();
  for (const { disciplineId, desempate } of itens) {
    const atual = conta.get(disciplineId) ?? { quantas: 0, desempate: 0 };
    conta.set(disciplineId, { quantas: atual.quantas + 1, desempate: Math.max(atual.desempate, desempate) });
  }
  const ordenadas = [...conta]
    .flatMap(([id, dados]) => {
      const nome = disciplines.find((d) => d.id === id)?.name?.trim();
      return nome ? [{ id, nome, ...dados }] : [];
    })
    .sort((a, b) => b.quantas - a.quantas || b.desempate - a.desempate || a.nome.localeCompare(b.nome, 'pt-BR'));
  return ordenadas[0] ?? null;
}

/** De um dia (AAAA-MM-DD) a outro, pelo calendário, sem contar horas. */
const diasEntre = (de: string, ate: string) => Math.round((Date.parse(ate) - Date.parse(de)) / 86_400_000);

export interface FalaDoInicio extends Fala {
  /** Em que cartão ela aparece. */
  onde: 'questoes' | 'erros';
  /** A disciplina que a fala sugeriu: o caderno abre filtrado nela. */
  disciplinaId?: string;
}

interface DadosDoInicio {
  /** As de hoje: a mesma lista que dá o número de "Erros para revisar" (`revisaoDoDia`). */
  hoje: { questionId: string }[];
  /** O histórico só das questões de residência. */
  tentativas: QuestionAttemptSummary[];
  /** As questões de residência no ar. */
  questions: Question[];
  disciplines: Discipline[];
  dia: string;
}

export function falaDoInicio({ hoje, tentativas, questions, disciplines, dia }: DadosDoInicio): FalaDoInicio | null {
  if (tentativas.length === 0) {
    return questions.length === 0 ? null : { onde: 'questoes', reacao: 'recebendo', texto: PRIMEIRA_VEZ };
  }
  const ultima = diaLocal(new Date(Math.max(...tentativas.map((t) => Date.parse(t.timestamp) || 0))));
  const saudar = diasEntre(ultima, dia) >= DIAS_PARA_SAUDAR;
  if (hoje.length === 0) return saudar ? { onde: 'questoes', reacao: 'recebendo', texto: QUE_BOM_TE_VER } : null;

  const itens = hoje.flatMap(({ questionId }) => {
    const question = questions.find((q) => q.id === questionId);
    if (!question) return [];
    // A resposta mais recente que errou ou foi no chute.
    const quando = tentativas
      .filter((t) => t.questionId === questionId && (!t.isCorrect || t.answerStrategy === 'guess'))
      .map((t) => Date.parse(t.timestamp) || 0);
    return [{ disciplineId: question.disciplineId, desempate: Math.max(0, ...quando) }];
  });
  const sugerida = disciplinaComMais(itens, disciplines);
  if (!sugerida) return saudar ? { onde: 'erros', reacao: 'recebendo', texto: QUE_BOM_TE_VER } : null;
  const pergunta = `Começamos por ${sugerida.nome}?`;
  return {
    onde: 'erros',
    reacao: 'recebendo',
    texto: saudar ? `${QUE_BOM_TE_VER} ${pergunta}` : pergunta,
    disciplinaId: sugerida.id,
  };
}

/** Depois de um erro: só promete o comentário quando alguém escreveu um. */
export function falaDoErro(comentario: string | undefined): Fala {
  return {
    reacao: 'consolando',
    texto: textoDaQuestao(comentario) ? `${FOI_PARA_O_CADERNO} O comentário explica.` : FOI_PARA_O_CADERNO,
  };
}

interface DadosDoAcerto {
  questionId: string;
  /** Acertos seguidos na disciplina, contando o de agora; 0 quando não se sabe. */
  sequencia: number;
  disciplina: string | undefined;
  /** O histórico já com a resposta de agora; vazio quando não se leu. */
  tentativas: QuestionAttemptSummary[];
  noChute: boolean;
}

/** As 10 seguidas vencem a recuperada; qualquer outro acerto fica sem fala. */
export function falaDoAcerto({ questionId, sequencia, disciplina, tentativas, noChute }: DadosDoAcerto): Fala | null {
  if (sequencia > 0 && sequencia % SEQUENCIA_DA_FALA === 0) {
    const nome = disciplina?.trim();
    return { reacao: 'comemorando', texto: nome ? `${sequencia} seguidas em ${nome}!` : `${sequencia} seguidas!` };
  }
  if (noChute) return null;
  // A mais recente é a resposta de agora, nunca pelo relógio do aparelho (HIGIA-11b); vale a anterior a ela.
  const anterior = tentativas
    .filter((t) => t.questionId === questionId)
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))[1];
  return anterior && !anterior.isCorrect ? { reacao: 'comemorando', texto: RECUPERADA } : null;
}

/**
 * O fim do simulado, com a nota na tela e todas as respondidas já corrigidas. `erradas` vem na ordem das
 * questões: no empate vale a disciplina do último erro.
 */
export function falaDoSimulado(erradas: Pick<Question, 'disciplineId'>[], disciplines: Discipline[]): Fala {
  const pediu = disciplinaComMais(
    erradas.map((q, ordem) => ({ disciplineId: q.disciplineId, desempate: ordem })),
    disciplines
  );
  return {
    reacao: 'explicando',
    texto: pediu ? `Simulado feito! O que mais pediu revisão foi ${pediu.nome}.` : 'Simulado feito!',
  };
}
