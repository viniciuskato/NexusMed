import { SimuladoSessionData } from '../types';
import { StorageService, getStorageUser } from '../services/storage';
import { SupabaseSimuladosRepository } from './SupabaseSimuladosRepository';
import { isSupabaseConfigured } from '../lib/supabaseClient';
import { enqueue, enqueueAndTryTracked, failedForGood, getOps, subscribe } from '../services/syncQueue';
import type { SyncErrorKind } from '../services/syncQueue';
import { SimuladoSaveOpPayload } from '../services/syncHandlers';

export interface SimuladosRepository {
  getSimulados(): Promise<SimuladoSessionData[]>;
  /** `owner` é a conta de quem respondeu; sem ele, vale a conta ativa. */
  saveSimuladoSession(session: SimuladoSessionData, owner?: string): Promise<SimuladoSaveOutcome>;
  /**
   * Avisa a recusa uma vez e continua ouvindo, porque o reenvio pode ser aceito
   * (HIGIA-16c); termina no aceite ou ao cancelar. A primeira entrega pode vir
   * antes de o cancelamento ser devolvido.
   */
  subscribeToResult(clientOpId: string, listener: (outcome: SimuladoTerminalOutcome) => void): () => void;
  getSimuladoHistory(): Promise<SimuladoSessionData[]>;
}

export interface SimuladoServerResult {
  score: number;
  correctCount: number;
  totalCount: number;
}

export type SimuladoSaveOutcome =
  | { status: 'confirmed'; result: SimuladoServerResult; clientOpId?: string }
  | { status: 'pending'; clientOpId: string }
  | { status: 'failed'; clientOpId: string; errorKind: SyncErrorKind };

export type SimuladoTerminalOutcome =
  | { status: 'confirmed'; result: SimuladoServerResult }
  | { status: 'failed'; errorKind: SyncErrorKind };

class LocalStorageSimuladosRepository implements SimuladosRepository {
  async getSimulados(): Promise<SimuladoSessionData[]> {
    return StorageService.getSimulados();
  }
  async saveSimuladoSession(session: SimuladoSessionData): Promise<SimuladoSaveOutcome> {
    const answers = StorageService.getAnswers();
    const correctCount = session.questionIds.filter((id) => answers[id]?.isCorrect).length;
    const totalCount = session.questionIds.length;
    const score = Math.round((correctCount / Math.max(1, totalCount)) * 100);
    StorageService.saveSimuladoSession({ ...session, score });
    return { status: 'confirmed', result: { score, correctCount, totalCount } };
  }
  subscribeToResult(): () => void {
    return () => undefined;
  }
  async getSimuladoHistory(): Promise<SimuladoSessionData[]> {
    return StorageService.getSimuladoHistory();
  }
}

// Leitura (45-G, D-2): com Supabase configurado, só do servidor. A falha sobe
// para a tela, que diz "sem conexão" — nunca cai numa cópia local vazia ou velha.
class ResilientSimuladosRepository implements SimuladosRepository {
  private supa = new SupabaseSimuladosRepository();
  private local = new LocalStorageSimuladosRepository();

  async getSimulados(): Promise<SimuladoSessionData[]> {
    if (!isSupabaseConfigured) return this.local.getSimulados();
    return this.supa.getSimulados();
  }

  async saveSimuladoSession(session: SimuladoSessionData, owner?: string): Promise<SimuladoSaveOutcome> {
    // Grava local primeiro (nunca perde o resultado do simulado). Envio ao
    // Supabase passa pela fila e por uma RPC transacional
    // (`save_simulado_session`, migration sync_reliability_categorias_3_a_7)
    // em vez das 4 operações separadas sem transação de antes (upsert de
    // simulations + delete/insert de simulation_questions + insert de
    // simulation_answers) — uma falha entre essas etapas deixava o simulado
    // sem perguntas/respostas no servidor, sem erro visível (catch{}
    // silencioso) e sem retry. A RPC substitui tudo numa única transação
    // (tudo ou nada) e é idempotente por construção: reenviar o MESMO
    // payload sempre chega ao mesmo estado final (substituição total, não um
    // evento incremental) — não precisa de client_op_id para correção.
    if (!isSupabaseConfigured) return this.local.saveSimuladoSession(session);
    const userId = getStorageUser();
    // Com outra conta ou nenhuma (HIGIA-17), a nota só vai para a fila de quem
    // respondeu: sem esperar e sem cópia local, que o handler faz ao enviar.
    if (owner && owner !== userId) {
      const payload: SimuladoSaveOpPayload = { session };
      return { status: 'pending', clientOpId: enqueue(owner, 'simulado_save', payload).id };
    }
    StorageService.saveSimuladoSession(session);
    if (userId) {
      const payload: SimuladoSaveOpPayload = { session };
      const { op, result } = await enqueueAndTryTracked(userId, 'simulado_save', payload);
      if (result) {
        return { status: 'confirmed', clientOpId: op.id, result: result as SimuladoServerResult };
      }
      if (failedForGood(op)) {
        return { status: 'failed', clientOpId: op.id, errorKind: op.lastError?.kind ?? 'unknown' };
      }
      return { status: 'pending', clientOpId: op.id };
    }
    return this.local.saveSimuladoSession(session);
  }

  subscribeToResult(clientOpId: string, listener: (outcome: SimuladoTerminalOutcome) => void): () => void {
    const userId = getStorageUser();
    if (!userId) return () => undefined;
    let ended = false;
    let refusalDelivered = false;
    let unsubscribe = () => {};
    const end = () => {
      ended = true;
      unsubscribe();
    };
    const deliverIfReady = () => {
      if (ended) return;
      const op = getOps(userId).find((candidate) => candidate.id === clientOpId);
      if (op?.state === 'synced') {
        end();
        if (op.result) listener({ status: 'confirmed', result: op.result as SimuladoServerResult });
        else listener({ status: 'failed', errorKind: 'unknown' });
      } else if (op && !refusalDelivered && failedForGood(op)) {
        refusalDelivered = true;
        listener({ status: 'failed', errorKind: op.lastError?.kind ?? 'unknown' });
      }
    };
    unsubscribe = subscribe(userId, deliverIfReady);
    // `subscribe` pode avisar antes de devolver o cancelamento.
    if (ended) unsubscribe();
    deliverIfReady();
    return end;
  }

  async getSimuladoHistory(): Promise<SimuladoSessionData[]> {
    if (!isSupabaseConfigured) return this.local.getSimuladoHistory();
    return this.supa.getSimuladoHistory();
  }
}

export const simuladosRepository: SimuladosRepository = new ResilientSimuladosRepository();
