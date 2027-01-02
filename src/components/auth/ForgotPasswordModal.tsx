import React, { useState } from 'react';
import { Mail, X, CheckCircle2, AlertCircle, ArrowRight } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { getOptionalErrorMessage } from '../../utils/errorMessage';
import { useDialogA11y } from '../../hooks/useDialogA11y';
import {
  botaoDeIcone,
  botaoPrincipal,
  botaoSecundario,
  campo,
  cartao,
  janela,
  leitura,
  quebra,
  recuoDoCartao,
  rotulo,
  textoSuave,
  tituloJanela,
} from '../common/estilos';

interface ForgotPasswordModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultEmail?: string;
}

export const ForgotPasswordModal: React.FC<ForgotPasswordModalProps> = ({
  isOpen,
  onClose,
  defaultEmail = '',
}) => {
  const { sendPasswordReset } = useAuth();
  const [email, setEmail] = useState(defaultEmail);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleClose = () => {
    setIsSuccess(false);
    setErrorMsg(null);
    onClose();
  };

  const dialogRef = useDialogA11y<HTMLDivElement>({ isOpen, onClose: handleClose });

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) {
      setErrorMsg('Por favor, informe seu endereço de e-mail.');
      return;
    }

    setErrorMsg(null);
    setIsSubmitting(true);
    try {
      await sendPasswordReset(email.trim());
      setIsSuccess(true);
    } catch (err: unknown) {
      setErrorMsg(getOptionalErrorMessage(err) || 'Não foi possível enviar o e-mail de recuperação.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      id="forgot-password-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-[min(1rem,5vw)] bg-slate-900/60 backdrop-blur-xs animate-in fade-in"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="forgot-password-title"
        className={`w-full max-w-md ${cartao} ${recuoDoCartao} ${janela} ${quebra} elev-2xl relative`}
      >
        {/* Close Button */}
        <button
          type="button"
          onClick={handleClose}
          aria-label="Fechar"
          className={`absolute top-2 right-2 ${botaoDeIcone}`}
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex flex-wrap items-center gap-3 mb-4 pr-11">
          <div className="w-10 h-10 shrink-0 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 text-teal-600 dark:text-teal-400 flex items-center justify-center">
            <Mail className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1 basis-32">
            <h3 id="forgot-password-title" className={tituloJanela}>
              Recuperação de Senha
            </h3>
            <p className={`${leitura} ${textoSuave}`}>
              Redefina o acesso à sua conta Hígia
            </p>
          </div>
        </div>

        {isSuccess ? (
          <div className="py-4 space-y-4 text-center">
            <div className="w-12 h-12 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div>
              <h4 className="text-base font-bold text-slate-900 dark:text-white mb-1">
                E-mail de Recuperação Enviado!
              </h4>
              <p className={`${leitura} text-slate-600 dark:text-slate-300`}>
                Enviamos instruções detalhadas com o link para redefinição de senha para{' '}
                <strong className="break-all text-slate-900 dark:text-white font-mono">{email}</strong>.
              </p>
              <p className={`mt-2 ${leitura} ${textoSuave}`}>
                Verifique também sua pasta de spam caso não visualize a mensagem na caixa principal em alguns minutos.
              </p>
            </div>
            <button
              type="button"
              onClick={handleClose}
              className={`w-full ${botaoPrincipal} elev-xs`}
            >
              Concluir e Voltar ao Login
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <p className={`${leitura} text-slate-600 dark:text-slate-300`}>
              Informe o e-mail cadastrado na plataforma. Enviaremos um link exclusivo para você definir uma nova senha com total segurança.
            </p>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200 text-base flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                <span data-leitura className="min-w-0 leading-relaxed">{errorMsg}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="reset-email-input"
                className={`block ${rotulo} text-slate-700 dark:text-slate-300 mb-1`}
              >
                E-mail da sua conta
              </label>
              <input
                id="reset-email-input"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="seu.email@faculdade.edu.br"
                className={campo}
              />
            </div>

            <div className="flex flex-wrap gap-2.5 pt-2">
              <button
                type="button"
                onClick={handleClose}
                className={`flex-1 whitespace-nowrap ${botaoSecundario}`}
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className={`flex-1 basis-32 ${botaoPrincipal} elev-xs active:scale-[0.99]`}
              >
                <span>{isSubmitting ? 'Enviando link...' : 'Enviar Link'}</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
