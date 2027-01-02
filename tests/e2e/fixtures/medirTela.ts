import type { Locator, Page } from '@playwright/test';

// Medida de verdade no navegador (HIGIA-15a): o que o teste de componente não
// calcula. Devolve, por tipo, a lista do que está fora das regras; tela boa
// devolve todas vazias.
//
// Com uma janela aberta, a raiz é a própria janela (`[role=dialog]`): o que
// está atrás dela, inclusive o botão que a abriu, não se toca nem conta.

export interface Medida {
  /** Abaixo de 12 px (11 px só com `data-letra-minima="11"`). */
  textosPequenos: string[];
  /** Frases, avisos, itens de escolha (`data-leitura`, `p`, `li`) e campos abaixo de 16 px. */
  leiturasPequenas: string[];
  /** Menores que 44×44 px, ou com parte dessa área atrás de outro elemento. */
  alvosPequenos: string[];
  /** O que sai da tela ou rola para o lado. */
  sobraParaOLado: string[];
  /** Texto com contraste abaixo de 4,5:1. */
  baixoContraste: string[];
  /**
   * Texto cortado na vertical (`line-clamp` ou caixa que esconde o que não
   * cabe). Prévia que tem onde ler o resto se declara com `data-corte-permitido`.
   */
  textosCortados: string[];
}

export const TELA_SEM_ACUSACOES: Medida = {
  textosPequenos: [],
  leiturasPequenas: [],
  alvosPequenos: [],
  sobraParaOLado: [],
  baixoContraste: [],
  textosCortados: [],
};

/** Espera letra e animações que têm fim, para não medir no meio de uma transição. */
export async function telaAssentada(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined))
    );
  });
}

