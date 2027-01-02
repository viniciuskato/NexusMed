// O Pomodoro na tela (HIGIA-15c): o botão que mora à direita das abas e o painel
// que abre acima da barra. Os dois são desenhados pela barra de baixo; o
// cronômetro está em utils/pomodoro e não depende de nenhum deles.
import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import { Pause, Play, RotateCcw, Timer, Volume2, VolumeX, X } from 'lucide-react';
import {
  assinarPomodoro,
  definirSomDoPomodoro,
  escolherPomodoro,
  iniciarPomodoro,
  ModoPomodoro,
  obterBlocosDoPomodoro,
  obterPomodoro,
  pausarPomodoro,
  pomodoroEmPausa,
  reiniciarPomodoro,
  tempoDoPomodoro,
} from '../../utils/pomodoro';
import {
  bloco,
  botaoDeIcone,
  botaoPrincipal,
  botaoSecundario,
  botaoSecundarioForma,
  cartao,
  leitura,
  recuo,
  rotulo,
  textoSuave,
} from './estilos';

const ID_DO_PAINEL = 'painel-pomodoro';
const ID_DO_TITULO = 'painel-pomodoro-titulo';

const DURACOES: { modo: ModoPomodoro; minutos: number; nome: string }[] = [
  { modo: 'focus', minutos: 25, nome: 'Foco 25m' },
  { modo: 'focus', minutos: 50, nome: 'Prova 50m' },
  { modo: 'break', minutos: 5, nome: 'Pausa 5m' },
];

const usePomodoro = () => useSyncExternalStore(assinarPomodoro, obterPomodoro);

interface BotaoPomodoroProps {
  ref?: React.Ref<HTMLButtonElement>;
  aberto: boolean;
  onAlternar: () => void;
}

/** Parado mostra o relógio; rodando ou em pausa, o tempo que falta. */
export function BotaoPomodoro({ ref, aberto, onAlternar }: BotaoPomodoroProps) {
  const estado = usePomodoro();
  const tempo = tempoDoPomodoro(estado.restante);
  const emPausa = pomodoroEmPausa(estado);
  const nome = estado.rodando ? `Pomodoro, faltam ${tempo}` : emPausa ? `Pomodoro em pausa, faltam ${tempo}` : 'Pomodoro';

  return (
    <button
      ref={ref}
      type="button"
      aria-label={nome}
      title="Pomodoro"
      aria-expanded={aberto}
      aria-controls={aberto ? ID_DO_PAINEL : undefined}
      onClick={onAlternar}
      className="pointer-events-auto shrink-0 w-[52px] h-[60px] flex items-center justify-center rounded-2xl cursor-pointer bg-white/98 dark:bg-[#0A1220]/98 backdrop-blur-2xl border border-slate-300/90 dark:border-white/20 shadow-[0_8px_32px_rgba(0,0,0,0.18)] dark:shadow-[0_8px_32px_rgba(0,0,0,0.7)] text-teal-700 dark:text-teal-400"
    >
      {estado.rodando || emPausa ? (
        <span className="font-mono font-bold tabular-nums leading-none text-[length:min(0.875rem,14px)]">{tempo}</span>
      ) : (
        <Timer className="w-[22px] h-[22px]" aria-hidden="true" />
      )}
    </button>
  );
}

export function PainelPomodoro({ onFechar }: { onFechar: () => void }) {
  const { modo, minutos, restante, rodando, som } = usePomodoro();
  const blocos = useSyncExternalStore(assinarPomodoro, obterBlocosDoPomodoro);
  const painelRef = useRef<HTMLDivElement>(null);
  const percorrido = Math.min(100, Math.max(0, 100 - (restante / (minutos * 60)) * 100));

  useEffect(() => painelRef.current?.focus(), []);

  // Esc fecha o painel, a menos que haja uma janela ou um menu abertos: eles
  // são os primeiros. Na captura, antes de qualquer um deles sair da tela.
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.repeat) return;
      const abertos = document.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="menu"]');
      if (Array.from(abertos).every((el) => el === painelRef.current)) onFechar();
    };
    window.addEventListener('keydown', aoTeclar, true);
    return () => window.removeEventListener('keydown', aoTeclar, true);
  }, [onFechar]);

  return (
    <div
      ref={painelRef}
      id={ID_DO_PAINEL}
      role="dialog"
      aria-labelledby={ID_DO_TITULO}
      tabIndex={-1}
      className={`pointer-events-auto w-[320px] max-w-full max-h-[calc(100dvh-112px)] overflow-y-auto overscroll-contain space-y-[12px] elev-lg ${cartao} ${recuo} text-slate-900 dark:text-white`}
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 id={ID_DO_TITULO} className={`${bloco} ${textoSuave}`}>
            Pomodoro
          </h2>
          <p className={`${leitura} ${textoSuave}`}>
            {blocos === 1 ? '1 bloco concluído' : `${blocos} blocos concluídos`}
          </p>
        </div>
        <button type="button" onClick={onFechar} className={botaoDeIcone} aria-label="Fechar" title="Fechar">
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(5rem,1fr))] gap-[6px]">
        {DURACOES.map((d) => {
          const escolhida = modo === d.modo && minutos === d.minutos;
          return (
            <button
              key={d.nome}
              type="button"
              aria-pressed={escolhida}
              onClick={() => escolherPomodoro(d.modo, d.minutos)}
              className={
                escolhida
                  ? `${botaoSecundarioForma} border-[#0f766e] dark:border-teal-400 bg-teal-50 dark:bg-teal-950 text-teal-800 dark:text-teal-200`
                  : botaoSecundario
              }
            >
              {d.nome}
            </button>
          );
        })}
      </div>

      <div className="flex flex-col items-center gap-1">
        <span className="text-4xl font-mono font-black tracking-tight tabular-nums">{tempoDoPomodoro(restante)}</span>
        <span className={`${rotulo} ${textoSuave} flex items-center gap-1.5`}>
          <span
            aria-hidden="true"
            className={`w-2 h-2 rounded-full ${modo === 'focus' ? 'bg-teal-600' : 'bg-amber-600'}`}
          />
          {modo === 'focus' ? 'Foco' : 'Pausa'}
        </span>
        <div aria-hidden="true" className="w-full h-[6px] rounded-full overflow-hidden bg-slate-200 dark:bg-slate-800">
          <div
            className={`h-full motion-safe:transition-all motion-safe:duration-1000 ${modo === 'focus' ? 'bg-teal-600' : 'bg-amber-600'}`}
            style={{ width: `${percorrido}%` }}
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={rodando ? pausarPomodoro : iniciarPomodoro} className={`${botaoPrincipal} flex-auto`}>
          {rodando ? <Pause className="w-4 h-4" aria-hidden="true" /> : <Play className="w-4 h-4" aria-hidden="true" />}
          {rodando ? 'Pausar' : restante < minutos * 60 ? 'Retomar' : 'Iniciar'}
        </button>
        <button type="button" onClick={reiniciarPomodoro} className={`${botaoSecundario} flex-auto`}>
          <RotateCcw className="w-4 h-4" aria-hidden="true" />
          Reiniciar
        </button>
      </div>

      <button type="button" onClick={() => definirSomDoPomodoro(!som)} className={`${botaoSecundario} w-full`}>
        {som ? <Volume2 className="w-4 h-4" aria-hidden="true" /> : <VolumeX className="w-4 h-4" aria-hidden="true" />}
        {som ? 'Silenciar alarme' : 'Ativar alarme'}
      </button>
    </div>
  );
}
