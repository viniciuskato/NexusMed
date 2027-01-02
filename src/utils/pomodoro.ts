// O cronômetro do Pomodoro (HIGIA-15c) vive aqui, fora dos componentes: qualquer
// tela lê, pausa e retoma, e só quem assina redesenha a cada segundo. O som e a
// escolha de silenciar também moram aqui, então o bloco que termina com o painel
// fechado toca. Recarregar a página zera; quem zera na saída ou na troca de conta
// é a barra de baixo. Só o número de blocos concluídos fica no aparelho, e é
// lido de lá.

export type ModoPomodoro = 'focus' | 'break';

export interface EstadoPomodoro {
  modo: ModoPomodoro;
  /** Duração escolhida, em minutos. */
  minutos: number;
  /** Segundos que faltam. */
  restante: number;
  rodando: boolean;
  som: boolean;
}

const CHAVE_DOS_BLOCOS = 'nexusmed_pomodoro_cycles';

let estado: EstadoPomodoro | null = null;
let relogio: ReturnType<typeof setInterval> | null = null;
/** A conta quando o aparelho recusa gravar: vale até zerar. */
let blocosSemGravar = 0;
const ouvintes = new Set<() => void>();

/** Blocos de foco concluídos neste aparelho, somando todos os dias. */
export function obterBlocosDoPomodoro(): number {
  try {
    const guardado = Number.parseInt(localStorage.getItem(CHAVE_DOS_BLOCOS) ?? '', 10);
    return Math.max(guardado > 0 ? guardado : 0, blocosSemGravar);
  } catch {
    return blocosSemGravar;
  }
}

export function obterPomodoro(): EstadoPomodoro {
  estado ??= { modo: 'focus', minutos: 25, restante: 25 * 60, rodando: false, som: true };
  return estado;
}

export function assinarPomodoro(ouvinte: () => void): () => void {
  ouvintes.add(ouvinte);
  return () => void ouvintes.delete(ouvinte);
}

const avisar = () => ouvintes.forEach((ouvinte) => ouvinte());

function mudar(parte: Partial<EstadoPomodoro>): void {
  estado = { ...obterPomodoro(), ...parte };
  avisar();
}

function pararRelogio(): void {
  if (relogio !== null) clearInterval(relogio);
  relogio = null;
}

/** Parado com menos tempo do que a duração escolhida: é o que mostra "Retomar". */
export function pomodoroEmPausa({ rodando, restante, minutos }: EstadoPomodoro): boolean {
  return !rodando && restante < minutos * 60;
}

export function tempoDoPomodoro(segundos: number): string {
  const doisDigitos = (n: number) => String(n).padStart(2, '0');
  return `${doisDigitos(Math.floor(segundos / 60))}:${doisDigitos(segundos % 60)}`;
}

function tocarAlarme(): void {
  try {
    const janela = globalThis as unknown as {
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
    };
    const Audio = janela.AudioContext || janela.webkitAudioContext;
    if (!Audio) return;
    const ctx = new Audio();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.25); // A5
    gain.gain.setValueAtTime(0.2, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.7);
    osc.connect(gain);
    gain.connect(ctx.destination);
    // Cada toque abre um áudio, e o navegador limita quantos ficam abertos.
    const fechar = async () => await ctx.close();
    osc.onended = () => void fechar().catch(() => {});
    osc.start();
    osc.stop(ctx.currentTime + 0.75);
  } catch {
    // Navegador sem suporte a Web Audio ou interação bloqueada
  }
}

/** Um segundo do relógio. No último, toca e deixa a próxima fase parada. */
function tique(): void {
  const { restante, modo, som } = obterPomodoro();
  if (restante > 1) {
    mudar({ restante: restante - 1 });
    return;
  }
  pararRelogio();
  if (som) tocarAlarme();
  if (modo === 'break') {
    mudar({ modo: 'focus', minutos: 25, restante: 25 * 60, rodando: false });
    return;
  }
  const blocos = obterBlocosDoPomodoro() + 1;
  try {
    localStorage.setItem(CHAVE_DOS_BLOCOS, String(blocos));
  } catch {
    blocosSemGravar = blocos;
  }
  mudar({ modo: 'break', minutos: 5, restante: 5 * 60, rodando: false });
}

/** Inicia ou retoma. */
export function iniciarPomodoro(): void {
  if (obterPomodoro().rodando) return;
  relogio = setInterval(tique, 1000);
  mudar({ rodando: true });
}

export function pausarPomodoro(): void {
  if (!obterPomodoro().rodando) return;
  pararRelogio();
  mudar({ rodando: false });
}

export function escolherPomodoro(modo: ModoPomodoro, minutos: number): void {
  pararRelogio();
  mudar({ modo, minutos, restante: minutos * 60, rodando: false });
}

export function reiniciarPomodoro(): void {
  const { modo, minutos } = obterPomodoro();
  escolherPomodoro(modo, minutos);
}

export function definirSomDoPomodoro(som: boolean): void {
  mudar({ som });
}

/** Volta ao começo, como numa página recém-aberta. */
export function zerarPomodoro(): void {
  pararRelogio();
  estado = null;
  blocosSemGravar = 0;
  avisar();
}