/** `raiz` limita a medida à tela ou à janela aberta: o que está atrás dela não conta. */
export async function medirTela(page: Page, raiz = 'body'): Promise<Medida> {
  await telaAssentada(page);
  return page.evaluate((seletor) => {
    const base = document.querySelector(seletor);
    if (!base) throw new Error(`medirTela: "${seletor}" não está na tela`);
    const elementos = [base, ...Array.from(base.querySelectorAll('*'))];

    // O canvas converte qualquer forma de cor (oklch, color-mix) para sRGB.
    const tinta = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    type Cor = [number, number, number, number];
    const cor = (css: string): Cor => {
      tinta.clearRect(0, 0, 1, 1);
      tinta.fillStyle = css;
      tinta.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = tinta.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    const sobre = (c: Cor, f: Cor): Cor => [0, 1, 2].map((i) => c[i] * c[3] + f[i] * (1 - c[3])).concat(1) as Cor;
    const luz = (c: Cor) => {
      const canal = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
      return 0.2126 * canal(c[0]) + 0.7152 * canal(c[1]) + 0.0722 * canal(c[2]);
    };
    const fundo = (el: Element) => {
      const pilha: Element[] = [];
      for (let e: Element | null = el; e; e = e.parentElement) pilha.unshift(e);
      return pilha.reduce<Cor>((f, e) => sobre(cor(getComputedStyle(e).backgroundColor), f), [255, 255, 255, 1]);
    };
    const contraste = (el: Element, css: string) => {
      const atras = fundo(el);
      const frente = cor(css);
      for (let e: Element | null = el; e; e = e.parentElement) frente[3] *= Number(getComputedStyle(e).opacity);
      const [claro, escuro] = [luz(sobre(frente, atras)), luz(atras)].sort((a, b) => b - a);
      return (claro + 0.05) / (escuro + 0.05);
    };

    const visto = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.closest('.sr-only');
    };
    const nome = (el: Element) =>
      `${el.tagName.toLowerCase()} "${(el.textContent?.replace(/\s+/g, ' ').trim() || el.getAttribute('aria-label') || el.getAttribute('title') || el.id).slice(0, 40)}"`;

    const textosPequenos: string[] = [];
    const leiturasPequenas: string[] = [];
    const baixoContraste: string[] = [];

    const andar = document.createTreeWalker(base, NodeFilter.SHOW_TEXT);
    for (let no = andar.nextNode(); no; no = andar.nextNode()) {
      const texto = no.textContent?.replace(/\s+/g, ' ').trim();
      const el = no.parentElement;
      if (!texto || !el || el.closest('svg, option') || !visto(el)) continue;
      const px = parseFloat(getComputedStyle(el).fontSize);
      const trecho = `"${texto.slice(0, 40)}"`;

      const excecao = el.closest('[data-letra-minima]')?.getAttribute('data-letra-minima');
      if (excecao !== undefined && excecao !== '11') textosPequenos.push(`${trecho}: data-letra-minima="${excecao}" não vale`);
      if (px < (excecao === '11' ? 11 : 12) - 0.01) textosPequenos.push(`${trecho}: ${px} px`);

      // O texto de um botão ou link dentro de um item de lista não é frase: ele tem a medida de botão.
      const frase = el.closest('[data-leitura], li, p, button, a');
      const ehFrase = !!frase && frase.matches('[data-leitura], li, p') && getComputedStyle(frase).textTransform !== 'uppercase';
      if (ehFrase && px < 15.99) leiturasPequenas.push(`${trecho}: ${px} px`);

      if (el.closest('[disabled]')) continue;
      const razao = contraste(el, getComputedStyle(el).color);
      if (razao < 4.5) baixoContraste.push(`${trecho}: ${razao.toFixed(2)}`);
    }

    for (const campo of elementos.filter((e) => e.matches('input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]), textarea, select'))) {
      if (!visto(campo)) continue;
      const px = parseFloat(getComputedStyle(campo).fontSize);
      if (px < 15.99) leiturasPequenas.push(`campo ${campo.id || campo.getAttribute('type') || campo.tagName}: ${px} px`);
      if (campo.getAttribute('placeholder') && !(campo as HTMLInputElement).value) {
        const razao = contraste(campo, getComputedStyle(campo, '::placeholder').color);
        if (razao < 4.5) baixoContraste.push(`exemplo do campo ${campo.id || campo.tagName}: ${razao.toFixed(2)}`);
      }
    }

    const sobraParaOLado: string[] = [];
    const sobra = document.documentElement.scrollWidth - window.innerWidth;
    if (sobra > 0) sobraParaOLado.push(`página: ${sobra} px além da tela`);
    for (const el of elementos) {
      if (el.closest('svg') || !visto(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.left < -0.5 || r.right > window.innerWidth + 0.5) sobraParaOLado.push(`${nome(el)}: de ${r.left.toFixed(0)} a ${r.right.toFixed(0)} px`);
      // Caixa que corta ou rola para o lado por dentro (o campo de digitar rola o próprio texto).
      if (!el.matches('input, textarea, select') && getComputedStyle(el).overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1) {
        sobraParaOLado.push(`${nome(el)}: ${el.scrollWidth - el.clientWidth} px para o lado por dentro`);
      }
    }

    const textosCortados: string[] = [];
    for (const el of elementos) {
      if (el.closest('svg') || el.matches('input, textarea, select') || el.hasAttribute('data-corte-permitido')) continue;
      if (!el.textContent?.trim() || !visto(el)) continue;
      if (/hidden|clip/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1) {
        textosCortados.push(`${nome(el)}: ${el.scrollHeight - el.clientHeight} px escondidos`);
      }
    }

    const ALVOS =
      'button, input:not([type="hidden"]), select, textarea, summary, a[href], [role="button"], [role="checkbox"], [role="tab"], [role="switch"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]';
    // Nove pontos de um quadrado de 44 px no meio do alvo (os da diagonal ficam dentro do canto arredondado).
    const PONTOS = [[0, 0], [-21, 0], [21, 0], [0, -21], [0, 21], [-15, -15], [15, -15], [-15, 15], [15, 15]];
    const alvosPequenos: string[] = [];
    const rolagemAntes = window.scrollY;
    for (const el of elementos.filter((e) => e.matches(ALVOS))) {
      const noMeioDeFrase =
        el.matches('a[href]:not([role])') &&
        Array.from(el.parentElement?.childNodes ?? []).some((n) => n !== el && n.nodeType === Node.TEXT_NODE && !!n.textContent?.trim());
      if (noMeioDeFrase) continue;
      // Caixa dentro de um rótulo: o alvo é o rótulo inteiro.
      const alvo = (el.matches('input[type="checkbox"], input[type="radio"]') && el.closest('label')) || el;
      if (!visto(alvo)) continue;
      alvo.scrollIntoView({ block: 'center', inline: 'nearest' });
      const r = alvo.getBoundingClientRect();
      if (r.width < 43.95 || r.height < 43.95) {
        alvosPequenos.push(`${nome(alvo)}: ${r.width.toFixed(1)}×${r.height.toFixed(1)} px`);
        continue;
      }
      const coberto = PONTOS.some(([x, y]) => {
        const achado = document.elementFromPoint(r.left + r.width / 2 + x, r.top + r.height / 2 + y);
        return !achado || !alvo.contains(achado);
      });
      if (coberto) alvosPequenos.push(`${nome(alvo)}: parte dos 44×44 px está atrás de outro elemento ou fora da tela`);
    }
    for (const el of elementos) el.scrollTop = 0;
    window.scrollTo(0, rolagemAntes);

    return { textosPequenos, leiturasPequenas, alvosPequenos, sobraParaOLado, baixoContraste, textosCortados };
  }, raiz);
}

/**
 * Rola como a pessoa rolaria (só o que tem barra de rolagem; caixa que apenas
 * corta não se mexe) e diz se o botão ficou inteiro na tela e tocável.
 */
export async function alcancavelPorRolagem(botao: Locator): Promise<boolean> {
  return botao.evaluate((el) => {
    const meio = (r: DOMRect) => r.top + r.height / 2;
    for (let caixa = el.parentElement; caixa && caixa !== document.documentElement; caixa = caixa.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(caixa).overflowY) && caixa !== document.body) {
        caixa.scrollTop += meio(el.getBoundingClientRect()) - meio(caixa.getBoundingClientRect());
      }
    }
    const pagina = [document.documentElement, document.body].every((e) => getComputedStyle(e).overflowY !== 'hidden');
    if (pagina) window.scrollBy(0, meio(el.getBoundingClientRect()) - window.innerHeight / 2);
    const r = el.getBoundingClientRect();
    if (r.top < -0.5 || r.bottom > window.innerHeight + 0.5) return false;
    return [r.top + 3, meio(r), r.bottom - 3].every((y) => {
      const achado = document.elementFromPoint(r.left + r.width / 2, y);
      return !!achado && el.contains(achado);
    });
  });
}
