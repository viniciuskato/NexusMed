import { formatToAbntCitation } from '../../utils/bibliographicSources';
import { onActivationKey } from '../../utils/keyboardActivation';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  BookOpen,
  Sparkles,
  Bookmark,
  AlertCircle,
  EyeOff,
  ThumbsUp,
  ThumbsDown,
  ExternalLink,
} from 'lucide-react';
import { Question, QuestionAnswerRecord, QuestionReviewResult, Discipline, Theme, QuestionReactionValue, Compendium } from '../../types';
import { parseInline } from '../common/SafeMarkdown';
import { bookmarksRepository } from '../../repositories/BookmarksRepository';
import { answersRepository } from '../../repositories/AnswersRepository';
import { questionsRepository } from '../../repositories/QuestionsRepository';
import { errorNotebookRepository } from '../../repositories/ErrorNotebookRepository';
import { questionReactionsRepository } from '../../repositories/QuestionReactionsRepository';
import { triggerCelebration, CELEBRATION_STREAK_LENGTH } from '../../services/celebracao';
import { ContextualFeedbackPopover } from '../feedback/ContextualFeedbackPopover';
import { SeloDaQuestao, useSeloDaQuestao } from '../material/SeloDeRevisao';
import { ReportarErroDaQuestao } from '../material/ReportarErroDoMaterial';
import { MATERIAIS_NA_TELA } from '../../config/materiaisNaTela';
import { ConnectionNotice } from '../common/ConnectionNotice';
import { LoadStatus, loadStatusOf } from '../../services/connectivity';
import { useAutoRetry } from '../../hooks/useAutoRetry';
import { soQuestoesDeResidencia } from '../../utils/questoesDeResidencia';
import { diaLocal } from '../../utils/diaLocal';
import { textoDaDificuldade } from '../../utils/dificuldade';
import { linhaDepoisDoAcerto, VOLTA_AMANHA } from '../../utils/revisaoDoDia';
import { selo as estiloDeSelo } from '../common/estilos';
import { QuadroDoResultado } from './QuadroDoResultado';
import { PerguntaDoMotivo } from './MotivoDoErro';
import { useMostrarHigia } from '../../hooks/useMostrarHigia';
import { falaDoAcerto, falaDoErro, type Fala } from '../../utils/falaDaHigia';
import { FalaDaHigia } from '../higia/FalaDaHigia';

const CORRECTION_FAILED_MESSAGE = 'Não foi possível confirmar a resposta. Revise a alternativa e tente novamente.';
const SEND_FAILED_MESSAGE = 'Não foi possível enviar a resposta agora. Tente novamente.';
const PENDING_TEXT = 'Resposta guardada. Aguardando o servidor confirmar o gabarito.';
/** Simulado terminado (HIGIA-7): o que o cartão diz quando não há resultado a mostrar. */
const CLOSED_TEXT = {
  unanswered: 'Você não respondeu esta questão. O gabarito aparece quando você a responder em Questões.',
  failed: 'Esta resposta não foi aceita pelo servidor e não contou.',
  pending: PENDING_TEXT,
};
/** O Enter de um campo de escolha, texto editável ou janela é deles, não da questão. */
const emCampoOuJanela = (alvo: HTMLElement | null) =>
  !!alvo && (alvo.isContentEditable || !!alvo.closest('select, [role="dialog"]'));
/** E o de um botão ou link, deles (as alternativas tratam o próprio Enter). */
const emBotaoOuLink = (alvo: HTMLElement | null) => !!alvo?.closest('button, a, [role="button"]');

/**
 * Desce até o quadro do resultado (HIGIA-10b, R8), abaixo das barras presas no topo: a do app e, no simulado e na
 * revisão, a da sessão. Com "menos movimento", vai direto.
 */
function rolarAte(alvo: HTMLElement) {
  const barras = [...document.querySelectorAll<HTMLElement>('[data-barra-fixa]')];
  const coberto = Math.max(0, ...barras.map((b) => (parseFloat(getComputedStyle(b).top) || 0) + b.offsetHeight));
  const direto = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({
    top: window.scrollY + alvo.getBoundingClientRect().top - coberto - 8,
    behavior: direto ? 'instant' : 'smooth',
  });
}

interface QuestionCardProps {
  question: Question;
  discipline?: Discipline;
  theme?: Theme;
  compendiums?: Compendium[];
  onOpenCompendium: (compendiumId?: string, sectionId?: string, originQuestionId?: string) => void;
  onAnswerRecorded?: (record: QuestionAnswerRecord) => void;
  isExamMode?: boolean;
  selectedOptionInExam?: string;
  onSelectOptionInExam?: (opt: string) => void;
  /**
   * Simulado no Modo Estudos (HIGIA-4) e, depois de terminado, nos dois modos
   * (HIGIA-7): a resposta é da sessão, que a guarda por questão, grava a
   * tentativa e acompanha a correção. Com esta prop o cartão só mostra esse
   * estado e devolve os gestos; a resposta do histórico não entra. Favorito e
   * reação seguem por conta do cartão.
   */
  studySession?: {
    selectedOption: string | null;
    /** `unanswered` e `failed` (resposta recusada pelo servidor) só existem com a sessão fechada. */
    status: 'open' | 'sending' | 'pending' | 'confirmed' | 'refused' | 'unanswered' | 'failed';
    review: QuestionReviewResult | null;
    /** A sessão terminou: o cartão mostra o que houve e não aceita mais resposta. */
    isClosed: boolean;
    /** Avisar acerto e erro quando o resultado chega (não no Modo Prova, que corrige tudo no fim). */
    announces: boolean;
    /** A sessão está sendo gravada: não dá para confirmar mais nada. */
    isFinishing: boolean;
    onSelect: (questionId: string, letter: string) => void;
    onConfirm: (questionId: string) => void;
  };
  /**
   * Às cegas (HIGIA-11a), no cartão avulso: antes da correção, nada da resposta anterior é pedido nem mostrado
   * (resposta, gabarito, reação). A reação é lida depois dela.
   */
  blind?: boolean;
  /** A pessoa confirmou uma resposta neste cartão; o envio começou. */
  onAnswerSubmitted?: () => void;
  /**
   * Resposta/favorito/reação já resolvidos em lote pelo componente pai (ex.:
   * <QuestionsView>, que busca os três de uma vez para TODOS os cartões
   * visíveis). Quando presente, evita que este cartão dispare sua própria
   * consulta individual — com filtros como "Todas"/"Erros" renderizando até
   * as 393 questões de uma vez (sem paginação), 3 requisições por cartão
   * viravam centenas de requisições concorrentes pela mesma informação
   * (Prompt 10-A). Contextos que não passam esta prop (prova/simulado,
   * questão única) continuam buscando por conta própria, como antes.
   */
  hydrated?: {
    answer: QuestionAnswerRecord | null;
    bookmarked: boolean;
    reaction: QuestionReactionValue | null;
    /** `false` enquanto a carga do pai não deu certo (sem rede): o favorito não é conhecido (45-G). */
    known?: boolean;
  };
}

