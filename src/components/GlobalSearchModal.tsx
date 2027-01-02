import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Search,
  X,
  BookOpen,
  HelpCircle,
  ChevronRight,
} from 'lucide-react';
import { Discipline, Question } from '../types';
import { useDialogA11y } from '../hooks/useDialogA11y';
import { parseInline } from './common/SafeMarkdown';
import { HighlightedText } from './common/HighlightedText';
import { searchMaterials, type MaterialSearchResult } from '../repositories/MaterialSearchRepository';
import { MATERIAIS_NA_TELA } from '../config/materiaisNaTela';
import { casaComABusca, termosDaBusca } from '../utils/buscaDeTexto';
import { textoDaDificuldade } from '../utils/dificuldade';
import {
  bloco,
  botaoDeIcone,
  botaoDeLink,
  botaoSecundario,
  botaoSecundarioForma,
  campo,
  leitura,
  quebra,
  rotulo,
  selo,
  textoSuave,
} from './common/estilos';

interface GlobalSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  disciplines: Discipline[];
  questions: Question[];
  onNavigateToCompendium: (compendiumId: string, sectionId?: string) => void;
  onNavigateToQuestion: (questionId: string) => void;
}

// Espera entre a última tecla e a ida ao banco.
const SEARCH_DEBOUNCE_MS = 250;

interface MaterialSearchState {
  /** Consulta + filtros a que este resultado responde. */
  key: string;
  results: MaterialSearchResult[];
  failed: boolean;
}

const STATUS_BADGE: Partial<Record<MaterialSearchResult['status'], string>> = {
  draft: 'Rascunho',
  archived: 'Arquivado',
};

// Aba de resultado: a ligada é tingida, como os filtros de Questões.
const aba = (ligada: boolean) =>
  `${botaoSecundarioForma} ${
    ligada
      ? 'border-teal-700 dark:border-teal-400 bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-200'
      : 'border-transparent text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-[#142038]'
  }`;

const resultado =
  'w-full min-h-11 text-left p-2.5 rounded-xl border border-slate-200 dark:border-[#243452] bg-white dark:bg-[#142038] hover:border-teal-600 dark:hover:border-teal-400 hover:bg-teal-50/50 dark:hover:bg-teal-950/30 transition-all flex items-center justify-between gap-2 group cursor-pointer';
