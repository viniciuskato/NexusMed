import React, { useState, useEffect, useCallback, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import {
  Timer,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { Question, SimuladoConfig, Discipline, Theme, SimuladoSessionData, QuestionReviewResult, Compendium } from '../../types';
import { answersRepository } from '../../repositories/AnswersRepository';
import { simuladosRepository } from '../../repositories/SimuladosRepository';
import type { SimuladoServerResult } from '../../repositories/SimuladosRepository';
import { getStorageUser } from '../../services/storage';
import { useSyncQueueStatus } from '../../hooks/useSyncQueueStatus';
import { getOps, subscribe } from '../../services/syncQueue';
import type { SimuladoSaveOpPayload } from '../../services/syncHandlers';
import { mapQuestionReviewPayload } from '../../repositories/questionReviewMapper';
import { QuestionCard } from './QuestionCard';
import { useMostrarHigia } from '../../hooks/useMostrarHigia';
import { falaDoSimulado } from '../../utils/falaDaHigia';
import { FalaDaHigia } from '../higia/FalaDaHigia';
import { SairDoSimuladoDialog } from './SairDoSimuladoDialog';

// ============================================================================
// Rascunho local de respostas em andamento (Prompt 07-E)
// ============================================================================
//
// Antes desta entrega, `answers` existia só como estado do componente React —
// fechar a aba, recarregar a página ou uma queda de conexão no meio da prova
// perdia TODAS as respostas já marcadas (nada era persistido até
// `handleFinishExam`). Isso é dado real do estudante perdido silenciosamente,
// exatamente o tipo de risco que este prompt pede para eliminar.
//
// Correção aplicada: cada seleção de alternativa grava um rascunho local
// (localStorage, isolado por usuário) com as respostas já dadas; ao montar o
// componente, se existir um rascunho para este `config.id`, as respostas são
// restauradas. O rascunho é só local (nunca sincronizado — é o simulado
// COMPLETO que sincroniza via `saveSimuladoSession`, ver
// SimuladosRepository.ts) e é apagado ao finalizar a prova.
//
// Deliberadamente FORA de escopo: o cronômetro NÃO é retomado (recomeça do
// tempo total configurado a cada montagem/reload) — mudar essa semântica é
// uma decisão de experiência do modo estudo/prova que pertence ao Prompt
// 10-A, não a uma correção de persistência. Só as respostas já selecionadas
// são recuperadas.
// ============================================================================

// `owner` é a conta de quem abriu a sessão: com outra ativa ou nenhuma, o
// rascunho não é lido, gravado nem apagado (HIGIA-17).
function draftKey(simuladoId: string, owner: string | null): string | null {
  if (!owner || getStorageUser() !== owner) return null;
  return `synapse_${owner}_simulado_draft_${simuladoId}`;
}

function loadDraftAnswers(simuladoId: string, owner: string | null): Record<string, string> {
  const key = draftKey(simuladoId, owner);
  if (!key) return {};
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function saveDraftAnswers(simuladoId: string, owner: string | null, answers: Record<string, unknown>): void {
  const key = draftKey(simuladoId, owner);
  if (!key) return;
  try {
    localStorage.setItem(key, JSON.stringify(answers));
  } catch {
    // localStorage indisponível/cheio — a resposta ainda está no estado do
    // componente; só a proteção contra reload é que fica indisponível.
  }
}

function clearDraftAnswers(simuladoId: string, owner: string | null): void {
  const key = draftKey(simuladoId, owner);
  if (!key) return;
  try {
    localStorage.removeItem(key);
  } catch {
    // Rascunho é só cache local best-effort — falha ao limpar não deve
    // interromper o fim do simulado.
  }
}

// ============================================================================
// Respostas do Modo Estudos (HIGIA-4, #159)
// ============================================================================
//
// No Modo Estudos a pessoa confirma questão por questão e a tentativa é gravada
// ali, não ao finalizar. O estado de cada questão mora aqui, e não no cartão,
// porque o cartão é um só para a sessão inteira: ao navegar ele perdia a
// resposta e a assinatura da correção, e a sessão terminava vazia.
// ============================================================================

interface StudyAnswer {
  option: string;
  /**
   * `open`: só marcada, não conta. `sending`: confirmada, envio em voo.
   * `pending`/`confirmed`: tentativa gravada, sem ou com gabarito.
   * `refused`: o servidor recusou antes de finalizar, não conta e dá para
   * confirmar de novo. `failed`: recusou depois de a sessão ser montada.
   */
  status: 'open' | 'sending' | 'pending' | 'confirmed' | 'refused' | 'failed';
  /** Id local da operação na fila, para acompanhar a correção. */
  opId?: string;
  /** Id da tentativa no servidor, que liga a resposta da sessão a ela. */
  clientOpId?: string;
  review?: QuestionReviewResult;
}

function countsAsAnswered(answer: StudyAnswer | undefined): boolean {
  return !!answer && answer.status !== 'open' && answer.status !== 'refused';
}

/** Só volta do rascunho a resposta com a sua tentativa; a letra solta (rascunho antigo) não foi confirmada. */
function loadStudyDraft(simuladoId: string, owner: string | null): Record<string, StudyAnswer> {
  const stored = Object.entries((loadDraftAnswers(simuladoId, owner) ?? {}) as Record<string, unknown>) as [string, StudyAnswer | null][];
  return Object.fromEntries(
    stored.filter((entry): entry is [string, StudyAnswer] => {
      const answer = entry[1];
      return (answer?.status === 'pending' && !!answer.opId) || (answer?.status === 'confirmed' && !!answer.review);
    })
  );
}

function saveStudyDraft(simuladoId: string, owner: string | null, questionId: string, answer: StudyAnswer): void {
  const draft = { ...(loadDraftAnswers(simuladoId, owner) as Record<string, unknown>) };
  if (answer.status === 'pending' || answer.status === 'confirmed') draft[questionId] = answer;
  else if (questionId in draft) delete draft[questionId];
  else return;
  saveDraftAnswers(simuladoId, owner, draft);
}

/**
 * As frases do quadro quando há nota: em branco não é errada, mas pesa na nota
 * (HIGIA-7). Resposta que o servidor recusou também não é errada (HIGIA-16b).
 */
function resultNotes(answered: number, correct: number, total: number, refused: number): string[] {
  const wrong = Math.max(0, answered - correct - refused);
  const blank = Math.max(0, total - answered);
  const notes: string[] = [];
  if (wrong === 1) notes.push('A questão errada foi para o caderno de erros.');
  else if (wrong > 1) notes.push(`As ${wrong} erradas foram para o caderno de erros.`);
  if (blank === 1) notes.push('1 sem resposta contou como erro na nota.');
  else if (blank > 1) notes.push(`${blank} sem resposta contaram como erro na nota.`);
  return notes.length > 0 ? notes : ['Nenhum erro para revisar.'];
}

/** Recusa que chega depois da nota confirmada não a troca por "Falha na correção" (HIGIA-16b). */
function withFailedCorrection<T extends { correctionStatus: 'confirmed' | 'pending' | 'failed' } | null>(results: T): T {
  return results && results.correctionStatus !== 'confirmed' ? { ...results, correctionStatus: 'failed' } : results;
}

/** Sem recusa nenhuma, o quadro volta a esperar a nota (HIGIA-16c). */
function withoutFailedCorrection<T extends { correctionStatus: 'confirmed' | 'pending' | 'failed' } | null>(results: T): T {
  return results?.correctionStatus === 'failed' ? { ...results, correctionStatus: 'pending' } : results;
}

/** O que o App usa para não tirar a pessoa do simulado sem perguntar (HIGIA-7). */
export interface SimuladoExitGuard {
  /** Com algo a perder, abre a janela, guarda a saída e devolve `true`. Senão devolve `false`: pode sair. */
  ask: (go: () => void) => boolean;
  /** Fecha a janela, sem sair. Devolve se ela estava aberta. */
  dismiss: () => boolean;
}

interface SimuladoSessionProps {
  config: SimuladoConfig;
  questions: Question[];
  /**
   * Quantas questões elegíveis existiam (após filtros, antes do corte por
   * quantidade) e quantas foram pedidas na configuração — usado só para
   * avisar o usuário quando o banco tem menos questões elegíveis do que o
   * pedido (Prompt 07-E5). Opcionais para não quebrar chamadores antigos.
   */
  eligibleCount?: number;
  requestedCount?: number;
  disciplines: Discipline[];
  themes: Theme[];
  compendiums?: Compendium[];
  onFinishSession: (destination: 'simulados' | 'dashboard') => void;
  onOpenCompendium: (compendiumId?: string, sectionId?: string, originQuestionId?: string) => void;
  exitGuardRef?: React.Ref<SimuladoExitGuard>;
  /** A nota de quem saiu em "Gravando…" foi confirmada, na mesma conta; uma vez só (HIGIA-16c). */
  onSavedAfterExit?: () => void;
}

export const SimuladoSession: React.FC<SimuladoSessionProps> = ({
  config,
  questions,
  eligibleCount,
  requestedCount,
  disciplines,
  themes,
  compendiums,
  onFinishSession,
  onOpenCompendium,
  exitGuardRef,
  onSavedAfterExit,
}) => {
  const [currentIdx, setCurrentIdx] = useState(0);
  // Dono da sessão: a conta do aparelho quando a tela abre (HIGIA-17).
  const [owner] = useState(getStorageUser);
  // Respostas do Modo Prova; as do Modo Estudos ficam em `studyAnswers`.
  const [answers, setAnswers] = useState<Record<string, string>>(() =>
    config.isExamMode ? loadDraftAnswers(config.id, owner) : {}
  );
  const [studyAnswers, setStudyAnswers] = useState<Record<string, StudyAnswer>>(() =>
    config.isExamMode ? {} : loadStudyDraft(config.id, owner)
  );
  // Cópia sempre atual: o envio, a correção e o fim da sessão chegam depois do
  // render que os criou e não podem ler um estado velho.
  const studyAnswersRef = useRef(studyAnswers);
  const studySendsRef = useRef(new Map<string, Promise<void>>());
  // A sessão já foi montada com as respostas: daí em diante, recusa é falha.
  const sessionBuiltRef = useRef(false);
  const mountedRef = useRef(false);
  const [secondsRemaining, setSecondsRemaining] = useState(config.timeLimitMinutes * 60);
  const [elapsedStudySeconds, setElapsedStudySeconds] = useState(0);
  const [isFinished, setIsFinished] = useState(false);
  const [sessionResults, setSessionResults] = useState<{
    correctCount?: number;
    totalCount: number;
    scorePercent?: number;
    timeSpentSeconds: number;
    correctionStatus: 'confirmed' | 'pending' | 'failed';
  } | null>(null);
  const [reviewResults, setReviewResults] = useState<Record<string, QuestionReviewResult>>({});
  // Gravação em andamento (45-A, AUD-18): desativa "Finalizar Prova" enquanto
  // grava. A ref é a trava de verdade — dois cliques, ou um clique e o fim do
  // tempo, chegam no mesmo tick, antes do re-render que desativa o botão.
  const [isSubmitting, setIsSubmitting] = useState(false);
  const finishingRef = useRef(false);
  const [finishError, setFinishError] = useState<string | null>(null);
  const correctionUnsubscribesRef = useRef<Array<() => void>>([]);
  const appliedQuestionCorrectionsRef = useRef(new Set<string>());
  // Questão recusada depois de montada a sessão → id local da operação na fila.
  const failedQuestionCorrectionsRef = useRef(new Map<string, string>());
  // Modo Prova: questões cuja correção falhou (no Modo Estudos isso mora em `studyAnswers`).
  const [failedReviews, setFailedReviews] = useState<Record<string, boolean>>({});
  const resultTitleRef = useRef<HTMLHeadingElement>(null);
  // A saída pedida, enquanto a janela pergunta. A ref vale entre o toque e o
  // re-render: dois toques em "Sair" são uma saída só.
  const [exitRequest, setExitRequest] = useState<{ go: () => void } | null>(null);
  const exitRequestRef = useRef<{ go: () => void } | null>(null);
  const closedByFinishRef = useRef(false);
  const changeExitRequest = useCallback((next: { go: () => void } | null) => {
    exitRequestRef.current = next;
    setExitRequest(next);
  }, []);

  const updateStudyAnswer = useCallback((questionId: string, answer: StudyAnswer) => {
    studyAnswersRef.current = { ...studyAnswersRef.current, [questionId]: answer };
    setStudyAnswers(studyAnswersRef.current);
    // Depois de montada a sessão, o rascunho fica como estava até ser apagado.
    if (!sessionBuiltRef.current) saveStudyDraft(config.id, owner, questionId, answer);
  }, [config.id, owner]);

  // Recusada que a fila reenvia e o servidor aceita antes da nota entra nela,
  // então deixa de ser recusada (HIGIA-16b). É conferida no próprio aviso da
  // fila, porque ela guarda só as últimas aceitas.
  const noteArrivedRef = useRef(false);
  // A nota foi recusada e ainda não foi aceita num reenvio (HIGIA-16c).
  const noteRefusedRef = useRef(false);
  const refusalsWatchRef = useRef<(() => void) | null>(null);
  const stopWatchingRefusals = useCallback(() => {
    refusalsWatchRef.current?.();
    refusalsWatchRef.current = null;
  }, []);
  const dropAcceptedRefusals = useCallback((userId: string) => {
    const ops = getOps(userId);
    // Outra aba pode ter gravado a nota e, depois dela, a resposta: essa não entrou.
    const note = ops.find(
      (candidate) =>
        candidate.category === 'simulado_save' &&
        candidate.state === 'synced' &&
        (candidate.payload as SimuladoSaveOpPayload).session.id === config.id
    );
    for (const [questionId, opId] of failedQuestionCorrectionsRef.current) {
      const op = ops.find((candidate) => candidate.id === opId);
      if (op?.state !== 'synced' || !op.result) continue;
      if (note && op.updatedAt > note.updatedAt) continue;
      failedQuestionCorrectionsRef.current.delete(questionId);
      const review = mapQuestionReviewPayload(op.result as Parameters<typeof mapQuestionReviewPayload>[0]);
      const studied = studyAnswersRef.current[questionId];
      if (studied) {
        updateStudyAnswer(questionId, { ...studied, status: 'confirmed', review });
      } else {
        setFailedReviews((previous) => ({ ...previous, [questionId]: false }));
        setReviewResults((previous) => ({ ...previous, [questionId]: review }));
      }
    }
    if (failedQuestionCorrectionsRef.current.size > 0) return;
    stopWatchingRefusals();
    if (!noteRefusedRef.current) setSessionResults(withoutFailedCorrection);
  }, [config.id, updateStudyAnswer, stopWatchingRefusals]);
  const watchRefusals = useCallback(() => {
    const userId = getStorageUser();
    if (!userId || !mountedRef.current || noteArrivedRef.current || refusalsWatchRef.current) return;
    refusalsWatchRef.current = subscribe(userId, () => dropAcceptedRefusals(userId));
  }, [dropAcceptedRefusals]);

  const watchStudyCorrection = useCallback((questionId: string, opId: string) => {
    const unsubscribe = answersRepository.subscribeToCorrection(opId, (outcome) => {
      const answer = studyAnswersRef.current[questionId];
      if (answer?.status !== 'pending' || answer.opId !== opId) return;
      if (outcome.status === 'confirmed') {
        updateStudyAnswer(questionId, { ...answer, status: 'confirmed', review: outcome.review });
      } else if (sessionBuiltRef.current) {
        updateStudyAnswer(questionId, { ...answer, status: 'failed' });
        failedQuestionCorrectionsRef.current.set(questionId, opId);
        setSessionResults(withFailedCorrection);
        watchRefusals();
      } else {
        updateStudyAnswer(questionId, { option: answer.option, status: 'refused' });
      }
    });
    correctionUnsubscribesRef.current.push(unsubscribe);
  }, [updateStudyAnswer, watchRefusals]);

  useEffect(() => {
    mountedRef.current = true;
    // Pendentes que voltaram do rascunho: retoma a espera da correção.
    for (const [questionId, answer] of Object.entries(studyAnswersRef.current)) {
      if (answer.status === 'pending' && answer.opId) watchStudyCorrection(questionId, answer.opId);
    }
    return () => {
      mountedRef.current = false;
      for (const unsubscribe of correctionUnsubscribesRef.current) unsubscribe();
      correctionUnsubscribesRef.current = [];
      stopWatchingRefusals();
    };
  }, [watchStudyCorrection, stopWatchingRefusals]);

  const selectStudyOption = useCallback((questionId: string, letter: string) => {
    const status = studyAnswersRef.current[questionId]?.status ?? 'open';
    if (status !== 'open' && status !== 'refused') return;
    updateStudyAnswer(questionId, { option: letter, status: 'open' });
  }, [updateStudyAnswer]);

  const confirmStudyAnswer = useCallback((questionId: string) => {
    const answer = studyAnswersRef.current[questionId];
    if (finishingRef.current || (answer?.status !== 'open' && answer?.status !== 'refused')) return;
    // Conta já trocada: nada é enfileirado (HIGIA-17).
    if (getStorageUser() !== owner) return;
    const { option } = answer;
    updateStudyAnswer(questionId, { option, status: 'sending' });

    const send = async () => {
      try {
        const submission = await answersRepository.recordAnswer({
          questionId,
          selectedOption: option,
          // Só um placeholder: quem corrige é o servidor.
          isCorrect: false,
          timestamp: new Date().toISOString(),
          timeSpentSeconds: 45,
          errorReason: 'lacuna_teorica',
          simuladoId: config.id,
        });
        const attempt = { option, opId: submission.clientOpId, clientOpId: submission.serverClientOpId };
        if (submission.status === 'confirmed') {
          updateStudyAnswer(questionId, { ...attempt, status: 'confirmed', review: submission.review });
        } else if (submission.status === 'failed') {
          updateStudyAnswer(questionId, { option, status: 'refused' });
        } else {
          updateStudyAnswer(questionId, { ...attempt, status: 'pending' });
          if (mountedRef.current) watchStudyCorrection(questionId, submission.clientOpId);
        }
      } catch {
        updateStudyAnswer(questionId, { option, status: 'open' });
      } finally {
        studySendsRef.current.delete(questionId);
      }
    };
    studySendsRef.current.set(questionId, send());
  }, [config.id, owner, updateStudyAnswer, watchStudyCorrection]);

  const applyQuestionCorrection = useCallback((question: Question, review: QuestionReviewResult) => {
    if (appliedQuestionCorrectionsRef.current.has(question.id)) return;
    appliedQuestionCorrectionsRef.current.add(question.id);
    setReviewResults((previous) => ({ ...previous, [question.id]: review }));
  }, []);

  const applySimulationResult = useCallback((result: SimuladoServerResult, totalTimeSpent: number) => {
    clearDraftAnswers(config.id, owner);
    // Última leitura: o que outra aba gravou na fila não avisa esta.
    const userId = getStorageUser();
    if (userId) dropAcceptedRefusals(userId);
    // Daqui em diante, o que o servidor aceitar não entrou nesta nota.
    noteArrivedRef.current = true;
    stopWatchingRefusals();
    setSessionResults({
      correctCount: result.correctCount,
      totalCount: result.totalCount,
      scorePercent: result.score,
      timeSpentSeconds: totalTimeSpent,
      correctionStatus: 'confirmed',
    });
    if (result.score >= 70) {
      try {
        confetti({ particleCount: 80, spread: 70, origin: { y: 0.6 } });
      } catch {
        // Decorativo; não interfere na confirmação do servidor.
      }
    }
  }, [config.id, owner, dropAcceptedRefusals, stopWatchingRefusals]);

  // Timer: só faz contagem regressiva se for Modo Prova; se for Modo Estudos,
  // conta tempo decorrido sem limite. O cronômetro só conta: quem finaliza a
  // prova quando o tempo acaba é o efeito logo abaixo.
  useEffect(() => {
    if (isFinished) return;
    if (config.isExamMode) {
      const timer = setInterval(() => {
        setSecondsRemaining((prev) => Math.max(0, prev - 1));
      }, 1000);
      return () => clearInterval(timer);
    } else {
      const timer = setInterval(() => {
        setElapsedStudySeconds((prev) => prev + 1);
      }, 1000);
      return () => clearInterval(timer);
    }
  }, [isFinished, config.isExamMode]);

  const handleSelectAnswer = useCallback(
    (letter: string) => {
      // Gravando, as respostas já foram lidas: trocar aqui mostraria depois uma que não foi gravada.
      if (isFinished || finishingRef.current) return;
      const currentQ = questions[currentIdx];
      if (!currentQ) return;
      setAnswers((prev) => {
        const next = { ...prev, [currentQ.id]: letter };
        saveDraftAnswers(config.id, owner, next);
        return next;
      });
    },
    [isFinished, questions, currentIdx, config.id, owner]
  );

  // Atalhos de teclado durante o simulado: setas nos dois modos; letra e número
  // só no Modo Prova. No Modo Estudos quem marca e confirma é o cartão. Depois
  // do fim só as setas navegam, como diz a dica da tela.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      if (
        activeEl &&
        (activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          (activeEl as HTMLElement).isContentEditable)
      ) {
        return;
      }
      // Com Ctrl, Cmd ou Alt a tecla é do navegador (Alt+← é o voltar dele).
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'ArrowRight' || (e.key === 'PageDown' && !isFinished)) {
        if (currentIdx < questions.length - 1) {
          e.preventDefault();
          setCurrentIdx((prev) => prev + 1);
        }
      } else if (e.key === 'ArrowLeft' || (e.key === 'PageUp' && !isFinished)) {
        if (currentIdx > 0) {
          e.preventDefault();
          setCurrentIdx((prev) => prev - 1);
        }
      } else if (!isFinished && config.isExamMode) {
        const keyUpper = e.key.toUpperCase();
        const currentOptions = questions[currentIdx]?.options;
        // Sem lista fixa de letras (A-E): uma tecla de letra única marca a
        // alternativa só se ela realmente existir nesta questão — cobre
        // questões com mais de 5 alternativas sem hardcodear o alfabeto.
        if (/^[A-Z]$/.test(keyUpper) && currentOptions?.some((o) => o.letter === keyUpper)) {
          handleSelectAnswer(keyUpper);
        } else if (/^[1-9]$/.test(e.key)) {
          // Atalho numérico marca pela POSIÇÃO real na questão (não por um
          // alfabeto A-E assumido) — funciona mesmo se a letra na posição N
          // não for a N-ésima letra do alfabeto.
          const num = parseInt(e.key, 10) - 1;
          if (currentOptions && num < currentOptions.length) {
            handleSelectAnswer(currentOptions[num].letter);
          }
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFinished, currentIdx, questions, config.isExamMode, handleSelectAnswer]);

  // Grava a prova: tentativas (o servidor corrige cada uma), nota, sessão e,
  // só depois de tudo gravado, apaga o rascunho local. No Modo Estudos as
  // tentativas já foram gravadas na confirmação: a sessão só aponta para elas.
  const finishExam = useCallback(async () => {
    // Defesa (RESID-1): sessão sem questão nunca é gravada. O App já não abre uma assim.
    if (questions.length === 0) return;
    const totalTimeSpent = config.isExamMode
      ? config.timeLimitMinutes * 60 - secondsRemaining
      : elapsedStudySeconds;

    // Confirmação em voo: espera a tentativa voltar. Se ela não foi aceita, não
    // fecha a sessão, para a questão não virar erro sem a pessoa saber.
    const sendingIds = [...studySendsRef.current.keys()];
    if (sendingIds.length > 0) {
      await Promise.all(studySendsRef.current.values());
      if (sendingIds.some((id) => !countsAsAnswered(studyAnswersRef.current[id]))) {
        throw new Error('confirmação em voo não foi aceita');
      }
    }
    sessionBuiltRef.current = true;

    const sessionAnswersRecord: SimuladoSessionData['answers'] = {};
    // isCorrect é calculado pelo servidor (RPC submit_question_attempt);
    // o valor aqui é só um placeholder ignorado pela API.
    const pendingRecordings: Promise<{
      question: Question;
      submission: Awaited<ReturnType<typeof answersRepository.recordAnswer>>;
    }>[] = [];

    questions.forEach((q) => {
      const studied = studyAnswersRef.current[q.id];
      if (studied && countsAsAnswered(studied)) {
        sessionAnswersRecord[q.id] = {
          selectedOption: studied.option,
          timeSpent: Math.round(totalTimeSpent / Math.max(1, questions.length)),
          clientOpId: studied.clientOpId,
        };
        return;
      }
      const selected = answers[q.id];
      if (!selected) return;

      sessionAnswersRecord[q.id] = {
        selectedOption: selected,
        timeSpent: Math.round(totalTimeSpent / Math.max(1, questions.length)),
      };
      pendingRecordings.push(
        answersRepository
          .recordAnswer({
            questionId: q.id,
            selectedOption: selected,
            isCorrect: false,
            timestamp: new Date().toISOString(),
            timeSpentSeconds: 45,
            errorReason: 'lacuna_teorica',
            simuladoId: config.id,
          })
          .then((submission) => ({ question: q, submission }))
      );
    });

    const recordedSubmissions = await Promise.all(pendingRecordings);
    const newReviewResults: Record<string, QuestionReviewResult> = {};
    for (const { question: answeredQuestion, submission } of recordedSubmissions) {
      // `clientOpId` identifica a tentativa no Postgres. Em navegadores sem
      // crypto, a fila ainda tem um id local para observação, mas omitimos o
      // placeholder do payload UUID e a RPC usa a compatibilidade por
      // questão/alternativa.
      sessionAnswersRecord[answeredQuestion.id].clientOpId = submission.serverClientOpId;
      if (submission.status === 'confirmed') {
        newReviewResults[answeredQuestion.id] = submission.review;
        applyQuestionCorrection(answeredQuestion, submission.review);
      } else if (mountedRef.current) {
        const unsubscribe = answersRepository.subscribeToCorrection(submission.clientOpId, (outcome) => {
          if (outcome.status === 'confirmed') applyQuestionCorrection(answeredQuestion, outcome.review);
          else {
            failedQuestionCorrectionsRef.current.set(answeredQuestion.id, submission.clientOpId);
            setFailedReviews((previous) => ({ ...previous, [answeredQuestion.id]: true }));
            setSessionResults(withFailedCorrection);
            watchRefusals();
          }
        });
        correctionUnsubscribesRef.current.push(unsubscribe);
      }
    }
    setReviewResults((previous) => ({ ...previous, ...newReviewResults }));

    const sessionData: SimuladoSessionData = {
      id: config.id,
      config,
      questionIds: questions.map((q) => q.id),
      answers: sessionAnswersRecord,
      startedAt: new Date(Date.now() - totalTimeSpent * 1000).toISOString(),
      completedAt: new Date().toISOString(),
      totalTimeSeconds: totalTimeSpent,
    };

    // Conta trocada e a fila do dono vazia: os dados dele foram apagados do
    // aparelho, e a nota não nasce (HIGIA-17).
    if (owner && getStorageUser() !== owner && getOps(owner).length === 0) return;
    const saved = await simuladosRepository.saveSimuladoSession(sessionData, owner ?? undefined);
    // A gravação pode terminar depois de a pessoa sair, e até em outra conta (HIGIA-16c).
    if (!mountedRef.current) {
      // A pessoa saiu em "Gravando…" (HIGIA-16c): não há tela a atualizar, só quem
      // recarrega os dados quando a nota existir, se a conta ainda for a mesma.
      const noteConfirmed = () => {
        if (getStorageUser() !== owner) return;
        clearDraftAnswers(config.id, owner);
        onSavedAfterExit?.();
      };
      if (saved.status === 'confirmed') noteConfirmed();
      else if (getStorageUser() === owner) {
        // Sem cancelar aqui: a assinatura termina sozinha no aceite.
        simuladosRepository.subscribeToResult(saved.clientOpId, (outcome) => {
          if (outcome.status === 'confirmed') noteConfirmed();
        });
      }
      return;
    }
    setIsFinished(true);

    if (saved.status === 'confirmed') {
      applySimulationResult(saved.result, totalTimeSpent);
    } else {
      noteRefusedRef.current = saved.status === 'failed';
      setSessionResults({
        totalCount: questions.length,
        timeSpentSeconds: totalTimeSpent,
        correctionStatus: noteRefusedRef.current || failedQuestionCorrectionsRef.current.size > 0 ? 'failed' : 'pending',
      });
      const unsubscribe = simuladosRepository.subscribeToResult(saved.clientOpId, (outcome) => {
        if (outcome.status === 'confirmed') applySimulationResult(outcome.result, totalTimeSpent);
        else {
          noteRefusedRef.current = true;
          setSessionResults({
            totalCount: questions.length,
            timeSpentSeconds: totalTimeSpent,
            correctionStatus: 'failed',
          });
        }
      });
      correctionUnsubscribesRef.current.push(unsubscribe);
    }
  
  }, [config, owner, questions, answers, secondsRemaining, elapsedStudySeconds, applyQuestionCorrection, applySimulationResult, watchRefusals, onSavedAfterExit]);

  const handleFinishExam = useCallback(async () => {
    // Conta já trocada: nada é enfileirado e o rascunho do dono fica (HIGIA-17).
    if (isFinished || finishingRef.current || getStorageUser() !== owner) return;
    finishingRef.current = true;
    // O tempo acabou com a janela aberta: ela fecha sozinha e a prova segue para a nota.
    if (exitRequestRef.current) {
      closedByFinishRef.current = true;
      changeExitRequest(null);
    }
    setIsSubmitting(true);
    setFinishError(null);
    try {
      await finishExam();
    } catch {
      // A sessão não foi gravada: recusa que chegou nesse meio-tempo volta a
      // ser recusa comum, e a questão pode ser confirmada de novo.
      sessionBuiltRef.current = false;
      stopWatchingRefusals();
      // Modo Prova: finalizar de novo envia respostas novas, e o que houve com
      // as desta vez não vale para elas.
      if (config.isExamMode) {
        for (const unsubscribe of correctionUnsubscribesRef.current) unsubscribe();
        correctionUnsubscribesRef.current = [];
        failedQuestionCorrectionsRef.current.clear();
        setFailedReviews({});
      }
      for (const [questionId, answer] of Object.entries(studyAnswersRef.current)) {
        if (answer.status !== 'failed') continue;
        failedQuestionCorrectionsRef.current.delete(questionId);
        updateStudyAnswer(questionId, { option: answer.option, status: 'refused' });
      }
      // Nada foi perdido: o rascunho só é apagado depois de gravar tudo. O
      // botão volta a funcionar para tentar de novo.
      setFinishError(
        config.isExamMode
          ? 'Não foi possível gravar a prova agora. Suas respostas continuam guardadas neste aparelho — tente finalizar de novo.'
          : 'Não foi possível gravar a sessão agora. O que você confirmou continua guardado neste aparelho — tente concluir de novo.'
      );
    } finally {
      finishingRef.current = false;
      setIsSubmitting(false);
      // Aberta durante a gravação: o que ela perguntava acabou de se resolver.
      changeExitRequest(null);
    }
  }, [isFinished, owner, finishExam, updateStudyAnswer, changeExitRequest, config.isExamMode, stopWatchingRefusals]);

  // Fim do tempo no Modo Prova (45-A, AUD-17): a finalização roda aqui, com o
  // estado do render atual. Antes, o cronômetro chamava a versão do primeiro
  // render — respostas vazias, tempo inicial —, gravava a prova vazia com
  // nota 0 e apagava o rascunho.
  useEffect(() => {
    if (config.isExamMode && secondsRemaining === 0 && !isFinished) {
      void handleFinishExam();
    }
  }, [config.isExamMode, secondsRemaining, isFinished, handleFinishExam]);

  // Ao fechar, a janela devolve o foco ao botão que a abriu. Se quem a fechou foi
  // o fim do tempo, não: o foco espera pelo título da nota.
  useEffect(() => {
    if (exitRequest || !closedByFinishRef.current) return;
    closedByFinishRef.current = false;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }, [exitRequest]);

  // Terminou: a nota está no topo. Só nesta virada; a nota que chega depois não
  // move a página nem o foco de quem já está revendo as questões.
  useEffect(() => {
    if (!isFinished) return;
    window.scrollTo(0, 0);
    resultTitleRef.current?.focus({ preventScroll: true });
  }, [isFinished]);

  const formatTime = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const remainder = secs % 60;
    return `${mins.toString().padStart(2, '0')}:${remainder.toString().padStart(2, '0')}`;
  };

  const currentQ = questions[currentIdx];
  const isAnswered = (questionId: string) =>
    config.isExamMode ? answers[questionId] !== undefined : countsAsAnswered(studyAnswers[questionId]);
  const answeredCount = questions.filter((q) => isAnswered(q.id)).length;
  // Respostas desta sessão que o servidor recusou. No Modo Estudos, a recusa de
  // antes de finalizar volta a "sem resposta" e não entra.
  const refusedCount = questions.filter((q) =>
    config.isExamMode ? failedReviews[q.id] : studyAnswers[q.id]?.status === 'failed'
  ).length;
  // A Hígia no resultado (HIGIA-10b, R9): só com a nota na tela e toda respondida já corrigida, porque antes disso
  // o que mais pediu revisão ainda pode mudar. Em branco não é erro.
  const [mostrarHigia] = useMostrarHigia();
  const reviewOf = (questionId: string) =>
    config.isExamMode ? reviewResults[questionId] : studyAnswers[questionId]?.review;
  const falaDoResultado =
    mostrarHigia &&
    sessionResults?.correctionStatus === 'confirmed' &&
    questions.every((q) => !isAnswered(q.id) || reviewOf(q.id))
      ? falaDoSimulado(
          questions.filter((q) => isAnswered(q.id) && !reviewOf(q.id)?.isCorrect),
          disciplines
        )
      : null;
  // O quadro só manda usar "Tentar novamente" quando o indicador tem o botão.
  const queue = useSyncQueueStatus(getStorageUser());
  const canRetry = (queue.aviso ?? queue).failed > 0;

  // Há o que perder ao sair: resposta dada sem nota, ou uma gravação em curso.
  const hasSomethingToLose = !isFinished && (isSubmitting || answeredCount > 0);
  const askToExit = (go: () => void) => {
    if (!hasSomethingToLose) return false;
    changeExitRequest({ go });
    return true;
  };
  useImperativeHandle(exitGuardRef, () => ({
    ask: askToExit,
    dismiss: () => {
      const wasOpen = exitRequestRef.current !== null;
      if (wasOpen) changeExitRequest(null);
      return wasOpen;
    },
  }));
  const handleBack = () => {
    const go = () => onFinishSession('simulados');
    if (!askToExit(go)) go();
  };
  const handleConfirmExit = () => {
    const request = exitRequestRef.current;
    changeExitRequest(null);
    request?.go();
  };

  // Fechar a aba ou recarregar: a pergunta é a do navegador. useLayoutEffect para
  // desligá-la no mesmo commit em que a nota aparece (ver EdicaoDaSecao).
  useLayoutEffect(() => {
    if (!hasSomethingToLose) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasSomethingToLose]);

  // No Modo Estudos o cartão segue a sessão o tempo todo; no Modo Prova, desde o
  // fim. Terminada, cada questão mostra só o que houve nesta sessão (HIGIA-7).
  const currentStudy = currentQ && !config.isExamMode ? studyAnswers[currentQ.id] : undefined;
  const sessionCard = () => {
    const common = { isFinishing: isSubmitting, onSelect: selectStudyOption, onConfirm: confirmStudyAnswer };
    if (!isFinished) {
      if (config.isExamMode) return undefined;
      const status = currentStudy?.status ?? 'open';
      return {
        ...common,
        selectedOption: currentStudy?.option ?? null,
        status,
        review: currentStudy?.review ?? null,
        // Recusada com a sessão já montada, antes de a gravação responder.
        isClosed: status === 'failed',
        announces: true,
      };
    }
    const closed = { ...common, isClosed: true, announces: !config.isExamMode };
    if (!currentQ || !isAnswered(currentQ.id)) {
      return { ...closed, selectedOption: null, status: 'unanswered' as const, review: null };
    }
    const review = (config.isExamMode ? reviewResults[currentQ.id] : currentStudy?.review) ?? null;
    const failed = config.isExamMode ? failedReviews[currentQ.id] : currentStudy?.status === 'failed';
    const unresolved = failed ? ('failed' as const) : ('pending' as const);
    return {
      ...closed,
      selectedOption: (config.isExamMode ? answers[currentQ.id] : currentStudy?.option) ?? null,
      status: review ? ('confirmed' as const) : unresolved,
      review,
    };
  };

  return (
    <div className="space-y-6 pb-20">
      {/* Top Session Bar */}
      <div data-barra-fixa className="sticky top-[61px] z-20 bg-white/95 dark:bg-[#0B1220]/95 backdrop-blur-md border-b border-slate-200 dark:border-[#243452] px-4 lg:px-8 py-3 -mx-4 lg:-mx-8">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleBack}
              className="p-1.5 rounded-xl border border-slate-200 dark:border-[#243452] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              title="Sair do simulado"
              aria-label="Sair do simulado"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <h2 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">{config.name}</h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Questão {currentIdx + 1} de {questions.length} • {answeredCount} respondidas
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Timer: Contagem regressiva no Modo Prova OU Indicador de Modo Estudos sem tempo limite */}
            {config.isExamMode ? (
              <div
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-mono font-bold text-xs ${
                  secondsRemaining < 120
                    ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 animate-pulse'
                    : 'bg-slate-100 dark:bg-[#142038] text-slate-800 dark:text-slate-200'
                }`}
              >
                <Timer className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                <span>{formatTime(secondsRemaining)}</span>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 font-semibold text-xs border border-teal-200/60 dark:border-teal-800/60">
                <BookOpen className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                <span>Modo Estudos (Sem limite de tempo)</span>
              </div>
            )}

            {!isFinished && (
              <button
                type="button"
                onClick={() => void handleFinishExam()}
                disabled={isSubmitting}
                className="px-4 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white font-bold text-xs elev-xs transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-wait"
              >
                {isSubmitting ? 'Gravando…' : config.isExamMode ? 'Finalizar Prova' : 'Concluir Sessão'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Terminado: a nota é o primeiro bloco, na largura toda (HIGIA-7) */}
      {isFinished && sessionResults && (
        <div className="max-w-6xl mx-auto bg-gradient-to-br from-slate-900 via-teal-950 to-slate-900 text-white rounded-3xl p-5 sm:p-6 elev-md space-y-4 border border-teal-800/30">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <h2
              ref={resultTitleRef}
              tabIndex={-1}
              className="text-xs font-bold text-teal-400 uppercase tracking-wider focus:outline-hidden"
            >
              Resultado do Simulado
            </h2>
            <span className="text-xs text-slate-300">
              {Math.floor(sessionResults.timeSpentSeconds / 60)} min gastos
            </span>
          </div>

          <div className="text-center py-2">
            {sessionResults.correctionStatus === 'pending' ? (
              <div role="status" className="space-y-1">
                <span className="text-lg font-extrabold text-amber-300">Correção pendente</span>
                <p className="text-xs text-slate-300">A nota aparecerá quando o servidor confirmar as respostas.</p>
              </div>
            ) : sessionResults.correctionStatus === 'failed' ? (
              <div role="alert" className="space-y-1">
                <span className="text-lg font-extrabold text-rose-300">Falha na correção</span>
                <p className="text-xs text-slate-300">
                  Suas respostas continuam guardadas.
                  {canRetry && ' Use “Tentar novamente” no indicador de sincronização.'}
                </p>
              </div>
            ) : (
              <>
                <span className="text-5xl font-extrabold text-white">
                  {sessionResults.scorePercent}%
                </span>
                <p className="text-sm font-semibold text-slate-200 mt-1">
                  Você acertou {sessionResults.correctCount} de {sessionResults.totalCount} questões
                </p>
                {refusedCount > 0 && (
                  <p className="text-xs text-amber-300 mt-1">
                    {refusedCount === 1
                      ? '1 resposta não foi aceita pelo servidor e não contou como acerto.'
                      : `${refusedCount} respostas não foram aceitas pelo servidor e não contaram como acerto.`}
                  </p>
                )}
              </>
            )}
          </div>

          {falaDoResultado && <FalaDaHigia fala={falaDoResultado} disposicao="ao-lado" tamanho="media" />}

          <div className="pt-4 border-t border-white/10 space-y-4 text-sm">
            <div className="space-y-1 text-slate-200">
              {sessionResults.correctionStatus === 'pending' ? (
                <p>Nenhuma resposta será tratada como erro antes da confirmação.</p>
              ) : sessionResults.correctionStatus === 'failed' ? (
                <p>A nota não será exibida até o servidor confirmar todas as tentativas.</p>
              ) : (
                resultNotes(answeredCount, sessionResults.correctCount ?? 0, sessionResults.totalCount, refusedCount).map(
                  (note) => <p key={note}>{note}</p>
                )
              )}
            </div>
            <button
              type="button"
              onClick={() => onFinishSession('dashboard')}
              className="w-full sm:w-auto sm:min-w-64 sm:mx-auto block min-h-12 px-6 py-2 rounded-2xl bg-teal-700 hover:bg-teal-800 text-white font-bold transition-colors cursor-pointer"
            >
              Voltar ao Início
            </button>
          </div>
        </div>
      )}

      {finishError && (
        <div className="max-w-6xl mx-auto px-4 lg:px-0">
          <div
            role="alert"
            className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-rose-900 dark:text-rose-200 text-xs font-semibold flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <span>{finishError}</span>
          </div>
        </div>
      )}

      {/* Aviso de quantidade indisponível */}
      {typeof requestedCount === 'number' &&
        typeof eligibleCount === 'number' &&
        questions.length < requestedCount && (
          <div className="max-w-6xl mx-auto px-4 lg:px-0">
            <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs font-semibold flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <span>
                {eligibleCount === 0
                  ? 'Nenhuma questão elegível foi encontrada para os filtros escolhidos. Ajuste os filtros do Criador de Simulados e tente novamente.'
                  : `Você pediu ${requestedCount} questões, mas só ${eligibleCount} são elegíveis para os filtros escolhidos. A sessão foi montada com as ${questions.length} disponíveis.`}
              </span>
            </div>
          </div>
        )}

      {/* Main Container */}
      <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 pt-4">
        {/* Left / Navigation Palette (3 cols) */}
        <div className={`lg:col-span-4 lg:order-1 space-y-4 ${isFinished ? 'order-1' : 'order-2'}`}>
          {/* Questions Grid */}
          <div className="bg-white dark:bg-[#0F172A] rounded-3xl border border-slate-200 dark:border-[#243452] p-5 elev-xs">
            <h3
              className={`text-xs font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 ${
                isFinished ? 'mb-1' : 'mb-3'
              }`}
            >
              Matriz de Questões
            </h3>
            {isFinished && (
              <p className="mb-3 text-sm text-slate-600 dark:text-slate-300">Toque num número para ver a questão.</p>
            )}
            <div className="grid grid-cols-5 gap-2">
              {questions.map((q, idx) => {
                const isSelected = isAnswered(q.id);
                const isCurrent = currentIdx === idx;
                const review = config.isExamMode ? reviewResults[q.id] : studyAnswers[q.id]?.review;
                const isCor = isFinished && !!review?.isCorrect;
                const isWrong = isFinished && isSelected && !!review && !isCor;

                let btnClass = 'bg-slate-100 dark:bg-[#142038] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700';
                if (isFinished) {
                  if (isCor) btnClass = 'bg-emerald-600 text-white font-bold';
                  else if (isWrong) btnClass = 'bg-rose-600 text-white font-bold';
                  else btnClass = 'bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-500';
                } else {
                  if (isCurrent) btnClass = 'bg-teal-800 text-white font-bold ring-2 ring-teal-400';
                  else if (isSelected) btnClass = 'bg-teal-100 dark:bg-teal-950/60 text-teal-900 dark:text-teal-200 font-bold border border-teal-300 dark:border-teal-700';
                }

                return (
                  <button
                    key={q.id}
                    onClick={() => setCurrentIdx(idx)}
                    className={`h-10 rounded-xl text-xs font-bold flex items-center justify-center transition-all cursor-pointer ${btnClass}`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>

            <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-400 dark:text-slate-500">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-teal-600" /> Respondida
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-slate-200 dark:bg-slate-700" /> Pendente
              </span>
            </div>
          </div>
        </div>

        {/* Right / Question Detail (8 cols) */}
        <div className={`lg:col-span-8 lg:order-2 space-y-6 ${isFinished ? 'order-2' : 'order-1'}`}>
          {currentQ ? (
            <QuestionCard
              question={currentQ}
              discipline={disciplines.find((d) => d.id === currentQ.disciplineId)}
              theme={themes.find((t) => t.id === currentQ.themeId)}
              compendiums={compendiums}
              onOpenCompendium={onOpenCompendium}
              isExamMode={!isFinished && config.isExamMode}
              selectedOptionInExam={config.isExamMode ? answers[currentQ.id] : currentStudy?.option}
              onSelectOptionInExam={handleSelectAnswer}
              studySession={sessionCard()}
            />
          ) : (
            <div className="p-8 text-center bg-white dark:bg-[#0F172A] rounded-3xl border border-slate-200 dark:border-[#243452] text-slate-600 dark:text-slate-400">
              Nenhuma questão selecionada.
            </div>
          )}

          {/* Navigation Prev / Next Buttons */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
            <button
              onClick={() => setCurrentIdx((prev) => Math.max(0, prev - 1))}
              disabled={currentIdx === 0}
              className={`w-full sm:w-auto px-4 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 border transition-colors cursor-pointer ${
                currentIdx === 0
                  ? 'bg-slate-100 dark:bg-slate-800/60 text-slate-400 dark:text-slate-500 border-slate-200 dark:border-[#243452] cursor-not-allowed'
                  : 'bg-white dark:bg-[#0F172A] text-slate-700 dark:text-slate-300 border-slate-300 dark:border-[#243452] hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Questão Anterior</span>
            </button>

            <div className="hidden sm:inline-flex items-center gap-1.5 text-[11px] text-slate-400 dark:text-slate-500 font-medium">
              {!isFinished && (
                <>
                  <span>Marcar:</span>
                  <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#142038] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 font-mono text-[10px]">A-Z / 1-9</kbd>
                  <span className="text-slate-300 dark:text-slate-600">·</span>
                </>
              )}
              <span>Navegar:</span>
              <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#142038] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 font-mono text-[10px]">←/→</kbd>
            </div>

            <button
              onClick={() => setCurrentIdx((prev) => Math.min(questions.length - 1, prev + 1))}
              disabled={currentIdx === questions.length - 1}
              className={`w-full sm:w-auto px-4 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 border transition-colors cursor-pointer ${
                currentIdx === questions.length - 1
                  ? 'bg-slate-100 dark:bg-slate-800/60 text-slate-400 dark:text-slate-500 border-slate-200 dark:border-[#243452] cursor-not-allowed'
                  : 'bg-teal-700 dark:bg-teal-600 text-white border-teal-700 dark:border-teal-600 hover:bg-teal-800 dark:hover:bg-teal-500'
              }`}
            >
              <span>Próxima Questão</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {exitRequest && !isFinished && (
        <SairDoSimuladoDialog
          answered={answeredCount}
          total={questions.length}
          isExamMode={config.isExamMode}
          isSaving={isSubmitting}
          onContinue={() => changeExitRequest(null)}
          onExit={handleConfirmExit}
        />
      )}
    </div>
  );
};
