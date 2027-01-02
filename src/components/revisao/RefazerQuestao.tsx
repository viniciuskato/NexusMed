import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Compendium, Discipline, Question, Theme } from '../../types';
import { esquecerRolagem } from '../../hooks/useScrollMemory';
import { QuestionCard } from '../questions/QuestionCard';

interface RefazerQuestaoProps {
  /** As questões a refazer, nesta ordem. Hoje só a primeira aparece. */
  questoes: Question[];
  disciplines: Discipline[];
  themes: Theme[];
  compendiums: Compendium[];
  onOpenCompendium: (compendiumId?: string, sectionId?: string, originQuestionId?: string) => void;
  /** A pessoa confirmou uma resposta: ao sair, os dados do app precisam ser relidos. */
  onConfirmada: () => void;
  onVoltar: () => void;
}

// Com o mouse sobre o cartão, ele confirma a resposta no Enter que chega à janela, de onde quer que venha:
// o Enter dado num botão desta tela é só daquele botão.
const enterSoDoBotao = (e: React.KeyboardEvent) => {
  if (e.key === 'Enter') e.stopPropagation();
};

/**
 * Refazer sem gabarito (HIGIA-11a). Nada do que a pessoa já respondeu entra aqui: nem a alternativa, nem a
 * correção, nem a anotação do caderno. Quem usa monta com uma `key` por abertura, para começar do zero.
 */
export const RefazerQuestao: React.FC<RefazerQuestaoProps> = ({
  questoes,
  disciplines,
  themes,
  compendiums,
  onOpenCompendium,
  onConfirmada,
  onVoltar,
}) => {
  const questao = questoes[0];
  const [confirmou, setConfirmou] = useState(false);
  const inicioDaQuestao = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // O caderno já saiu da página e não grava mais a posição dele: na volta, abre do topo.
    esquecerRolagem('errors');
    inicioDaQuestao.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, []);

  return (
    // O espaço no fim deixa "Terminar" acima da barra de baixo e do Pomodoro.
    <div className="space-y-6 pb-20 sm:pb-40 lg:pb-20">
      <div className="sticky top-[var(--app-header-height)] z-20 bg-white/95 dark:bg-[#0B1220]/95 backdrop-blur-md border-b border-slate-200 dark:border-[#243452] px-4 sm:px-6 lg:px-8 py-2.5 -mx-4 sm:-mx-6 lg:-mx-8">
        <div className="max-w-4xl mx-auto flex items-center gap-3">
          <button
            type="button"
            onClick={onVoltar}
            onKeyDown={enterSoDoBotao}
            className="min-w-11 min-h-11 shrink-0 flex items-center justify-center rounded-xl border border-slate-200 dark:border-[#243452] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            title="Voltar ao caderno"
            aria-label="Voltar ao caderno"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <h1 className="min-w-0 text-sm font-bold text-slate-900 dark:text-slate-100">Refazer questão</h1>
        </div>
      </div>

      <div className="max-w-4xl mx-auto space-y-4">
        <div ref={inicioDaQuestao} tabIndex={-1} className="focus:outline-hidden">
          <QuestionCard
            key={questao.id}
            question={questao}
            discipline={disciplines.find((d) => d.id === questao.disciplineId)}
            theme={themes.find((t) => t.id === questao.themeId)}
            compendiums={compendiums}
            onOpenCompendium={onOpenCompendium}
            blind
            onAnswerSubmitted={() => {
              setConfirmou(true);
              onConfirmada();
            }}
          />
        </div>

        {confirmou && (
          <button
            type="button"
            onClick={onVoltar}
            onKeyDown={enterSoDoBotao}
            className="w-full min-h-11 px-6 py-2.5 rounded-xl text-sm font-bold bg-white dark:bg-[#0F172A] hover:bg-slate-50 dark:hover:bg-[#142038] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#283C5A] transition-colors cursor-pointer elev-xs"
          >
            Terminar
          </button>
        )}
      </div>
    </div>
  );
};
