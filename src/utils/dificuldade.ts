// HIGIA-15b (R5): o único lugar que escreve a dificuldade como se fala. O valor
// guardado e filtrado continua o de sempre ('facil', 'medio', 'dificil').

const NOMES = new Map([
  ['facil', 'Fácil'],
  ['medio', 'Médio'],
  ['dificil', 'Difícil'],
]);

/** Valor desconhecido sai como veio; sem valor sai vazio, e a tela não mostra nada. */
export function textoDaDificuldade(valor: string | null | undefined): string {
  return valor ? (NOMES.get(valor) ?? valor) : '';
}
