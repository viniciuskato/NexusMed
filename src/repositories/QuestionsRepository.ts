import { Question, QuestionMaterialLink, QuestionReviewResult } from '../types';
import { StorageService } from '../services/storage';
import { SupabaseQuestionsRepository } from './SupabaseQuestionsRepository';

import { isSupabaseConfigured } from '../lib/supabaseClient';

export interface QuestionsRepository {
  getQuestions(): Promise<Question[]>;
  /** Uma questão como está agora no servidor; `null` se não existe mais. */
  getQuestion(id: string): Promise<Question | null>;
  /**
   * Regrava o conteúdo de um rascunho inteiro (RPC `update_question_draft`,
   * HIGIA-8): substituição total, as alternativas identificadas pela letra.
   */
  updateQuestionDraft(question: Question): Promise<void>;
  saveQuestions(questions: Question[]): Promise<void>;
  saveQuestion(question: Question): Promise<void>;
  deleteQuestion(id: string): Promise<void>;
  /**
   * Formulário "Nova Questão": cria o rascunho numa gravação só (HIGIA-12b),
   * no servidor antes da cópia local. Repetir com o mesmo id, depois de uma
   * resposta perdida, regrava a mesma questão em vez de criar outra.
   */
  saveCustomQuestion(question: Question): Promise<void>;
  /**
   * Cria uma questão nova como rascunho, numa única operação atômica (RPC
   * `import_question_draft`) — usado pelo importador em lote
   * (`ImportQuestionsModal`).
   */
  importQuestionDraft(question: Question): Promise<Question>;
  getQuestionReview(questionId: string): Promise<QuestionReviewResult>;
  publishQuestion(id: string): Promise<void>;
  unpublishQuestion(id: string): Promise<void>;
  /**
   * Troca SÓ os materiais que a questão cobra (um ou vários, seção opcional
   * por material; lista vazia = sem material) — nunca reenvia enunciado,
   * opções, gabarito, explicações, referências ou status (21-D). Vale também
   * para questão publicada: o vínculo não entra no hash de atestação (43-B).
   */
  setQuestionMaterialLinks(questionId: string, links: QuestionMaterialLink[]): Promise<void>;
}

class LocalStorageQuestionsRepository implements QuestionsRepository {
  async getQuestions(): Promise<Question[]> {
    return StorageService.getQuestions();
  }
  async getQuestion(id: string): Promise<Question | null> {
    return StorageService.getQuestions().find((q) => q.id === id) ?? null;
  }
  async updateQuestionDraft(question: Question): Promise<void> {
    const atual = await this.getQuestion(question.id);
    // A edição não mexe no vínculo com material.
    StorageService.saveQuestion({
      ...question,
      compendiumRefId: atual?.compendiumRefId ?? question.compendiumRefId,
      compendiumSectionId: atual?.compendiumSectionId,
      materialLinks: atual?.materialLinks,
    });
  }
  async saveQuestions(questions: Question[]): Promise<void> {
    StorageService.saveQuestions(questions);
  }
  async saveQuestion(question: Question): Promise<void> {
    StorageService.saveQuestion(question);
  }
  async deleteQuestion(id: string): Promise<void> {
    StorageService.deleteQuestion(id);
  }
  async saveCustomQuestion(question: Question): Promise<void> {
    StorageService.saveCustomQuestion(question);
  }
  async importQuestionDraft(question: Question): Promise<Question> {
    const draft: Question = { ...question, publicationStatus: 'draft' };
    StorageService.saveCustomQuestion(draft);
    return draft;
  }
  async getQuestionReview(questionId: string): Promise<QuestionReviewResult> {
    const question = StorageService.getQuestions().find((q) => q.id === questionId);
    const options = question?.options ?? [];
    const correct = options.find((o) => o.isCorrect);
    return {
      isCorrect: true,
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
    };
  }
  async publishQuestion(_id: string): Promise<void> {}
  async unpublishQuestion(_id: string): Promise<void> {}
  async setQuestionMaterialLinks(questionId: string, links: QuestionMaterialLink[]): Promise<void> {
    const question = StorageService.getQuestions().find((q) => q.id === questionId);
    if (!question) return;
    StorageService.saveQuestion({
      ...question,
      materialLinks: links,
      compendiumRefId: links[0]?.materialId ?? '',
      compendiumSectionId: links[0]?.sectionId,
    });
  }
}