const seta = 'w-5 h-5 text-slate-500 dark:text-slate-400 group-hover:text-teal-700 dark:group-hover:text-teal-400 shrink-0';
const grupo = `px-2 py-1 ${bloco} text-teal-700 dark:text-teal-400 flex items-center gap-1.5`;

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  isOpen,
  onClose,
  disciplines,
  questions,
  onNavigateToCompendium,
  onNavigateToQuestion,
}) => {
  const [query, setQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<'all' | 'compendium' | 'question'>('all');
  const [disciplineId, setDisciplineId] = useState('');
  const [onlyUnread, setOnlyUnread] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        // Toggle search
      }
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // ── Conteúdos: busca no banco (43-D) ──────────────────────────────────────
  // Cada combinação de consulta + filtros tem uma chave; só a resposta da
  // chave mais recente entra na tela, então uma resposta atrasada de algo
  // digitado antes nunca sobrescreve a atual.
  const trimmedQuery = query.trim();
  const searchKey = trimmedQuery.length >= 2 ? JSON.stringify([trimmedQuery, disciplineId, onlyUnread]) : '';
  const latestSearchKeyRef = useRef('');
  const [materialSearch, setMaterialSearch] = useState<MaterialSearchState | null>(null);

  useEffect(() => {
    latestSearchKeyRef.current = searchKey;
    // D-18 (QUEST-1): sem materiais na tela, a busca não procura materiais.
    if (!MATERIAIS_NA_TELA || !isOpen || !searchKey) return;
    const timer = setTimeout(() => {
      searchMaterials(trimmedQuery, { disciplineId: disciplineId || undefined, onlyUnread }).then(
        (results) => {
          if (latestSearchKeyRef.current === searchKey) setMaterialSearch({ key: searchKey, results, failed: false });
        },
        () => {
          if (latestSearchKeyRef.current === searchKey) setMaterialSearch({ key: searchKey, results: [], failed: true });
        }
      );
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [isOpen, searchKey, trimmedQuery, disciplineId, onlyUnread]);

  const materialStatus: 'idle' | 'loading' | 'done' | 'error' = !MATERIAIS_NA_TELA || !searchKey
    ? 'idle'
    : materialSearch?.key !== searchKey
    ? 'loading'
    : materialSearch.failed
    ? 'error'
    : 'done';
  // Enquanto a próxima resposta não chega, o resultado anterior fica na tela
  // (sem piscar a cada tecla); em erro, nada antigo fica parecendo atual.
  const materialResults =
    materialStatus === 'idle' || materialStatus === 'error' || materialSearch?.failed ? [] : materialSearch?.results ?? [];

  // ── Questões: filtro local, como antes ────────────────────────────────────
  const results = useMemo(() => {
    const termos = termosDaBusca(query);
    if (termos.length === 0 || query.length < 2) return { questions: [] };

    const matchedQuestions = questions.filter((ques) =>
      casaComABusca([ques.clinicalVignette, ques.questionStem, ques.generalCommentary, ...ques.tags], termos)
    );

    return {
      questions: matchedQuestions,
    };
  }, [query, questions]);

  // Foco inicial no campo de busca (antes era `autoFocus`); Escape, Tab preso
  // e devolução de foco ficam com o hook.
  const searchInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useDialogA11y<HTMLDivElement>({ isOpen, onClose, initialFocusRef: searchInputRef });

  if (!isOpen) return null;

  const totalResults =
    materialResults.length +
    results.questions.length;
  const showCompendiums = MATERIAIS_NA_TELA && (activeFilter === 'all' || activeFilter === 'compendium');

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[min(4rem,10vh)] sm:pt-24 px-4 bg-slate-900/60 dark:bg-black/70 backdrop-blur-xs animate-in fade-in duration-150">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="global-search-title"
        className="w-full max-w-2xl bg-white dark:bg-[#0F172A] rounded-2xl elev-2xl border border-slate-200 dark:border-[#243452] overflow-y-auto flex flex-col max-h-[80vh] shadow-2xl"
      >
        <h2 id="global-search-title" className="sr-only">
          Busca global
        </h2>
        {/* Search Input Bar */}
        <div className="flex flex-wrap items-center shrink-0 px-3 py-2 border-b border-slate-200 dark:border-[#243452] gap-2 bg-white dark:bg-[#0F172A]">
          <Search className="hidden sm:block w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0" aria-hidden="true" />
          <input
            ref={searchInputRef}
            id="global-search-input"
            type="text"
            aria-label="Pesquisar no acervo"
            placeholder="Pesquisar mecanismo, doença, droga (ex: sepse, ICFEr, noradrenalina, GINA)..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className={`${campo} flex-1 basis-24 min-w-0`}
          />
          <div className="flex items-center gap-2 ml-auto">
            {query && (
              <button type="button" aria-label="Limpar busca" onClick={() => setQuery('')} className={botaoDeIcone}>
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            )}
            <button type="button" onClick={onClose} className={botaoSecundario}>
              ESC
            </button>
          </div>
        </div>

        {/* Filter Pills */}
        <div className="flex flex-wrap items-center shrink-0 gap-1.5 px-3 py-2 border-b border-slate-100 dark:border-[#243452] bg-slate-50/70 dark:bg-[#0B1220]/70">
          <button type="button" aria-pressed={activeFilter === 'all'} onClick={() => setActiveFilter('all')} className={aba(activeFilter === 'all')}>
            Tudo ({totalResults})
          </button>
          {MATERIAIS_NA_TELA && (
            <button
              type="button"
              aria-pressed={activeFilter === 'compendium'}
              onClick={() => setActiveFilter('compendium')}
              className={aba(activeFilter === 'compendium')}
            >
              <BookOpen className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Conteúdos ({materialResults.length})</span>
            </button>
          )}
          <button
            type="button"
            aria-pressed={activeFilter === 'question'}
            onClick={() => setActiveFilter('question')}
            className={aba(activeFilter === 'question')}
          >
            <HelpCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Questões ({results.questions.length})</span>
          </button>
        </div>

        {/* Filtros dos conteúdos */}
        {showCompendiums && (
          <div className="flex flex-wrap items-center shrink-0 gap-x-4 gap-y-2 px-3 py-2 border-b border-slate-100 dark:border-[#243452]">
            <select
              aria-label="Filtrar por disciplina"
              value={disciplineId}
              onChange={(e) => setDisciplineId(e.target.value)}
              className={`${campo} min-w-0 sm:w-auto sm:max-w-[60%] cursor-pointer`}
            >
              <option value="">Todas as disciplinas</option>
              {disciplines.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <label className={`flex min-h-11 items-center gap-2 cursor-pointer select-none ${leitura} text-slate-700 dark:text-slate-300`}>
              <input
                type="checkbox"
                checked={onlyUnread}
                onChange={(e) => setOnlyUnread(e.target.checked)}
                className="w-5 h-5 shrink-0 accent-teal-700 cursor-pointer"
              />
              Só o que ainda não li
            </label>
          </div>
        )}

        {/* Results List */}
        <div className="flex-1 min-h-[min(8rem,30vh)] overflow-y-auto p-3 space-y-4">
          {!query.trim() ? (
            <div className={`py-8 text-center space-y-2 ${textoSuave}`}>
              <Search className="w-8 h-8 mx-auto text-slate-400 dark:text-slate-500" aria-hidden="true" />
              <p className={`${leitura} font-medium`}>
                Digite pelo menos 2 letras para pesquisar no acervo médico completo.
              </p>
              <p className={leitura}>
                Várias palavras em qualquer ordem; acento não importa. Use aspas para uma frase exata.
              </p>
              <div className="flex justify-center items-center flex-wrap gap-2 pt-2">
                <span className={rotulo}>Sugestões clínicas:</span>
                {['ICFEr', 'Sepse', 'Asma', 'PBE'].map((sugestao) => (
                  <button key={sugestao} type="button" onClick={() => setQuery(sugestao)} className={`${botaoDeLink} underline`}>
                    {sugestao}
                  </button>
                ))}
              </div>
            </div>
          ) : totalResults === 0 && materialStatus !== 'loading' && materialStatus !== 'error' ? (
            <div className={`py-8 text-center ${quebra}`}>
              <p className={`${leitura} font-semibold text-slate-800 dark:text-slate-200`}>
                Nenhum resultado encontrado para "{query}".
              </p>
              <p className={`${leitura} ${textoSuave} mt-1`}>
                Tente pesquisar por palavras-chave clínicas, diretrizes ou nomes de fármacos.
              </p>
            </div>
          ) : (
            <>
              {/* Compendiums Match */}
              {showCompendiums && (materialResults.length > 0 || materialStatus === 'loading' || materialStatus === 'error') && (
                <div>
                  <div className={`${grupo} flex-wrap`}>
                    <BookOpen className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Conteúdos Teóricos & Diretrizes</span>
                    {materialStatus === 'loading' && (
                      <span role="status" className={`ml-auto normal-case tracking-normal font-medium ${textoSuave}`}>
                        Buscando…
                      </span>
                    )}
                  </div>
                  {materialStatus === 'error' ? (
                    <p role="alert" className={`px-2 py-2 ${leitura} text-rose-700 dark:text-rose-300`}>
                      Não foi possível buscar os conteúdos agora. Verifique a conexão e tente de novo.
                    </p>
                  ) : (
                    <div className="space-y-1.5 mt-1">
                      {materialResults.map((item) => (
                        <button
                          type="button"
                          key={item.materialId}
                          onClick={() => {
                            onNavigateToCompendium(item.materialId, item.sectionId ?? undefined);
                            onClose();
                          }}
                          className={resultado}
                        >
                          <div className={`space-y-1 min-w-0 flex-1 ${quebra}`}>
                            {item.treePath.length > 0 && (
                              <div className={`text-sm ${textoSuave}`}>
                                {item.treePath.join(' › ')}
                              </div>
                            )}
                            <h4 className="text-base font-bold text-slate-900 dark:text-slate-100 group-hover:text-teal-800 dark:group-hover:text-teal-300">
                              <HighlightedText text={item.titleMarked} />
                              {STATUS_BADGE[item.status] && (
                                <span className={`ml-1.5 align-middle ${selo} uppercase px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800`}>
                                  {STATUS_BADGE[item.status]}
                                </span>
                              )}
                            </h4>
                            {item.sectionTitleMarked && (
                              <div className={`${rotulo} text-slate-700 dark:text-slate-300`}>
                                §&nbsp;<HighlightedText text={item.sectionTitleMarked} />
                              </div>
                            )}
                            {item.snippet && (
                              // Prévia: o resto se lê no material que o clique abre.
                              <p data-corte-permitido className={`${leitura} ${textoSuave} line-clamp-3`}>
                                <HighlightedText text={item.snippet} />
                              </p>
                            )}
                            <span className={`${selo} text-teal-700 dark:text-teal-400`}>
                              {item.estimatedReadTimeMinutes} min de leitura
                            </span>
                          </div>
                          <ChevronRight className={seta} aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Questions Match */}
              {(activeFilter === 'all' || activeFilter === 'question') && results.questions.length > 0 && (
                <div>
                  <div className={grupo}>
                    <HelpCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className={`min-w-0 ${quebra}`}>Banco de Questões Comentadas</span>
                  </div>
                  <div className="space-y-1.5 mt-1">
                    {results.questions.map((qItem) => (
                      <button
                        type="button"
                        key={qItem.id}
                        onClick={() => {
                          onNavigateToQuestion(qItem.id);
                          onClose();
                        }}
                        className={resultado}
                      >
                        <div className={`space-y-1 min-w-0 flex-1 ${quebra}`}>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`${selo} min-w-0 max-w-full px-1.5 py-0.5 rounded bg-teal-50 dark:bg-teal-950/80 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800`}>
                              {qItem.institution} {qItem.year}
                            </span>
                            {qItem.difficulty && (
                              <span className={`${selo} ${textoSuave} uppercase min-w-0`}>
                                Dificuldade: {textoDaDificuldade(qItem.difficulty)}
                              </span>
                            )}
                          </div>
                          {/* Prévias: a questão inteira abre com o clique. */}
                          <p data-corte-permitido className={`${leitura} text-slate-800 dark:text-slate-200 font-medium line-clamp-2`}>
                            {parseInline(qItem.questionStem)}
                          </p>
                          <p data-corte-permitido className={`${leitura} ${textoSuave} line-clamp-1`}>
                            {parseInline(qItem.highYieldSummary)}
                          </p>
                        </div>
                        <ChevronRight className={seta} aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer info */}
        <div className="p-3 shrink-0 bg-slate-50 dark:bg-[#0B1220] border-t border-slate-100 dark:border-[#243452]">
          <p className={`${leitura} ${textoSuave}`}>Pressione <kbd className="px-1 py-0.5 bg-white dark:bg-[#142038] border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded font-mono text-base">ESC</kbd> para fechar</p>
        </div>
      </div>
    </div>
  );
};
