import type { ErrorLogItem } from '../types';
import { DEFAULT_GENERAL_COMMENTARY, DEFAULT_HIGH_YIELD_SUMMARY } from './questionsImport';

// O que o Caderno de Erros diz de cada questão: uma regra só para a tela, a contagem e a exportação.

/**
 * Comentário ou resumo da questão. O texto que a importação põe no lugar do que faltou não é da questão:
 * conta como vazio.
 */
export function textoDaQuestao(texto: string | undefined): string {
  const limpo = texto?.trim() ?? '';
  return limpo === DEFAULT_GENERAL_COMMENTARY || limpo === DEFAULT_HIGH_YIELD_SUMMARY ? '' : limpo;
}

/** A anotação de uma questão no caderno: o texto que vale e as entradas que têm algum. */
export interface AnotacaoDaQuestao {
  /** A não vazia mais recente. */
  texto: string;
  /** Da mais nova para a mais velha. Apagar a anotação é esvaziar todas: a que sobrasse voltaria à tela. */
  entradas: ErrorLogItem[];
}

/**
 * As anotações por questão (HIGIA-11a). Cada erro novo cria uma entrada sem anotação, então a mais recente não
 * basta. Só espaços conta como vazio; questão sem anotação não aparece. A lista vem da mais nova para a mais velha.
 */
export function anotacoesPorQuestao(errorLogs: ErrorLogItem[]): Record<string, AnotacaoDaQuestao> {
  const porQuestao: Record<string, AnotacaoDaQuestao> = {};
  for (const log of errorLogs) {
    if (!log.userNotes?.trim()) continue;
    const anotacao = (porQuestao[log.questionId] ??= { texto: log.userNotes, entradas: [] });
    anotacao.entradas.push(log);
  }
  return porQuestao;
}
