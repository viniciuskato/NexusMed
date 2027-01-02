import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  FileDown,
  HelpCircle,
  Play,
  Search,
} from 'lucide-react';
import {
  Question,
  Discipline,
  Theme,
  Compendium,
  QuestionAnswerRecord,
  QuestionAttemptSummary,
  QuestionReviewResult,
  ErrorLogItem,
} from '../../types';
import { answersRepository } from '../../repositories/AnswersRepository';
import { errorNotebookRepository } from '../../repositories/ErrorNotebookRepository';
import { ExportCadernoModal } from './ExportCadernoModal';
import { parseInline } from '../common/SafeMarkdown';
import { useServerLoad } from '../../hooks/useServerLoad';
import { ConnectionNotice } from '../common/ConnectionNotice';
import {
  bloco,
  botaoDeIcone,
  botaoDeLink,
  botaoPrincipal,
  botaoSecundario,
  campo,
  cartao,
  leitura,
  quebra,
  recuoDoCartao,
  rotulo,
  selo,
  textoSuave,
  tituloTela,
} from '../common/estilos';
import { errosDasQuestoes, respostasDasQuestoes } from '../../utils/questoesDeResidencia';
import { useScrollMemory } from '../../hooks/useScrollMemory';
import type { QuestaoNaAgenda } from '../../utils/agendaDeErros';
import { anotacoesPorQuestao } from '../../utils/errosDoCaderno';
import { quandoVolta, revisaoDoDia, textoDaProximaRevisao, todosOsErros } from '../../utils/revisaoDoDia';
import { casaComABusca, termosDaBusca } from '../../utils/buscaDeTexto';
import { ErroAberto } from '../revisao/ErroAberto';
import { useDiaDoAparelho } from '../revisao/useDiaDoAparelho';
import { useRespostasNaFila } from '../revisao/useRespostasNaFila';

interface IntegratedCadernoErrosProps {
  /** Só questões de residência (RESID-1, D-14): quem monta a lista é o App. */
  questions: Question[];
  /** Os dados do app já vieram do servidor; sem isso, lista vazia pode ser carga que falhou. */
  dadosProntos?: boolean;
  disciplines: Discipline[];
  themes: Theme[];
  compendiums: Compendium[];
  onOpenCompendium: (compendiumId?: string, sectionId?: string, originQuestionId?: string) => void;
  /** Abre a questão às cegas, na tela própria (HIGIA-11a). */
  onOpenQuestion: (questionId: string) => void;
  /** Começa a revisão do dia, nesta ordem; as tentativas são as que a lista leu (HIGIA-11b). */
  onComecarRevisao?: (questionIds: string[], tentativas: QuestionAttemptSummary[]) => void;
  onFazerQuestoes?: () => void;
  /** De quem é a fila de envio deste aparelho; sem ela, nenhuma resposta conta como à espera. */
  userId?: string | null;
  /** O filtro com que a tela abre: a disciplina que a Hígia sugeriu no Início (HIGIA-10b). Só vale na abertura. */
  disciplinaInicial?: string;
  onStartErrorSimulado: () => void;
  onUpdate: () => void;
  onSwitchToOverview?: () => void;
}

interface Lido {
  respostas: Record<string, QuestionAnswerRecord>;
  tentativas: QuestionAttemptSummary[];
  /** Da entrada mais nova para a mais velha. */
  caderno: ErrorLogItem[];
}

const NADA_LIDO: Lido = { respostas: {}, tentativas: [], caderno: [] };
const PRIMEIRAS = 3;

const secao = `${cartao} ${recuoDoCartao} elev-sm space-y-4`;
const tituloDaSecao = `${bloco} text-slate-600 dark:text-slate-300`;
const linha =
  'w-full min-h-16 py-2.5 flex items-center gap-2.5 text-left cursor-pointer border-t border-slate-200 dark:border-[#243452]';
const seta = 'w-5 h-5 shrink-0 text-slate-500 dark:text-slate-400';

/** O começo do enunciado, numa linha; inteiro, ele está ao abrir. */
const Comeco = ({ question }: { question: Question }) => (
  <span data-corte-permitido className={`${leitura} ${quebra} line-clamp-1 text-slate-900 dark:text-slate-100`}>
    {parseInline(question.questionStem)}
  </span>
);

const Vazio = ({ icone: Icone, titulo, children }: { icone: typeof Bookmark; titulo: string; children?: React.ReactNode }) => (
  <div className="py-4 flex flex-col items-center gap-3 text-center">
    <Icone className="w-10 h-10 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
    <p className="text-xl font-bold text-slate-900 dark:text-slate-100">{titulo}</p>
    {children}
  </div>
);

