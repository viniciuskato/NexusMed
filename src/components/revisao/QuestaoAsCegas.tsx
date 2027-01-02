import React, { useEffect, useId, useRef } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Compendium, Discipline, Question, QuestionAnswerRecord, Theme } from '../../types';
import { botaoPrincipal, botaoSecundario, rotulo, textoSuave } from '../common/estilos';
import { QuestionCard } from '../questions/QuestionCard';

/** O que as telas de refazer recebem do app para montar o cartão. */
export interface DadosDoCartao {
  disciplines: Discipline[];
  themes: Theme[];
  compendiums: Compendium[];
  onOpenCompendium: (compendiumId?: string, sectionId?: string, originQuestionId?: string) => void;
}

interface QuestaoAsCegasProps extends DadosDoCartao {
  titulo: string;
  /** "Questão 1 de 3", na revisão do dia. */
  contagem?: string;
  questao: Question;
  /** O que a seta faz. */
  sair: string;
  onSair: () => void;
  onConfirmada: () => void;
  onCorrigida?: (acertou: boolean) => void;
  /** O botão de seguir, que só existe depois de confirmar. */
  seguir: { nome: string; ocupado?: boolean; onClick: () => void } | null;
}

// Com o mouse sobre o cartão, ele confirma a resposta no Enter que chega à janela, de onde quer que venha:
// o Enter dado num botão desta tela é só daquele botão.
const enterSoDoBotao = (e: React.KeyboardEvent) => {
  if (e.key === 'Enter') e.stopPropagation();
};

/** Uma questão às cegas (HIGIA-11a), com a barra e o botão de seguir. Cada questão começa do zero e do topo. */
export const QuestaoAsCegas: React.FC<QuestaoAsCegasProps> = ({
  titulo,
  contagem,
  questao,
  sair,
  onSair,
  onConfirmada,
  onCorrigida,
  seguir,
  disciplines,
  themes,
  compendiums,
  onOpenCompendium,
}) => {
  const inicioDaQuestao = useRef<HTMLDivElement>(null);
  const idDaContagem = useId();

  useEffect(() => {
    inicioDaQuestao.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [questao.id]);

  return (
    // O espaço no fim deixa o último botão acima da barra de baixo e do Pomodoro.
    <div className="space-y-6 pb-20 sm:pb-40 lg:pb-20">
      <div data-barra-fixa className="sticky top-[var(--app-header-height)] z-20 bg-white/95 dark:bg-[#0B1220]/95 backdrop-blur-md border-b border-slate-200 dark:border-[#243452] px-4 sm:px-6 lg:px-8 py-2.5 -mx-4 sm:-mx-6 lg:-mx-8">
        <div className="max-w-4xl mx-auto flex items-center gap-3">
          <button
            type="button"
            onClick={onSair}
            onKeyDown={enterSoDoBotao}
            className="min-w-11 min-h-11 shrink-0 flex items-center justify-center rounded-xl border border-slate-200 dark:border-[#243452] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            title={sair}
            aria-label={sair}
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="text-sm font-bold text-slate-900 dark:text-slate-100">{titulo}</h1>
            {contagem && (
              <div id={idDaContagem} className={`${rotulo} ${textoSuave} tabular-nums`}>
                {contagem}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="max-w-4xl mx-auto space-y-4">
        <div
          ref={inicioDaQuestao}
          tabIndex={-1}
          role={contagem ? 'group' : undefined}
          aria-labelledby={contagem ? idDaContagem : undefined}
          className="focus:outline-hidden"
        >
          <QuestionCard
            key={questao.id}
            question={questao}
            discipline={disciplines.find((d) => d.id === questao.disciplineId)}
            theme={themes.find((t) => t.id === questao.themeId)}
            compendiums={compendiums}
            onOpenCompendium={onOpenCompendium}
            blind
            onAnswerSubmitted={onConfirmada}
            onAnswerRecorded={onCorrigida && ((resposta: QuestionAnswerRecord) => onCorrigida(resposta.isCorrect))}
          />
        </div>

        {seguir && (
          <button
            type="button"
            onClick={seguir.onClick}
            onKeyDown={enterSoDoBotao}
            aria-disabled={seguir.ocupado || undefined}
            className={`${contagem ? botaoPrincipal : botaoSecundario} w-full elev-xs aria-disabled:opacity-60`}
          >
            {seguir.nome}
          </button>
        )}
      </div>
    </div>
  );
};