// Leitura (45-G, D-2): com Supabase configurado, só do servidor. A falha sobe
// para a tela, que diz "sem conexão" — nunca cai numa cópia local vazia ou velha.
class ResilientQuestionsRepository implements QuestionsRepository {
  private supa = new SupabaseQuestionsRepository();
  private local = new LocalStorageQuestionsRepository();

  async getQuestions(): Promise<Question[]> {
    if (!isSupabaseConfigured) return this.local.getQuestions();
    return this.supa.getQuestions();
  }

  async getQuestion(id: string): Promise<Question | null> {
    if (!isSupabaseConfigured) return this.local.getQuestion(id);
    return this.supa.getQuestion(id);
  }

  // Servidor antes da cópia local: o que o banco recusa não aparece como salvo.
  async updateQuestionDraft(question: Question): Promise<void> {
    if (isSupabaseConfigured) await this.supa.updateQuestionDraft(question);
    await this.local.updateQuestionDraft(question);
  }

  async saveQuestions(questions: Question[]): Promise<void> {
    this.local.saveQuestions(questions);
    if (isSupabaseConfigured) {
      try { await this.supa.saveQuestions(questions); } catch (err) { console.error(`[QuestionsRepository] falha ao sincronizar saveQuestions com Supabase:`, err); throw err; }
    }
  }

  async saveQuestion(question: Question): Promise<void> {
    this.local.saveQuestion(question);
    if (isSupabaseConfigured) {
      try { await this.supa.saveQuestion(question); } catch (err) { console.error(`[QuestionsRepository] falha ao sincronizar saveQuestion com Supabase:`, err); throw err; }
    }
  }

  async deleteQuestion(id: string): Promise<void> {
    this.local.deleteQuestion(id);
    if (isSupabaseConfigured) {
      try { await this.supa.deleteQuestion(id); } catch (err) { console.error(`[QuestionsRepository] falha ao sincronizar deleteQuestion com Supabase:`, err); throw err; }
    }
  }

  async saveCustomQuestion(question: Question): Promise<void> {
    if (isSupabaseConfigured) await this.supa.saveCustomQuestion(question);
    await this.local.saveCustomQuestion(question);
  }

  /**
   * Como `MaterialsRepository.importCompendiumDraft` (Missão 42-B): ao
   * contrário dos demais métodos deste repositório (que gravam local
   * primeiro e tentam sincronizar depois), a cópia local só é atualizada
   * DEPOIS do sucesso integral da gravação remota — evita um "sucesso"
   * local fantasma quando a gravação atômica real falhou. Sem Supabase
   * configurado, grava só local (não há sincronização remota para fingir).
   */
  async importQuestionDraft(question: Question): Promise<Question> {
    if (!isSupabaseConfigured) {
      return this.local.importQuestionDraft(question);
    }
    const saved = await this.supa.importQuestionDraft(question);
    await this.local.importQuestionDraft(saved);
    return saved;
  }

  async getQuestionReview(questionId: string): Promise<QuestionReviewResult> {
    if (!isSupabaseConfigured) return this.local.getQuestionReview(questionId);
    return this.supa.getQuestionReview(questionId);
  }

  async publishQuestion(id: string): Promise<void> {
    if (isSupabaseConfigured) {
      try { await this.supa.publishQuestion(id); } catch (err) { console.error(`[QuestionsRepository] falha ao sincronizar publishQuestion com Supabase:`, err); throw err; }
    }
  }

  async unpublishQuestion(id: string): Promise<void> {
    if (isSupabaseConfigured) {
      try { await this.supa.unpublishQuestion(id); } catch (err) { console.error(`[QuestionsRepository] falha ao sincronizar unpublishQuestion com Supabase:`, err); throw err; }
    }
  }

  // Remoto antes do local: o vínculo recusado pelo banco não aparece como
  // salvo na cópia local.
  async setQuestionMaterialLinks(questionId: string, links: QuestionMaterialLink[]): Promise<void> {
    if (isSupabaseConfigured) {
      try {
        await this.supa.setQuestionMaterialLinks(questionId, links);
      } catch (err) {
        console.error(`[QuestionsRepository] falha ao sincronizar setQuestionMaterialLinks com Supabase:`, err);
        throw err;
      }
    }
    await this.local.setQuestionMaterialLinks(questionId, links);
  }
}

export const questionsRepository: QuestionsRepository = new ResilientQuestionsRepository();
