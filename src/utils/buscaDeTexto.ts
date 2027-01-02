import { stripAccents } from './questionsImport';

// A regra das buscas de questão (busca global, lista de Questões e caderno de erros): sem acento e sem
// diferenciar maiúsculas; várias palavras em qualquer ordem, e todas têm de aparecer; trecho entre aspas
// é frase exata. Os campos olhados são de cada tela.

function paraComparar(texto: string): string {
  return stripAccents(texto).toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Palavras e frases que a pessoa pediu, já prontas para comparar. Aspas sem par são ignoradas; só aspas
 * ou só espaços dão lista vazia (sem termo). As aspas curvas do teclado do celular valem como aspas.
 */
export function termosDaBusca(consulta: string): string[] {
  const frases: string[] = [];
  const resto = paraComparar(consulta)
    .replace(/[“”]/g, '"')
    .replace(/"([^"]*)"/g, (_trecho, frase: string) => {
      frases.push(frase.trim());
      return ' ';
    })
    .replace(/"/g, ' ');
  return [...frases, ...resto.split(' ')].filter(Boolean);
}

/** Todo termo aparece em algum dos campos (cada um pode estar num campo diferente). Sem termo, casa. */
export function casaComABusca(campos: string[], termos: string[]): boolean {
  if (termos.length === 0) return true;
  const comparaveis = campos.map(paraComparar);
  return termos.every((termo) => comparaveis.some((campo) => campo.includes(termo)));
}
