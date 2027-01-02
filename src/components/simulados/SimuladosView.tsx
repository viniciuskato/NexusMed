import React, { useMemo, useState } from 'react';
import {
  Timer,
  Plus,
  Play,
  Award,
  Calendar,
  Clock,
  RotateCcw,
  Zap,
  Target,
} from 'lucide-react';
import { SimuladoSessionData, Discipline, Theme, SimuladoConfig, Question, QuestionAnswerRecord } from '../../types';
import { simuladosRepository } from '../../repositories/SimuladosRepository';
import { useServerLoad } from '../../hooks/useServerLoad';
import { ConnectionNotice } from '../common/ConnectionNotice';
import { sessoesDeResidencia, TEXTO_SEM_QUESTOES_DE_RESIDENCIA } from '../../utils/questoesDeResidencia';
import {
  bloco,
  botaoPrincipal,
  botaoSecundario,
  cartao,
  leitura,
  quebra,
  recuo,
  recuoDoCartao,
  rotulo,
  selo,
  textoSuave,
  tituloTela,
} from '../common/estilos';

interface SimuladosViewProps {
  disciplines: Discipline[];
  themes: Theme[];
  /** Só questões de residência (RESID-1, D-14): quem monta a lista é o App. */
  questions: Question[];
  /** Respostas do usuário, para recalcular o aproveitamento de simulado misto. */
  answers: Record<string, QuestionAnswerRecord>;
  /** Os dados deste usuário já vieram do servidor (padrão: sim); sem isso, lista vazia pode ser carga que falhou. */
  dadosProntos?: boolean;
  /** Recado de um simulado que não abriu por não ter nenhuma questão. */
  aviso?: string | null;
  onOpenCreateModal: () => void;
  onStartCustomSimulado: (config: SimuladoConfig) => void;
  onUpdate: () => void;
}

// Os três simulados prontos: cartão do Início que é um botão inteiro.
const pronto = `${cartao} ${recuoDoCartao} w-full min-w-0 min-h-11 text-left elev-sm hover:border-teal-600 dark:hover:border-teal-400 transition-colors cursor-pointer flex flex-col justify-between group`;
const iconeDoPronto =
  'p-2 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200/60 dark:border-teal-800/60';
const nomeDoPronto = `block ${leitura} ${quebra} font-bold text-slate-900 dark:text-slate-100 group-hover:text-teal-700 dark:group-hover:text-teal-300 transition-colors`;
const textoDoPronto = `block mt-1 ${leitura} ${quebra} ${textoSuave}`;
const acaoDoPronto = `mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2 ${rotulo} text-teal-700 dark:text-teal-400`;

