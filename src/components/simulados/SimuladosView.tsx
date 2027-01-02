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
    <div className="space-y-6">
      <ConnectionNotice status={loadStatus} />
      {aviso && (
        <div
          id="simulados-aviso"
          role="alert"
          className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs font-semibold"
        >
          {aviso}
        </div>
      )}
      {/* View Header */}
      <div className="bg-gradient-to-r from-blue-950 via-slate-900 to-indigo-950 rounded-3xl p-6 sm:p-8 text-white elev-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="max-w-2xl space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/20 text-blue-300 text-xs font-semibold border border-blue-400/30">
            <Timer className="w-3.5 h-3.5" />
            <span>Simulador de Provas & Cronometria Real</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            Simulados Customizados e Treino de Prova
          </h1>
          <p className="text-slate-300 text-xs sm:text-sm leading-relaxed">
            Escolha as disciplinas, o tempo e a quantidade de questões.
          </p>
        </div>

        {!semQuestoesDeResidencia && (
          <button
            onClick={onOpenCreateModal}
            className="px-6 py-3.5 rounded-2xl bg-teal-600 hover:bg-teal-700 text-white font-extrabold text-xs elev-lg shadow-teal-500/20 transition-all flex items-center justify-center gap-2 shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Criar Simulado Personalizado</span>
          </button>
        )}
      </div>

      {semQuestoesDeResidencia && (
        <div
          id="simulados-sem-residencia"
          className="bg-white dark:bg-[#0F172A] rounded-3xl border border-slate-200/90 dark:border-[#243452] p-10 text-center space-y-2 elev-xs"
        >
          <Timer className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600" aria-hidden="true" />
          <p role="status" className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            {TEXTO_SEM_QUESTOES_DE_RESIDENCIA}
          </p>
        </div>
      )}

      {/* Quick Presets Grid */}
      {!semQuestoesDeResidencia && (
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {/* Preset 1 */}
        <button
          type="button"
          onClick={() => handleQuickPreset('express')}
          className="w-full text-left p-5 rounded-3xl bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-[#243452] hover:border-teal-400/60 dark:hover:border-teal-500/60 hover:elev-md transition-all cursor-pointer flex flex-col justify-between group"
        >
          <span className="block">
            <span className="flex items-center justify-between mb-3">
              <span className="p-2 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200/60 dark:border-teal-800/60">
                <Zap className="w-5 h-5" />
              </span>
              <span className="text-[11px] font-bold text-slate-400 dark:text-slate-500">10 minutos</span>
            </span>
            <span className="block font-bold text-slate-900 dark:text-slate-100 group-hover:text-teal-600 dark:group-hover:text-teal-400 transition-colors text-sm">
              Simulado Express Misto
            </span>
            <span className="block text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
              5 questões rápidas de múltiplas especialidades para treinar no intervalo do plantão.
            </span>
          </span>
          <span className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-xs font-bold text-teal-600 dark:text-teal-400">
            <span>Iniciar Agora</span>
            <Play className="w-3.5 h-3.5 fill-teal-600 dark:fill-teal-400" />
          </span>
        </button>

        {/* Preset 2 */}
        <button
          type="button"
          onClick={() => handleQuickPreset('medioDificil')}
          className="w-full text-left p-5 rounded-3xl bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-[#243452] hover:border-blue-400/60 dark:hover:border-blue-500/60 hover:elev-md transition-all cursor-pointer flex flex-col justify-between group"
        >
          <span className="block">
            <span className="flex items-center justify-between mb-3">
              <span className="p-2 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200/60 dark:border-blue-800/60">
                <Target className="w-5 h-5" />
              </span>
              <span className="text-[11px] font-bold text-slate-400 dark:text-slate-500">16 minutos</span>
            </span>
            <span className="block font-bold text-slate-900 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors text-sm">
              Simulado médio e difícil
            </span>
            <span className="block text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
              Até 8 questões médias e difíceis{deQuais}, de qualquer banca, do ciclo de internato e residência.
            </span>
          </span>
          <span className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-xs font-bold text-blue-600 dark:text-blue-400">
            <span>Iniciar Agora</span>
            <Play className="w-3.5 h-3.5 fill-blue-600 dark:fill-blue-400" />
          </span>
        </button>

        {/* Preset 3 */}
        <button
          type="button"
          onClick={() => handleQuickPreset('mistakes')}
          className="w-full text-left p-5 rounded-3xl bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-[#243452] hover:border-rose-400/60 dark:hover:border-rose-500/60 hover:elev-md transition-all cursor-pointer flex flex-col justify-between group"
        >
          <span className="block">
            <span className="flex items-center justify-between mb-3">
              <span className="p-2 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200/60 dark:border-rose-800/60">
                <RotateCcw className="w-5 h-5" />
              </span>
              <span className="text-[11px] font-bold text-slate-400 dark:text-slate-500">Modo Estudo</span>
            </span>
            <span className="block font-bold text-slate-900 dark:text-slate-100 group-hover:text-rose-600 dark:group-hover:text-rose-400 transition-colors text-sm">
              Simulado de Erros Recentes
            </span>
            <span className="block text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
              Foque exclusivamente nos tópicos em que você errou anteriormente para fechar lacunas.
            </span>
          </span>
          <span className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-xs font-bold text-rose-600 dark:text-rose-400">
            <span>Iniciar Agora</span>
            <Play className="w-3.5 h-3.5 fill-rose-600 dark:fill-rose-400" />
          </span>
        </button>
      </div>
      )}

      {/* History of Completed Exams */}
      {historicoPronto && (
      <div className="bg-white dark:bg-[#0F172A] rounded-3xl border border-slate-200/90 dark:border-[#243452] p-6 elev-xs space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <Award className="w-5 h-5 text-teal-600 dark:text-teal-400" />
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Histórico de Simulados Realizados</h2>
          </div>
          <span className="text-xs text-slate-400 dark:text-slate-500">{sessoes.length} provas arquivadas</span>
        </div>

        {sessoes.length === 0 ? (
          <div className="py-8 text-center text-slate-400 dark:text-slate-500 text-xs space-y-1">
            <Timer className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600" />
            <p className="font-semibold text-slate-600 dark:text-slate-400">Nenhum simulado finalizado ainda.</p>
            <p>Selecione um preset acima ou configure seu simulado para ver seu histórico de pontuação.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {sessoes.map(({ sessao: session, totalQuestoes: totalQ, aproveitamento: score }) => {
              const minutes = Math.floor(session.totalTimeSeconds / 60);
              const seconds = session.totalTimeSeconds % 60;

              return (
                <div
                  key={session.id}
                  className="p-4 rounded-2xl bg-slate-50/70 dark:bg-[#142038]/70 border border-slate-200/80 dark:border-[#243452] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-slate-900 dark:text-slate-100">
                        {session.config.name}
                      </span>
                      <span className="text-[10px] px-2 py-0.5 rounded-md bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#243452] font-semibold text-slate-600 dark:text-slate-300">
                        {session.config.isExamMode ? 'Modo Prova' : 'Modo Estudo'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5" />
                        <span>{new Date(session.startedAt).toLocaleDateString('pt-BR')}</span>
                      </span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        <span>{minutes}m {seconds}s gastos</span>
                      </span>
                      <span>{totalQ} questões</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-4">
                    <div className="text-right">
                      <span className="text-[10px] text-slate-400 dark:text-slate-500 uppercase font-bold block">
                        Aproveitamento
                      </span>
                      <span
                        className={`text-base font-extrabold ${
                          score >= 70
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : score >= 50
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {score}%
                      </span>
                    </div>

                    <button
                      // Id novo (HIGIA-7): com o do simulado terminado, o servidor recusa a gravação.
                      onClick={() => onStartCustomSimulado({ ...session.config, id: crypto.randomUUID() })}
                      className="px-3 py-2 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#243452] hover:bg-slate-100 dark:hover:bg-[#1A2845] text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors flex items-center gap-1.5 elev-xs cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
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
