import { describe, expect, it } from 'vitest';
import { textoDaDificuldade } from '../../src/utils/dificuldade';

// HIGIA-15b (R5): "Dificuldade: medio" aparecia na tela como se escreve no banco.

describe('textoDaDificuldade', () => {
  it.each([
    ['facil', 'Fácil'],
    ['medio', 'Médio'],
    ['dificil', 'Difícil'],
    ['expert', 'expert'],
    // Nome que existe em todo objeto: continua sendo um valor desconhecido.
    ['constructor', 'constructor'],
    ['', ''],
    [undefined, ''],
    [null, ''],
  ])('%s → "%s"', (valor, texto) => {
    expect(textoDaDificuldade(valor)).toBe(texto);
  });
});
