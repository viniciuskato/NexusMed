import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  HelpCircle,
  Search,
  Timer,
  BookOpen,
  ArrowLeft,
  Maximize2,
  Minimize2,
  Keyboard,
  Building2,
} from 'lucide-react';
import { Question, Discipline, Theme, QuestionAnswerRecord, QuestionReactionValue, Compendium, LastReadingSession } from '../../types';
import { bookmarksRepository } from '../../repositories/BookmarksRepository';
import { answersRepository } from '../../repositories/AnswersRepository';
import { questionReactionsRepository } from '../../repositories/QuestionReactionsRepository';
import { QuestionCard } from './QuestionCard';
import { SCOPE_UNLINKED } from '../../utils/questionMaterials';
import { questionMatchesMaterialScope } from '../../utils/questionMaterials';
import { usePersistedState } from '../../hooks/usePersistedState';
import { useScrollMemory } from '../../hooks/useScrollMemory';
import { useServerLoad } from '../../hooks/useServerLoad';
import { ConnectionNotice } from '../common/ConnectionNotice';
import { respostasDasQuestoes, TEXTO_SEM_QUESTOES_DE_RESIDENCIA } from '../../utils/questoesDeResidencia';
import { MATERIAIS_NA_TELA } from '../../config/materiaisNaTela';
import { casaComABusca, termosDaBusca } from '../../utils/buscaDeTexto';
import { textoDaDificuldade } from '../../utils/dificuldade';
import {
  bloco,
  botaoPrincipal,
  botaoSecundario,
  botaoSecundarioForma,
  botaoDeLink,
  campo,
  cartao,
  leitura,
  quebra,
  recuo,
  rotulo,
  selo,
  textoSuave,
  tituloTela,
} from '../common/estilos';

interface QuestionsViewProps {
  /** Só questões de residência (RESID-1, D-14): quem monta a lista é o App. */
  questions: Question[];
  /**
   * Os dados deste usuário já vieram do servidor. Sem isso, a lista vazia pode
   * ser só uma carga que falhou, e "não há questões" seria falso. Padrão: sim.
   */
  dadosProntos?: boolean;
  disciplines: Discipline[];
  themes: Theme[];
  compendiums?: Compendium[];
  onOpenCompendium: (compendiumId?: string, sectionId?: string, originQuestionId?: string) => void;
  onOpenCreateSimulado: () => void;
  /** PAINEL-2: abre a tela de Simulados (histórico e provas prontas), que mora dentro de Questões. */
  onOpenSimulados?: () => void;
  filterThemeId?: string;
  /**
   * Escopo de material (Prompt 22-A): id de um compêndio — mostra só as questões
   * que o cobram (um dos `materialLinks`, 43-B) — ou `SCOPE_UNLINKED`, que
   * mostra só as questões SEM material. Diferente dos filtros da
   * barra, este recorte vem da navegação (ex.: "Resolver questões" de um
   * material) e não é persistido: sair pelo menu principal o descarta.
   */
  filterCompendiumId?: string;
  /**
   * Recorte "Testar o que li" (43-C): ids das questões escolhidas no modal.
   * Como o recorte por material, vem da navegação e é o filtro mais forte.
   */
  scopeQuestionIds?: string[];
  /** Sai do recorte por material (43-B) ou por ids. */
  onClearScope?: () => void;
  /**
   * O recorte por ids é uma questão que a pessoa abriu (busca global, "Refazer" do caderno). O número
   * muda a cada abertura, para abrir a mesma questão de novo zerar filtros e busca outra vez.
   */
  aberturaDeQuestao?: number;
  /** Muda a cada ida a Questões pelo menu: com a tela já aberta, o "Erros" volta a todas. */
  idasPeloMenu?: number;
  focusQuestionId?: string;
  /**
   * Status inicial dos pills de filtro (ex.: 'incorrect' ao chegar vindo de
   * "Treinar Apenas Questões Erradas" no Caderno de Erros — ver App.tsx,
   * Prompt 10-A). Só define o valor INICIAL; o usuário pode trocar depois
   * normalmente. Undefined mantém o padrão 'all'.
   */
  initialStatusFilter?: 'all' | 'unanswered' | 'correct' | 'incorrect' | 'bookmarked';
  returnToCompendiumContext?: LastReadingSession | null;
  onReturnToCompendium?: () => void;
}

