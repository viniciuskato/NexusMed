// Estilos das regras de leitura, toque e contraste (HIGIA-15a). As telas só
// importam daqui. Letra sempre em rem (classes de texto do Tailwind), para o
// tamanho escolhido pela pessoa valer; 12 px só em `bloco` e `selo`; alvo de
// toque de 44 px ou mais; contraste de 4,5:1 no claro e no escuro.

/** Título de tela: 24 px ou mais, na serifada do Início. */
export const tituloTela =
  'text-2xl sm:text-3xl font-serif-reading font-bold tracking-tight text-slate-900 dark:text-white';
/** Título de janela (diálogo): 24 px. */
export const tituloJanela = 'text-2xl font-serif-reading font-bold tracking-tight text-slate-900 dark:text-white';
/** Frase, aviso, explicação, item de escolha: 16 px. */
export const leitura = 'text-base leading-relaxed';
/** Rótulo de campo, link, data: 14 px. */
export const rotulo = 'text-sm font-semibold';
/** Título de bloco em maiúsculas: 12 px. */
export const bloco = 'text-xs font-bold uppercase tracking-wider';
/** Selo: 12 px. */
export const selo = 'text-xs font-bold';
/** Cor do texto de apoio, 4,5:1 sobre os fundos claros e escuros. */
export const textoSuave = 'text-slate-600 dark:text-slate-400';

/** Superfície de cartão, com a cara do Início (o recuo vem à parte). */
export const cartao =
  'rounded-3xl border border-slate-200 dark:border-[#243452] bg-white dark:bg-[#0F172A]';
/** Recuo que não cresce mais que a tela: com letra a 200% em 320 px, sobra lugar para o texto. */
export const recuo = 'p-[min(1rem,5vw)]';
export const recuoDoCartao = `${recuo} sm:p-6`;
/** Janela que não cabe na tela rola por dentro. */
export const janela = 'max-h-[calc(100dvh-2rem)] overflow-y-auto';
/** Palavra ou e-mail maior que a linha quebra, sem empurrar a tela. */
export const quebra = 'wrap-anywhere';

const botao =
  'inline-flex items-center justify-center gap-2 text-center cursor-pointer transition-colors disabled:opacity-60 disabled:cursor-not-allowed';

/** Botão cheio: #0f766e com branco nos dois temas, 48 px. */
export const botaoPrincipal = `${botao} min-h-12 min-w-11 px-[min(1.25rem,6.25vw)] py-3 rounded-2xl bg-[#0f766e] hover:bg-[#115e59] text-white text-base font-bold`;
/** Forma do botão secundário, para quem precisa de outra cor. */
export const botaoSecundarioForma = `${botao} min-h-11 min-w-11 px-[min(1rem,5vw)] py-2 rounded-xl border text-sm font-bold`;
export const botaoSecundario = `${botaoSecundarioForma} border-slate-300 dark:border-[#243452] bg-white dark:bg-[#0F172A] text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#182235]`;
/** Botão com cara de link. */
export const botaoDeLink = `${botao} min-h-11 min-w-11 px-1 rounded-lg text-sm font-semibold text-teal-700 dark:text-teal-400 hover:underline`;
/** Botão só com ícone: 44×44 px. */
export const botaoDeIcone = `${botao} min-h-11 min-w-11 shrink-0 rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#182235]`;

/** Campo de digitar: letra de 16 px (abaixo disso o iPhone dá zoom) e borda com 3:1. */
export const campo =
  'w-full min-h-12 px-3.5 rounded-xl border border-slate-500 bg-white dark:bg-slate-900 text-base text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-teal-500/40 focus:border-teal-600';
