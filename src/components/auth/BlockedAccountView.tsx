import React from 'react';
import { ShieldAlert, Mail, LogOut } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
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

/**
 * Tela exibida quando o perfil (`profiles.status`) está `blocked`, ou tem um
 * valor ausente/inesperado que não seja explicitamente `active`/`pending`.
 * Gate fail-closed: nenhum desses estados renderiza a aplicação normal,
 * mesmo para um perfil com `role === 'admin'`.
 */
export const BlockedAccountView: React.FC = () => {
  const { user, profile, logout } = useAuth();
  const userEmail = user?.email || profile?.email || 'seu-email@exemplo.com';

  const handleLogout = async () => {
    await logout();
  };

  return (
    <div className={`min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col items-center justify-center p-[min(1rem,5vw)] sm:p-6 transition-colors ${quebra}`}>
      <div className={`w-full max-w-xl ${cartao} ${recuoDoCartao} elev-xl space-y-6 text-center`}>
        <div className="w-16 h-16 mx-auto rounded-3xl bg-gradient-to-tr from-rose-600 to-red-500 text-white flex items-center justify-center elev-md shadow-rose-600/30">
          <ShieldAlert className="w-8 h-8" />
        </div>

        <div className="space-y-2">
          <div className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-2xl bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-400 ${selo} border border-rose-200 dark:border-rose-800/60`}>
            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
            <span>Acesso bloqueado</span>
          </div>
          <h1 className={tituloTela}>
            Este perfil não tem acesso à Hígia no momento.
          </h1>
          <p className={`${leitura} ${textoSuave} max-w-md mx-auto`}>
            Seu acesso foi bloqueado pela moderação. Se você acredita que isso é um engano, entre em contato com o autor do projeto.
          </p>
        </div>

        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 flex items-center justify-center gap-2.5 text-left">
          <Mail className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
          <span className={`min-w-0 break-all ${rotulo} text-slate-700 dark:text-slate-300`}>{userEmail}</span>
        </div>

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
