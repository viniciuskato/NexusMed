import React, { useCallback, useEffect, useRef, useState } from 'react';
import { LayoutDashboard, BookOpen, HelpCircle, Database, ArrowRight } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { LastReadingSession } from '../../types';
import { MATERIAIS_NA_TELA } from '../../config/materiaisNaTela';
import { zerarPomodoro } from '../../utils/pomodoro';
import { BotaoPomodoro, PainelPomodoro } from '../common/ClinicalPomodoroWidget';
import { bloco, rotulo } from '../common/estilos';

interface MobileBottomNavProps {
  activeView: string;
  onSelectView: (view: string) => void;
  errorLogCount?: number;
  lastReadingSession?: LastReadingSession | null;
  onResumeReading?: () => void;
  onOpenSearch?: () => void;
  onOpenCreateSimulado?: () => void;
  theme?: string;
  onToggleTheme?: () => void;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeView,
  onSelectView,
  lastReadingSession,
  onResumeReading,
}) => {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'admin';

  // HIGIA-15c: sair da conta desmonta a barra e trocar de conta muda o `user`; nos dois o Pomodoro zera.
  useEffect(() => () => zerarPomodoro(), [user?.id]);

  const [pomodoroAberto, setPomodoroAberto] = useState(false);
  const botaoPomodoroRef = useRef<HTMLButtonElement>(null);
  const fecharPomodoro = useCallback(() => {
    setPomodoroAberto(false);
    botaoPomodoroRef.current?.focus();
  }, []);

  // PAINEL-2 (D-14): três destinos — Início (a tela de entrada, com o desempenho e o
  // caminho para o caderno de erros), Biblioteca e Questões (com os Simulados
  // dentro) — e, para o admin, Gerenciar. "Hoje", "Meu desempenho" e o menu "Recursos"
  // saíram.
  const navItems = [
    {
      id: 'dashboard',
      label: 'Início',
      icon: LayoutDashboard,
      isActive: activeView === 'dashboard' || activeView === 'errors',
    },
    // D-18 (QUEST-1): sem materiais na tela, sem Biblioteca.
    ...(MATERIAIS_NA_TELA
      ? [
          {
            id: 'compendiums',
            label: 'Biblioteca',
            icon: BookOpen,
            isActive: activeView === 'compendiums' || activeView === 'compendium-reader',
          },
        ]
      : []),
    {
      id: 'questions',
      label: 'Questões',
      icon: HelpCircle,
      isActive: ['questions', 'simulados', 'simulado-session', 'refazer-questao'].includes(activeView),
    },
    ...(isAdmin
      ? [
          {
            id: 'admin',
            label: 'Gerenciar',
            icon: Database,
            isActive: activeView === 'admin',
          },
        ]
      : []),
  ];

  const isReading = activeView === 'compendium-reader';
  const isSimuladoSession = activeView === 'simulado-session';

  return (
    // Medidas em px: com a letra grande, a barra continua numa linha só.
    <div className="fixed bottom-[16px] sm:bottom-[20px] left-1/2 -translate-x-1/2 z-40 w-max max-w-[94vw] flex flex-col items-center gap-[8px] pointer-events-none">
      {pomodoroAberto && <PainelPomodoro onFechar={fecharPomodoro} />}

      {/* Pílula flutuante de retomada rápida quando fora do leitor */}
      {MATERIAIS_NA_TELA && lastReadingSession && !isReading && !isSimuladoSession && (
        <button
          type="button"
          onClick={onResumeReading}
          className={`pointer-events-auto min-h-[44px] px-4 py-1.5 rounded-full bg-slate-900/95 dark:bg-slate-950/95 backdrop-blur-2xl border border-teal-400/60 dark:border-teal-400/50 text-white ${rotulo} flex items-center gap-2 shadow-[0_8px_24px_rgba(0,0,0,0.35)] hover:bg-slate-900 dark:hover:bg-slate-950 active:scale-[0.98] transition-all cursor-pointer group`}
          title={`Retomar leitura: ${lastReadingSession.compendiumTitle}`}
        >
          <span className="w-2 h-2 rounded-full bg-teal-400 animate-pulse shrink-0" />
          <span className={`text-teal-300 ${bloco} shrink-0`}>
            Retomar:
          </span>
          <span className="truncate max-w-[160px] sm:max-w-[240px]">
            {lastReadingSession.compendiumTitle}
          </span>
          <ArrowRight className="w-3 h-3 text-teal-400 group-hover:translate-x-0.5 transition-transform shrink-0" />
        </button>
      )}

      <div className="flex items-center justify-center gap-[8px] max-w-full">
        {/* Dock Flutuante Transparente Unificado */}
        <nav
          id="mobile-floating-dock"
          aria-label="Navegação Principal"
          className="pointer-events-auto flex items-center justify-center gap-[4px] sm:gap-[8px] px-[10px] sm:px-[12px] py-[6px] rounded-2xl bg-white/98 dark:bg-[#0A1220]/98 backdrop-blur-2xl border border-slate-300/90 dark:border-white/20 shadow-[0_8px_32px_rgba(0,0,0,0.18)] dark:shadow-[0_8px_32px_rgba(0,0,0,0.7)] transition-all"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = item.isActive;

            return (
              <button
                key={item.id}
                type="button"
                id={`dock-nav-${item.id}`}
                onClick={() => onSelectView(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center w-[68px] min-w-max min-h-[44px] py-[6px] px-[4px] sm:px-[12px] rounded-xl transition-all cursor-pointer ${
                  isActive
                    ? 'bg-teal-600/15 dark:bg-teal-400/20 text-teal-950 dark:text-teal-100 font-bold border border-teal-600/40 dark:border-teal-400/50 shadow-xs'
                    : 'text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 border border-transparent font-medium'
                }`}
              >
                <div className="relative">
                  <Icon
                    className={`w-[16px] h-[16px] transition-transform ${
                      isActive ? 'scale-110 text-teal-600 dark:text-teal-400' : ''
                    }`}
                  />
                </div>
                {/* 11 px, e até 14 com a letra grande: a exceção à medida mínima, para a barra caber. */}
                <span
                  data-letra-minima="11"
                  className="text-[length:min(0.6875rem,14px)] leading-[1.25] mt-[2px] tracking-tight whitespace-nowrap"
                >
                  {item.label}
                </span>
              </button>
            );
          })}
        </nav>

        {/* HIGIA-15c: o Pomodoro fica fora do quadro das abas. */}
        <BotaoPomodoro
          ref={botaoPomodoroRef}
          aberto={pomodoroAberto}
          onAlternar={() => (pomodoroAberto ? fecharPomodoro() : setPomodoroAberto(true))}
        />
      </div>
    </div>
  );
};
