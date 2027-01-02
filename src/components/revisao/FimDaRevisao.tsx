import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { ErrorLogItem, Question, QuestionAttemptSummary } from '../../types';
import { useServerLoad } from '../../hooks/useServerLoad';
import { answersRepository } from '../../repositories/AnswersRepository';
import { errorNotebookRepository } from '../../repositories/ErrorNotebookRepository';
import { revisaoDoDia, tentativasNovas, textoDaProximaRevisao } from '../../utils/revisaoDoDia';
import { ConnectionNotice } from '../common/ConnectionNotice';
import { botaoPrincipal, cartao, leitura, recuoDoCartao, tituloTela } from '../common/estilos';
import { useDiaDoAparelho } from './useDiaDoAparelho';
import { useRespostasNaFila } from './useRespostasNaFila';

interface FimDaRevisaoProps {
  /** As que a pessoa confirmou nesta revisão. */
  confirmadas: string[];
  /** Das confirmadas, o resultado que a tela viu chegar. */
  corrigidas: Record<string, boolean>;
  tentativasDoComeco: QuestionAttemptSummary[];
  questoesNoAr: Question[];
  userId: string | null;
  onFim: () => void;
  onVoltar: () => void;
}

const contar = (n: number, um: string, varios: string) => (n === 0 ? [] : [`${n} ${n === 1 ? um : varios}`]);

/** O fim da revisão do dia (HIGIA-11b). Sem conexão, mostra só o que esta tela já sabe. */
export const FimDaRevisao: React.FC<FimDaRevisaoProps> = ({
  confirmadas,
  corrigidas,
  tentativasDoComeco,
  questoesNoAr,
  userId,
  onFim,
  onVoltar,
}) => {
  const dia = useDiaDoAparelho();
  const [lido, setLido] = useState<{ tentativas: QuestionAttemptSummary[]; caderno: ErrorLogItem[] } | null>(null);
  const { status, reload } = useServerLoad(async () => {
    const [tentativas, caderno] = await Promise.all([
      answersRepository.getAttempts(),
      errorNotebookRepository.getErrorLogs(),
    ]);
    return () => setLido({ tentativas, caderno });
  });
  const aguardando = useRespostasNaFila(userId, () => {
    void reload();
    onFim();
  });

  const titulo = useRef<HTMLHeadingElement>(null);
  const onFimRef = useRef(onFim);
  useEffect(() => {
    titulo.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
    onFimRef.current();
  }, []);

  // A correção que chegou depois de a pessoa seguir adiante só se vê no histórico. A recusada não está em lugar
  // nenhum: não conta como certa nem como errada.
  const novas = tentativasNovas(tentativasDoComeco, lido?.tentativas ?? []);
  const resultadoDe = (id: string) =>
    corrigidas[id] ?? (aguardando.includes(id) ? undefined : novas.find((t) => t.questionId === id)?.isCorrect);
  const resultados = confirmadas.map(resultadoDe);
  const certasEErradas = [
    ...contar(resultados.filter((r) => r === true).length, 'certa', 'certas'),
    ...contar(resultados.filter((r) => r === false).length, 'errada', 'erradas'),
  ].join(' e ');
  const porCorrigir = confirmadas.filter((id) => corrigidas[id] === undefined && aguardando.includes(id)).length;

  const dados = lido && { ...lido, questions: questoesNoAr };
  const naFila = dados ? revisaoDoDia(dados, dia, aguardando).naFila.length : 0;
  const proxima = dados && textoDaProximaRevisao(dados, dia, aguardando);

  return (
    <div className="max-w-4xl mx-auto space-y-4 pb-20 sm:pb-40 lg:pb-20">
      <ConnectionNotice status={status} />
      <section className={`${cartao} ${recuoDoCartao} elev-sm flex flex-col items-center gap-3 text-center`}>
        <CheckCircle2 className="w-10 h-10 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
        <h1 ref={titulo} tabIndex={-1} className={`${tituloTela} focus:outline-hidden`}>
          Revisão feita.
        </h1>
        {certasEErradas && <p className="text-lg font-bold text-slate-900 dark:text-slate-100">{certasEErradas}</p>}
        <div className={`${leitura} text-slate-700 dark:text-slate-300`}>
          {porCorrigir > 0 && <p>{porCorrigir} aguardando correção</p>}
          {naFila > 0 && <p>Ainda há {naFila} na fila.</p>}
          {proxima && <p>{proxima}</p>}
        </div>
        <button type="button" onClick={onVoltar} className={`${botaoPrincipal} w-full sm:w-auto`}>
          Voltar ao caderno
        </button>
      </section>
    </div>
  );
};
