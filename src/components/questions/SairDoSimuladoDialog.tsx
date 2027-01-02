import React, { useLayoutEffect } from 'react';
import { useDialogA11y } from '../../hooks/useDialogA11y';

interface SairDoSimuladoDialogProps {
  answered: number;
  total: number;
  isExamMode: boolean;
  /** A sessão está sendo gravada: o que se pode perder é outra coisa. */
  isSaving: boolean;
  onContinue: () => void;
  onExit: () => void;
}

/** A pergunta antes de sair de um simulado no meio (HIGIA-7): uma só para todos os caminhos. */
export const SairDoSimuladoDialog: React.FC<SairDoSimuladoDialogProps> = ({
  answered,
  total,
  isExamMode,
  isSaving,
  onContinue,
  onExit,
}) => {
  const dialogRef = useDialogA11y<HTMLDivElement>({ onClose: onContinue });

  // Segura o teclado na frente de todos os ouvintes (simulado, cartão, Ctrl+K):
  // só passa o que a própria janela usa.
  useLayoutEffect(() => {
    const segurar = (e: KeyboardEvent) => {
      if (e.key === 'Tab' || e.key === 'Escape') return;
      const naJanela = e.target instanceof Node && dialogRef.current?.contains(e.target);
      if (naJanela && (e.key === 'Enter' || e.key === ' ')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', segurar, true);
    return () => window.removeEventListener('keydown', segurar, true);
  }, [dialogRef]);

  let text = `Você respondeu ${answered} de ${total}. Se sair agora, a prova fica sem nota.`;
  if (isSaving) text = 'O resultado está sendo gravado. Se sair agora, o simulado pode ficar sem nota.';
  else if (!isExamMode) {
    text = `Você respondeu ${answered} de ${total}. Se sair agora, o simulado fica sem nota. O que você confirmou já está guardado.`;
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="sair-do-simulado-titulo"
        aria-describedby="sair-do-simulado-texto"
        className="w-full max-w-sm max-h-full overflow-y-auto bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#243452] rounded-3xl elev-2xl p-4 sm:p-5 space-y-4"
      >
        <h2
          id="sair-do-simulado-titulo"
          className="text-xl font-bold font-serif-reading text-slate-900 dark:text-white"
        >
          Sair do simulado?
        </h2>
        <p id="sair-do-simulado-texto" className="text-base text-slate-700 dark:text-slate-200 leading-relaxed">
          {text}
        </p>
        <div className="flex flex-col gap-3">
          <button
            type="button"
            onClick={onContinue}
            className="min-h-12 px-2 py-2 rounded-2xl bg-teal-700 hover:bg-teal-800 text-white text-base font-bold cursor-pointer transition-colors"
          >
            Continuar
          </button>
          <button
            type="button"
            onClick={onExit}
            className="min-h-12 px-2 py-2 rounded-2xl border border-slate-300 dark:border-[#243452] text-base font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
          >
            Sair
          </button>
        </div>
      </div>
    </div>
  );
};
