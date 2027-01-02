import React from 'react';
import { ArrowRight, BookOpen, Check, ExternalLink, PencilLine, RotateCcw, Sparkles } from 'lucide-react';
import { Compendium, Question, QuestionReviewResult } from '../../types';
import { MATERIAIS_NA_TELA } from '../../config/materiaisNaTela';
import { useServerLoad } from '../../hooks/useServerLoad';
import { questionsRepository } from '../../repositories/QuestionsRepository';
import type { QuestaoNaAgenda } from '../../utils/agendaDeErros';
import { textoDaQuestao } from '../../utils/errosDoCaderno';
import { quandoVoltaPorExtenso } from '../../utils/revisaoDoDia';
import { ConnectionNotice } from '../common/ConnectionNotice';
import { botaoPrincipal, botaoSecundario, campo, leitura, quebra, textoSuave } from '../common/estilos';
import { parseInline, SafeMarkdown } from '../common/SafeMarkdown';

interface ErroAbertoProps {
  question: Question;
  item: QuestaoNaAgenda;
  dia: string;
  compendiums: Compendium[];
  /** A resposta dada ainda espera a correção. */
  aguardando: boolean;
  /** Tem entrada no caderno: o acerto no chute que nunca foi erro não tem, e nele não há o que marcar nem anotar. */
  temEntrada: boolean;
  /** O gabarito já lido; nulo, é pedido agora. */
  review: QuestionReviewResult | null;
  onReview: (review: QuestionReviewResult) => void;
  /** Nova tentativa depois de falhar: a questão pode ter mudado de situação. */
  onReler: () => void;
  anotacao: string;
  /** O texto em edição; nulo quando não se está editando. */
  rascunho: string | null;
  onRascunho: (texto: string | null) => void;
  onSalvarAnotacao: () => void;
  onMarcar: (dominada: boolean) => void;
  onRefazer: () => void;
  onOpenCompendium: (compendiumId?: string, sectionId?: string, originQuestionId?: string) => void;
}

const tituloDaParte = `${leitura} font-bold text-slate-900 dark:text-slate-100`;
const texto = `${leitura} ${quebra} text-slate-700 dark:text-slate-300`;

