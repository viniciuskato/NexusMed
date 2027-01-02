import { exigirLinhaAtualizada } from './linhaAtualizada';
import { ErrorLogItem, MotivoDoErro } from '../types';
import { supabase } from '../lib/supabaseClient';
import { ErrorNotebookRepository } from './ErrorNotebookRepository';
import { fetchAllRows, fetchAllRowsByIds } from './supabasePaging';

// ============================================================================
// Fase 4-5 wiring — Supabase-backed ErrorNotebookRepository
// ============================================================================
//
// `ErrorNotebookRepository` foi convertida para assíncrona e esta classe
// passou a declarar `implements ErrorNotebookRepository` e a ser o singleton
// `errorNotebookRepository` consumido pelo app.
//
// Mapeamento de campos (frontend <-> banco):
//
// ErrorLogItem <-> error_notebook (+ question_options para as letras)
//   id <-> id | questionId <-> question_id | timestamp <-> created_at
//   errorReason <-> error_reason | userNotes <-> user_notes
//   resolved <-> resolved | informedReason <-> informed_reason
//   selectedOption/correctOption (letras) <-> resolvidas via
//     question_options.letter a partir de selected_option_id/correct_option_id
//     (error_notebook guarda uuids, não letras).
//
// LACUNAS / DECISÕES CONHECIDAS:
//  - INSERT em error_notebook está revogado de `authenticated` de propósito:
//    a única forma de uma linha existir é a RPC `submit_question_attempt`
//    (ver SupabaseAnswersRepository.ts). Esta classe nunca insere.
//  - UPDATE está restrito por GRANT de coluna a `resolved`, `user_notes`
//    (rls_policies.sql linha ~907) e `informed_reason` (migration da HIGIA-8) —
//    correct_option_id nunca pode ser alterado pelo cliente. `updateErrorLog` só
//    envia as duas primeiras; `setInformedReason`, só a terceira.
// ============================================================================

interface ErrorNotebookRow {
  id: string;
  question_id: string;
  created_at: string;
  error_reason: ErrorLogItem['errorReason'];
  user_notes: string;
  resolved: boolean;
  informed_reason: MotivoDoErro | null;
  selected_option_id: string;
  correct_option_id: string;
}

// O motivo que o servidor aceitou nesta aba (HIGIA-12a), dito em qualquer tela: a leitura pedida antes do aceite
// ainda traz o valor velho e não o cobre; quem já está com a lista na tela é avisado.
type OuvinteDoMotivo = (entradaId: string, informedReason: MotivoDoErro | null) => void;
let aceites = 0;
const aceitos = new Map<string, { ordem: number; informedReason: MotivoDoErro | null }>();
const ouvintes = new Set<OuvinteDoMotivo>();

export function aoAceitarMotivo(ouvinte: OuvinteDoMotivo): () => void {
  ouvintes.add(ouvinte);
  return () => void ouvintes.delete(ouvinte);
}

export class SupabaseErrorNotebookRepository implements ErrorNotebookRepository {
  async getErrorLogs(): Promise<ErrorLogItem[]> {
    const aceitesAoPedir = aceites;
    // Leitura completa (45-C): com o corte em 1000 linhas, o caderno perdia
    // os erros mais antigos sem aviso.
    const rows = await fetchAllRows<ErrorNotebookRow>((from, to) =>
      supabase
        .from('error_notebook')
        .select(
          'id, question_id, created_at, error_reason, informed_reason, user_notes, resolved, selected_option_id, correct_option_id'
        )
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, to)
    );
    if (rows.length === 0) return [];

    // Duas alternativas por erro: em lotes, para a URL não estourar.
    const optionIds = Array.from(new Set(rows.flatMap((r) => [r.selected_option_id, r.correct_option_id])));
    const options = await fetchAllRowsByIds<{ id: string; letter: string }>(optionIds, (chunk, from, to) =>
      supabase.from('question_options').select('id, letter').in('id', chunk).order('id', { ascending: true }).range(from, to)
    );

    const letterById = new Map(options.map((o) => [o.id, o.letter]));

    const motivoDe = (r: ErrorNotebookRow) => {
      const aceito = aceitos.get(r.id);
      return aceito && aceito.ordem > aceitesAoPedir ? aceito.informedReason : r.informed_reason ?? null;
    };

    return rows.map((r) => ({
      id: r.id,
      questionId: r.question_id,
      timestamp: r.created_at,
      selectedOption: letterById.get(r.selected_option_id) ?? '',
      correctOption: letterById.get(r.correct_option_id) ?? '',
      errorReason: r.error_reason,
      userNotes: r.user_notes,
      resolved: r.resolved,
      informedReason: motivoDe(r),
    }));
  }

  /** Na entrada mais recente da questão, e só nesta coluna: anotação e "dominada" nunca vão junto (HIGIA-12a). */
  async setInformedReason(questionId: string, informedReason: MotivoDoErro | null): Promise<void> {
    const ultima = await supabase
      .from('error_notebook')
      .select('id')
      .eq('question_id', questionId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(1);
    if (ultima.error) throw ultima.error;
    exigirLinhaAtualizada(ultima.data, 'Caderno de erros');
    const entradaId: string = ultima.data![0].id;
    const { data, error } = await supabase
      .from('error_notebook')
      .update({ informed_reason: informedReason })
      .eq('id', entradaId)
      .select('id');
    if (error) throw error;
    exigirLinhaAtualizada(data, 'Caderno de erros');
    aceitos.set(entradaId, { ordem: ++aceites, informedReason });
    ouvintes.forEach((ouvinte) => ouvinte(entradaId, informedReason));
  }

  async updateErrorLog(errorItem: ErrorLogItem): Promise<void> {
    const { data, error } = await supabase
      .from('error_notebook')
      .update({ resolved: errorItem.resolved, user_notes: errorItem.userNotes })
      .eq('id', errorItem.id)
      .select('id');
    if (error) throw error;
    exigirLinhaAtualizada(data, 'Caderno de erros');
  }
}

export const supabaseErrorNotebookRepository = new SupabaseErrorNotebookRepository();