export const QuestionCard: React.FC<QuestionCardProps> = ({
  question,
  discipline,
  theme,
  compendiums,
  onOpenCompendium,
  onAnswerRecorded,
  isExamMode = false,
  selectedOptionInExam,
  onSelectOptionInExam,
  studySession,
  blind = false,
  onAnswerSubmitted,
  hydrated,
}) => {
  const inStudySession = studySession !== undefined;
  const studyStatus = studySession?.status;
  const onStudySelect = studySession?.onSelect;
  const onStudyConfirm = studySession?.onConfirm;
  const isClosed = studySession?.isClosed ?? false;
  const announces = studySession?.announces ?? false;

  // Local state for study mode (o cartão avulso; na sessão vale o que ela passa)
  const [ownSelectedOption, setSelectedOption] = useState<string | null>(
    selectedOptionInExam || null
  );
  // Na prova em andamento, a marcada é a que o pai guarda: acende no toque (HIGIA-7).
  const examSelectedOption = isExamMode ? selectedOptionInExam ?? null : ownSelectedOption;
  const selectedOption = studySession ? studySession.selectedOption : examSelectedOption;
  const [ownIsSubmitted, setIsSubmitted] = useState<boolean>(false);
  const isSubmitted = studySession ? studyStatus === 'confirmed' : ownIsSubmitted;
  const [isBookmarked, setIsBookmarked] = useState<boolean>(false);
  // Riscos por questão: o cartão do simulado é um só para todas elas.
  const [eliminatedByQuestion, setEliminatedByQuestion] = useState<Record<string, string[]>>({});
  const eliminatedOptions = eliminatedByQuestion[question.id] ?? [];
  const [errorReason, setErrorReason] = useState<QuestionAnswerRecord['errorReason']>('lacuna_teorica');
  const [, setShowErrorTagger] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  // Gabarito (quem está correta, explicação por alternativa) obtido via RPC —
  // question.options[].isCorrect/.explanation vêm sempre vazios para o
  // estudante, pois question_option_keys/question_answer_keys não têm
  // policy de SELECT direto (ver rls_policies.sql).
  const [ownReviewResult, setReviewResult] = useState<QuestionReviewResult | null>(null);
  const reviewResult = studySession ? studySession.review : ownReviewResult;
  const [ownIsAnswerSubmitting, setIsAnswerSubmitting] = useState(false);
  const isAnswerSubmitting = studySession ? studyStatus === 'sending' : ownIsAnswerSubmitting;
  const [ownIsCorrectionPending, setIsCorrectionPending] = useState(false);
  const isCorrectionPending = studySession ? studyStatus === 'pending' : ownIsCorrectionPending;
  // A ref fecha a janela entre o clique e o re-render: dois cliques no mesmo
  // tick nunca criam duas operações/client_op_id diferentes.
  const answerSubmissionRef = useRef(false);
  const correctionUnsubscribeRef = useRef<(() => void) | null>(null);
  const correctionAppliedRef = useRef(false);
  // O estudante já respondeu neste card, nesta sessão (45-G, revisão do #93).
  // A partir daí, recarregar os dados (nova tentativa sem rede, "Tentar
  // agora", ou o pai hidratando de novo quando a carga dele volta) não mexe
  // mais na resposta, na correção pendente nem na assinatura dela: o servidor
  // pode ainda não ter a resposta que está na fila, e a releitura a apagaria da
  // tela.
  const sessionAnswerRef = useRef(false);
  const [myReaction, setMyReaction] = useState<QuestionReactionValue | null>(null);
  // Distingue "reidratado de uma tentativa já existente no servidor" de
  // "respondida agora, nesta sessão" — usado só para não confundir os dois
  // casos (ex.: nunca disparar confete/toast/XP pela hidratação) e para
  // testes automatizados conseguirem afirmar qual dos dois aconteceu.
  const [ownAnswerOrigin, setAnswerOrigin] = useState<'hydrated' | 'session' | null>(null);
  const answerOrigin = studySession ? (isSubmitted ? 'session' : null) : ownAnswerOrigin;
  // "Foi no chute" (HIGIA-11a): em toda questão que aceita resposta fora do simulado. Depois da correção
  // continua à vista, travada, só na resposta dada agora.
  const [isGuess, setIsGuess] = useState(false);
  const offersGuess = !isExamMode && !inStudySession && (!isSubmitted || answerOrigin === 'session');
  // Quando a questão volta (HIGIA-11b), só depois de uma resposta dada agora; nunca no simulado.
  const [returnText, setReturnText] = useState<string | null>(null);
  // Muda a cada questão mostrada e é nulo fora da tela: o que chega atrasado confere aqui antes de mexer em algo.
  const shownRef = useRef<symbol | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // A correção que chegou nesta visita (HIGIA-10b, R6 e R8): só dela saem a Hígia, a rolagem e a pergunta do motivo
  // (HIGIA-12a). Resposta que já estava gravada, ou que foi corrigida com outra questão na tela, não conta.
  // `rolar`: chegou na hora.
  const [agora, setAgora] = useState<{ questionId: string; rolar: boolean } | null>(null);
  const [mostrarHigia] = useMostrarHigia();
  const [acerto, setAcerto] = useState<{ questionId: string; fala: Fala } | null>(null);
  const anuncioRef = useRef<HTMLDivElement>(null);
  // O envio que a pessoa acabou de fazer neste cartão, na sessão: só a correção dele, vinda direto, move a página.
  // Qualquer outro estado depois do envio (pendente, recusada) e a troca de questão o desfazem.
  const [envio, setEnvio] = useState<string | null>(null);
  // Durante o desenho, para a Hígia entrar junto com o quadro e a questão nova nunca herdar nada da anterior.
  const [visto, setVisto] = useState({ questionId: question.id, status: studyStatus });
  if (visto.questionId !== question.id || visto.status !== studyStatus) {
    setVisto({ questionId: question.id, status: studyStatus });
    if (visto.questionId !== question.id || studyStatus !== 'sending') setEnvio(null);
    if (visto.questionId !== question.id) setAgora(null);
    else if (visto.status && studyStatus === 'confirmed' && announces) {
      setAgora({ questionId: question.id, rolar: envio === question.id && !isClosed });
    }
  }
  useEffect(() => {
    if (agora?.rolar && anuncioRef.current) rolarAte(anuncioRef.current);
  }, [agora]);

  // Material da biblioteca associado
  const matchedCompendium = compendiums?.find((c) => c.id === question.compendiumRefId);
  const compendiumIdToOpen = matchedCompendium?.id || question.compendiumRefId;
  const hasValidMaterial = Boolean(
    question.compendiumRefId &&
    question.compendiumRefId.trim() !== '' &&
    (!compendiums || compendiums.length === 0 || matchedCompendium)
  );

  // Chave estável derivada de `hydrated` para a dependência do useEffect
  // abaixo. `hydrated` é um objeto NOVO a cada render do pai (`<QuestionsView>`
  // recria o literal `{ answer, bookmarked, reaction }` toda vez) — depender
  // do objeto em si reexecutaria a hidratação (inclusive a chamada de rede
  // de `getQuestionReview`) a cada tecla digitada na busca/filtro do pai.
  // Os valores primitivos abaixo só mudam quando o CONTEÚDO realmente muda.
  const hydratedKey = hydrated
    ? `${hydrated.answer?.selectedOption ?? ''}|${hydrated.answer?.isCorrect ?? ''}|${
        hydrated.answer?.timestamp ?? ''
      }|${hydrated.bookmarked}|${hydrated.reaction ?? ''}|${hydrated.known !== false}`
    : null;

  const [isHovered, setIsHovered] = useState(false);
  const selo = useSeloDaQuestao(question.id);
  // Carga do card avulso (sem `hydrated`), do servidor (45-G, D-2). Numa
  // falha, só o que chegou é aplicado; o resto fica como estava, o aviso
  // aparece e a carga tenta de novo sozinha (useAutoRetry). Enquanto o
  // favorito não é conhecido, o botão fica desativado — senão gravaria a
  // partir de um estado que a tela não sabe (AUD-29).
  const [hydrateStatus, setHydrateStatus] = useState<LoadStatus>('ok');
  const [bookmarkKnown, setBookmarkKnown] = useState(true);
  // Se a reação já existe pra esta questão (45-G, revisão do #93, item 5) —
  // mesmo padrão do favorito (AUD-29): enquanto não é conhecida, o botão
  // fica desativado, nunca grava por cima de um estado que a tela não sabe.
  const [reactionKnown, setReactionKnown] = useState(true);
  const [hydrateAttempt, setHydrateAttempt] = useState(0);
  // Às cegas, a reação espera a correção, e o favorito já lido não é pedido de
  // novo (a releitura poderia desfazer na tela um toque que ainda está subindo).
  const reactionAllowed = !blind || ownIsSubmitted;
  const bookmarkLoadedRef = useRef(false);
  useAutoRetry(hydrateStatus, () => setHydrateAttempt((n) => n + 1));

  // Troca de questão: zera o estado de envio E o que a tela mostra da
  // questão anterior (seleção, "respondida", reação) — nunca numa nova
  // tentativa de carga (ver sessionAnswerRef). Sem isto, um card reaproveitado
  // sem remontar (SimuladoSession não usa `key`) mostrava a questão nova já
  // "respondida", com a seleção e a reação da anterior sempre que a carga da
  // nova falhasse antes de zerar esses estados (revisão do #93, item 5).
  useEffect(() => {
    // `selectedOptionInExam || null`, não `null` puro: no modo prova o pai
    // (SimuladoSession) guarda a seleção de cada questão fora deste card
    // (que é reaproveitado sem `key`) e a repassa por essa prop — zerar pra
    // `null` sempre perderia essa seleção ao navegar. No modo estudo essa
    // prop nunca vem preenchida, então o efeito é o mesmo: zera.
    setSelectedOption(selectedOptionInExam || null);
    setIsSubmitted(false);
    setIsGuess(false);
    setReturnText(null);
    shownRef.current = Symbol(question.id);
    setAnswerOrigin(null);
    bookmarkLoadedRef.current = false;
    setMyReaction(null);
    setReactionKnown(false);
    setReviewResult(null);
    setIsCorrectionPending(false);
    setIsAnswerSubmitting(false);
    answerSubmissionRef.current = false;
    correctionAppliedRef.current = false;
    sessionAnswerRef.current = false;
    correctionUnsubscribeRef.current?.();
    correctionUnsubscribeRef.current = null;
    // Só reage à troca de questão (ou à sessão que solta o cartão, no fim do
    // simulado) — `selectedOptionInExam` é lido aqui
    // sempre como o valor mais atual (fecha sobre o parâmetro do render
    // corrente), mas não deve reexecutar este reset a cada tecla/seleção.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question.id, inStudySession]);

  useEffect(() => {
    let cancelled = false;

    // `ownsStatus`: marca `hydrateStatus` 'ok' quando o gabarito chega ou
    // quando não há nada pra buscar — no card hidratado (nada mais por
    // carregar aqui) e no avulso quando as três cargas abaixo deram certo. Um
    // gabarito que chega depois de um favorito/reação que falhou não pode
    // apagar aquele aviso.
    const applyAnswer = async (initialAnswer: QuestionAnswerRecord | null, ownsStatus: boolean) => {
      if (cancelled || sessionAnswerRef.current) return; // resposta desta sessão manda
      if (!isExamMode) {
        setSelectedOption(initialAnswer?.selectedOption || selectedOptionInExam || null);
        setIsSubmitted(!!initialAnswer);
        setAnswerOrigin(initialAnswer ? 'hydrated' : null);
      }
      setErrorReason(initialAnswer?.errorReason || 'lacuna_teorica');
      setReviewResult(null);
      if (isExamMode || !initialAnswer) {
        if (ownsStatus) setHydrateStatus('ok');
        return;
      }
      try {
        const review = await questionsRepository.getQuestionReview(question.id);
        if (!cancelled && !sessionAnswerRef.current) {
          setReviewResult(review);
          if (ownsStatus) setHydrateStatus('ok');
        }
      } catch (err) {
        // Gabarito não pôde ser (re)carregado agora — sem isto, o `catch`
        // engolia o erro, `hydrateStatus` continuava 'ok' e o quadro vermelho
        // de erro aparecia mesmo com resposta certa, porque `isCorrect`
        // depende só do gabarito (revisão do #93, item 4). Mostra o aviso de
        // rede e deixa o useAutoRetry tentar de novo. Chamar com o MESMO
        // status de erro que já estava (nova tentativa que falha de novo)
        // não gera re-render — é isso que impede o "flip" pra 'ok' e de
        // volta que reiniciava o backoff do useAutoRetry a cada tentativa
        // (revisão do #93/rodada 2, item 3).
        if (!cancelled && !sessionAnswerRef.current) setHydrateStatus(loadStatusOf(err));
      }
    };

    if (hydrated) {
      // O aviso de rede do favorito/reação fica com o pai, que fez a carga
      // (45-G) — só o gabarito é buscado aqui, e só ele decide o status
      // (nunca `setHydrateStatus('ok')` antes de saber se essa busca deu
      // certo: fazer isso a cada nova tentativa jogava o status pra 'ok' e
      // de volta pro erro, resetando o backoff do useAutoRetry sempre).
      setBookmarkKnown(hydrated.known !== false);
      setReactionKnown(hydrated.known !== false);
      setIsBookmarked(hydrated.bookmarked);
      setMyReaction(hydrated.reaction);
      void applyAnswer(hydrated.answer, true);
      return () => {
        cancelled = true;
      };
    }

    (async () => {
      const [answersResult, bookmarksResult, reactionResult] = await Promise.allSettled([
        // Na sessão de estudos e às cegas a resposta do histórico não interessa: nem busca.
        inStudySession || blind
          ? Promise.resolve<Record<string, QuestionAnswerRecord>>({})
          : answersRepository.getAnswers(),
        blind && bookmarkLoadedRef.current ? Promise.resolve(null) : bookmarksRepository.getBookmarks(),
        reactionAllowed ? questionReactionsRepository.getMyReaction(question.id) : Promise.resolve(null),
      ]);
      if (cancelled) return;

      const failure = [answersResult, bookmarksResult, reactionResult].find((r) => r.status === 'rejected');
      // Sem falha, quem põe 'ok' é o `applyAnswer` (`ownsStatus`), só depois
      // do gabarito — pôr 'ok' aqui e o erro de novo quando o gabarito falha
      // fazia o aviso piscar e zerava a espera do useAutoRetry a cada
      // tentativa (#93-R1). Resposta desta sessão: não há gabarito a buscar.
      if (failure) setHydrateStatus(loadStatusOf((failure as PromiseRejectedResult).reason));
      else if (sessionAnswerRef.current || inStudySession || blind) setHydrateStatus('ok');
      setBookmarkKnown(bookmarksResult.status === 'fulfilled');
      setReactionKnown(reactionAllowed && reactionResult.status === 'fulfilled');

      if (bookmarksResult.status === 'fulfilled' && bookmarksResult.value) {
        setIsBookmarked(bookmarksResult.value.questions.includes(question.id));
        bookmarkLoadedRef.current = true;
      }
      if (reactionResult.status === 'fulfilled') setMyReaction(reactionResult.value);
      if (inStudySession || blind) return;
      if (answersResult.status === 'fulfilled') await applyAnswer(answersResult.value[question.id] ?? null, !failure);
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question.id, hydratedKey, hydrateAttempt, inStudySession, reactionAllowed]);

  useEffect(
    () => () => {
      shownRef.current = null;
      clearTimeout(toastTimerRef.current);
      correctionUnsubscribeRef.current?.();
      correctionUnsubscribeRef.current = null;
    },
    []
  );

  // Confete automático só em marcos reais: ao completar uma sequência de
  // CELEBRATION_STREAK_LENGTH respostas corretas seguidas dentro da mesma
  // disciplina. Calculado em memória a partir de `answers`, sem persistir
  // nada novo no banco.
  // Sem dependências reais: só lê repositórios (sempre busca o estado mais
  // recente no momento da chamada) e o `question.disciplineId` do parâmetro
  // do closure de `question`, que é recriada abaixo via handleConfirmAnswer
  // com a `question` corrente. Estabilizada para poder entrar honestamente
  // na lista de deps de handleConfirmAnswer.
  const checkStreakCelebration = useCallback(async () => {
    const [allAnswers, allQuestions] = await Promise.all([
      answersRepository.getAnswers(),
      questionsRepository.getQuestions(),
    ]);
    // D-14: a sequência de acertos só olha respostas a questões de residência.
    const disciplineByQuestionId = new Map(soQuestoesDeResidencia(allQuestions).map((q) => [q.id, q.disciplineId]));

    const sameDisciplineAnswers = Object.values(allAnswers)
      .filter((a) => disciplineByQuestionId.get(a.questionId) === question.disciplineId)
      .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

    let streak = 0;
    for (let i = sameDisciplineAnswers.length - 1; i >= 0; i--) {
      if (!sameDisciplineAnswers[i].isCorrect) break;
      streak++;
    }

    if (shownRef.current && streak > 0 && streak % CELEBRATION_STREAK_LENGTH === 0) {
      triggerCelebration();
    }
    return streak;
  }, [question.disciplineId]);

  // setToastMessage é estável (setState do React); sem dependências reais.
  const showToast = useCallback((msg: string) => {
    if (!shownRef.current) return;
    clearTimeout(toastTimerRef.current);
    setToastMessage(msg);
    toastTimerRef.current = setTimeout(() => setToastMessage(null), 3500);
  }, []);

  // O erro volta amanhã, e isso não depende de leitura nenhuma. O acerto relê o servidor: quem decide é a agenda,
  // e outro aparelho pode ter respondido. Sem a releitura, o resultado fica sem a linha.
  const showReturn = useCallback(async (isCorrect: boolean, noChute: boolean) => {
    if (!isCorrect) {
      setReturnText(VOLTA_AMANHA);
      return;
    }
    const shown = shownRef.current;
    try {
      const [attempts, errorLogs] = await Promise.all([
        answersRepository.getAttempts(),
        errorNotebookRepository.getErrorLogs(),
      ]);
      const text = linhaDepoisDoAcerto(question.id, attempts, errorLogs, noChute, diaLocal(new Date()));
      if (shownRef.current === shown) setReturnText(text);
    } catch {
      // Sem a linha.
    }
  }, [question.id]);

  // Depois de um acerto, o confete e a fala da Hígia leem o histórico. O erro não lê nada: a fala dele sai do
  // que já está no quadro. O resultado nunca espera por isto, e o que chega com outra questão na tela é jogado fora.
  const announceResult = useCallback(async (isCorrect: boolean, noChute: boolean) => {
    if (!isCorrect) return;
    const shown = shownRef.current;
    const [sequencia, historico] = await Promise.allSettled([
      checkStreakCelebration(),
      // Numa função `async`: repositório sem `getAttempts` vira falha da promessa, e não um erro solto.
      (async () => answersRepository.getAttempts())(),
    ]);
    if (shownRef.current !== shown) return;
    const fala = falaDoAcerto({
      questionId: question.id,
      sequencia: sequencia.status === 'fulfilled' ? sequencia.value : 0,
      disciplina: discipline?.name,
      tentativas: historico.status === 'fulfilled' ? historico.value : [],
      noChute,
    });
    if (fala) setAcerto({ questionId: question.id, fala });
  }, [question.id, discipline?.name, checkStreakCelebration]);

  // Na sessão de estudos quem envia é ela; o cartão só avisa o que mudou na
  // questão que está na tela. Trocar de questão não é novidade e não avisa.
  const seenStudyRef = useRef<{ questionId: string; status: typeof studyStatus } | null>(null);
  const studyIsCorrect = studySession?.review?.isCorrect ?? false;
  useEffect(() => {
    const seen = seenStudyRef.current;
    seenStudyRef.current = { questionId: question.id, status: studyStatus };
    if (!seen?.status || seen.questionId !== question.id || seen.status === studyStatus) return;
    if (studyStatus === 'confirmed') {
      if (announces) void announceResult(studyIsCorrect, false);
    } else if (studyStatus === 'refused') showToast(CORRECTION_FAILED_MESSAGE);
    else if (studyStatus === 'open' && seen.status === 'sending') showToast(SEND_FAILED_MESSAGE);
  }, [question.id, studyStatus, studyIsCorrect, announces, announceResult, showToast]);

  // Deps reais e completas: cada valor de fora do escopo que a função lê
  // (selectedOption, question, errorReason, onAnswerRecorded) mais as duas
  // funções auxiliares já estabilizadas acima. Isso garante que o atalho de
  // teclado (useEffect abaixo) sempre chame a versão com o `selectedOption`
  // e `question` atuais — nunca uma closure presa ao render em que o
  // listener foi montado.
  const applyConfirmedReview = useCallback(async (
    record: QuestionAnswerRecord,
    review: QuestionReviewResult,
    naHora: boolean
  ) => {
    if (correctionAppliedRef.current) return;
    correctionAppliedRef.current = true;

    const isCorrect = review.isCorrect;
    record.isCorrect = isCorrect;
    record.errorReason = isCorrect ? undefined : errorReason;
    setReviewResult(review);
    setIsCorrectionPending(false);
    setIsSubmitted(true);
    setAnswerOrigin('session');
    setAgora({ questionId: record.questionId, rolar: naHora });
    answerSubmissionRef.current = false;

    if (onAnswerRecorded) onAnswerRecorded(record);

    if (!isCorrect) setShowErrorTagger(true);
    void showReturn(isCorrect, record.answerStrategy === 'guess');
    await announceResult(isCorrect, record.answerStrategy === 'guess');
  }, [errorReason, onAnswerRecorded, showReturn, announceResult]);

  const applyCorrectionFailure = useCallback(() => {
    setIsCorrectionPending(false);
    setIsAnswerSubmitting(false);
    answerSubmissionRef.current = false;
    correctionAppliedRef.current = false;
    showToast(CORRECTION_FAILED_MESSAGE);
  }, [showToast]);

  const handleConfirmAnswer = useCallback(async () => {
    if (onStudyConfirm) {
      if (studyStatus === 'open' || studyStatus === 'refused') setEnvio(question.id);
      onStudyConfirm(question.id);
      return;
    }
    if (!selectedOption || isSubmitted || isCorrectionPending || answerSubmissionRef.current) return;
    answerSubmissionRef.current = true;
    sessionAnswerRef.current = true;
    correctionAppliedRef.current = false;
    setIsAnswerSubmitting(true);

    const record: QuestionAnswerRecord = {
      questionId: question.id,
      selectedOption,
      // Nunca é persistido como correção: o handler só grava o registro
      // local quando a RPC devolver o booleano autoritativo.
      isCorrect: false,
      timestamp: new Date().toISOString(),
      timeSpentSeconds: 45,
      errorReason,
      ...(isGuess ? { answerStrategy: 'guess' as const } : {}),
    };
    onAnswerSubmitted?.();

    try {
      const submission = await answersRepository.recordAnswer(record);
      // A pessoa já saiu: a resposta está guardada, e o resultado aparece onde ela estiver.
      if (!shownRef.current) return;
      if (submission.status === 'confirmed') {
        await applyConfirmedReview(record, submission.review, true);
        return;
      }
      if (submission.status === 'failed') {
        applyCorrectionFailure();
        return;
      }

      setIsCorrectionPending(true);
      setIsAnswerSubmitting(false);
      correctionUnsubscribeRef.current?.();
      correctionUnsubscribeRef.current = answersRepository.subscribeToCorrection(
        submission.clientOpId,
        (outcome) => {
          correctionUnsubscribeRef.current?.();
          correctionUnsubscribeRef.current = null;
          setIsAnswerSubmitting(false);
          if (outcome.status === 'confirmed') void applyConfirmedReview(record, outcome.review, false);
          else applyCorrectionFailure();
        }
      );
    } catch {
      answerSubmissionRef.current = false;
      setIsAnswerSubmitting(false);
      showToast(SEND_FAILED_MESSAGE);
    }
  }, [onStudyConfirm, studyStatus, selectedOption, isSubmitted, isCorrectionPending, question, errorReason, isGuess, onAnswerSubmitted, applyConfirmedReview, applyCorrectionFailure, showToast]);

  // Deps reais e completas: isSubmitted/isExamMode/onSelectOptionInExam são
  // exatamente os valores lidos pelo corpo da função.
  const handleSelectOption = useCallback(
    (letter: string) => {
      if (isClosed || isSubmitted || isAnswerSubmitting || isCorrectionPending) return;
      if (isExamMode) {
        if (onSelectOptionInExam) onSelectOptionInExam(letter);
        return;
      }
      if (onStudySelect) onStudySelect(question.id, letter);
      else setSelectedOption(letter);
    },
    [isClosed, isSubmitted, isAnswerSubmitting, isCorrectionPending, isExamMode, onSelectOptionInExam, onStudySelect, question.id]
  );

  // Com o foco em "Foi no chute", a letra marca a alternativa. O espaço é da caixa, e Enter não faz nada: o
  // atalho abaixo ignora o que vem de um campo.
  const handleGuessKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const option = question.options.find((o) => o.letter === e.key.toUpperCase());
    if (!option) return;
    e.preventDefault();
    handleSelectOption(option.letter);
  };

  // Atalhos de teclado quando o cursor estiver sobre o card; na sessão de
  // estudos, sempre: o cartão é o único da tela.
  useEffect(() => {
    if (isClosed || isSubmitted || isAnswerSubmitting || isCorrectionPending || !(isHovered || inStudySession)) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // Evita disparar atalho se o estudante estiver digitando num input/textarea
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea') return;
      // Ctrl+C, Cmd+C e Alt+letra são do navegador, não da questão (HIGIA-4).
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const target = e.target instanceof HTMLElement ? e.target : null;
      // O foco que um clique deixou num botão ou noutra alternativa ficaria com o Enter que vem a seguir, que é
      // para confirmar a letra marcada agora. O foco de um campo ou de uma janela não é tirado.
      const marcarPelaTecla = (letter: string) => {
        e.preventDefault();
        if (!emCampoOuJanela(target) && document.activeElement instanceof HTMLElement) document.activeElement.blur();
        handleSelectOption(letter);
      };
      if (inStudySession) {
        if (emCampoOuJanela(target)) return;
        const option = /^[1-9]$/.test(e.key)
          ? question.options[Number(e.key) - 1]
          : question.options.find((o) => o.letter === e.key.toUpperCase());
        if (option) {
          marcarPelaTecla(option.letter);
        } else if (e.key === 'Enter' && !e.repeat && !emBotaoOuLink(target)) {
          e.preventDefault();
          void handleConfirmAnswer();
        }
        return;
      }

      const key = e.key.toUpperCase();
      // Sem lista fixa de letras (A-E): qualquer tecla de letra única que
      // corresponda a uma alternativa REAL desta questão funciona como
      // atalho — cobre questões com mais de 5 alternativas sem precisar
      // hardcodear o alfabeto aqui.
      if (/^[A-Z]$/.test(key) && question.options.some((o) => o.letter === key)) {
        marcarPelaTecla(key);
      } else if (e.key === 'Enter' && selectedOption && !isSubmitted && !isExamMode) {
        // HIGIA-13: tecla presa não confirma, e o Enter de um botão ou janela de fora segue para eles.
        if (e.repeat || emCampoOuJanela(target) || emBotaoOuLink(target)) return;
        e.preventDefault();
        handleConfirmAnswer();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
    // handleConfirmAnswer e handleSelectOption agora são estáveis via
    // useCallback com suas próprias deps reais (ver definições acima), então
    // só mudam de identidade quando o que de fato usam muda — o listener é
    // remontado exatamente nesses casos, nunca a cada render, e nunca fica
    // preso a um `selectedOption`/`question` obsoletos.
  }, [isClosed, isSubmitted, isAnswerSubmitting, isCorrectionPending, isHovered, inStudySession, selectedOption, isExamMode, question.options, handleConfirmAnswer, handleSelectOption]);

  // Enter na alternativa já marcada confirma (a primeira vez marca), na sessão de
  // estudos e no cartão avulso. Tecla presa não confirma sozinha.
  const handleOptionKeyDown = (e: React.KeyboardEvent<HTMLElement>, letter: string) => {
    if (isClosed) return;
    const confirms = !isExamMode && e.key === 'Enter' && e.target === e.currentTarget && selectedOption === letter;
    if (confirms && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) void handleConfirmAnswer();
      return;
    }
    onActivationKey(() => handleSelectOption(letter))(e);
  };

  const handleToggleReaction = async (val: 'up' | 'down') => {
    const nextVal = myReaction === val ? null : val;
    setMyReaction(nextVal);
    try {
      if (nextVal) {
        await questionReactionsRepository.setReaction(question.id, nextVal);
      } else {
        await questionReactionsRepository.removeReaction(question.id);
      }
    } catch {
      // Falha silenciosa de rede com fila resiliente
    }
  };

  const handleToggleEliminate = (e: React.MouseEvent, letter: string) => {
    e.stopPropagation();
    const next = eliminatedOptions.includes(letter)
      ? eliminatedOptions.filter((l) => l !== letter)
      : [...eliminatedOptions, letter];
    setEliminatedByQuestion((previous) => ({ ...previous, [question.id]: next }));
  };

  const handleToggleBookmark = async () => {
    // Contrário do que a tela mostra, nunca da cópia local (45-G, AUD-29).
    const bookmarked = await bookmarksRepository.setBookmark('questions', question.id, !isBookmarked);
    setIsBookmarked(bookmarked);
    showToast(bookmarked ? 'Questão adicionada aos seus favoritos' : 'Removida dos favoritos');
  };

  const closedText = isClosed ? CLOSED_TEXT[studyStatus as keyof typeof CLOSED_TEXT] : undefined;
  const reviewByLetter: Map<string, QuestionReviewResult['options'][number]> = new Map();
  for (const o of reviewResult?.options ?? []) {
    reviewByLetter.set(o.letter, o);
  }
  // Acerto ou erro sai do gabarito de hoje (HIGIA-13): ele pode ter mudado depois da resposta. Só quando ele
  // não traz a marcada vale o que foi gravado nela.
  const markedReview = selectedOption ? reviewByLetter.get(selectedOption) : undefined;
  const isCorrect = isSubmitted && !!(markedReview ?? reviewResult)?.isCorrect;
  const keyChanged = !!markedReview && markedReview.isCorrect !== reviewResult?.isCorrect;
  const showsMarks = isSubmitted && !isExamMode && !!reviewResult;

  // A Hígia no quadro (HIGIA-10b): só na resposta desta visita, nunca com o simulado terminado nem com o gabarito
  // mudado depois da resposta. Acerto e erro são os do quadro.
  const comHigia =
    mostrarHigia && showsMarks && agora?.questionId === question.id && !isClosed && !keyChanged;
  const fala = !comHigia
    ? null
    : !isCorrect
      ? falaDoErro(reviewResult!.generalCommentary)
      : acerto?.questionId === question.id
        ? acerto.fala
        : null;
  // "Por que você errou?" (HIGIA-12a): no erro desta visita, e nunca com o simulado terminado. Com o gabarito mudado
  // depois da resposta, este erro não tem entrada no caderno: o toque trocaria o motivo de um erro antigo.
  const perguntaOMotivo =
    showsMarks && !isCorrect && !isClosed && !keyChanged && agora?.questionId === question.id;

  return (
    // Hover apenas ativa atalhos de teclado opcionais (ver useEffect acima);
    // não é o único meio de operar o card, então não exige par de teclado.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div
      id={`question-${question.id}`}
      data-answer-origin={answerOrigin ?? 'unanswered'}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className={`bg-white dark:bg-[#0E1726] rounded-3xl border transition-all p-[min(1.5rem,7.5vw)] sm:p-8 break-words elev-xs relative ${
        isSubmitted
          ? isCorrect
            ? 'border-emerald-400 dark:border-emerald-600 ring-2 ring-emerald-400/20 dark:ring-emerald-950/40'
            : 'border-rose-400 dark:border-rose-600 ring-2 ring-rose-400/20 dark:ring-rose-950/40'
          : 'border-slate-300/80 dark:border-[#243652]'
      }`}
    >
      <ConnectionNotice status={hydrateStatus} className="mb-4" />

      {/* Toast */}
      {toastMessage && (
        <div className="absolute top-4 right-4 z-20 max-w-full bg-slate-900 dark:bg-slate-800 text-white px-3 py-2 rounded-xl text-xs font-semibold elev-lg flex items-center gap-1.5 animate-in fade-in">
          <Sparkles className="w-3.5 h-3.5 text-teal-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Header Info */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-4 mb-5 border-b border-slate-100 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 border border-teal-200/60 dark:border-teal-800/60">
            {discipline?.name || 'Medicina'}
          </span>
          <span className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#142038] text-slate-700 dark:text-slate-300">
            {theme?.name || 'Tema'}
          </span>
          <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 border border-blue-200/60 dark:border-blue-800/60">
            {question.institution}
            {question.year > 0 ? ` (${question.year})` : ''}
          </span>
          {question.difficulty && (
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase">
              {textoDaDificuldade(question.difficulty)}
            </span>
          )}
          {selo && <SeloDaQuestao selo={selo} />}

          {/* Vínculo com material da biblioteca */}
          {/* D-18 (QUEST-1): sem materiais na tela, a questão não mostra nem abre material. */}
          {MATERIAIS_NA_TELA &&
            (hasValidMaterial ? (
              <button
                type="button"
                onClick={() => onOpenCompendium(compendiumIdToOpen, question.compendiumSectionId, question.id)}
                className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 border border-teal-200/60 dark:border-teal-800/60 hover:bg-teal-100 dark:hover:bg-teal-900/60 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                title="Abrir compêndio referenciado na biblioteca"
              >
                <BookOpen className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                <span>Biblioteca: {matchedCompendium?.title || 'Material Vinculado'}</span>
              </button>
            ) : (
              <span
                className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200/60 dark:border-amber-800/60 inline-flex items-center gap-1.5"
                title="Material teórico ainda pendente de catalogação na biblioteca"
              >
                <AlertCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>Material: Pendente</span>
              </span>
            ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {/* 44-H2: questão revisada por IA leva o "Reportar erro" que vai para a Área Editorial (com limite
              diário); a antiga segue com o feedback de sempre. */}
          {selo ? (
            <ReportarErroDaQuestao questionId={question.id} enunciado={question.questionStem} />
          ) : (
            <ContextualFeedbackPopover
              questionId={question.id}
              label="Reportar erro"
              variant="pill"
            />
          )}
          <button
            type="button"
            onClick={handleToggleBookmark}
            disabled={!bookmarkKnown}
            className={`p-2 rounded-xl border text-xs transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
              isBookmarked
                ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-800'
                : 'bg-white dark:bg-[#142038] text-slate-500 dark:text-slate-400 border-slate-200 dark:border-[#243452] hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title="Favoritar questão"
          >
            <Bookmark className={`w-4 h-4 ${isBookmarked ? 'fill-rose-500' : ''}`} />
          </button>
        </div>
      </div>

      {/* Clinical Vignette & Stem */}
      <div className="space-y-4 mb-6">
        {question.clinicalVignette && (
          <div className="p-4 rounded-2xl bg-slate-50/80 dark:bg-[#142038]/80 border border-slate-200/80 dark:border-[#243452] font-serif-reading text-slate-800 dark:text-slate-200 text-sm sm:text-base leading-relaxed">
            {parseInline(question.clinicalVignette)}
          </div>
        )}
        <p className="font-bold text-slate-900 dark:text-slate-100 text-sm sm:text-base leading-snug">
          {parseInline(question.questionStem)}
        </p>
      </div>

      {/* Options List. Com a letra muito grande (coluna abaixo de 10rem), cada alternativa empilha. */}
      <div className="@container space-y-3 mb-6">
        {question.options.map((opt) => {
          const isSelected = selectedOption === opt.letter;
          const isEliminated = eliminatedOptions.includes(opt.letter);
          const reviewOpt = reviewByLetter.get(opt.letter);
          const marca = !showsMarks
            ? null
            : isSelected
              ? isCorrect
                ? 'Sua resposta, certa'
                : 'Sua resposta'
              : !isCorrect && reviewOpt?.isCorrect
                ? 'Certa'
                : null;
          // Depois de responder, a marcada e a certa não ficam riscadas nem esmaecidas.
          const showsStrike = isEliminated && !(isSubmitted && (isSelected || reviewOpt?.isCorrect));

          let optBg = 'bg-slate-50/90 dark:bg-[#131F35] border-slate-300/80 dark:border-[#283C5A] hover:bg-white dark:hover:bg-[#182640] hover:border-teal-500/80 dark:hover:border-teal-400 text-slate-900 dark:text-slate-100 shadow-2xs hover:shadow-xs';
          let letterBg = 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-300/80 dark:border-slate-700 font-bold shadow-2xs';

          if (isExamMode) {
            if (isSelected) {
              optBg = 'bg-teal-50/90 dark:bg-teal-950/60 border-teal-600 dark:border-teal-400 ring-2 ring-teal-600/30 text-teal-950 dark:text-teal-100 shadow-xs';
              letterBg = 'bg-teal-700 text-white font-bold border border-teal-700';
            }
          } else if (isSubmitted && reviewOpt) {
            if (reviewOpt.isCorrect) {
              optBg = 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-500 dark:border-emerald-500 ring-2 ring-emerald-500/20 text-emerald-950 dark:text-emerald-100 shadow-xs';
              letterBg = 'bg-emerald-600 text-white font-bold border border-emerald-600';
            } else if (isSelected && !reviewOpt.isCorrect) {
              optBg = 'bg-rose-50 dark:bg-rose-950/50 border-rose-500 dark:border-rose-500 ring-2 ring-rose-500/20 text-rose-950 dark:text-rose-100 shadow-xs';
              letterBg = 'bg-rose-600 text-white font-bold border border-rose-600';
            }
          } else {
            if (isSelected) {
              optBg = 'bg-teal-50/90 dark:bg-teal-950/60 border-teal-600 dark:border-teal-400 ring-2 ring-teal-600/30 text-teal-950 dark:text-teal-100 shadow-xs';
              letterBg = 'bg-teal-700 text-white font-bold border border-teal-700';
            }
          }

          return (
            <div
              // Na sessão o cartão atravessa as questões: sem o id, o foco ficaria na mesma letra da seguinte.
              key={inStudySession ? `${question.id}:${opt.letter}` : opt.letter}
              // Não vira <button>: contém o botão "Riscar alternativa".
              role="button"
              tabIndex={0}
              aria-pressed={isSelected}
              aria-disabled={isClosed || undefined}
              onClick={() => handleSelectOption(opt.letter)}
              onKeyDown={(e) => handleOptionKeyDown(e, opt.letter)}
              className={`rounded-2xl border p-3.5 sm:p-4 @max-[10rem]:p-2 transition-all relative flex flex-col gap-2 ${
                isClosed ? 'cursor-default' : 'cursor-pointer'
              } ${optBg} ${showsStrike ? 'opacity-40 line-through' : ''}`}
            >
              <div className="flex items-start justify-between gap-3 @max-[10rem]:flex-col @max-[10rem]:items-stretch">
                <div className="flex items-start gap-3 flex-1 min-w-0 @max-[10rem]:flex-col">
                  <span
                    className={`w-7 h-7 rounded-xl font-bold text-xs flex items-center justify-center shrink-0 transition-colors ${letterBg}`}
                  >
                    {opt.letter}
                  </span>
                  <span className="min-w-0 max-w-full text-xs sm:text-sm text-slate-800 dark:text-slate-200 font-medium leading-relaxed pt-0.5">
                    {marca && (
                      <span
                        className={`${estiloDeSelo} block uppercase tracking-wide ${
                          marca === 'Sua resposta'
                            ? 'text-rose-900 dark:text-rose-200'
                            : 'text-emerald-900 dark:text-emerald-200'
                        }`}
                      >
                        {marca}
                      </span>
                    )}
                    {parseInline(opt.text)}
                  </span>
                </div>

                {/* Strike-through descartar button */}
                {!isSubmitted && !isExamMode && !isClosed && (
                  <button
                    type="button"
                    onClick={(e) => handleToggleEliminate(e, opt.letter)}
                    className="p-1 rounded-md text-slate-300 dark:text-slate-600 hover:text-slate-600 dark:hover:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-[10px] font-semibold transition-colors shrink-0 cursor-pointer"
                    title={isEliminated ? 'Restaurar alternativa' : 'Riscar alternativa'}
                  >
                    <EyeOff className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}

        {offersGuess && (
          <label
            className={`min-h-11 px-3.5 sm:px-4 py-2 flex items-center gap-3 rounded-2xl border border-slate-300/80 dark:border-[#283C5A] text-sm font-semibold text-slate-800 dark:text-slate-200 ${
              isSubmitted || isAnswerSubmitting || isCorrectionPending ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'
            }`}
          >
            <input
              type="checkbox"
              checked={isGuess}
              disabled={isSubmitted || isAnswerSubmitting || isCorrectionPending}
              onChange={(e) => setIsGuess(e.target.checked)}
              onKeyDown={handleGuessKeyDown}
              className="w-5 h-5 shrink-0 accent-teal-700 dark:accent-teal-500"
            />
            <span>Foi no chute</span>
          </label>
        )}
      </div>

      {closedText && (
        <p className="pt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{closedText}</p>
      )}

      {/* Action / Submit Area (Study Mode) */}
      {!isExamMode && !isSubmitted && !isClosed && (
        <div className="@container pt-2">
          <div className="flex items-center justify-between @max-[10rem]:flex-col @max-[10rem]:items-stretch @max-[10rem]:gap-3">
            {/* Com a alternativa marcada o convite some, mas o lugar fica: o botão não pula. */}
            <p
              className={`text-xs text-slate-400 dark:text-slate-500 ${
                selectedOption && !isCorrectionPending ? 'invisible' : ''
              }`}
            >
              {isCorrectionPending ? PENDING_TEXT : 'Selecione uma alternativa para responder.'}
            </p>
            <button
              onClick={handleConfirmAnswer}
              disabled={!selectedOption || isAnswerSubmitting || isCorrectionPending || studySession?.isFinishing}
              className={`ml-auto @max-[10rem]:ml-0 px-6 @max-[10rem]:px-3 py-2.5 rounded-xl text-xs font-bold transition-all elev-xs ${
                selectedOption && !isAnswerSubmitting && !isCorrectionPending
                  ? 'bg-teal-700 hover:bg-teal-800 active:bg-teal-900 dark:bg-teal-600 dark:hover:bg-teal-500 text-white cursor-pointer shadow-sm active:scale-[0.99]'
                  : 'bg-slate-200/90 dark:bg-slate-800/80 text-slate-400 dark:text-slate-500 border border-slate-300/60 dark:border-slate-700/60 cursor-not-allowed'
              }`}
            >
              {isCorrectionPending ? 'Correção pendente' : isAnswerSubmitting ? 'Corrigindo…' : 'Confirmar Resposta'}
            </button>
          </div>
        </div>
      )}

      {/* --- THE INTEGRATED ACTION BANNER (O DIFERENCIAL CONECTADO) --- */}
      {/* `reviewResult` na condição (`showsMarks`): sem o gabarito (carga falhou — ver o
          `catch` de `applyAnswer`), `isCorrect` é sempre
          `false` e o quadro vermelho de erro aparecia mesmo com resposta
          certa. Sem o gabarito, nada deste bloco aparece — o aviso de rede
          (ConnectionNotice acima) já avisa e tenta de novo (revisão do #93,
          item 4). */}
      {/* A área de anúncio do quadro fica na página desde antes de confirmar (HIGIA-10b, R7). */}
      {!isExamMode && (
        <div className={showsMarks ? 'mt-6 pt-6 border-t border-slate-200 dark:border-slate-800 space-y-4' : undefined}>
          <QuadroDoResultado
            key={question.id}
            opcoes={question.options}
            review={showsMarks ? reviewResult : null}
            marcada={selectedOption}
            acertou={isCorrect}
            gabaritoMudou={keyChanged}
            quandoVolta={returnText}
            fala={fala && <FalaDaHigia fala={fala} disposicao="ao-lado" tamanho="pequena" />}
            anuncioRef={anuncioRef}
            // Resposta que já estava gravada não é novidade: numa lista, seriam dezenas de anúncios de uma vez.
            anunciar={answerOrigin === 'hydrated' ? 'off' : 'polite'}
            pergunta={
              perguntaOMotivo && (
                <PerguntaDoMotivo
                  key={question.id}
                  questionId={question.id}
                  oculta={!!studySession?.isFinishing}
                />
              )
            }
          />
          {showsMarks && (
            <>
          {/* Fontes vinculadas a esta questão - Padronizadas em ABNT NBR 6023 com link clicável */}
          {reviewResult?.references && reviewResult.references.length > 0 && (
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-[#243452] text-xs space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                  <BookOpen className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                  Bibliografia & Diretrizes da Questão (ABNT NBR 6023):
                </span>
                <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300 border border-teal-200/70 dark:border-teal-800/50">
                  Links Oficiais
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Referências científicas e diretrizes que fundamentam o gabarito. Clique para ler na íntegra na fonte original.
              </p>
              <div className="space-y-2 pt-1">
                {reviewResult.references.map((ref) => {
                  const abnt = formatToAbntCitation(ref.citationText, ref.url);
                  return (
                    <div
                      key={ref.sourceId}
                      className="p-3 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200/80 dark:border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs shadow-2xs"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="font-bold text-[11px] text-slate-900 dark:text-slate-100 uppercase tracking-wide">
                          {abnt.author}
                        </p>
                        <p className="font-medium text-slate-700 dark:text-slate-300">
                          {abnt.title}.
                        </p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                          {abnt.publicationDetails}
                        </p>
                      </div>
                      <a
                        href={abnt.accessUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="self-end sm:self-center shrink-0 px-2.5 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 dark:bg-teal-950/60 dark:hover:bg-teal-900/80 text-teal-800 dark:text-teal-300 border border-teal-200/80 dark:border-teal-800/60 font-semibold text-[11px] flex items-center gap-1.5 transition-colors cursor-pointer"
                        title="Acessar material na íntegra em nova aba"
                      >
                        <span>Acessar Fonte</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Reação rápida à explicação e feedback contextual */}
          <div className="pt-2 border-t border-slate-200/80 dark:border-[#243452]/80 space-y-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <ContextualFeedbackPopover
                questionId={question.id}
                label="Notou erro no gabarito ou comentário?"
                variant="subtle"
              />
              <div className="flex items-center gap-2 self-end sm:self-auto">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">Esta explicação te ajudou?</span>
                <button
                  type="button"
                  onClick={() => handleToggleReaction('up')}
                  disabled={!reactionKnown}
                  className={`p-1.5 rounded-lg border transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                    myReaction === 'up'
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800'
                      : 'bg-white dark:bg-[#142038] text-slate-400 dark:text-slate-500 border-slate-200 dark:border-[#243452] hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                  title="Explicação útil"
                >
                  <ThumbsUp className={`w-3.5 h-3.5 ${myReaction === 'up' ? 'fill-emerald-500' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleReaction('down')}
                  disabled={!reactionKnown}
                  className={`p-1.5 rounded-lg border transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                    myReaction === 'down'
                      ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-800'
                      : 'bg-white dark:bg-[#142038] text-slate-400 dark:text-slate-500 border-slate-200 dark:border-[#243452] hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                  title="Explicação confusa"
                >
                  <ThumbsDown className={`w-3.5 h-3.5 ${myReaction === 'down' ? 'fill-rose-500' : ''}`} />
                </button>
              </div>
            </div>

            {/* Prompt de ação rápida caso a explicação tenha recebido dislike */}
            {myReaction === 'down' && (
              <div className="p-2.5 rounded-xl bg-rose-50/90 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 text-xs text-rose-900 dark:text-rose-200 flex items-center justify-between gap-3 animate-in fade-in">
                <span className="text-[11px] leading-tight">
                  Identificou gabarito divergente ou erro conceitual? Avise nossa equipe em 1 clique:
                </span>
                <ContextualFeedbackPopover
                  questionId={question.id}
                  label="Reportar Erro"
                  variant="pill"
                />
              </div>
            )}
          </div>

          {/* Vínculo de Conteúdo Teórico da Biblioteca (D-18, QUEST-1: só com materiais na tela) */}
          {MATERIAIS_NA_TELA && (
            <div>
              {hasValidMaterial ? (
                <button
                  type="button"
                  onClick={() =>
                    onOpenCompendium(compendiumIdToOpen, question.compendiumSectionId, question.id)
                  }
                  className="w-full p-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold flex items-center justify-center gap-2 elev-xs transition-colors cursor-pointer"
                >
                  <BookOpen className="w-4 h-4" />
                  <span>
                    Revisar Conteúdo na Biblioteca: {matchedCompendium?.title || 'Abrir Compêndio'}
                  </span>
                </button>
              ) : (
                <div className="w-full p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-300 text-xs font-medium flex items-center justify-center gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>Material da Biblioteca: Pendente de Associação</span>
                </div>
              )}
            </div>
          )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
