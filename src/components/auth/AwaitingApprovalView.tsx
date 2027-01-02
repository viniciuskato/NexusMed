import React from 'react';
import { Clock, ShieldCheck, Mail, CheckCircle2, LogOut, Users } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { Logo } from '../common/Logo';
import {
  bloco,
  botaoSecundario,
  cartao,
  leitura,
  quebra,
  recuoDoCartao,
  rotulo,
  selo,
  textoSuave,
  tituloTela,
} from '../common/estilos';

interface AwaitingApprovalViewProps {
  onReturnToLogin?: () => void;
}

/**
 * Tela visual de "Acesso aguardando aprovação" preparada para o fluxo privado futuro:
 * Cadastro → Confirmação de e-mail → Aguardando aprovação pelo moderador → Acesso liberado.
 * Atualmente mantida desacoplada para revisão prévia sem alterar regras ou fluxos de auth.
 */
export const AwaitingApprovalView: React.FC<AwaitingApprovalViewProps> = ({ onReturnToLogin }) => {
  const { user, profile, logout } = useAuth();
  const userEmail = user?.email || profile?.email || 'seu-email@exemplo.com';
  const userName = profile?.displayName || user?.user_metadata?.display_name || 'Colega';

  const handleLogout = async () => {
    if (onReturnToLogin) {
      onReturnToLogin();
    } else {
      await logout();
    }
  };

  return (
    <div className={`min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col items-center justify-center p-[min(1rem,5vw)] sm:p-6 transition-colors ${quebra}`}>
      <div className={`w-full max-w-xl ${cartao} ${recuoDoCartao} elev-xl space-y-6 text-center`}>
        {/* Brand Icon */}
        <Logo className="w-16 h-16 mx-auto rounded-3xl elev-md" />

        {/* Title and Status Badge */}
        <div className="space-y-2">
          <div className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-2xl bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-400 ${selo} border border-amber-200 dark:border-amber-800/60`}>
            <Clock className="w-3.5 h-3.5 shrink-0 animate-pulse text-amber-700 dark:text-amber-400" />
            <span>Beta Privada · Aguardando Aprovação</span>
          </div>
          <h1 className={tituloTela}>
            Olá, {userName}! Seu cadastro foi recebido.
          </h1>
          <p className={`${leitura} ${textoSuave} max-w-md mx-auto`}>
            A Hígia é uma biblioteca médica e ambiente de estudos restrito a um grupo seleto de convidados. Seu e-mail já foi validado e está em fila de autorização pela moderação.
          </p>
        </div>

        {/* Verified Email Banner */}
        <div className="p-[min(0.875rem,4vw)] rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-left">
          <div className="flex items-center gap-2.5 min-w-0">
            <Mail className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
            <span className={`min-w-0 break-all ${rotulo} text-slate-700 dark:text-slate-300`}>{userEmail}</span>
          </div>
          <span className={`flex items-center gap-1 ${selo} text-emerald-700 dark:text-emerald-400 min-w-0`}>
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> E-mail verificado
          </span>
        </div>

        {/* Step-by-Step Flow Explainer */}
        <div className="p-[min(1rem,5vw)] rounded-2xl bg-teal-50/50 dark:bg-teal-950/20 border border-teal-100 dark:border-teal-900/40 text-left space-y-3">
          <span className={`${bloco} text-teal-800 dark:text-teal-300 flex items-center gap-1.5`}>
            <ShieldCheck className="w-3.5 h-3.5" />
            Fluxo de Acesso Seguro
          </span>

          <div className={`grid grid-cols-1 sm:grid-cols-4 gap-2 ${rotulo}`}>
            <div className="min-w-0 p-2.5 rounded-xl bg-white dark:bg-slate-800/80 border border-teal-200 dark:border-teal-800 text-slate-700 dark:text-slate-200">
              <span className={`block ${selo} text-teal-700 dark:text-teal-400`}>Passo 1</span>
              <span>Cadastro inicial</span>
              <span className={`block mt-1 ${selo} text-emerald-700 dark:text-emerald-400`}>✓ Concluído</span>
            </div>

            <div className="min-w-0 p-2.5 rounded-xl bg-white dark:bg-slate-800/80 border border-teal-200 dark:border-teal-800 text-slate-700 dark:text-slate-200">
              <span className={`block ${selo} text-teal-700 dark:text-teal-400`}>Passo 2</span>
              <span>Confirmação e-mail</span>
              <span className={`block mt-1 ${selo} text-emerald-700 dark:text-emerald-400`}>✓ Concluído</span>
            </div>

            <div className="min-w-0 p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 font-semibold elev-xs">
              <span className={`block ${selo} text-amber-800 dark:text-amber-400`}>Passo 3</span>
              <span>Moderação privada</span>
              <span className={`block mt-1 ${selo} text-amber-800 dark:text-amber-400`}>Em análise</span>
            </div>

            <div className={`min-w-0 p-2.5 rounded-xl bg-white/60 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 ${textoSuave}`}>
              <span className={`block ${selo}`}>Passo 4</span>
              <span>Acesso liberado</span>
              <span className={`block mt-1 ${selo}`}>Próxima etapa</span>
            </div>
          </div>
        </div>

        {/* Information box */}
        <div className={`${leitura} ${textoSuave} flex items-center justify-center gap-2`}>
          <Users className="w-4 h-4 shrink-0 text-slate-500 dark:text-slate-400" />
          <span data-leitura className="min-w-0">Assim que o autor autorizar seu perfil, o acervo completo estará disponível.</span>
        </div>

        {/* Action Button */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-center gap-3">
          <button
            onClick={handleLogout}
            className={`w-full sm:w-auto ${botaoSecundario}`}
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Sair da conta</span>
          </button>
        </div>
      </div>
    </div>
  );
};
