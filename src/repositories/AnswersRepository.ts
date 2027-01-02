import { QuestionAnswerRecord, QuestionAttemptSummary, QuestionReviewResult, Question } from '../types';
import { StorageService, getStorageUser } from '../services/storage';
import { SupabaseAnswersRepository } from './SupabaseAnswersRepository';
import { mapQuestionReviewPayload } from './questionReviewMapper';
import { enqueueAndTryTracked, failedForGood, getOps, subscribe } from '../services/syncQueue';
import type { SyncErrorKind } from '../services/syncQueue';
import { QuestionAttemptOpPayload } from '../services/syncHandlers';

import { isSupabaseConfigured } from '../lib/supabaseClient';

/** A resposta a gravar. `simuladoId` é o `config.id` da sessão e fica só na fila (HIGIA-16c). */
export type AnswerToRecord = QuestionAnswerRecord & { simuladoId?: string };

export interface AnswersRepository {
  getAnswers(): Promise<Record<string, QuestionAnswerRecord>>;
  /** Todas as tentativas do usuário (PAINEL-2), mais novas primeiro, com a estratégia de cada uma: o acerto pela primeira resposta, a evolução ao longo do tempo e a agenda dos erros precisam de todas, não só da última por questão. */
  getAttempts(): Promise<QuestionAttemptSummary[]>;
  recordAnswer(record: AnswerToRecord): Promise<QuestionAnswerSubmission>;
  subscribeToCorrection(clientOpId: string, listener: (outcome: QuestionCorrectionOutcome) => void): () => void;
}

export type QuestionCorrectionOutcome =
  | { status: 'confirmed'; review: QuestionReviewResult }
  | { status: 'failed'; errorKind: SyncErrorKind };

export type QuestionAnswerSubmission =
  | { status: 'confirmed'; review: QuestionReviewResult; clientOpId?: string; serverClientOpId?: string }
  | { status: 'pending'; clientOpId: string; serverClientOpId?: string }
  | { status: 'failed'; clientOpId: string; serverClientOpId?: string; errorKind: SyncErrorKind };

class LocalStorageAnswersRepository implements AnswersRepository {
  async getAnswers(): Promise<Record<string, QuestionAnswerRecord>> {
    return StorageService.getAnswers();
  }
  // Sem Supabase o armazenamento local só guarda a resposta mais recente de cada questão.
  async getAttempts(): Promise<QuestionAttemptSummary[]> {
    return Object.values(StorageService.getAnswers()).map((a) => ({
      questionId: a.questionId,
      isCorrect: a.isCorrect,
      timestamp: a.timestamp,
      answerStrategy: a.answerStrategy,
    }));
  }
  async recordAnswer({ simuladoId: _simuladoId, ...record }: AnswerToRecord): Promise<QuestionAnswerSubmission> {
    const question: Question | undefined = StorageService.getQuestions().find(
      (q) => q.id === record.questionId
    );
    const options = question?.options ?? [];
    const correct = options.find((o) => o.isCorrect);
    const isCorrect = correct?.letter === record.selectedOption;
    StorageService.recordAnswer({
      ...record,
      isCorrect,
      errorReason: isCorrect ? undefined : record.errorReason,
    });
    return { status: 'confirmed', review: {
      isCorrect,
      correctOptionId: correct?.letter ?? '',
      generalCommentary: question?.generalCommentary ?? '',
      highYieldSummary: question?.highYieldSummary ?? '',
      options: options.map((o) => ({
        optionId: o.letter,
        letter: o.letter,
        isCorrect: o.isCorrect,
        explanation: o.explanation,
      })),
      references: [], // LocalStorage não tem sources/question_references — não inventar.
    } };
  }

  subscribeToCorrection(): () => void {
    return () => undefined;
  }
}

// Leitura (45-G, D-2): com Supabase configurado, só do servidor. A falha sobe
// para a tela, que diz "sem conexão" — nunca cai numa cópia local vazia ou velha.
class ResilientAnswersRepository implements AnswersRepository {
  private supa = new SupabaseAnswersRepository();
  private local = new LocalStorageAnswersRepository();

  async getAnswers(): Promise<Record<string, QuestionAnswerRecord>> {
    if (!isSupabaseConfigured) return this.local.getAnswers();
    return this.supa.getAnswers();
  }

  async getAttempts(): Promise<QuestionAttemptSummary[]> {
    if (!isSupabaseConfigured) return this.local.getAttempts();
    return this.supa.getAttempts();
  }

  async recordAnswer(record: AnswerToRecord): Promise<QuestionAnswerSubmission> {
    const userId = getStorageUser();
    if (isSupabaseConfigured && userId) {
      const payload: QuestionAttemptOpPayload = {
        questionId: record.questionId,
        selectedOption: record.selectedOption,
        timeSpentSeconds: record.timeSpentSeconds,
        errorReason: record.errorReason,
        userNotes: record.userNotes,
        answerMode: record.answerMode,
        answerStrategy: record.answerStrategy,
        timestamp: record.timestamp,
        simuladoId: record.simuladoId,
      };
      const { op, result } = await enqueueAndTryTracked(userId, 'question_attempt', payload);
      if (result) {
        return {
          status: 'confirmed',
          clientOpId: op.id,
          serverClientOpId: op.clientOpId,
          review: mapQuestionReviewPayload(result as Parameters<typeof mapQuestionReviewPayload>[0]),
        };
      }
      // Falha que a fila ainda reenvia (rede, sessão expirada) é pendente: soltar
      // a questão aqui deixaria a pessoa gravar uma segunda tentativa.
      if (failedForGood(op)) {
        return {
          status: 'failed',
          clientOpId: op.id,
          serverClientOpId: op.clientOpId,
          errorKind: op.lastError?.kind ?? 'unknown',
        };
      }
      // A fila já persistiu payload + client_op_id. Não gravamos um
      // `isCorrect=false` provisório no cache: isso contaminava estatísticas,
      // caderno de erros e flashcards antes de existir correção do servidor.
      return { status: 'pending', clientOpId: op.id, serverClientOpId: op.clientOpId };
    }
    return this.local.recordAnswer(record);
  }

  subscribeToCorrection(clientOpId: string, listener: (outcome: QuestionCorrectionOutcome) => void): () => void {
    const userId = getStorageUser();
    if (!userId) return () => undefined;
    let delivered = false;
    const deliverIfReady = () => {
      if (delivered) return;
      const op = getOps(userId).find((candidate) => candidate.id === clientOpId);
      if (op?.state === 'synced') {
        delivered = true;
        if (op.result) {
          listener({
            status: 'confirmed',
            review: mapQuestionReviewPayload(op.result as Parameters<typeof mapQuestionReviewPayload>[0]),
          });
        } else {
          listener({ status: 'failed', errorKind: 'unknown' });
        }
      } else if (op && failedForGood(op)) {
        delivered = true;
        listener({ status: 'failed', errorKind: op.lastError?.kind ?? 'unknown' });
      }
    };
    const unsubscribe = subscribe(userId, deliverIfReady);
    deliverIfReady();
    return unsubscribe;
  }
}

export const answersRepository: AnswersRepository = new ResilientAnswersRepository();
