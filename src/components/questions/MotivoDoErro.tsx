// Por que a pessoa errou, se ela quiser dizer (HIGIA-12a): três botões, um toque, sem obrigar. Os mesmos na questão e
// no caderno. Nada aqui vira conselho nem diagnóstico.
import React, { useEffect, useId, useRef, useState } from 'react';
import type { MotivoDoErro } from '../../types';
import { errorNotebookRepository } from '../../repositories/ErrorNotebookRepository';
import { leitura, quebra, rotulo, textoSuave } from '../common/estilos';

export const MOTIVOS: readonly { valor: MotivoDoErro; nome: string }[] = [
  { valor: 'nao_sabia', nome: 'Não sabia' },
  { valor: 'confundi', nome: 'Confundi' },
  { valor: 'li_rapido', nome: 'Li rápido' },
];
export const NAO_INFORMADO = 'Não informado';

/** "Motivo: confundi"; sem motivo dito, "não informado", nunca um palpite. */
export const linhaDoMotivo = (valor: MotivoDoErro | null | undefined) =>
  `Motivo: ${(MOTIVOS.find((m) => m.valor === valor)?.nome ?? NAO_INFORMADO).toLowerCase()}`;

const FALHA = 'Não deu para guardar o motivo. Tente de novo.';

/** A gravação em curso de cada questão: os botões que aparecem de novo no meio dela nascem travados. */
const emCurso = new Map<string, Promise<void>>();

interface BotoesProps {
  questionId: string;
  valor: MotivoDoErro | null;
  /** Só depois de o servidor aceitar. */
  onGravado: (valor: MotivoDoErro | null) => void;
  /** O id do texto que dá nome ao grupo. */
  rotuladoPor: string;
}

/** Tocar grava, tocar no mesmo tira, tocar em outro troca. Um envio por vez. */
export const BotoesDoMotivo: React.FC<BotoesProps> = ({ questionId, valor, onGravado, rotuladoPor }) => {
  const [gravando, setGravando] = useState(() => emCurso.has(questionId));
  const [falhou, setFalhou] = useState(false);
  // A ref fecha o intervalo entre o toque e o redesenho.
  const travado = useRef(gravando);
  const soltar = () => {
    travado.current = false;
    setGravando(false);
  };

  // Herdada de quem saiu da tela no meio: espera por ela, e a falha também se avisa aqui.
  useEffect(() => {
    void emCurso.get(questionId)?.then(soltar, () => {
      setFalhou(true);
      soltar();
    });
  }, [questionId]);

  const tocar = async (motivo: MotivoDoErro) => {
    if (travado.current) return;
    travado.current = true;
    setGravando(true);
    setFalhou(false);
    const novo = motivo === valor ? null : motivo;
    try {
      const envio = errorNotebookRepository.setInformedReason(questionId, novo);
      emCurso.set(questionId, envio);
      await envio;
      onGravado(novo);
    } catch {
      setFalhou(true);
    }
    emCurso.delete(questionId);
    soltar();
  };

  return (
    // Lado a lado quando cabe; em tela estreita ou com letra grande, um por linha.
    <div className="@container space-y-2">
      <div role="group" aria-labelledby={rotuladoPor} className="grid grid-cols-1 @min-[16.5rem]:grid-cols-3 gap-2">
        {MOTIVOS.map(({ valor: motivo, nome }) => (
          <button
            key={motivo}
            type="button"
            aria-pressed={valor === motivo}
            // `aria-disabled`, e não `disabled`: o foco do teclado fica no botão enquanto grava.
            aria-disabled={gravando || undefined}
            onClick={() => void tocar(motivo)}
            className={`min-h-11 px-1 py-2 rounded-xl border ${rotulo} ${quebra} transition-colors cursor-pointer aria-disabled:opacity-60 aria-disabled:cursor-not-allowed ${
              valor === motivo
                ? 'bg-[#0f766e] border-[#0f766e] text-white'
                : 'bg-white dark:bg-[#0F172A] border-slate-300 dark:border-[#243452] text-slate-700 dark:text-slate-200'
            }`}
          >
            {nome}
          </button>
        ))}
      </div>
      {falhou && (
        <p role="alert" className={`${leitura} font-semibold text-rose-800 dark:text-rose-300`}>
          {FALHA}
        </p>
      )}
    </div>
  );
};

/**
 * A pergunta depois do erro. Montar com `key={question.id}`: o marcado numa questão não passa para outra. `oculta`
 * tira da tela sem esquecer o que foi marcado (o simulado sendo gravado, que ainda pode não dar certo).
 */
export const PerguntaDoMotivo: React.FC<{ questionId: string; oculta: boolean }> = ({ questionId, oculta }) => {
  const [valor, setValor] = useState<MotivoDoErro | null>(null);
  const id = useId();
  if (oculta) return null;
  return (
    <div data-pergunta-do-motivo className="space-y-2">
      {/* Nome do grupo, como os outros rótulos de controle: não é parágrafo de leitura. */}
      <span id={id} className="block text-sm font-bold text-slate-900 dark:text-slate-100">
        Por que você errou? <span className={`font-medium ${textoSuave}`}>(opcional)</span>
      </span>
      <BotoesDoMotivo questionId={questionId} valor={valor} onGravado={setValor} rotuladoPor={id} />
    </div>
  );
};