export const SimuladosView: React.FC<SimuladosViewProps> = ({
  disciplines,
  questions,
  answers,
  dadosProntos = true,
  aviso,
  onOpenCreateModal,
  onStartCustomSimulado,
}) => {
  const [history, setHistory] = useState<SimuladoSessionData[]>([]);
  // D-14: o histórico só mostra o que é de residência (nota recalculada se a sessão é mista).
  const sessoes = useMemo(() => sessoesDeResidencia(history, questions, answers), [history, questions, answers]);
  const semQuestoesDeResidencia = dadosProntos && questions.length === 0;
  // Sem os dados do servidor não se sabe o que é de residência: o histórico espera.
  const historicoPronto = dadosProntos || questions.length > 0;

  // Do servidor (45-G, D-2): sem rede, o que já está na tela fica e o aviso aparece.
  const { status: loadStatus } = useServerLoad(async () => {
    const nextHistory = await simuladosRepository.getSimuladoHistory();
    return () => setHistory(nextHistory);
  });

  // O segundo simulado pronto sorteia das três primeiras disciplinas: o texto diz quais.
  const nomes = disciplines.slice(0, 3).map((d) => d.name);
  const lista = nomes.length > 1 ? `${nomes.slice(0, -1).join(', ')} e ${nomes[nomes.length - 1]}` : nomes[0];
  const deQuais = lista ? ` de ${lista}` : '';

  const handleQuickPreset = (type: 'express' | 'medioDificil' | 'mistakes') => {
    let config: SimuladoConfig;

    if (type === 'express') {
      config = {
        id: crypto.randomUUID(),
        name: 'Simulado Express Misto',
        disciplineIds: disciplines.map((d) => d.id),
        themeIds: [],
        difficulties: ['facil', 'medio', 'dificil'],
        cycles: ['clinico', 'internato_residencia'],
        onlyMistakes: false,
        questionCount: 5,
        timeLimitMinutes: 10,
        isExamMode: true,
      };
    } else if (type === 'medioDificil') {
      config = {
        id: crypto.randomUUID(),
        name: 'Simulado médio e difícil',
        disciplineIds: disciplines.slice(0, 3).map((d) => d.id),
        themeIds: [],
        difficulties: ['medio', 'dificil'],
        cycles: ['internato_residencia'],
        onlyMistakes: false,
        questionCount: 8,
        timeLimitMinutes: 16,
        isExamMode: true,
      };
    } else {
      config = {
        id: crypto.randomUUID(),
        name: 'Simulado de Correção de Erros',
        disciplineIds: disciplines.map((d) => d.id),
        themeIds: [],
        difficulties: ['facil', 'medio', 'dificil'],
        cycles: ['basico', 'clinico', 'internato_residencia'],
        onlyMistakes: true,
        questionCount: 5,
        timeLimitMinutes: 10,
        isExamMode: false,
      };
    }

    onStartCustomSimulado(config);
  };

  return (
    <div id="simulados-view" className="space-y-6">
      <ConnectionNotice status={loadStatus} />
      {aviso && (
        <div
          id="simulados-aviso"
          role="alert"
          className={`${recuo} ${leitura} ${quebra} rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 font-semibold`}
        >
          {aviso}
        </div>
      )}
      {/* View Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="max-w-2xl space-y-1 min-w-0">
          <p className={`${bloco} ${textoSuave} ${quebra}`}>Simulador de Provas & Cronometria Real</p>
          <h1 className={`${tituloTela} ${quebra}`}>Simulados Customizados e Treino de Prova</h1>
          <p className={`${leitura} ${textoSuave}`}>Escolha as disciplinas, o tempo e a quantidade de questões.</p>
        </div>

        {!semQuestoesDeResidencia && (
          <div className="flex flex-col sm:flex-row gap-2 shrink-0">
            <button type="button" onClick={onOpenCreateModal} className={`${botaoPrincipal} flex-wrap max-[359px]:px-1`}>
              <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className={`min-w-0 ${quebra}`}>Criar Simulado Personalizado</span>
            </button>
          </div>
        )}
      </div>

      {semQuestoesDeResidencia && (
        <div id="simulados-sem-residencia" className={`${cartao} ${recuo} py-10 text-center space-y-2`}>
          <Timer className="w-8 h-8 mx-auto text-slate-400 dark:text-slate-500" aria-hidden="true" />
          <p role="status" className={`${leitura} font-semibold text-slate-800 dark:text-slate-200`}>
            {TEXTO_SEM_QUESTOES_DE_RESIDENCIA}
          </p>
        </div>
      )}

      {/* Quick Presets Grid */}
      {!semQuestoesDeResidencia && (
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {/* Preset 1 */}
        <button type="button" onClick={() => handleQuickPreset('express')} className={pronto}>
          <span className="block">
            <span className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <span className={iconeDoPronto}>
                <Zap className="w-5 h-5" aria-hidden="true" />
              </span>
              <span className={`${rotulo} ${textoSuave}`}>10 minutos</span>
            </span>
            <span className={nomeDoPronto}>
              Simulado Express Misto
            </span>
            <span data-leitura className={textoDoPronto}>
              5 questões rápidas de múltiplas especialidades para treinar no intervalo do plantão.
            </span>
          </span>
          <span className={acaoDoPronto}>
            <span>Iniciar Agora</span>
            <Play className="w-4 h-4 shrink-0 fill-teal-700 dark:fill-teal-400" aria-hidden="true" />
          </span>
        </button>

        {/* Preset 2 */}
        <button type="button" onClick={() => handleQuickPreset('medioDificil')} className={pronto}>
          <span className="block">
            <span className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <span className={iconeDoPronto}>
                <Target className="w-5 h-5" aria-hidden="true" />
              </span>
              <span className={`${rotulo} ${textoSuave}`}>16 minutos</span>
            </span>
            <span className={nomeDoPronto}>
              Simulado médio e difícil
            </span>
            <span data-leitura className={textoDoPronto}>
              Até 8 questões médias e difíceis{deQuais}, de qualquer banca, do ciclo de internato e residência.
            </span>
          </span>
          <span className={acaoDoPronto}>
            <span>Iniciar Agora</span>
            <Play className="w-4 h-4 shrink-0 fill-teal-700 dark:fill-teal-400" aria-hidden="true" />
          </span>
        </button>

        {/* Preset 3 */}
        <button type="button" onClick={() => handleQuickPreset('mistakes')} className={pronto}>
          <span className="block">
            <span className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <span className={iconeDoPronto}>
                <RotateCcw className="w-5 h-5" aria-hidden="true" />
              </span>
              <span className={`${rotulo} ${textoSuave}`}>Modo Estudo</span>
            </span>
            <span className={nomeDoPronto}>
              Simulado de Erros Recentes
            </span>
            <span data-leitura className={textoDoPronto}>
              Foque exclusivamente nos tópicos em que você errou anteriormente para fechar lacunas.
            </span>
          </span>
          <span className={acaoDoPronto}>
            <span>Iniciar Agora</span>
            <Play className="w-4 h-4 shrink-0 fill-teal-700 dark:fill-teal-400" aria-hidden="true" />
          </span>
        </button>
      </div>
      )}

      {/* History of Completed Exams */}
      {historicoPronto && (
      <div className={`${cartao} ${recuoDoCartao} elev-sm space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2 min-w-0">
            <Award className="w-5 h-5 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden="true" />
            <h2 className={`${bloco} ${textoSuave} min-w-0 ${quebra}`}>Histórico de Simulados Realizados</h2>
          </div>
          <span className={`text-sm ${textoSuave}`}>{sessoes.length === 1 ? '1 prova arquivada' : `${sessoes.length} provas arquivadas`}</span>
        </div>

        {sessoes.length === 0 ? (
          <div className={`py-8 text-center space-y-1 ${textoSuave}`}>
            <Timer className="w-8 h-8 mx-auto text-slate-400 dark:text-slate-500" aria-hidden="true" />
            <p className={`${leitura} font-semibold`}>Nenhum simulado finalizado ainda.</p>
            <p className={leitura}>Selecione um preset acima ou configure seu simulado para ver seu histórico de pontuação.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {sessoes.map(({ sessao: session, totalQuestoes: totalQ, aproveitamento: score }) => {
              const minutes = Math.floor(session.totalTimeSeconds / 60);
              const seconds = session.totalTimeSeconds % 60;

              return (
                <div
                  key={session.id}
                  className="p-4 max-sm:p-[min(1rem,5vw)] rounded-2xl bg-slate-50 dark:bg-[#142038] border border-slate-200 dark:border-[#243452] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`font-bold text-base ${quebra} text-slate-900 dark:text-slate-100`}>
                        {session.config.name}
                      </span>
                      <span className={`${selo} px-2 py-0.5 rounded-md bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#243452] text-slate-700 dark:text-slate-300`}>
                        {session.config.isExamMode ? 'Modo Prova' : 'Modo Estudo'}
                      </span>
                    </div>

                    <div className={`flex flex-wrap items-center gap-3 mt-1.5 text-sm ${textoSuave}`}>
                      <span className="flex items-center gap-1">
                        <Calendar className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>{new Date(session.startedAt).toLocaleDateString('pt-BR')}</span>
                      </span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>{minutes}m {seconds}s gastos</span>
                      </span>
                      <span>{totalQ === 1 ? '1 questão' : `${totalQ} questões`}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 min-w-0">
                    <div className="sm:text-right min-w-0">
                      <span className={`${bloco} ${textoSuave} ${quebra} block`}>
                        Aproveitamento
                      </span>
                      <span
                        className={`text-lg font-extrabold ${
                          score >= 70
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : score >= 50
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {score}%
                      </span>
                    </div>

                    <button
                      type="button"
                      // Id novo (HIGIA-7): com o do simulado terminado, o servidor recusa a gravação.
                      onClick={() => onStartCustomSimulado({ ...session.config, id: crypto.randomUUID() })}
                      className={botaoSecundario}
                    >
                      <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Refazer</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      )}
    </div>
  );
};
