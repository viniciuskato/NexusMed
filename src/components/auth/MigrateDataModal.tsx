import React, { useState } from 'react';
import { Database, AlertTriangle, ShieldCheck } from 'lucide-react';
import { MigrationSummary } from '../../types';
import { StorageService } from '../../services/storage';
import { getOptionalErrorMessage } from '../../utils/errorMessage';
import { useDialogA11y } from '../../hooks/useDialogA11y';
import {
  botaoPrincipal,
  botaoSecundario,
  cartao,
  janela,
  leitura,
  quebra,
  recuoDoCartao,
  rotulo,
  textoSuave,
  tituloJanela,
} from '../common/estilos';

interface MigrateDataModalProps {
  summary: MigrationSummary;
  userUid: string;
  userName?: string | null;
  onComplete: () => void;
}

export const MigrateDataModal: React.FC<MigrateDataModalProps> = ({
  summary,
  userUid,
  userName,
  onComplete,
}) => {
  const [keepCopy, setKeepCopy] = useState<boolean>(true);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  // Sem onClose de propósito: dispensar este diálogo grava a dispensa
  // (handleDismiss) — não deve acontecer por um Escape acidental.
  const dialogRef = useDialogA11y<HTMLDivElement>();

  const handleMigrate = () => {
    setIsProcessing(true);
    setError(null);
    try {
      const result = StorageService.migrateLegacyData(userUid, keepCopy);
      if (result.success) {
        onComplete();
      } else {
        setError(result.error || 'Erro durante a migração de dados.');
      }
    } catch (err: unknown) {
      setError(getOptionalErrorMessage(err) || 'Erro inesperado.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDismiss = () => {
    StorageService.dismissMigration(userUid);
    onComplete();
  };

  return (
    <div
      id="migrate-data-modal-overlay"
      className="fixed inset-0 z-50 flex items-center justify-center p-[min(1rem,5vw)] bg-black/60 backdrop-blur-xs"
    >
      <div
        id="migrate-data-modal-content"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="migrate-data-title"
        className={`w-full max-w-lg ${cartao} ${janela} ${quebra} elev-2xl transition-colors`}
      >
        {/* Header */}
        <div className={`${recuoDoCartao} border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-start gap-4`}>
          <div className="w-12 h-12 rounded-xl bg-teal-100 dark:bg-teal-950/60 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
            <Database className="w-6 h-6" />
          </div>
          <div className="min-w-0 flex-1 basis-32">
            <h3 id="migrate-data-title" className={tituloJanela}>
              Histórico Local Encontrado
            </h3>
            <p className={`mt-1 ${leitura} ${textoSuave}`}>
              Detectamos registros de estudos realizados anteriormente neste navegador.
            </p>
          </div>
        </div>

        {/* Corpo do Modal com Resumo dos Dados */}
        <div className={`${recuoDoCartao} space-y-5`}>
          <p className={`${leitura} text-slate-700 dark:text-slate-300`}>
            Deseja associar esse progresso à sua conta conectada{' '}
            <strong className="text-slate-900 dark:text-white">
              {userName || 'Google'}
            </strong>
            ?
          </p>

          {/* Resumo em cards */}
          <div className={`grid grid-cols-1 sm:grid-cols-2 gap-2.5 ${rotulo} bg-slate-50 dark:bg-slate-800/50 p-[min(1rem,5vw)] rounded-xl border border-slate-200/70 dark:border-slate-800`}>
            <div className="flex items-center justify-between gap-2 py-1">
              <span className={textoSuave}>Questões Respondidas:</span>
              <strong className="text-slate-800 dark:text-slate-200">{summary.answersCount}</strong>
            </div>
            <div className="flex items-center justify-between gap-2 py-1">
              <span className={textoSuave}>Flashcards:</span>
              <strong className="text-slate-800 dark:text-slate-200">{summary.flashcardsCount}</strong>
            </div>
            <div className="flex items-center justify-between gap-2 py-1">
              <span className={textoSuave}>Simulados Feitos:</span>
              <strong className="text-slate-800 dark:text-slate-200">{summary.simuladosCount}</strong>
            </div>
            <div className="flex items-center justify-between gap-2 py-1">
              <span className={textoSuave}>Itens Favoritados:</span>
              <strong className="text-slate-800 dark:text-slate-200">{summary.bookmarksCount}</strong>
            </div>
            {summary.notesCount > 0 && (
              <div className="flex items-center justify-between gap-2 py-1 sm:col-span-2">
                <span className={textoSuave}>Anotações Pessoais:</span>
                <strong className="text-slate-800 dark:text-slate-200">{summary.notesCount}</strong>
              </div>
            )}
          </div>

          {/* Opção de manter ou não cópia de segurança */}
          <label className="min-h-11 flex items-start gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
            <input
              type="checkbox"
              id="checkbox-keep-copy"
              checked={keepCopy}
              onChange={(e) => setKeepCopy(e.target.checked)}
              aria-label="Manter cópia de segurança dos dados originais"
              className="mt-0.5 w-5 h-5 shrink-0 rounded accent-teal-700 focus:ring-teal-500"
            />
            <div data-leitura className={`min-w-0 ${leitura}`}>
              <span className="font-semibold text-slate-800 dark:text-slate-200 block">
                Manter cópia de segurança dos dados originais
              </span>
              <span className={textoSuave}>
                Se desmarcado, os dados serão validados e transferidos com segurança para o seu usuário, liberando as chaves anteriores.
              </span>
            </div>
          </label>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200 text-base flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span data-leitura className="min-w-0">{error}</span>
            </div>
          )}
        </div>

        {/* Footer com Ações */}
        <div className="p-[min(1rem,5vw)] sm:p-6 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:flex-wrap items-center justify-between gap-3 bg-slate-50/50 dark:bg-slate-950/50">
          <button
            type="button"
            id="btn-dismiss-migration"
            onClick={handleDismiss}
            disabled={isProcessing}
            className={`w-full sm:w-auto ${botaoSecundario}`}
          >
            Iniciar com conta vazia (Não associar)
          </button>

          <button
            type="button"
            id="btn-confirm-migration"
            onClick={handleMigrate}
            disabled={isProcessing}
            className={`w-full sm:w-auto ${botaoPrincipal} elev-xs active:scale-[0.98]`}
          >
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>{isProcessing ? 'Validando e Migrando...' : 'Associar à Minha Conta'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
