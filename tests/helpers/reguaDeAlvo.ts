// Régua de alvo (HIGIA-15a): num componente montado, acusa o que se toca sem
// classe ou estilo que garanta 44 px em toda largura de tela. O jsdom não
// calcula tamanho: quem mede de verdade é tests/e2e/fixtures/medirTela.ts.

const ALVOS = [
  'button',
  'input:not([type="hidden"])',
  'select',
  'textarea',
  'summary',
  'a[href]',
  '[role="button"]',
  '[role="checkbox"]',
  '[role="tab"]',
  '[role="switch"]',
  '[role="menuitem"]',
  '[role="menuitemcheckbox"]',
  '[role="menuitemradio"]',
].join(', ');

const MINIMO_PX = 44;

/** Larguras do Tailwind, da menor para a maior: o que uma define vale nas seguintes. */
const LARGURAS = ['sm', 'md', 'lg', 'xl', '2xl'];
const VARIANTE_DE_LARGURA = /^(sm|md|lg|xl|2xl|max-.+|min-\[.+\])$/;

type Propriedade = 'h' | 'min-h' | 'w' | 'min-w';
interface Medidas extends Partial<Record<Propriedade, number>> {
  display?: 'aceita-tamanho' | 'inline' | 'hidden';
}

/** Valor da classe em px; o que não é um tamanho fixo (`auto`, `full`, `fit`) não garante nada. */
function emPx(valor: string): number {
  if (/^\d+(\.\d+)?$/.test(valor)) return Number(valor) * 4;
  const arbitrario = /^\[(\d*\.?\d+)(px|rem)\]$/.exec(valor);
  return arbitrario ? Number(arbitrario[1]) * (arbitrario[2] === 'rem' ? 16 : 1) : 0;
}

/** Nome e variantes de uma classe: `dark:sm:h-8` tem duas variantes. */
function separar(classe: string): { variantes: string[]; nome: string } {
  const partes: string[] = [];
  let nivel = 0;
  let inicio = 0;
  for (let i = 0; i < classe.length; i++) {
    if (classe[i] === '[' || classe[i] === '(') nivel++;
    else if (classe[i] === ']' || classe[i] === ')') nivel--;
    else if (classe[i] === ':' && nivel === 0) {
      partes.push(classe.slice(inicio, i));
      inicio = i + 1;
    }
  }
  return { variantes: partes, nome: classe.slice(inicio).replace(/^!|!$/g, '') };
}

/**
 * O que as classes e o estilo dão ao elemento em cada largura: '' é a tela
 * estreita (sem prefixo). Variantes que não são de largura (`dark:`, `hover:`)
 * não garantem nem tiram nada.
 */
function medidasPorLargura(el: Element): Medidas[] {
  const definidas = new Map<string, Medidas>([['', {}]]);
  for (const classe of (el.getAttribute('class') ?? '').split(/\s+/)) {
    const { variantes, nome } = separar(classe);
    const largura = variantes.find((v) => VARIANTE_DE_LARGURA.test(v));
    if (variantes.length > 0 && !largura) continue;
    const medidas: Medidas = definidas.get(largura ?? '') ?? {};
    definidas.set(largura ?? '', medidas);

    const tamanho = /^(min-h|h|min-w|w|size)-(.+)$/.exec(nome);
    if (tamanho) {
      const [, propriedade, valor] = tamanho;
      if (propriedade === 'size') medidas.h = medidas.w = emPx(valor);
      else medidas[propriedade as Propriedade] = emPx(valor);
    }
    if (/^(inline-flex|flex|inline-block|block|grid|inline-grid)$/.test(nome)) medidas.display = 'aceita-tamanho';
    if (nome === 'inline' || nome === 'contents') medidas.display = 'inline';
    if (nome === 'hidden') medidas.display = 'hidden';
  }

  // O estilo escrito no elemento manda mais que qualquer classe.
  const estilo = (el as HTMLElement).style;
  const doEstilo: Medidas = {};
  const propriedades = { h: estilo.height, 'min-h': estilo.minHeight, w: estilo.width, 'min-w': estilo.minWidth };
  for (const [propriedade, valor] of Object.entries(propriedades)) {
    if (valor) doEstilo[propriedade as Propriedade] = emPx(`[${valor}]`);
  }
  if (estilo.display) {
    doEstilo.display = estilo.display === 'none' ? 'hidden' : /^(inline|contents)$/.test(estilo.display) ? 'inline' : 'aceita-tamanho';
  }

  return [...definidas.keys()].map((largura) => {
    // Uma largura do Tailwind herda das menores; `max-*` e `min-[…]` só herdam da tela estreita.
    const degrau = LARGURAS.indexOf(largura);
    const heranca = degrau >= 0 ? ['', ...LARGURAS.slice(0, degrau + 1)] : ['', largura];
    return Object.assign({}, ...heranca.map((l) => definidas.get(l) ?? {}), doEstilo) as Medidas;
  });
}

/** Garante 44 px no eixo em toda largura em que o elemento aparece. */
function garante(el: Element, eixo: 'h' | 'w'): boolean {
  // `a` e `label` nascem em linha, e elemento em linha ignora altura e largura.
  const nasceEmLinha = el.matches('a, label');
  return medidasPorLargura(el).every((m) => {
    if (m.display === 'hidden') return true;
    if (nasceEmLinha && m.display !== 'aceita-tamanho') return false;
    return Math.max(m[eixo] ?? 0, m[`min-${eixo}`] ?? 0) >= MINIMO_PX;
  });
}

function linkDentroDeFrase(el: Element): boolean {
  if (!el.matches('a[href]:not([role])')) return false;
  return Array.from(el.parentElement?.childNodes ?? []).some(
    (no) => no !== el && no.nodeType === Node.TEXT_NODE && !!no.textContent?.trim()
  );
}

export function reguaDeAlvo(raiz: ParentNode): string[] {
  const acusacoes: string[] = [];
  for (const el of Array.from(raiz.querySelectorAll(ALVOS))) {
    if (linkDentroDeFrase(el)) continue;
    const ehMarcavel = el.matches('input[type="checkbox"], input[type="radio"]');
    // Caixa dentro de um rótulo: o alvo é o rótulo inteiro.
    const alvo = (ehMarcavel && el.closest('label')) || el;
    const ehCampo = !ehMarcavel && el.matches('input:not([type="submit"]):not([type="button"]), textarea, select');
    const texto = alvo.textContent?.trim() || (el.matches('input[type="submit"], input[type="button"]') && el.getAttribute('value'));

    const falta: string[] = [];
    if (!garante(alvo, 'h')) falta.push('altura');
    if (!ehCampo && !texto && !garante(alvo, 'w')) falta.push('largura');
    if (falta.length === 0) continue;

    const nome = (texto || el.getAttribute('aria-label') || el.getAttribute('title') || el.id || el.getAttribute('type') || '').toString();
    acusacoes.push(`${el.tagName.toLowerCase()} "${nome.slice(0, 40)}" sem 44 px de ${falta.join(' e ')}`);
  }
  return acusacoes;
}
