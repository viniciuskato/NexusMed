import React, { useState, useMemo, useEffect } from 'react';
import {
  BookOpen,
  CheckCircle2,
  AlertTriangle,
  Play,
  Filter,
  Search,
  FileEdit,
  Save,
  Check,
  ArrowRight,
  ExternalLink,
  ArrowLeft,
  FileDown,
} from 'lucide-react';
import {
  Question,
  Discipline,
  Theme,
  Compendium,
  QuestionAnswerRecord,
  QuestionReviewResult,
  ErrorLogItem,
} from '../../types';
import { answersRepository } from '../../repositories/AnswersRepository';
import { questionsRepository } from '../../repositories/QuestionsRepository';
import { errorNotebookRepository } from '../../repositories/ErrorNotebookRepository';
import { ExportCadernoModal } from './ExportCadernoModal';
import { parseInline, SafeMarkdown } from '../common/SafeMarkdown';
import { useServerLoad } from '../../hooks/useServerLoad';
import { ConnectionNotice } from '../common/ConnectionNotice';
import { LoadStatus, loadStatusOf } from '../../services/connectivity';
import { useAutoRetry } from '../../hooks/useAutoRetry';
import { errosDasQuestoes, respostasDasQuestoes } from '../../utils/questoesDeResidencia';
import { useScrollMemory } from '../../hooks/useScrollMemory';
import { anotacoesPorQuestao, contagemDosErros } from '../../utils/errosDoCaderno';
import { MATERIAIS_NA_TELA } from '../../config/materiaisNaTela';
import { casaComABusca, termosDaBusca } from '../../utils/buscaDeTexto';
import { useRespostasNaFila } from '../revisao/useRespostasNaFila';

interface IntegratedCadernoErrosProps {
  /** Só questões de residência (RESID-1, D-14): quem monta a lista é o App. */
  questions: Question[];
  disciplines: Discipline[];
  themes: Theme[];
  compendiums: Compendium[];
  onOpenCompendium: (compendiumId?: string, sectionId?: string, originQuestionId?: string) => void;
  /** Abre a questão às cegas, na tela própria (HIGIA-11a). */
  onOpenQuestion: (questionId: string) => void;
  /** De quem é a fila de envio deste aparelho; sem ela, nenhuma resposta conta como à espera. */
  userId?: string | null;
  onStartErrorSimulado: () => void;
  onUpdate: () => void;
  onSwitchToOverview?: () => void;
}

