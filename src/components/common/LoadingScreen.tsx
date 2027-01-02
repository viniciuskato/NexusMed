import React from 'react';
import { Loader2 } from 'lucide-react';
import { Logo } from './Logo';
import { bloco, leitura, quebra, textoSuave, tituloTela } from './estilos';

export const LoadingScreen: React.FC<{ message?: string }> = ({
  message = 'Carregando base de estudos médicos...',
}) => {
  return (
    <div
      id="loading-screen"
      className={`min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 p-[min(1rem,5vw)] sm:p-6 transition-colors ${quebra}`}
    >
      <div className="flex flex-col items-center max-w-sm text-center">
        {/* Logo / Brand Icon */}
        <Logo className="w-16 h-16 rounded-2xl elev-lg shadow-teal-700/20 mb-6" />

        <h1 className={`${tituloTela} mb-2`}>
          Hígia
        </h1>
        <p className={`${bloco} ${textoSuave} mb-6`}>
          Base de Estudos e Compêndios Médicos
        </p>

        <div className={`flex items-center gap-3 ${leitura} text-slate-600 dark:text-slate-300 font-medium`}>
          <Loader2 className="w-4 h-4 shrink-0 animate-spin text-teal-700 dark:text-teal-400" />
          <span data-leitura className="min-w-0">{message}</span>
        </div>
      </div>
    </div>
  );
};
