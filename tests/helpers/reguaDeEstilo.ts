import { readFileSync } from 'node:fs';
import ts from 'typescript';

// Régua estática (HIGIA-15a): lê os textos de classe dos arquivos e acusa
// letra escrita em px, `text-xs` fora das constantes e teal claro com branco.
// A exceção de 11 px da barra de baixo entra com ela (HIGIA-15c), por nome de
// arquivo e elemento.

export interface Acusacao {
  arquivo: string;
  linha: number;
  regra: 'letra-em-px' | 'text-xs-solto' | 'teal-claro-com-branco';
  trecho: string;
}

/** Único arquivo que pode escrever `text-xs`: o das constantes. */
const ARQUIVO_DAS_CONSTANTES = /(^|[\\/])components[\\/]common[\\/]estilos\.ts$/;

interface Peca {
  texto: string;
  linha: number;
}

/** Nome da classe sem as variantes (`dark:hover:`) e sem o `!`. */
function semVariantes(classe: string): string {
  let nivel = 0;
  let inicio = 0;
  for (let i = 0; i < classe.length; i++) {
    const c = classe[i];
    if (c === '[' || c === '(') nivel++;
    else if (c === ']' || c === ')') nivel--;
    else if (c === ':' && nivel === 0) inicio = i + 1;
  }
  return classe.slice(inicio).replace(/^!|!$/g, '');
}

export function reguaDeEstilo(
  arquivos: string[],
  ler: (caminho: string) => string = (caminho) => readFileSync(caminho, 'utf8')
): Acusacao[] {
  const acusacoes = new Map<string, Acusacao>();

  for (const arquivo of arquivos) {
    const fonte = ts.createSourceFile(
      arquivo,
      ler(arquivo),
      ts.ScriptTarget.Latest,
      true,
      arquivo.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    );
    const peca = (no: ts.Node, texto: string): Peca => ({
      texto,
      linha: fonte.getLineAndCharacterOfPosition(no.getStart(fonte)).line + 1,
    });
    const juntar = (a: Peca[][], b: Peca[][]): Peca[][] => a.flatMap((x) => b.map((y) => [...x, ...y]));

    /** As listas de classes que uma expressão pode virar: ramos de um ternário não se misturam. */
    const alternativas = (no: ts.Node): Peca[][] => {
      if (ts.isStringLiteral(no) || ts.isNoSubstitutionTemplateLiteral(no)) return [[peca(no, no.text)]];
      if (ts.isTemplateExpression(no)) {
        return no.templateSpans.reduce(
          (ate, trecho) => juntar(juntar(ate, alternativas(trecho.expression)), [[peca(trecho.literal, trecho.literal.text)]]),
          [[peca(no.head, no.head.text)]]
        );
      }
      if (ts.isConditionalExpression(no)) return [...alternativas(no.whenTrue), ...alternativas(no.whenFalse)];
      if (ts.isBinaryExpression(no)) {
        const operador = no.operatorToken.kind;
        if (operador === ts.SyntaxKind.PlusToken) return juntar(alternativas(no.left), alternativas(no.right));
        if (operador === ts.SyntaxKind.AmpersandAmpersandToken) return [...alternativas(no.right), []];
        return [...alternativas(no.left), ...alternativas(no.right)];
      }
      const filhos: ts.Node[] = [];
      no.forEachChild((filho) => void filhos.push(filho));
      return filhos.reduce((ate, filho) => juntar(ate, alternativas(filho)), [[]] as Peca[][]);
    };

    const acusar = (regra: Acusacao['regra'], linha: number, trecho: string) =>
      acusacoes.set(`${arquivo}|${linha}|${regra}|${trecho}`, { arquivo, linha, regra, trecho });

    const conferir = (pecas: Peca[]) => {
      const classes = pecas.flatMap((p) => {
        let linha = p.linha;
        return p.texto.split(/(\s+)/).flatMap((parte) => {
          if (/^\s*$/.test(parte)) {
            linha += parte.split('\n').length - 1;
            return [];
          }
          return [{ inteira: parte, nome: semVariantes(parte), linha }];
        });
      });
      for (const c of classes) {
        if (/^text-\[\d*\.?\d+px\](\/.*)?$/.test(c.nome)) acusar('letra-em-px', c.linha, c.inteira);
        if (/^text-xs(\/.*)?$/.test(c.nome) && !ARQUIVO_DAS_CONSTANTES.test(arquivo)) {
          acusar('text-xs-solto', c.linha, c.inteira);
        }
      }
      const teal = classes.find((c) => /^bg-teal-(500|600)(\/.*)?$/.test(c.nome));
      if (teal && classes.some((c) => c.nome === 'text-white')) {
        acusar('teal-claro-com-branco', teal.linha, teal.inteira);
      }
    };

    const visitar = (no: ts.Node) => {
      const ehTexto = ts.isStringLiteral(no) || ts.isNoSubstitutionTemplateLiteral(no) || ts.isTemplateExpression(no);
      if (ts.isJsxAttribute(no) && no.name.getText(fonte) === 'className' && no.initializer) {
        const valor = ts.isJsxExpression(no.initializer) ? no.initializer.expression : no.initializer;
        if (valor) alternativas(valor).forEach(conferir);
        return;
      }
      if (ehTexto) {
        alternativas(no).forEach(conferir);
        return;
      }
      no.forEachChild(visitar);
    };
    visitar(fonte);
  }

  return [...acusacoes.values()];
}
