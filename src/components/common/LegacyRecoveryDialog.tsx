import { createPortal } from 'react-dom';
import React, { useEffect, useRef, useCallback } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { AmbiguousRecoveryEntry, resolveAmbiguousSubmitAsNew, resolveAmbiguousKeepLocalOnly } from '../../services/legacyRecovery';
import {
  botaoDeIcone,
  botaoPrincipal,
  botaoSecundario,
  botaoSecundarioForma,
  janela,
  leitura,
  quebra,
  recuo,
  textoSuave,
  tituloJanela,
} from './estilos';

// ============================================================================
// Diálogo de recuperação legada ambígua (Prompt 07-C, Problema 2).
//
// Cobre o caso em que existe progresso local de resposta a uma questão que
// não pôde ser comparado com segurança ao histórico remoto (ver
// src/services/legacyRecovery.ts, `compareAttempt`). Antes desta entrega
// isso só aparecia em `console.warn` — o estudante nunca sabia que havia
// uma decisão pendente. Nunca expõe questionId/clientOpId; nenhuma opção
// apaga o registro local original.
// ============================================================================

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function formatApproxDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'data desconhecida';
  return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

interface LegacyRecoveryDialogProps {
  userId: string;
  items: AmbiguousRecoveryEntry[];
  onClose: () => void;
}

export const LegacyRecoveryDialog: React.FC<LegacyRecoveryDialogProps> = ({ userId, items, onClose }) => {
  const dialogRef = useRef<HTMLDivElement>(null);

  const handleClose = useCallback(() => onClose(), [onClose]);

  useEffect(() => {
    // Guardado antes de tornar #root inerte: é para onde o foco volta ao fechar.
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const appRoot = document.getElementById('root');
    const wasInert = appRoot?.inert ?? false;
    if (appRoot) appRoot.inert = true;
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const getFocusable = (): HTMLElement[] =>
      dialogRef.current ? Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)) : [];
    const raf = requestAnimationFrame(() => (getFocusable()[0] ?? dialogRef.current)?.focus());

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        handleClose();
        return;
      }
      if (e.key === 'Tab') {
        const focusable = getFocusable();
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('keydown', handleKeyDown, true);
      if (appRoot) appRoot.inert = wasInert;
      document.body.style.overflow = oldOverflow;
      // Só depois de remover o inert — foco em elemento inerte é ignorado.
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
    };
  }, [handleClose]);

  return createPortal(
    <>
      <div className="fixed inset-0 z-[100] bg-black/30" onClick={handleClose} aria-hidden="true" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="legacy-recovery-title"
        tabIndex={-1}
        className={`fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[101] w-[min(28rem,calc(100vw-min(2rem,10vw)))] bg-white dark:bg-[#0F172A] rounded-2xl border border-slate-200 dark:border-[#243452] elev-lg ${recuo} ${janela} ${quebra} focus:outline-hidden`}
      >
        <div className="flex flex-wrap items-start justify-between mb-3 gap-2">
          <div className="flex flex-wrap items-start gap-2 min-w-0 flex-1 basis-48">
            <AlertTriangle className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1 basis-32">
              <p id="legacy-recovery-title" className={tituloJanela}>Progresso antigo para revisar</p>
              <p className={`mt-0.5 ${leitura} ${textoSuave}`}>
                Encontramos {items.length === 1 ? 'uma resposta' : `${items.length} respostas`} salva{items.length === 1 ? '' : 's'} só
                neste dispositivo que não {items.length === 1 ? 'pôde' : 'puderam'} ser comparada{items.length === 1 ? '' : 's'} com
                segurança ao seu histórico já sincronizado. Nada foi apagado — escolha o que fazer com cada uma.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Fechar"
            className={`ml-auto ${botaoDeIcone}`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <ul className="space-y-3">
          {items.map((item) => (
            <li key={item.questionId} className="rounded-xl border border-slate-200 dark:border-[#243452] p-[min(0.75rem,3.75vw)]">
              <p className={`font-medium text-slate-700 dark:text-slate-200 ${leitura} line-clamp-3`}>
                {item.questionStem ?? 'Uma questão do banco de questões'}
              </p>
              <p className={`mt-1 ${leitura} ${textoSuave}`}>
                Sua resposta local: <span className="font-semibold">alternativa {item.local.selectedOption}</span>, em{' '}
                {formatApproxDate(item.local.timestamp)}
              </p>
              <div className="flex flex-wrap gap-2 mt-2.5">
                <button
                  type="button"
                  onClick={() => resolveAmbiguousSubmitAsNew(userId, item.questionId)}
                  title="Entra no seu histórico normalmente e pode afetar o caderno de erros"
                  className={botaoPrincipal}
                >
                  Enviar como nova tentativa
                </button>
                <button
                  type="button"
                  onClick={() => resolveAmbiguousKeepLocalOnly(userId, item.questionId)}
                  className={botaoSecundario}
                >
                  Manter somente neste dispositivo
                </button>
              </div>
              <p className={`mt-1.5 ${leitura} ${textoSuave}`}>
                Enviar como nova tentativa entra no seu histórico e pode afetar o caderno de erros. Se preferir não decidir agora,
                fechar esta janela mantém a pendência para depois — nada é perdido.
              </p>
            </li>
          ))}
        </ul>

        <div className="flex justify-end mt-3">
          <button
            type="button"
            onClick={handleClose}
            className={`${botaoSecundarioForma} border-transparent ${textoSuave} hover:text-slate-900 dark:hover:text-slate-100`}
          >
            Decidir depois
          </button>
        </div>
      </div>
    </>,
    document.body
  );
};
