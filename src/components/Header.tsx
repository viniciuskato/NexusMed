import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  LayoutDashboard,
  BookOpen,
  HelpCircle,
  Sun,
  Moon,
  LogOut,
  User as UserIcon,
  ChevronDown,
  MessageSquarePlus,
  Settings,
  FilePenLine,
  FileQuestion,
  Upload,
} from 'lucide-react';
import { ThemeMode } from '../types';
import { useAuth } from '../contexts/AuthContext';
import { SyncStatusIndicator } from './common/SyncStatusIndicator';
import { MATERIAIS_NA_TELA } from '../config/materiaisNaTela';
import { Logo } from './common/Logo';
import { BaixarCartoesAnki } from './conta/BaixarCartoesAnki';
import { useMostrarHigia } from '../hooks/useMostrarHigia';

interface HeaderProps {
  onOpenSearch: () => void;
  errorLogCount?: number;
  activeView: string;
  onSelectView: (view: string) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenFeedback?: () => void;
  /** Recebe a saída da conta e a executa quando puder (HIGIA-7: um simulado no meio pergunta antes). */
  onBeforeLogout?: (logout: () => void) => void;
}

export const Header: React.FC<HeaderProps> = ({
  onOpenSearch,
  activeView,
  onSelectView,
  theme,
  onToggleTheme,
  onOpenFeedback,
  onBeforeLogout = (sair) => sair(),
}) => {
  const { user, profile, logout } = useAuth();
  const headerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const observer = new ResizeObserver(() => {
      document.documentElement.style.setProperty('--app-header-height', `${header.getBoundingClientRect().height}px`);
    });
    observer.observe(header);
    return () => observer.disconnect();
  }, []);
  const [userDropdownOpen, setUserDropdownOpen] = useState(false);
  const [mostrarHigia, setMostrarHigia] = useMostrarHigia();
  // Aviso do "Baixar meus cartões para o Anki": fica fora do menu da conta, visível depois que ele fecha.
  const [avisoDaConta, setAvisoDaConta] = useState('');
  useEffect(() => {
    if (!avisoDaConta) return;
    const t = setTimeout(() => setAvisoDaConta(''), 8000);
    return () => clearTimeout(t);
  }, [avisoDaConta]);

  // Fechar o menu de usuário com a tecla Escape
  useEffect(() => {
    if (!userDropdownOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setUserDropdownOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [userDropdownOpen]);

  // Navegação principal (PAINEL-2, D-14): Início (a tela de entrada, com o
  // desempenho e o caminho para o caderno de erros), Biblioteca e Questões, com
  // os Simulados dentro de Questões. "Hoje", "Meu desempenho" e o menu "Recursos"
  // saíram.
  const navItems = [
    { id: 'dashboard', label: 'Início', icon: LayoutDashboard, activeAlso: ['errors'] },
    // D-18 (QUEST-1): sem materiais na tela, sem Biblioteca.
    ...(MATERIAIS_NA_TELA
      ? [{ id: 'compendiums', label: 'Biblioteca', icon: BookOpen, activeAlso: ['compendium-reader'] }]
      : []),
    { id: 'questions', label: 'Questões', icon: HelpCircle, activeAlso: ['simulados', 'simulado-session'] },
  ];
  const navButtonClass = (active: boolean) =>
    `min-h-11 px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer border ${
      active
        ? 'bg-teal-600/15 dark:bg-teal-400/20 text-teal-900 dark:text-teal-100 border-teal-600/40 dark:border-teal-400/50 shadow-2xs font-bold'
        : 'text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#142038] border-transparent'
    }`;

  const displayName = profile?.displayName || user?.user_metadata?.display_name || 'Estudante';
  const photoURL = profile?.photoURL || user?.user_metadata?.avatar_url || null;
  const isAdmin = profile?.role === 'admin';

  // Iniciais para fallback do avatar
  const initials = displayName
    .split(' ')
    .slice(0, 2)
    .map((w: string) => w[0])
    .join('')
    .toUpperCase();

  return (
    <header ref={headerRef} data-barra-fixa className="sticky top-0 z-30 bg-white/90 dark:bg-[#070B14]/90 backdrop-blur-xl border-b border-slate-300/80 dark:border-white/15 px-3 sm:px-6 lg:px-8 py-2.5 transition-colors max-w-full elev-xs">
      <div className="max-w-[1720px] mx-auto flex items-center justify-between gap-1.5 sm:gap-3">
        {/* Left: Brand Identity */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0 min-w-0">
          <button
            onClick={() => onSelectView('dashboard')}
            className="min-h-11 flex items-center gap-1.5 sm:gap-2.5 text-left group focus:outline-hidden cursor-pointer min-w-0"
          >
            <Logo className="w-8 h-8 rounded-xl elev-sm shadow-teal-600/30 group-hover:scale-105 transition-transform shrink-0" />
            <div className="min-w-0">
              <span className="font-serif font-bold text-sm sm:text-lg tracking-tight bg-gradient-to-r from-slate-900 to-teal-800 dark:from-white dark:to-teal-300 bg-clip-text text-transparent truncate block">
                Hígia
              </span>
            </div>
          </button>
        </div>

        {/* Center: Navegação principal (desktop/tablet) */}
        <nav
          id="header-main-nav"
          aria-label="Navegação principal"
          className="hidden md:flex items-center gap-1 min-w-0"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const ativo = activeView === item.id || item.activeAlso.includes(activeView);
            return (
              <button
                key={item.id}
                type="button"
                id={`nav-${item.id}`}
                onClick={() => onSelectView(item.id)}
                aria-current={ativo ? 'page' : undefined}
                className={navButtonClass(ativo)}
              >
                {/* Sem ícone abaixo de xl: com três botões a barra não cabia a 768px (PAINEL-2). */}
                <Icon className="hidden xl:block w-3.5 h-3.5" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Right: Quick Search, Theme Toggle, Profile */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {/* Quick Search Button (Desktop) */}
          <button
            onClick={onOpenSearch}
            style={{ minWidth: 44, minHeight: 44 }}
            className="hidden sm:flex items-center gap-2 px-2.5 sm:px-3 py-1.5 rounded-xl bg-white dark:bg-[#142038] hover:bg-slate-50 dark:hover:bg-[#1A2845] border border-slate-300 dark:border-[#263750] text-xs text-slate-600 dark:text-slate-300 transition-all cursor-pointer shadow-2xs group"
            title="Buscar compêndios, questões ou temas (Ctrl + K)"
          >
            <Search className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 group-hover:text-teal-600 dark:group-hover:text-teal-400 transition-colors" />
            <span className="hidden xl:inline text-slate-700 dark:text-slate-200 font-semibold">
              Buscar
            </span>
            <kbd className="hidden lg:inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-[#0F172A] border border-slate-300/80 dark:border-[#243452] rounded-md">
              Ctrl K
            </kbd>
          </button>

          {/* Mobile search icon button */}
          <button
            onClick={onOpenSearch}
            style={{ minWidth: 44, minHeight: 44 }}
            className="p-2 sm:hidden text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#142038] rounded-xl cursor-pointer"
            title="Buscar"
          >
            <Search className="w-4 h-4" />
          </button>

          <SyncStatusIndicator onBeforeLogout={onBeforeLogout} />

          {/* Direct Feedback / Report Error Button */}
          {onOpenFeedback && (
            <button
              onClick={onOpenFeedback}
              id="header-feedback-btn"
              style={{ minHeight: 44 }}
              className="px-2 sm:px-3 py-1.5 rounded-xl border border-slate-200 dark:border-[#243452] bg-white dark:bg-[#0F172A] hover:bg-slate-100 dark:hover:bg-[#142038] text-slate-600 dark:text-slate-400 hover:text-teal-700 dark:hover:text-teal-300 transition-colors cursor-pointer flex items-center gap-1.5 shadow-2xs shrink-0"
              title="Enviar feedback ou reportar erro"
              aria-label="Enviar feedback ou reportar erro"
            >
              <MessageSquarePlus className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
              <span className="hidden xl:inline text-xs font-semibold">Feedback</span>
            </button>
          )}

          {/* Theme Selector (Claro / Escuro) */}
          <button
            onClick={onToggleTheme}
            id="header-theme-toggle"
            style={{ minWidth: 44, minHeight: 44 }}
            className="p-2 rounded-xl border border-slate-200 dark:border-[#243452] bg-white dark:bg-[#0F172A] hover:bg-slate-100 dark:hover:bg-[#142038] text-slate-600 dark:text-slate-400 transition-colors cursor-pointer flex items-center justify-center shadow-2xs shrink-0"
            title={theme === 'dark' ? 'Mudar para Modo Claro' : 'Mudar para Modo Escuro'}
            aria-label={theme === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro'}
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-amber-400" />
            ) : (
              <Moon className="w-4 h-4 text-slate-700" />
            )}
          </button>

          {/* Perfil do Usuário Autenticado */}
          <div className="relative">
            <button
              id="btn-user-profile-menu"
              type="button"
              onClick={() => setUserDropdownOpen((prev) => !prev)}
              aria-haspopup="menu"
              aria-expanded={userDropdownOpen}
              aria-controls="user-profile-dropdown"
              aria-label="Menu do perfil de usuário"
              style={{ minWidth: 44, minHeight: 44 }}
              className="flex items-center gap-1 sm:gap-2 p-1.5 sm:px-2 sm:py-1 rounded-lg border border-[#E2E8F0] dark:border-[#263244] hover:bg-slate-50 dark:hover:bg-[#182235] transition-colors cursor-pointer bg-white dark:bg-[#111827] focus:outline-hidden shrink-0"
              title="Menu do Usuário"
            >
              {photoURL ? (
                <img
                  src={photoURL}
                  alt={displayName}
                  referrerPolicy="no-referrer"
                  className="w-6 h-6 sm:w-7 sm:h-7 rounded-full object-cover border border-[#E2E8F0] dark:border-[#263244]"
                />
              ) : (
                <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-teal-700 dark:bg-teal-600 text-white flex items-center justify-center text-xs font-bold">
                  {initials || <UserIcon className="w-3.5 h-3.5" />}
                </div>
              )}
              <span className="hidden lg:inline text-xs font-medium text-[#172033] dark:text-[#E5E7EB] max-w-[100px] truncate">
                {displayName}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-[#64748B] dark:text-[#94A3B8] transition-transform ${
                  userDropdownOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {/* Dropdown Menu com Perfil, Beta Privada e Botão Sair */}
            {userDropdownOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setUserDropdownOpen(false)}
                  aria-hidden="true"
                />
                <div
                  id="user-profile-dropdown"
                  role="menu"
                  aria-orientation="vertical"
                  aria-labelledby="btn-user-profile-menu"
                  className="absolute right-0 mt-2 w-56 rounded-xl bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#263244] elev-lg py-2 z-50 transition-colors"
                >
                  <div className="px-4 py-2 border-b border-[#E2E8F0] dark:border-[#263244]">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold text-[#172033] dark:text-[#E5E7EB] truncate">
                        {displayName}
                      </p>
                      <span className="text-[9px] font-medium uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#182235] text-[#64748B] dark:text-[#94A3B8] border border-[#E2E8F0] dark:border-[#263244]">
                        Beta privada
                      </span>
                    </div>
                    <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] truncate mt-0.5">
                      {user?.email || profile?.email || 'Conta vinculada'}
                    </p>
                  </div>

                  {isAdmin && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onSelectView('admin');
                        setUserDropdownOpen(false);
                      }}
                      className="w-full text-left px-4 py-2 text-xs text-[#172033] dark:text-[#E5E7EB] hover:bg-slate-100 dark:hover:bg-[#182235] flex items-center gap-2 cursor-pointer"
                    >
                      <Settings className="w-3.5 h-3.5 text-[#64748B] dark:text-[#94A3B8]" />
                      <span>Área Editorial / CMS</span>
                    </button>
                  )}

                  {/* P6 (03/10): só o dono (admin) envia material e questões; para os amigos o menu de envio não existe. */}
                  {isAdmin && (
                    <>
                      {MATERIAIS_NA_TELA && (
                        <button
                          type="button"
                          role="menuitem"
                          id="nav-como-escrever-material"
                          aria-current={activeView === 'como-escrever-material' ? 'page' : undefined}
                          onClick={() => {
                            onSelectView('como-escrever-material');
                            setUserDropdownOpen(false);
                          }}
                          className="w-full text-left px-4 py-2 text-xs text-[#172033] dark:text-[#E5E7EB] hover:bg-slate-100 dark:hover:bg-[#182235] flex items-center gap-2 cursor-pointer"
                        >
                          <FilePenLine className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                          <span>Como escrever um material</span>
                        </button>
                      )}

                      <button
                        type="button"
                        role="menuitem"
                        id="nav-como-escrever-questoes"
                        aria-current={activeView === 'como-escrever-questoes' ? 'page' : undefined}
                        onClick={() => {
                          onSelectView('como-escrever-questoes');
                          setUserDropdownOpen(false);
                        }}
                        className="w-full text-left px-4 py-2 text-xs text-[#172033] dark:text-[#E5E7EB] hover:bg-slate-100 dark:hover:bg-[#182235] flex items-center gap-2 cursor-pointer"
                      >
                        <FileQuestion className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                        <span>Como escrever questões</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        id="nav-enviar-material"
                        aria-current={activeView === 'enviar-material' ? 'page' : undefined}
                        onClick={() => {
                          onSelectView('enviar-material');
                          setUserDropdownOpen(false);
                        }}
                        className="w-full text-left px-4 py-2 text-xs text-[#172033] dark:text-[#E5E7EB] hover:bg-slate-100 dark:hover:bg-[#182235] flex items-center gap-2 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                        <span>{MATERIAIS_NA_TELA ? 'Enviar material' : 'Enviar questões'}</span>
                      </button>
                    </>
                  )}

                  {onOpenFeedback && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setUserDropdownOpen(false);
                        onOpenFeedback();
                      }}
                      className="w-full text-left px-4 py-2 text-xs text-[#172033] dark:text-[#E5E7EB] hover:bg-slate-100 dark:hover:bg-[#182235] flex items-center gap-2 cursor-pointer"
                    >
                      <MessageSquarePlus className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                      <span>Enviar feedback</span>
                    </button>
                  )}

                  <BaixarCartoesAnki onFechar={() => setUserDropdownOpen(false)} onAviso={setAvisoDaConta} />

                  {/* HIGIA-10b (R11): o menu não fecha ao tocar, para a pessoa ver o que mudou. */}
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={mostrarHigia}
                    id="btn-mostrar-higia"
                    onClick={() => setMostrarHigia(!mostrarHigia)}
                    className="w-full min-h-12 mt-1 pl-4 pr-3 py-1 flex items-center gap-2 text-left text-xs font-semibold text-[#172033] dark:text-[#E5E7EB] hover:bg-slate-100 dark:hover:bg-[#182235] cursor-pointer border-t border-[#E2E8F0] dark:border-[#263244]"
                  >
                    <Logo className="w-[22px] h-[22px] rounded-[7px] shrink-0" />
                    <span className="flex-1 min-w-0">Mostrar a Hígia</span>
                    <span
                      aria-hidden="true"
                      className={`relative w-11 h-[26px] shrink-0 rounded-full ${mostrarHigia ? 'bg-[#0f766e]' : 'bg-slate-500'}`}
                    >
                      <span
                        className={`absolute top-[3px] w-5 h-5 rounded-full bg-white ${mostrarHigia ? 'right-[3px]' : 'left-[3px]'}`}
                      />
                    </span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    id="btn-logout"
                    onClick={() => {
                      setUserDropdownOpen(false);
                      onBeforeLogout(() => void logout());
                    }}
                    className="w-full text-left px-4 py-2 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-2 cursor-pointer border-t border-[#E2E8F0] dark:border-[#263244] mt-1"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sair</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      <div
        role="status"
        className="absolute left-1/2 top-full z-50 mt-2 max-w-[92vw] -translate-x-1/2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 elev-lg empty:hidden dark:border-[#263244] dark:bg-[#111827] dark:text-slate-100"
      >
        {avisoDaConta}
      </div>
    </header>
  );
};
