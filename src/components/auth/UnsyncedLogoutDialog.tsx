import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { useDialogA11y } from '../../hooks/useDialogA11y';
import {
  botaoPrincipal,
  botaoSecundario,
  botaoSecundarioForma,
  cartao,
  janela,
  leitura,
  quebra,
  recuoDoCartao,
  textoSuave,
  tituloJanela,
} from '../common/estilos';

interface UnsyncedLogoutDialogProps {
  /** Quantas alterações ainda não chegaram ao servidor. */
  count: number;
  /** Voltar para a conta, sem sair. */
  onCancel: () => void;
  /** Sair, deixando no aparelho o que não subiu (sobe quando a pessoa entrar de novo). */
  onKeep: () => void;
  /** Sair e apagar tudo do aparelho, inclusive o que não subiu. */
  onDiscard: () => void;
}

/**
 * Aviso de "Sair" com progresso que ainda só existe neste aparelho (45-F,
 * AUD-27). Sair apaga os dados locais da pessoa; o que não foi enviado não pode
 * sumir sem ela saber.
 */
export const UnsyncedLogoutDialog: React.FC<UnsyncedLogoutDialogProps> = ({ count, onCancel, onKeep, onDiscard }) => {
  const dialogRef = useDialogA11y<HTMLDivElement>({ onClose: onCancel });
  const alteracoes = count === 1 ? '1 alteração' : `${count} alterações`;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-[min(1rem,5vw)] bg-slate-900/60 backdrop-blur-xs">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="unsynced-logout-title"
        className={`w-full max-w-md ${cartao} ${recuoDoCartao} ${janela} ${quebra} elev-2xl space-y-4`}
      >
        <div className="flex flex-wrap items-start gap-3">
          <div className="w-10 h-10 shrink-0 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-400 flex items-center justify-center">
            <AlertTriangle className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1 basis-32 space-y-1.5">
            <h3 id="unsynced-logout-title" className={tituloJanela}>
              Ainda há coisa por enviar
            </h3>
            <p className={`${leitura} text-slate-600 dark:text-slate-300`}>
              {alteracoes} (respostas, anotações...) ainda não {count === 1 ? 'chegou' : 'chegaram'} ao servidor — não deu para
              enviar agora. Ao sair, os dados desta conta são apagados deste aparelho. O que você quer fazer com isso?
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={onCancel}
            className={botaoPrincipal}
          >
            Voltar
          </button>
          <button
            type="button"
            onClick={onKeep}
            className={botaoSecundario}
          >
            Sair e manter no aparelho
          </button>
          <p className={`-mt-1 px-1 ${leitura} ${textoSuave}`}>
            O que não subiu fica guardado e é enviado quando você entrar de novo nesta conta.
          </p>
          <button
            type="button"
            onClick={onDiscard}
            className={`${botaoSecundarioForma} border-rose-300 dark:border-rose-900 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30`}
          >
            Sair e apagar
          </button>
          <p className={`-mt-1 px-1 ${leitura} ${textoSuave}`}>
            Apaga tudo deste aparelho, inclusive o que não foi enviado. Isso não dá para desfazer.
          </p>
        </div>
      </div>
    </div>
  );
};