export const IntegratedCadernoErros: React.FC<IntegratedCadernoErrosProps> = ({
  questions,
  disciplines,
  themes,
  compendiums,
  onOpenCompendium,
  onOpenQuestion,
  userId = null,
  onStartErrorSimulado,
  onUpdate,
  onSwitchToOverview,
}) => {
  useScrollMemory('errors');
  const [selectedDiscipline, setSelectedDiscipline] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<'all' | 'pending' | 'resolved'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState<string>('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);

  const [todasAsRespostas, setTodasAsRespostas] = useState<Record<string, QuestionAnswerRecord>>({});
  const [reviews, setReviews] = useState<Record<string, QuestionReviewResult>>({});
  const [todosOsErros, setTodosOsErros] = useState<ErrorLogItem[]>([]);
  // D-14: erro em questão que não é de residência (estudo, autoral) não aparece nem conta no caderno.
  const answers = useMemo(() => respostasDasQuestoes(todasAsRespostas, questions), [todasAsRespostas, questions]);
  const errorLogs = useMemo(() => errosDasQuestoes(todosOsErros, questions), [todosOsErros, questions]);

  // Do servidor (45-G, D-2): sem rede, o que já está na tela fica e o aviso aparece.
  const { status: loadStatus, reload } = useServerLoad(async () => {
    const [nextAnswers, nextErrorLogs] = await Promise.all([
      answersRepository.getAnswers(),
      errorNotebookRepository.getErrorLogs(),
    ]);
    return () => {
      setTodasAsRespostas(nextAnswers);
      setTodosOsErros(nextErrorLogs);
    };
  });

  // A correção chegou: a questão pode ter deixado de ser erro, aqui e no resto do app.
  const respostasNaFila = useRespostasNaFila(userId, () => {
    void reload();
    onUpdate();
  });

  // Status da última busca de gabaritos. Só vale enquanto ainda falta o
  // gabarito de alguma questão errada: se a questão deixou de ser erro (ou saiu
  // da lista), não sobra nada a buscar e o aviso não pode ficar preso (45-G,
  // revisão do #93).
  const [lastReviewStatus, setLastReviewStatus] = useState<LoadStatus>('ok');
  const [reviewAttempt, setReviewAttempt] = useState(0);
  const missingReviewIds = Object.keys(answers).filter((qid) => !answers[qid].isCorrect && !reviews[qid]);
  const reviewStatus: LoadStatus = missingReviewIds.length > 0 ? lastReviewStatus : 'ok';
  // Nova tentativa dos gabaritos também relê as respostas: a questão pode ter
  // deixado de ser erro (ou saído da lista) desde a última carga.
  useAutoRetry(reviewStatus, () => {
    void reload();
    setReviewAttempt((n) => n + 1);
  });


  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // Mapa questionId -> entrada mais recente de error_notebook
  const errorLogsByQuestion = useMemo(() => {
    const map: Record<string, ErrorLogItem> = {};
    for (const log of errorLogs) {
      if (!map[log.questionId]) map[log.questionId] = log;
    }
    return map;
  }, [errorLogs]);

  const anotacoes = useMemo(() => anotacoesPorQuestao(errorLogs), [errorLogs]);

  // Carregar gabaritos para questões erradas
  useEffect(() => {
    const mistakeIds = Object.keys(answers).filter((qid) => !answers[qid].isCorrect && !reviews[qid]);
    if (mistakeIds.length === 0) return;
    let cancelled = false;
    // `allSettled`: a falha ao carregar o gabarito de UMA questão (rede, RPC,
    // permissão) não esconde o das outras — com `Promise.all`, uma rejeição
    // derrubava todas (correção da branch antiga, 45-G). As que faltaram
    // mostram o aviso e são buscadas de novo sozinhas (useAutoRetry).
    Promise.allSettled(
      mistakeIds.map((id) => questionsRepository.getQuestionReview(id).then((r) => [id, r] as const))
    ).then((results) => {
      if (cancelled) return;
      const failure = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
      setLastReviewStatus(failure ? loadStatusOf(failure.reason) : 'ok');
      setReviews((prev) => {
        const next = { ...prev };
        for (const result of results) {
          if (result.status === 'fulfilled') next[result.value[0]] = result.value[1];
        }
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [answers, reviewAttempt]);

  // Todas as questões respondidas incorretamente
  const allMistakes = useMemo(() => {
    return (Object.values(answers) as QuestionAnswerRecord[])
      .filter((a) => !a.isCorrect)
      .map((ans) => {
        const q = questions.find((item) => item.id === ans.questionId);
        return {
          answer: ans,
          question: q,
        };
      })
      .filter((item): item is { answer: QuestionAnswerRecord; question: Question } => !!item.question);
  }, [answers, questions]);

  // Filtros aplicados
  const filteredMistakes = useMemo(() => {
    const termos = termosDaBusca(searchQuery);
    return allMistakes.filter(({ question }) => {
      const log = errorLogsByQuestion[question.id];
      const isResolved = log ? log.resolved : false;

      if (selectedStatus === 'pending' && isResolved) return false;
      if (selectedStatus === 'resolved' && !isResolved) return false;

      if (selectedDiscipline !== 'all' && question.disciplineId !== selectedDiscipline) {
        return false;
      }
      return casaComABusca(
        [question.questionStem, question.clinicalVignette, question.highYieldSummary || '', question.institution],
        termos
      );
    });
  }, [allMistakes, errorLogsByQuestion, selectedStatus, selectedDiscipline, searchQuery]);

  // Métricas do Caderno
  const metrics = useMemo(() => {
    // A conta de total/dominadas/pendentes é a mesma do Início ("Erros para revisar"): uma só função.
    const { total, dominados: resolved, pendentes: pending } = contagemDosErros(answers, questions, errorLogs);
    const notesCount = allMistakes.filter((m) => anotacoes[m.question.id]).length;

    return {
      total,
      resolved,
      pending,
      notesCount,
      resolutionRate: total > 0 ? Math.round((resolved / total) * 100) : 0,
    };
  }, [allMistakes, anotacoes, answers, questions, errorLogs]);

  const applyErrorLogUpdate = (updated: ErrorLogItem) => {
    setTodosOsErros((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
  };

  const handleToggleResolved = async (questionId: string, resolved: boolean) => {
    const log = errorLogsByQuestion[questionId];
    if (!log) return;
    const updated: ErrorLogItem = { ...log, resolved };
    await errorNotebookRepository.updateErrorLog(updated);
    applyErrorLogUpdate(updated);
    onUpdate();
    showToast(resolved ? 'Questão marcada como dominada!' : 'Questão reaberta no caderno de erros.');
  };

  const handleSaveNote = async (questionId: string) => {
    const log = errorLogsByQuestion[questionId];
    if (!log) return;
    const userNotes = noteDraft.trim();
    // Apagar vai da entrada mais velha para a mais nova: se uma gravação falhar no meio, a anotação à vista
    // continua sendo a mesma, e não uma antiga.
    const aGravar = userNotes ? [log] : [...(anotacoes[questionId]?.entradas ?? [])].reverse();
    for (const entrada of aGravar) {
      const updated: ErrorLogItem = { ...entrada, userNotes };
      await errorNotebookRepository.updateErrorLog(updated);
      applyErrorLogUpdate(updated);
    }
    setEditingNoteId(null);
    setNoteDraft('');
    onUpdate();
    showToast('Anotação de aprendizado salva com sucesso!');
  };

  return (
    <div className="space-y-6">
      <ConnectionNotice status={loadStatus !== 'ok' ? loadStatus : reviewStatus} />
      {/* Toast flutuante */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 px-4 py-3 rounded-2xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-bold shadow-2xl flex items-center gap-2 animate-in fade-in slide-in-from-bottom-2">
          <CheckCircle2 className="w-4 h-4 text-teal-400 dark:text-teal-600 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Banner Superior do Caderno Integrado */}
      <div className="bg-gradient-to-r from-rose-950 via-slate-900 to-slate-900 rounded-3xl p-6 sm:p-8 text-white border border-rose-900/40 elev-md flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
          Caderno de erros
        </h1>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full md:w-auto shrink-0">
          {onSwitchToOverview && (
            <button
              type="button"
              onClick={onSwitchToOverview}
              className="px-4 py-3 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer"
              title="Voltar para o Início"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Início</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsExportModalOpen(true)}
            disabled={allMistakes.length === 0}
            className="px-4 py-3 rounded-2xl bg-white/15 hover:bg-white/25 border border-white/30 text-white text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer"
            title="Baixar para imprimir ou guardar"
          >
            <FileDown className="w-4 h-4" />
            <span>Baixar meus erros</span>
          </button>
          <button
            type="button"
            onClick={onStartErrorSimulado}
            disabled={allMistakes.length === 0}
            className={`px-5 py-3 rounded-2xl text-xs font-extrabold transition-all flex items-center justify-center gap-2 cursor-pointer elev-md ${
              allMistakes.length > 0
                ? 'bg-gradient-to-r from-rose-500 to-amber-500 hover:from-rose-400 hover:to-amber-400 text-white shadow-rose-900/20'
                : 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700'
            }`}
          >
            <Play className="w-4 h-4 fill-white" />
            <span>Treinar Apenas Questões Erradas</span>
          </button>
        </div>
      </div>

      {/* ── KPIs do Caderno de Erros ── */}
      <div className={`grid grid-cols-2 ${MATERIAIS_NA_TELA ? 'sm:grid-cols-4' : 'sm:grid-cols-3'} gap-3.5`}>
        <div className="p-4 rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-[#243452] elev-xs space-y-1">
          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
            Erros no caderno
          </span>
          <p className="text-2xl font-black text-rose-600 dark:text-rose-400 tabular-nums">
            {metrics.total}
          </p>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
            {metrics.pending} ainda por dominar
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-[#243452] elev-xs space-y-1">
          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
            Dominadas
          </span>
          <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
            {metrics.resolved}
          </p>
          <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium block">
            {metrics.resolutionRate}% dos erros resolvidos
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-[#243452] elev-xs space-y-1">
          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
            Anotações
          </span>
          <p className="text-2xl font-black text-slate-900 dark:text-slate-100 tabular-nums">
            {metrics.notesCount}
          </p>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
            escritas por você
          </span>
        </div>

        {/* D-18 (QUEST-1): sem materiais na tela, não há ligação com a Biblioteca para medir. */}
        {MATERIAIS_NA_TELA && (
          <div className="p-4 rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-[#243452] elev-xs space-y-1">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Conexão com Biblioteca
            </span>
            <p className="text-2xl font-black text-teal-600 dark:text-teal-400 tabular-nums">
              100%
            </p>
            <span className="text-[11px] text-teal-700 dark:text-teal-300 font-medium block">
              Links diretos e ABNT
            </span>
          </div>
        )}
      </div>

      {/* ── Barra de Busca e Filtros Avançados ── */}
      <div className="bg-white dark:bg-[#0F172A] rounded-2xl border border-slate-200 dark:border-[#243452] p-4 elev-xs space-y-3">
        <div className="flex flex-col md:flex-row items-center justify-between gap-3">
          {/* Busca por caso clínico ou conceito */}
          <div className="w-full md:w-80 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <input
              type="text"
              placeholder="Buscar por caso clínico, enunciado ou banca..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#243452] bg-slate-50 dark:bg-[#142038] focus:bg-white dark:focus:bg-[#1A2845] focus:outline-none focus:ring-2 focus:ring-rose-500 text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
            />
          </div>

          {/* Filtro por Especialidade Médica */}
          <div className="flex items-center gap-2 w-full md:w-auto">
            <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <select
              value={selectedDiscipline}
              onChange={(e) => setSelectedDiscipline(e.target.value)}
              aria-label="Filtrar por Especialidade Médica"
              className="w-full md:w-auto text-xs py-2 px-3 rounded-xl border border-slate-200 dark:border-[#243452] bg-slate-50 dark:bg-[#142038] text-slate-800 dark:text-slate-200 focus:outline-none cursor-pointer"
            >
              <option value="all">Todas as Especialidades</option>
              {disciplines.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          {/* Filtro por Status (Pendentes vs Dominadas) */}
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-[#142038] p-1 rounded-xl w-full md:w-auto justify-center">
            {[
              { id: 'all', label: `Todas (${allMistakes.length})` },
              { id: 'pending', label: `Pendentes (${metrics.pending})` },
              { id: 'resolved', label: `Dominadas (${metrics.resolved})` },
            ].map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setSelectedStatus(st.id as typeof selectedStatus)}
                className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                  selectedStatus === st.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ── Lista de Questões com Erro e Conexão de Estudo ── */}
      {filteredMistakes.length === 0 ? (
        <div className="bg-white dark:bg-[#0F172A] rounded-3xl border border-slate-200 dark:border-[#243452] p-12 text-center text-slate-500 dark:text-slate-400 space-y-3 elev-xs">
          <CheckCircle2 className="w-10 h-10 mx-auto text-emerald-500" />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200 max-w-md mx-auto">
            {allMistakes.length === 0
              ? 'Nenhum erro ainda. Quando você errar uma questão, ela aparece aqui.'
              : 'Nenhum erro com esses filtros. Troque a disciplina, a situação ou a busca.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredMistakes.map(({ question }) => {
            const disc = disciplines.find((d) => d.id === question.disciplineId);
            const th = themes.find((t) => t.id === question.themeId);
            // D-18 (QUEST-1): sem materiais na tela, o erro não leva a material nem a trecho.
            const comp = MATERIAIS_NA_TELA ? compendiums.find((c) => c.id === question.compendiumRefId) : undefined;
            const compId = MATERIAIS_NA_TELA ? comp?.id || question.compendiumRefId : undefined;
            const log = errorLogsByQuestion[question.id];
            const isResolved = log ? log.resolved : false;
            const userNote = anotacoes[question.id]?.texto ?? '';
            const isEditingThis = editingNoteId === question.id;
            const aguardaCorrecao = respostasNaFila.includes(question.id);
            const review = reviews[question.id];
            const comentario = review?.generalCommentary || question.generalCommentary;
            const paraLembrar = review?.highYieldSummary || question.highYieldSummary;
            // P10: o trecho do material a que a questão está ligada (a seção), mostrado ao lado do erro.
            const linkedSection = question.compendiumSectionId
              ? comp?.sections.find((sec) => sec.id === question.compendiumSectionId)
              : undefined;

            return (
              <div
                key={question.id}
                className={`bg-white dark:bg-[#0F172A] rounded-3xl border p-5 sm:p-6 transition-all elev-xs space-y-4 ${
                  isResolved
                    ? 'border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/10 dark:bg-emerald-950/10'
                    : 'border-slate-200/90 dark:border-[#243452] hover:border-rose-300 dark:hover:border-rose-900/60'
                }`}
              >
                {/* Cabeçalho da Questão */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] font-black uppercase px-2.5 py-0.5 rounded-md bg-teal-50 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300 border border-teal-200/60 dark:border-teal-800/60">
                      {disc?.name || 'Medicina'}
                    </span>
                    <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      {th?.name}
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-mono">
                      {question.institution} {question.year}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {/* Badge de Dominada */}
                    {isResolved ? (
                      <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800 flex items-center gap-1">
                        <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                        <span>Dominada</span>
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 dark:bg-rose-950/80 dark:text-rose-300 border border-rose-300 dark:border-rose-800">
                        Pendente
                      </span>
                    )}
                  </div>
                </div>

                {/* Caso Clínico & Enunciado */}
                <div className="space-y-2">
                  {question.clinicalVignette && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 italic leading-relaxed bg-slate-50 dark:bg-[#142038] p-3 rounded-xl border border-slate-100 dark:border-slate-800">
                      {parseInline(question.clinicalVignette)}
                    </p>
                  )}
                  <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 font-serif-reading leading-snug">
                    {parseInline(question.questionStem)}
                  </h4>
                </div>

                <div className={linkedSection ? 'grid grid-cols-1 lg:grid-cols-2 gap-3 items-start' : undefined}>
                  {/* Comentário e ponto para lembrar; sem nenhum dos dois, o quadro não aparece. */}
                  {(comentario || paraLembrar) && (
                    <div className="p-3.5 rounded-2xl bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200/70 dark:border-rose-900/50 space-y-2 text-xs">
                      <div className="flex items-center gap-1.5 font-bold text-rose-900 dark:text-rose-300">
                        <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                        <span>Comentário da questão</span>
                      </div>
                      {comentario && (
                        <p className="text-slate-800 dark:text-slate-200 leading-relaxed font-medium">
                          {parseInline(comentario)}
                        </p>
                      )}
                      {paraLembrar && (
                        <div className="p-2.5 rounded-xl bg-white/80 dark:bg-[#0B1220]/80 border border-rose-200/50 dark:border-rose-900/40 text-[11px] text-slate-800 dark:text-slate-200">
                          <strong className="text-teal-700 dark:text-teal-400">Para lembrar: </strong>
                          {parseInline(paraLembrar)}
                        </div>
                      )}
                    </div>
                  )}
                  {linkedSection && (
                    <aside
                      data-testid={`trecho-do-erro-${question.id}`}
                      aria-label="Trecho do material ligado a esta questão"
                      className="p-3.5 rounded-2xl bg-teal-50/60 dark:bg-teal-950/20 border border-teal-200/70 dark:border-teal-900/50 space-y-2 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 font-bold text-teal-900 dark:text-teal-300 min-w-0">
                          <BookOpen className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
                          <span className="truncate">Trecho do material: {linkedSection.title}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenCompendium(compId, linkedSection.id, question.id)}
                          className="shrink-0 px-2.5 py-1 rounded-lg bg-white dark:bg-[#142038] hover:bg-teal-100 dark:hover:bg-teal-900/60 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800 text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer"
                        >
                          <span>Abrir no material</span>
                          <ExternalLink className="w-3 h-3 opacity-60" />
                        </button>
                      </div>
                      <div className="max-h-72 overflow-y-auto pr-1 text-slate-800 dark:text-slate-200">
                        <SafeMarkdown content={linkedSection.content} />
                      </div>
                    </aside>
                  )}
                </div>

                {/* Anotação Metacognitiva do Estudante */}
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#142038] border border-slate-200/80 dark:border-[#243452] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <FileEdit className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                      <span>Minhas Anotações de Aprendizado</span>
                    </span>
                    {!isEditingThis && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingNoteId(question.id);
                          setNoteDraft(userNote);
                        }}
                        className="text-[11px] font-bold text-teal-600 dark:text-teal-400 hover:underline cursor-pointer"
                      >
                        {userNote ? 'Editar nota' : '+ Adicionar reflexão'}
                      </button>
                    )}
                  </div>

                  {isEditingThis ? (
                    <div className="space-y-2 pt-1">
                      <textarea
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        placeholder="Ex: Confundi os critérios de Duke menores com achados normais do sopro... Lembrar que hemocultura positiva é maior."
                        rows={2}
                        className="w-full p-2.5 text-xs rounded-xl border border-slate-200 dark:border-[#243452] bg-white dark:bg-[#0F172A] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500 placeholder:text-slate-400"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingNoteId(null);
                            setNoteDraft('');
                          }}
                          className="px-3 py-1 text-xs text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveNote(question.id)}
                          className="px-3 py-1 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1"
                        >
                          <Save className="w-3 h-3" />
                          <span>Salvar Reflexão</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-600 dark:text-slate-400 italic">
                      {userNote || 'Nenhuma reflexão registrada ainda. Anote por que errou para fixar na memória.'}
                    </p>
                  )}
                </div>

                {/* ── BARRA DE AÇÕES CONECTADAS (BIBLIOTECA, DOMINADA, REFAZER) ── */}
                <div className="pt-2 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {/* Ação 1: Estudar Teoria na Biblioteca */}
                    {compId && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenCompendium(compId, question.compendiumSectionId, question.id)
                        }
                        className="px-3.5 py-2 rounded-xl bg-teal-50 dark:bg-teal-950/50 hover:bg-teal-100 dark:hover:bg-teal-900/60 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-xs"
                        title="Abrir compêndio teórico correspondente na Biblioteca com referências ABNT"
                      >
                        <BookOpen className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                        <span>Estudar Teoria na Biblioteca</span>
                        <ExternalLink className="w-3 h-3 opacity-60" />
                      </button>
                    )}

                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 self-end sm:self-auto">
                    {/* Ação 2: Marcar como Dominada ou Reabrir */}
                    <button
                      type="button"
                      onClick={() => handleToggleResolved(question.id, !isResolved)}
                      className={`px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 border ${
                        isResolved
                          ? 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700 hover:bg-slate-200'
                          : 'bg-emerald-600 hover:bg-emerald-700 text-white border-transparent shadow-xs'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{isResolved ? 'Reabrir Erro' : 'Marcar como Dominada'}</span>
                    </button>

                    {/* Ação 3: Refazer sem gabarito */}
                    <button
                      type="button"
                      onClick={() => onOpenQuestion(question.id)}
                      disabled={aguardaCorrecao}
                      aria-describedby={aguardaCorrecao ? `aguarda-correcao-${question.id}` : undefined}
                      className="min-h-11 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 shadow-xs"
                    >
                      <span>Refazer sem gabarito</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    {aguardaCorrecao && (
                      <p
                        id={`aguarda-correcao-${question.id}`}
                        className="w-full text-right text-xs text-slate-600 dark:text-slate-300"
                      >
                        Resposta guardada. Aguardando a correção.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal para baixar os erros */}
      <ExportCadernoModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        mistakes={allMistakes}
        errorLogs={errorLogsByQuestion}
        anotacoes={anotacoes}
        disciplines={disciplines}
      />
    </div>
  );
};
