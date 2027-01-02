// Régua de alvo (HIGIA-15a): num componente montado, acusa o que se toca sem
// classe ou estilo que garanta 44 px. O jsdom não calcula tamanho: quem mede
// de verdade é tests/e2e/fixtures/medirTela.ts.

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

/** Vale só a classe sem prefixo de largura: `sm:h-11` não garante nada em 320 px. */
function garante(el: Element, eixo: 'h' | 'w'): boolean {
  const classes = (el.getAttribute('class') ?? '').split(/\s+/);
  const porClasse = classes.some((classe) => {
    const achado = new RegExp(`^(?:min-${eixo}|${eixo}|size)-(?:(\\d+(?:\\.\\d+)?)|\\[(\\d+(?:\\.\\d+)?)(px|rem)\\])$`).exec(classe);
    if (!achado) return false;
    const [, escala, valor, unidade] = achado;
    const px = escala ? Number(escala) * 4 : Number(valor) * (unidade === 'rem' ? 16 : 1);
    return px >= MINIMO_PX;
  });
  if (porClasse) return true;
  const estilo = (el as HTMLElement).style;
  const propriedades = eixo === 'h' ? [estilo.minHeight, estilo.height] : [estilo.minWidth, estilo.width];
  return propriedades.some((v) => {
    const achado = /^(\d+(?:\.\d+)?)(px|rem)$/.exec(v);
    return !!achado && Number(achado[1]) * (achado[2] === 'rem' ? 16 : 1) >= MINIMO_PX;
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