const TextoSuave = ({ children }: { children: React.ReactNode }) => (
  <p className={`${leitura} ${textoSuave}`}>{children}</p>
);

export const IntegratedCadernoErros: React.FC<IntegratedCadernoErrosProps> = ({
  questions,
  dadosProntos = true,
  disciplines,
  themes,
  compendiums,
  onOpenCompendium,
  onOpenQuestion,
  onComecarRevisao,
  onFazerQuestoes,
  userId = null,
  disciplinaInicial,
  onStartErrorSimulado,
  onUpdate,
  onSwitchToOverview,
}) => {
  useScrollMemory('errors');
  const dia = useDiaDoAparelho();
  const [selectedDiscipline, setSelectedDiscipline] = useState<string>(disciplinaInicial ?? 'all');
  const [selectedStatus, setSelectedStatus] = useState<'all' | 'pending' | 'resolved'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  const [vendoTodasDeHoje, setVendoTodasDeHoje] = useState(false);
  const [numerosAbertos, setNumerosAbertos] = useState(true);
  const [aberto, setAberto] = useState<string | null>(null);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState<string>('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [reviews, setReviews] = useState<Record<string, QuestionReviewResult>>({});
  const [lidoDoServidor, setLido] = useState<Lido | null>(null);

  // Do servidor (45-G, D-2): sem rede, o que já está na tela fica e o aviso aparece.
  const { status: loadStatus, reload } = useServerLoad(async () => {
    const [respostas, tentativas, caderno] = await Promise.all([
      answersRepository.getAnswers(),
      answersRepository.getAttempts(),
      errorNotebookRepository.getErrorLogs(),
    ]);
    return () => setLido({ respostas, tentativas, caderno });
  });
  // Enquanto não se leu tudo, nenhum número e nenhum "não há erro".
  const pronto = lidoDoServidor !== null && dadosProntos;
  const { respostas, tentativas, caderno } = (pronto && lidoDoServidor) || NADA_LIDO;

  // A correção chegou: a questão muda de situação, aqui e no resto do app.
  const respostasNaFila = useRespostasNaFila(userId, () => {
    void reload();
    onUpdate();
  });

  // D-14: a agenda só conta as `questions`; as entradas do caderno, também.
  const errorLogs = useMemo(() => errosDasQuestoes(caderno, questions), [caderno, questions]);
  const dados = useMemo(() => ({ tentativas, questions, caderno: errorLogs }), [tentativas, questions, errorLogs]);
  const { agenda, hoje, naFila } = useMemo(
    () => revisaoDoDia(dados, dia, respostasNaFila),
    [dados, dia, respostasNaFila]
  );
  const erros = useMemo(() => {
    const porId = new Map(questions.map((q) => [q.id, q]));
    return todosOsErros(agenda).map((item) => ({ item, question: porId.get(item.questionId)! }));
  }, [agenda, questions]);
  const proximaRevisao = useMemo(
    () => (hoje.length === 0 ? textoDaProximaRevisao(dados, dia, respostasNaFila) : null),
    [hoje, dados, dia, respostasNaFila]
  );
  // O que "Treinar Apenas Questões Erradas" abre: as que têm a última resposta errada, e não as da agenda.
  const temUltimaErrada = useMemo(
    () => Object.values(respostasDasQuestoes(respostas, questions)).some((r) => !r.isCorrect),
    [respostas, questions]
  );

  /** A entrada mais recente do caderno por questão: é nela que se marca e se anota. */
  const errorLogsByQuestion = useMemo(() => {
    const map: Record<string, ErrorLogItem> = {};
    for (const log of errorLogs) {
      if (!map[log.questionId]) map[log.questionId] = log;
    }
    return map;
  }, [errorLogs]);
  const anotacoes = useMemo(() => anotacoesPorQuestao(errorLogs), [errorLogs]);

  const termos = termosDaBusca(searchQuery);
  const filtrosLigados = [termos.length > 0, selectedDiscipline !== 'all', selectedStatus !== 'all'].filter(Boolean).length;
  const errosFiltrados = erros.filter(({ item, question }) => {
    if (selectedStatus !== 'all' && (item.situacao === 'dominada') !== (selectedStatus === 'resolved')) return false;
    if (selectedDiscipline !== 'all' && question.disciplineId !== selectedDiscipline) return false;
    return casaComABusca(
      [question.questionStem, question.clinicalVignette, question.highYieldSummary || '', question.institution],
      termos
    );
  });

  const total = erros.length;
  const dominadas = agenda.totais.dominadas;
  const pendentes = total - dominadas;
  const comAnotacao = erros.filter(({ question }) => anotacoes[question.id]).length;
  const taxa = total > 0 ? Math.round((dominadas / total) * 100) : 0;
  const numeros = [
    { valor: total, nome: total === 1 ? 'erro' : 'erros' },
    { valor: pendentes, nome: pendentes === 1 ? 'pendente' : 'pendentes' },
    { valor: dominadas, nome: `${dominadas === 1 ? 'dominada' : 'dominadas'} (${taxa}%)` },
    { valor: comAnotacao, nome: 'com anotação' },
  ];

  const nomeDaDisciplina = (question: Question) =>
    disciplines.find((d) => d.id === question.disciplineId)?.name || 'Medicina';
  const questaoDe = (item: QuestaoNaAgenda) => questions.find((q) => q.id === item.questionId)!;

  const comecarPor = (questionId: string) => {
    const ids = hoje.map((i) => i.questionId);
    onComecarRevisao?.([questionId, ...ids.filter((id) => id !== questionId)], tentativas);
  };

  // "Ver todas" some ao ser tocado: o foco vai para a primeira linha que apareceu.
  const primeiraDoResto = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (vendoTodasDeHoje) primeiraDoResto.current?.focus({ preventScroll: true });
  }, [vendoTodasDeHoje]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const applyErrorLogUpdate = (updated: ErrorLogItem) => {
    setLido((prev) => prev && { ...prev, caderno: prev.caderno.map((l) => (l.id === updated.id ? updated : l)) });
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

  const fazerQuestoes = onFazerQuestoes && (
    <button type="button" onClick={onFazerQuestoes} className={`${botaoPrincipal} w-full`}>
      <HelpCircle className="w-5 h-5" aria-hidden="true" />
      <span>Fazer questões</span>
    </button>
  );
  const textoDaFila =
    naFila.length === 0
      ? null
      : naFila.length === 1
      ? 'Mais 1 na fila. Entra nos próximos dias.'
      : `Mais ${naFila.length} na fila. Entram nos próximos dias, até 20 por dia.`;

  return (
    // O espaço no fim deixa o último botão acima da barra de baixo e do Pomodoro.
    <div className="w-full max-w-4xl mx-auto space-y-5 pb-20 sm:pb-40 lg:pb-20">
      <ConnectionNotice status={loadStatus} />
      {/* Toast flutuante */}
      {toastMessage && (
        <div
          className={`fixed bottom-6 right-6 z-50 max-w-[calc(100vw-3rem)] px-4 py-3 rounded-2xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 ${rotulo} shadow-2xl flex items-center gap-2 animate-in fade-in slide-in-from-bottom-2`}
        >
          <CheckCircle2 className="w-4 h-4 text-teal-400 dark:text-teal-600 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      <div className="flex items-center gap-2">
        {onSwitchToOverview && (
          <button
            type="button"
            onClick={onSwitchToOverview}
            className={`${botaoDeIcone} border border-slate-200 dark:border-[#243452] bg-white dark:bg-[#0F172A]`}
            title="Voltar ao Início"
            aria-label="Voltar ao Início"
          >
            <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          </button>
        )}
        <h1 className={`min-w-0 ${quebra} ${tituloTela}`}>Caderno de erros</h1>
      </div>

      {!pronto ? (
        <section className={secao}>
          {loadStatus === 'ok' ? (
            <p role="status" className={`${leitura} ${textoSuave}`}>
              Carregando…
            </p>
          ) : (
            <TextoSuave>Os erros aparecem quando a conexão voltar.</TextoSuave>
          )}
        </section>
      ) : total === 0 ? (
        <section className={secao}>
          <Vazio icone={Bookmark} titulo="Nenhum erro ainda.">
            <TextoSuave>Quando você errar uma questão, ela aparece aqui para refazer no dia certo.</TextoSuave>
          </Vazio>
          {fazerQuestoes}
        </section>
      ) : (
        <>
          {/* ── 1. Para revisar hoje ── */}
          <section aria-labelledby="caderno-hoje-titulo" className={secao}>
            <h2 id="caderno-hoje-titulo" className={tituloDaSecao}>
              Para revisar hoje
            </h2>
            {hoje.length === 0 ? (
              <>
                <Vazio icone={CheckCircle2} titulo="Nada para hoje.">
                  {textoDaFila && <TextoSuave>{textoDaFila}</TextoSuave>}
                  {proximaRevisao && <TextoSuave>{proximaRevisao}</TextoSuave>}
                </Vazio>
                {fazerQuestoes}
              </>
            ) : (
              <>
                <p className="flex flex-wrap items-baseline gap-x-2.5 text-slate-900 dark:text-slate-100">
                  <span className="text-5xl font-black tabular-nums">{hoje.length}</span>{' '}
                  <span className={`${leitura} font-semibold`}>{hoje.length === 1 ? 'questão' : 'questões'}</span>
                </p>
                <div>
                  <ul>
                    {(vendoTodasDeHoje ? hoje : hoje.slice(0, PRIMEIRAS)).map((item, i) => {
                      const question = questaoDe(item);
                      return (
                        <li key={item.questionId}>
                          <button
                            type="button"
                            ref={i === PRIMEIRAS ? primeiraDoResto : undefined}
                            onClick={() => comecarPor(item.questionId)}
                            className={linha}
                          >
                            <span className="flex-1 min-w-0">
                              <span className={`block ${quebra} ${rotulo} ${textoSuave}`}>{nomeDaDisciplina(question)}</span>{' '}
                              <Comeco question={question} />
                            </span>
                            <ChevronRight className={seta} aria-hidden="true" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  {hoje.length > PRIMEIRAS && !vendoTodasDeHoje && (
                    <button type="button" onClick={() => setVendoTodasDeHoje(true)} className={`${botaoDeLink} -ml-1`}>
                      Ver todas ({hoje.length})
                    </button>
                  )}
                </div>
                {textoDaFila && <TextoSuave>{textoDaFila}</TextoSuave>}
                <button type="button" onClick={() => comecarPor(hoje[0].questionId)} className={`${botaoPrincipal} w-full`}>
                  <Play className="w-4 h-4" aria-hidden="true" />
                  <span>Começar revisão</span>
                </button>
              </>
            )}
          </section>

          {/* ── 2. Todos os erros ── */}
          <section aria-labelledby="caderno-todos-titulo" className={secao}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="caderno-todos-titulo" className={tituloDaSecao}>
                Todos os erros · {total}
              </h2>
              <button
                type="button"
                onClick={() => setFiltrosAbertos(!filtrosAbertos)}
                aria-expanded={filtrosAbertos}
                className={botaoSecundario}
              >
                <Search className="w-4 h-4" aria-hidden="true" />
                <span>{filtrosLigados > 0 ? `Filtrar (${filtrosLigados})` : 'Filtrar'}</span>
              </button>
            </div>

            {filtrosAbertos && (
              <div className="space-y-3">
                <input
                  type="text"
                  aria-label="Buscar nos erros"
                  placeholder="Buscar por caso clínico, enunciado ou banca..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className={campo}
                />
                <select
                  value={selectedDiscipline}
                  onChange={(e) => setSelectedDiscipline(e.target.value)}
                  aria-label="Filtrar por Especialidade Médica"
                  className={`${campo} cursor-pointer`}
                >
                  <option value="all">Todas as Especialidades</option>
                  {disciplines.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
                <div role="group" aria-label="Situação" className="flex flex-wrap gap-2">
                  {(
                    [
                      ['all', `Todas (${total})`],
                      ['pending', `Pendentes (${pendentes})`],
                      ['resolved', `Dominadas (${dominadas})`],
                    ] as const
                  ).map(([situacao, nome]) => (
                    <button
                      key={situacao}
                      type="button"
                      onClick={() => setSelectedStatus(situacao)}
                      aria-pressed={selectedStatus === situacao}
                      className={`min-h-11 px-3.5 py-2 rounded-xl border ${rotulo} transition-colors cursor-pointer ${
                        selectedStatus === situacao
                          ? 'bg-[#0f766e] border-[#0f766e] text-white'
                          : 'bg-white dark:bg-[#0F172A] border-slate-300 dark:border-[#243452] text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {nome}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {errosFiltrados.length === 0 ? (
              <TextoSuave>Nenhum erro com esses filtros. Troque a disciplina, a situação ou a busca.</TextoSuave>
            ) : (
              <ul>
                {errosFiltrados.map(({ item, question }) => {
                  const estaAberto = aberto === question.id;
                  const aguardando = respostasNaFila.includes(question.id);
                  const tema = themes.find((t) => t.id === question.themeId)?.name;
                  return (
                    <li key={question.id}>
                      <button
                        type="button"
                        onClick={() => setAberto(estaAberto ? null : question.id)}
                        aria-expanded={estaAberto}
                        className={linha}
                      >
                        <span className="flex-1 min-w-0">
                          <span className={`flex flex-wrap justify-between gap-x-2 ${quebra} ${rotulo}`}>
                            <span className="text-teal-700 dark:text-teal-400">{nomeDaDisciplina(question)}</span>{' '}
                            {!estaAberto && <span className={textoSuave}>{quandoVolta(item, dia, aguardando)}</span>}
                          </span>{' '}
                          {estaAberto ? (
                            <span className={`flex flex-wrap gap-x-2 ${quebra} ${rotulo} ${textoSuave}`}>
                              {tema && <span>{tema}</span>}{' '}
                              <span>
                                {question.institution} {question.year > 0 ? `(${question.year})` : ''}
                              </span>
                            </span>
                          ) : (
                            <Comeco question={question} />
                          )}{' '}
                          {item.entrouPorChute && (
                            <span className={`block ${selo} ${textoSuave}`}>Você acertou no chute</span>
                          )}
                        </span>
                        {estaAberto ? (
                          <ChevronUp className={seta} aria-hidden="true" />
                        ) : (
                          <ChevronDown className={seta} aria-hidden="true" />
                        )}
                      </button>
                      {estaAberto && (
                        <ErroAberto
                          question={question}
                          item={item}
                          dia={dia}
                          compendiums={compendiums}
                          aguardando={aguardando}
                          temEntrada={errorLogsByQuestion[question.id] !== undefined}
                          review={reviews[question.id] ?? null}
                          onReview={(review) => setReviews((prev) => ({ ...prev, [question.id]: review }))}
                          onReler={() => void reload()}
                          anotacao={anotacoes[question.id]?.texto ?? ''}
                          rascunho={editingNoteId === question.id ? noteDraft : null}
                          onRascunho={(texto) => {
                            setEditingNoteId(texto === null ? null : question.id);
                            setNoteDraft(texto ?? '');
                          }}
                          onSalvarAnotacao={() => void handleSaveNote(question.id)}
                          onMarcar={(dominada) => void handleToggleResolved(question.id, dominada)}
                          onRefazer={() => onOpenQuestion(question.id)}
                          onOpenCompendium={onOpenCompendium}
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* ── 3. Números do caderno ── */}
          <section aria-labelledby="caderno-numeros-titulo" className={secao}>
            <h2 id="caderno-numeros-titulo">
              <button
                type="button"
                onClick={() => setNumerosAbertos(!numerosAbertos)}
                aria-expanded={numerosAbertos}
                className="w-full min-h-11 flex items-center justify-between gap-2 text-left text-base font-bold text-slate-900 dark:text-slate-100 cursor-pointer"
              >
                <span>Números do caderno</span>
                {numerosAbertos ? (
                  <ChevronUp className={seta} aria-hidden="true" />
                ) : (
                  <ChevronDown className={seta} aria-hidden="true" />
                )}
              </button>
            </h2>
            {numerosAbertos && (
              <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(8rem,100%),1fr))] gap-2 text-center">
                {numeros.map(({ valor, nome }) => (
                  <li key={nome} className="px-1 py-2.5 rounded-xl bg-slate-100 dark:bg-[#142038]">
                    <span className="block text-2xl font-black tabular-nums text-slate-900 dark:text-slate-100">{valor}</span>{' '}
                    <span className={`block ${quebra} text-base leading-snug ${textoSuave}`}>{nome}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      {/* ── 4. Botões ── */}
      <div className="flex flex-col sm:flex-row gap-3">
        <button
          type="button"
          onClick={onStartErrorSimulado}
          disabled={!temUltimaErrada}
          className={`${botaoSecundario} flex-1`}
        >
          <Play className="w-4 h-4" aria-hidden="true" />
          <span>Treinar Apenas Questões Erradas</span>
        </button>
        <button
          type="button"
          onClick={() => setIsExportModalOpen(true)}
          disabled={total === 0}
          className={`${botaoSecundario} flex-1`}
          title="Baixar para imprimir ou guardar"
        >
          <FileDown className="w-4 h-4" aria-hidden="true" />
          <span>Baixar meus erros</span>
        </button>
      </div>

      {/* Modal para baixar os erros */}
      <ExportCadernoModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        erros={erros}
        anotacoes={anotacoes}
        disciplines={disciplines}
      />
    </div>
  );
};