/** O detalhe de um erro do caderno. O gabarito é pedido só quando ele abre. */
export const ErroAberto: React.FC<ErroAbertoProps> = ({
  question,
  item,
  dia,
  compendiums,
  aguardando,
  temEntrada,
  review,
  onReview,
  onReler,
  anotacao,
  rascunho,
  onRascunho,
  onSalvarAnotacao,
  onMarcar,
  onRefazer,
  onOpenCompendium,
}) => {
  const tentou = React.useRef(false);
  const { status } = useServerLoad(async () => {
    if (tentou.current) onReler();
    tentou.current = true;
    const lido = await questionsRepository.getQuestionReview(question.id);
    return () => onReview(lido);
  }, review ? null : question.id);

  // D-18 (QUEST-1): sem materiais na tela, o erro não leva a material nem a trecho.
  const comp = MATERIAIS_NA_TELA ? compendiums.find((c) => c.id === question.compendiumRefId) : undefined;
  const compId = MATERIAIS_NA_TELA ? comp?.id || question.compendiumRefId : undefined;
  // P10: o trecho do material a que a questão está ligada (a seção), mostrado ao lado do erro.
  const trecho = question.compendiumSectionId
    ? comp?.sections.find((sec) => sec.id === question.compendiumSectionId)
    : undefined;
  const comentario = textoDaQuestao(review?.generalCommentary) || textoDaQuestao(question.generalCommentary);
  const paraLembrar = textoDaQuestao(review?.highYieldSummary) || textoDaQuestao(question.highYieldSummary);

  return (
    <div className="space-y-4 pb-4">
      <p className={`${leitura} font-semibold ${textoSuave}`}>{quandoVoltaPorExtenso(item, dia, aguardando)}</p>

      <div className="space-y-3">
        {question.clinicalVignette && <p className={texto}>{parseInline(question.clinicalVignette)}</p>}
        <p className={`${leitura} ${quebra} font-bold text-slate-900 dark:text-slate-100`}>
          {parseInline(question.questionStem)}
        </p>
      </div>

      <ConnectionNotice status={status} />

      <div className={trecho ? 'grid grid-cols-1 lg:grid-cols-2 gap-4 items-start' : undefined}>
        {/* Sem comentário nem ponto para lembrar, nada aparece no lugar. */}
        {(comentario || paraLembrar) && (
          <div className="space-y-4">
            {comentario && (
              <div className="space-y-1">
                <h3 className={tituloDaParte}>Comentário da questão</h3>
                <p className={texto}>{parseInline(comentario)}</p>
              </div>
            )}
            {paraLembrar && (
              <div className="p-3.5 rounded-2xl border border-teal-200 dark:border-teal-800/60 bg-teal-50/70 dark:bg-teal-950/40 space-y-1">
                <h3 className={`${leitura} font-bold flex items-center gap-2 text-teal-900 dark:text-teal-300`}>
                  <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
                  Para lembrar
                </h3>
                <p className={`${leitura} ${quebra} text-teal-950 dark:text-teal-100`}>{parseInline(paraLembrar)}</p>
              </div>
            )}
          </div>
        )}
        {trecho && (
          <aside
            data-testid={`trecho-do-erro-${question.id}`}
            aria-label="Trecho do material ligado a esta questão"
            className="p-3.5 rounded-2xl bg-teal-50/60 dark:bg-teal-950/20 border border-teal-200/70 dark:border-teal-900/50 space-y-2"
          >
            <h3 className={`${leitura} font-bold ${quebra} flex items-center gap-2 text-teal-900 dark:text-teal-300`}>
              <BookOpen className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0">Trecho do material: {trecho.title}</span>
            </h3>
            <div className="max-h-72 overflow-y-auto pr-1 text-slate-800 dark:text-slate-200">
              <SafeMarkdown content={trecho.content} />
            </div>
            <button
              type="button"
              onClick={() => onOpenCompendium(compId, trecho.id, question.id)}
              className={botaoSecundario}
            >
              <span>Abrir no material</span>
              <ExternalLink className="w-4 h-4" aria-hidden="true" />
            </button>
          </aside>
        )}
      </div>

      {temEntrada && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className={tituloDaParte}>Minha anotação</h3>
            {rascunho === null && (
              <button type="button" onClick={() => onRascunho(anotacao)} className={botaoSecundario}>
                <PencilLine className="w-4 h-4" aria-hidden="true" />
                <span>{anotacao ? 'Editar' : 'Escrever'}</span>
              </button>
            )}
          </div>
          {rascunho === null ? (
            <p className={texto}>
              {anotacao || 'Nenhuma reflexão registrada ainda. Anote por que errou para fixar na memória.'}
            </p>
          ) : (
            <>
              <textarea
                value={rascunho}
                onChange={(e) => onRascunho(e.target.value)}
                aria-label="Minha anotação"
                placeholder="Ex: Confundi os critérios de Duke menores com achados normais do sopro... Lembrar que hemocultura positiva é maior."
                rows={3}
                className={`${campo} py-2.5`}
              />
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button type="button" onClick={() => onRascunho(null)} className={botaoSecundario}>
                  Cancelar
                </button>
                <button type="button" onClick={onSalvarAnotacao} className={botaoSecundario}>
                  Salvar Reflexão
                </button>
              </div>
            </>
          )}
        </div>
      )}

      <div className="flex flex-col gap-3">
        <button
          type="button"
          onClick={onRefazer}
          disabled={aguardando}
          aria-describedby={aguardando ? `aguarda-correcao-${question.id}` : undefined}
          className={`${botaoPrincipal} w-full`}
        >
          <span>Refazer sem gabarito</span>
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </button>
        {aguardando && (
          <p id={`aguarda-correcao-${question.id}`} className={`${leitura} text-center ${textoSuave}`}>
            Resposta guardada. Aguardando a correção.
          </p>
        )}
        {temEntrada && item.situacao !== 'dominada' && (
          <button key="marca" type="button" onClick={() => onMarcar(true)} className={`${botaoSecundario} w-full`}>
            <Check className="w-4 h-4" aria-hidden="true" />
            <span>Marcar como dominada</span>
          </button>
        )}
        {/* Com 3 acertos no dia certo, tirar a marca não mudaria nada. */}
        {item.dominadaPor === 'à mão' && (
          <button key="marca" type="button" onClick={() => onMarcar(false)} className={`${botaoSecundario} w-full`}>
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            <span>Reabrir</span>
          </button>
        )}
        {compId && (
          <button
            type="button"
            onClick={() => onOpenCompendium(compId, question.compendiumSectionId, question.id)}
            className={`${botaoSecundario} w-full`}
            title="Abrir compêndio teórico correspondente na Biblioteca com referências ABNT"
          >
            <BookOpen className="w-4 h-4" aria-hidden="true" />
            <span>Estudar Teoria na Biblioteca</span>
          </button>
        )}
      </div>
    </div>
  );
};