type FiltroDeStatus = 'all' | 'unanswered' | 'correct' | 'incorrect' | 'bookmarked';

// O "só erradas" vale enquanto a pessoa está na tela: nunca fica guardado no aparelho, e o que já estiver
// guardado é lido como "todas". Os outros status são lembrados.
const statusQueSeLembra = (status: FiltroDeStatus): FiltroDeStatus => (status === 'incorrect' ? 'all' : status);

// Escolha entre várias (situação, banca, foco): a ligada é tingida, para o botão cheio ser um só na tela.
const opcao = (ligada: boolean) =>
  `${botaoSecundarioForma} shrink-0 max-w-full ${
    ligada
      ? 'border-teal-700 dark:border-teal-400 bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-200'
      : 'border-slate-300 dark:border-[#243452] bg-white dark:bg-[#0F172A] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#182235]'
  }`;

// Recorte e leitura em andamento: o aviso e o botão que sai dele.
const faixa = `${recuo} rounded-2xl border elev-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3`;

export const QuestionsView: React.FC<QuestionsViewProps> = ({
  questions,
  dadosProntos = true,
  disciplines,
  themes,
  compendiums,
  onOpenCompendium,
  onOpenCreateSimulado,
  onOpenSimulados,
  filterThemeId,
  filterCompendiumId,
  scopeQuestionIds,
  onClearScope,
  aberturaDeQuestao,
  idasPeloMenu,
  focusQuestionId,
  initialStatusFilter,
  returnToCompendiumContext,
  onReturnToCompendium,
}) => {
  // Persistido para sobreviver à troca de seção do app (App.tsx desmonta
  // QuestionsView ao navegar pra outra view). filterThemeId/initialStatusFilter
  // são contexto explícito de navegação (ex. veio de "Treinar questões
  // erradas") e têm prioridade sobre o filtro lembrado — ver efeitos abaixo.
  const [selectedDiscipline, setSelectedDiscipline] = usePersistedState<string>('questions_discipline', 'all');
  const [selectedTheme, setSelectedTheme] = usePersistedState<string>('questions_theme', filterThemeId || 'all');
  const [selectedDifficulty, setSelectedDifficulty] = usePersistedState<string>('questions_difficulty', 'all');
  const [selectedInstitution, setSelectedInstitution] = usePersistedState<string>('questions_institution', 'all');
  const [selectedStatus, setSelectedStatus] = usePersistedState<FiltroDeStatus>(
    'questions_status',
    initialStatusFilter || 'all',
    statusQueSeLembra
  );
  const [isFocusMode, setIsFocusMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  useScrollMemory('questions');

  useEffect(() => {
    if (filterThemeId) setSelectedTheme(filterThemeId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterThemeId]);

  useEffect(() => {
    if (initialStatusFilter) setSelectedStatus(initialStatusFilter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialStatusFilter]);

  useEffect(() => {
    if (selectedStatus === 'incorrect') setSelectedStatus('all');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idasPeloMenu]);

  // Chegar com recorte por material (pack ou "Resolver questões" do leitor)
  // zera os filtros lembrados de outra visita: somados ao recorte, eles
  // esvaziavam a lista sem motivo visível (43-B).
  const materialScope = filterCompendiumId && filterCompendiumId !== SCOPE_UNLINKED ? filterCompendiumId : undefined;
  // O recorte por ids ("Testar o que li", questão aberta) também: a chave muda a cada escolha, e a
  // abertura, a cada vez que a mesma questão é aberta de novo.
  const questionScopeKey = scopeQuestionIds?.join('|');
  useEffect(() => {
    if (!materialScope && questionScopeKey === undefined) return;
    setSelectedDiscipline('all');
    setSelectedTheme('all');
    setSelectedDifficulty('all');
    setSelectedInstitution('all');
    // "Testar o que li" começa sempre sem status nem busca (revisão do #96):
    // o "incorretas" de um "Treinar erradas" anterior esvaziava a lista.
    if (questionScopeKey !== undefined) {
      setSelectedStatus('all');
      setSearchQuery('');
    } else if (!initialStatusFilter) setSelectedStatus('all');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [materialScope, questionScopeKey, aberturaDeQuestao]);

  const [answers, setAnswers] = useState<Record<string, QuestionAnswerRecord>>({});
  const [bookmarks, setBookmarks] = useState<{
    questions: string[];
    compendiums: string[];
    flashcards: string[];
  }>({ questions: [], compendiums: [], flashcards: [] });
  // Reações (👍/👎) de TODAS as questões do usuário, buscadas uma única vez
  // aqui (Prompt 10-A) — antes, cada <QuestionCard> pedia a própria reação
  // individualmente ao montar, o que com os filtros "Todas"/"Erros" (até 393
  // cartões simultâneos, sem paginação) virava centenas de requisições
  // concorrentes pela mesma informação que cabe numa única consulta.
  const [reactions, setReactions] = useState<Record<string, QuestionReactionValue>>({});

  // Do servidor (45-G, D-2): sem rede, o que já está na tela fica e o aviso
  // aparece. Até a primeira carga dar certo, os cards sabem que o favorito
  // não é conhecido (`known: false`) e não gravam a partir dele (AUD-29).
  const [loaded, setLoaded] = useState(false);
  const { status: loadStatus } = useServerLoad(async () => {
    const [nextAnswers, nextBookmarks, nextReactions] = await Promise.all([
      answersRepository.getAnswers(),
      bookmarksRepository.getBookmarks(),
      questionReactionsRepository.getMyReactions(),
    ]);
    return () => {
      setAnswers(nextAnswers);
      setBookmarks(nextBookmarks);
      setReactions(nextReactions);
      setLoaded(true);
    };
  });

  // If focusQuestionId exists, locate it
  const filteredQuestions = useMemo(() => {
    const termos = termosDaBusca(searchQuery);
    const questionScope = scopeQuestionIds ? new Set(scopeQuestionIds) : null;
    return questions.filter((q) => {
      if (questionScope && !questionScope.has(q.id)) return false;
      // O escopo de material é o recorte mais forte: ele define QUAIS questões
      // existem nesta visita, antes de qualquer filtro escolhido pelo usuário
      // (e antes até do foco em questão única, que não pode furar o escopo).
      // 43-B: a questão cobra um ou vários materiais; entra se cobrar este.
      if (filterCompendiumId && !questionMatchesMaterialScope(q, filterCompendiumId)) return false;

      if (focusQuestionId && q.id === focusQuestionId) return true;

      if (selectedDiscipline !== 'all' && q.disciplineId !== selectedDiscipline) {
        return false;
      }
      if (selectedTheme !== 'all' && q.themeId !== selectedTheme) {
        return false;
      }
      if (selectedDifficulty !== 'all' && q.difficulty !== selectedDifficulty) {
        return false;
      }
      if (selectedInstitution !== 'all' && !q.institution.toLowerCase().includes(selectedInstitution.toLowerCase())) {
        return false;
      }

      // Status filter
      const ans = answers[q.id];
      if (selectedStatus === 'unanswered' && ans) return false;
      if (selectedStatus === 'correct' && (!ans || !ans.isCorrect)) return false;
      if (selectedStatus === 'incorrect' && (!ans || ans.isCorrect)) return false;
      if (selectedStatus === 'bookmarked' && !bookmarks.questions.includes(q.id)) return false;

      // Search query
      return termos.length === 0 || casaComABusca([q.questionStem, q.clinicalVignette, q.institution, ...q.tags], termos);
    });
  }, [
    questions,
    selectedDiscipline,
    selectedTheme,
    selectedDifficulty,
    selectedInstitution,
    selectedStatus,
    searchQuery,
    answers,
    bookmarks,
    focusQuestionId,
    filterCompendiumId,
    scopeQuestionIds,
  ]);

  // Resposta a questão que não está na lista (estudo, autoral, despublicada) não conta.
  const mistakesCount = (Object.values(respostasDasQuestoes(answers, questions)) as QuestionAnswerRecord[]).filter(
    (a) => !a.isCorrect
  ).length;

  // No celular, situação e banca são uma linha só que rola por dentro: o botão ligado tem de estar à
  // vista ao abrir. `scrollIntoView` também rolaria a página; a posição vertical volta na hora, antes de
  // pintar, e a restauração da rolagem (`useScrollMemory`) segue valendo.
  const filtrosRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const y = window.scrollY;
    filtrosRef.current
      ?.querySelectorAll('[aria-pressed="true"]')
      .forEach((botao) => botao.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'instant' }));
    if (window.scrollY !== y) window.scrollTo({ top: y, behavior: 'instant' });
  }, [selectedStatus, selectedInstitution, isFocusMode, mistakesCount]);

  // D-14: sem nenhuma questão de residência publicada não há o que filtrar nem simular.
  if (questions.length === 0 && dadosProntos) {
    return (
      <div id="questions-view" className="w-full max-w-[1600px] mx-auto space-y-6">
        <ConnectionNotice status={loadStatus} />
        <h1 className={`${tituloTela} ${quebra}`}>Questões</h1>
        <div id="questions-sem-residencia" className={`${cartao} ${recuo} text-center space-y-2`}>
          <HelpCircle className="w-8 h-8 mx-auto text-slate-400 dark:text-slate-500" aria-hidden="true" />
          <p role="status" className={`${leitura} font-semibold text-slate-800 dark:text-slate-200`}>
            {TEXTO_SEM_QUESTOES_DE_RESIDENCIA}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div id="questions-view" className="w-full max-w-[1600px] mx-auto space-y-6">
      <ConnectionNotice status={loadStatus} />
      {/* ── Recorte por material (43-B) ────────────────────────────── */}
      {materialScope && (
        <div
          id="questions-material-scope"
          className={`${faixa} bg-slate-900/5 dark:bg-teal-950/40 border-slate-300 dark:border-teal-800/50`}
        >
          <p className={`${leitura} ${quebra} text-slate-700 dark:text-slate-200 min-w-0`}>
            <span className="font-bold">Questões que cobram</span>{' '}
            <span>{compendiums?.find((c) => c.id === materialScope)?.title ?? 'este material'}</span>.
          </p>
          {onClearScope && (
            <button type="button" onClick={onClearScope} className={`${botaoSecundario} shrink-0`}>
              Ver todas as questões
            </button>
          )}
        </div>
      )}

      {/* ── Recorte por ids: questão aberta ou "Testar o que li" (43-C) ── */}
      {scopeQuestionIds && (
        <div
          id="questions-testar-scope"
          className={`${faixa} bg-slate-900/5 dark:bg-teal-950/40 border-slate-300 dark:border-teal-800/50`}
        >
          <p className={`${leitura} ${quebra} text-slate-700 dark:text-slate-200 min-w-0`}>
            {aberturaDeQuestao !== undefined ? (
              <span className="font-bold">Você abriu esta questão.</span>
            ) : (
              <>
                {/* D-18 (QUEST-1): sem materiais na tela, este recorte só vem de "Abrir as questões publicadas" de um envio. */}
                <span className="font-bold">{MATERIAIS_NA_TELA ? 'Testar o que li:' : 'Questões do envio:'}</span>{' '}
                {filteredQuestions.length === 1 ? '1 questão' : `${filteredQuestions.length} questões`}
                {MATERIAIS_NA_TELA ? ' dos materiais lidos hoje.' : '.'}
              </>
            )}
          </p>
          {onClearScope && (
            <button type="button" onClick={onClearScope} className={`${botaoSecundario} shrink-0`}>
              Ver todas as questões
            </button>
          )}
        </div>
      )}

      {/* ── Retorno ao Compêndio em Leitura ────────────────────────── */}
      {returnToCompendiumContext && onReturnToCompendium && (
        <div className={`${faixa} bg-teal-500/10 dark:bg-teal-950/40 border-teal-500/30 dark:border-teal-700/40 animate-in fade-in slide-in-from-top-2`}>
          <div className="flex items-start gap-2.5 min-w-0">
            <BookOpen className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0" aria-hidden="true" />
            <p className={`${leitura} ${quebra} min-w-0`}>
              <span className="font-bold text-slate-900 dark:text-slate-100">Leitura em andamento:</span>{' '}
              <span className="text-teal-800 dark:text-teal-300 font-medium">
                {returnToCompendiumContext.compendiumTitle}
                {returnToCompendiumContext.sectionTitle && ` · ${returnToCompendiumContext.sectionTitle}`}
              </span>
            </p>
          </div>
          <button type="button" onClick={onReturnToCompendium} className={`${botaoSecundario} shrink-0`}>
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span className="hidden sm:inline">Voltar à Leitura</span>
            <span className="sm:hidden">Voltar</span>
          </button>
        </div>
      )}

      {/* Top Header (Recolhido em Modo Foco) */}
      {!isFocusMode && (
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <p className={`${bloco} ${textoSuave} ${quebra}`}>Justificativa comentada</p>
            <h1 className={`${tituloTela} ${quebra}`}>Banco de Questões Médicas</h1>
            <p className={`${leitura} ${textoSuave} max-w-xl`}>
              Resolva questões de residência e veja a explicação depois de responder.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2 shrink-0">
            {onOpenSimulados && (
              <button type="button" id="questoes-abrir-simulados" onClick={onOpenSimulados} className={botaoSecundario}>
                <Timer className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className={`min-w-0 ${quebra}`}>Meus simulados</span>
              </button>
            )}
            <button type="button" onClick={onOpenCreateSimulado} className={`${botaoPrincipal} flex-wrap max-[359px]:px-1`}>
              <Timer className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className={`min-w-0 ${quebra}`}>Criar Simulado Personalizado</span>
            </button>
          </div>
        </div>
      )}

      {/* Multi-Filter Bar (Recolhido em Modo Foco) */}
      {!isFocusMode && (
        // No celular o campo de busca fica fora do cartão, na largura toda, para o exemplo caber em
        // 320 px; de 640 px em diante, o cartão é o de fora e o de dentro não desenha caixa.
        <div
          ref={filtrosRef}
          className="space-y-3 sm:space-y-4 sm:rounded-3xl sm:border sm:border-slate-200 sm:dark:border-[#243452] sm:bg-white sm:dark:bg-[#0F172A] sm:p-6 sm:shadow-sm"
        >
          <div className="relative w-full sm:max-w-96">
            <Search className="hidden sm:block w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="text"
              placeholder="Buscar por tema, banca ou palavra"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className={`${campo} max-sm:px-2.5 sm:pl-9`}
            />
          </div>

          <div className={`${cartao} ${recuo} space-y-4 sm:contents`}>
            {/* Status buttons */}
            <div
              data-linha-de-filtro="situacao"
              className="flex gap-1.5 py-0.5 overflow-x-auto no-scrollbar sm:flex-wrap sm:overflow-x-visible"
            >
              {[
                { id: 'all', label: 'Todas as Questões' },
                { id: 'unanswered', label: 'Não Respondidas' },
                { id: 'incorrect', label: `Erros (${mistakesCount})` },
                { id: 'correct', label: 'Acertadas' },
                { id: 'bookmarked', label: 'Favoritas' },
              ].map((st) => (
                <button
                  key={st.id}
                  type="button"
                  aria-pressed={selectedStatus === st.id}
                  onClick={() => setSelectedStatus(st.id as typeof selectedStatus)}
                  className={opcao(selectedStatus === st.id)}
                >
                  {st.label}
                </button>
              ))}
            </div>

            {/* Bottom filter row: Discipline, Theme, Difficulty, Institutions */}
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
              {/* Discipline Select */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2 min-w-0 max-w-full">
                <span className={`${rotulo} ${textoSuave}`}>Disciplina:</span>
                <select
                  value={selectedDiscipline}
                  onChange={(e) => {
                    setSelectedDiscipline(e.target.value);
                    setSelectedTheme('all');
                  }}
                  className={`${campo} min-w-0 sm:w-auto sm:max-w-xs cursor-pointer`}
                >
                  <option value="all">Todas</option>
                  {disciplines.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Theme Select */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2 min-w-0 max-w-full">
                <span className={`${rotulo} ${textoSuave}`}>Tema:</span>
                <select
                  value={selectedTheme}
                  onChange={(e) => setSelectedTheme(e.target.value)}
                  className={`${campo} min-w-0 sm:w-auto sm:max-w-xs cursor-pointer`}
                >
                  <option value="all">Todos os Temas</option>
                  {themes
                    .filter((t) => selectedDiscipline === 'all' || t.disciplineId === selectedDiscipline)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                </select>
              </div>

              {/* Difficulty Select */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2 min-w-0 max-w-full">
                <span className={`${rotulo} ${textoSuave}`}>Dificuldade:</span>
                <select
                  value={selectedDifficulty}
                  onChange={(e) => setSelectedDifficulty(e.target.value)}
                  className={`${campo} min-w-0 sm:w-auto cursor-pointer`}
                >
                  <option value="all">Todas</option>
                  {['facil', 'medio', 'dificil'].map((valor) => (
                    <option key={valor} value={valor}>
                      {textoDaDificuldade(valor)}
                    </option>
                  ))}
                </select>
              </div>

              {/* Reset Filters button */}
              {(selectedDiscipline !== 'all' ||
                selectedTheme !== 'all' ||
                selectedDifficulty !== 'all' ||
                selectedInstitution !== 'all' ||
                selectedStatus !== 'all' ||
                searchQuery) && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedDiscipline('all');
                    setSelectedTheme('all');
                    setSelectedDifficulty('all');
                    setSelectedInstitution('all');
                    setSelectedStatus('all');
                    setSearchQuery('');
                  }}
                  className={`${botaoDeLink} self-start sm:self-auto sm:ml-auto`}
                >
                  Limpar Filtros
                </button>
              )}
            </div>

            {/* Quick Institution Pills */}
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-1.5 pt-2.5 border-t border-slate-200/80 dark:border-slate-800/80">
              <div className={`flex items-center gap-1.5 sm:mr-1 ${rotulo} ${textoSuave}`}>
                <Building2 className="w-4 h-4 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden="true" />
                <span>Banca Rápida:</span>
              </div>
              <div data-linha-de-filtro="bancas" className="flex gap-1.5 py-0.5 overflow-x-auto no-scrollbar sm:contents">
                {[
                  { id: 'all', label: 'Todas as Bancas' },
                  { id: 'USP', label: 'USP' },
                  { id: 'ENARE', label: 'ENARE' },
                  { id: 'UNIFESP', label: 'UNIFESP' },
                  { id: 'UNICAMP', label: 'UNICAMP' },
                  { id: 'SUS-SP', label: 'SUS-SP' },
                  { id: 'SURCE', label: 'SURCE' },
                  { id: 'AMRIGS', label: 'AMRIGS' },
                ].map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    aria-pressed={selectedInstitution === b.id}
                    onClick={() => setSelectedInstitution(b.id)}
                    className={opcao(selectedInstitution === b.id)}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Results Header Count & Focus Mode Toolbar */}
      <div className={`flex flex-wrap items-center justify-between gap-3 text-sm ${textoSuave} px-2`}>
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <span>
            Exibindo{' '}
            <strong className="text-slate-800 dark:text-slate-200">
              {filteredQuestions.length === 1 ? '1 questão' : `${filteredQuestions.length} questões`}
            </strong>
          </span>
          <div className={`hidden sm:flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800 font-mono ${selo} text-slate-700 dark:text-slate-300`}>
            <Keyboard className="w-3.5 h-3.5 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden="true" />
            <span>Atalhos: [A-E] Alternativas · [Enter] Confirmar</span>
          </div>
        </div>

        <div className="flex items-center gap-2 ml-auto min-w-0 max-w-full">
          <button type="button" onClick={() => setIsFocusMode(!isFocusMode)} className={opcao(isFocusMode)}>
            {isFocusMode ? (
              <>
                <Minimize2 className="w-4 h-4 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden="true" />
                <span>Expandir Painel</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-4 h-4 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden="true" />
                <span>Modo Foco Zen</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Questions Stack */}
      {filteredQuestions.length === 0 ? (
        <div className={`${cartao} ${recuo} py-10 text-center space-y-2`}>
          <HelpCircle className="w-8 h-8 mx-auto text-slate-400 dark:text-slate-500" aria-hidden="true" />
          <p className={`${leitura} font-semibold text-slate-800 dark:text-slate-200`}>
            Nenhuma questão encontrada com estes filtros.
          </p>
          <p className={`${leitura} ${textoSuave}`}>
            Tente ajustar a disciplina ou status selecionado.
          </p>
        </div>
      ) : (
        <div id="questions-lista" className="space-y-6">
          {filteredQuestions.map((q) => (
            <QuestionCard
              key={q.id}
              question={q}
              discipline={disciplines.find((d) => d.id === q.disciplineId)}
              theme={themes.find((t) => t.id === q.themeId)}
              compendiums={compendiums}
              onOpenCompendium={onOpenCompendium}
              hydrated={{
                answer: answers[q.id] ?? null,
                bookmarked: bookmarks.questions.includes(q.id),
                reaction: reactions[q.id] ?? null,
                known: loaded,
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
};
