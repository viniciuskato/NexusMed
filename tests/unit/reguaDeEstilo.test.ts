import { describe, expect, it } from 'vitest';
import { reguaDeEstilo } from '../helpers/reguaDeEstilo';

// HIGIA-15a — a régua estática sobre trechos bons e ruins.

const conferir = (codigo: string, arquivo = 'src/components/auth/Tela.tsx') =>
  reguaDeEstilo([arquivo], () => codigo).map((a) => `${a.linha} ${a.regra} ${a.trecho}`);

describe('reguaDeEstilo', () => {
  it.each(['text-[10px]', 'text-[11px]', 'text-[9px]', 'text-[18px]', 'sm:text-[13px]', 'dark:hover:text-[12.5px]'])(
    'acusa letra escrita em px: %s',
    (classe) => {
      expect(conferir(`<p className="font-bold ${classe}">a</p>`)).toEqual([`1 letra-em-px ${classe}`]);
    }
  );

  it.each(['text-xs', 'sm:text-xs', 'dark:text-xs', 'text-xs/5'])('acusa %s escrito no componente', (classe) => {
    expect(conferir(`<p className="${classe} font-bold">a</p>`)).toEqual([`1 text-xs-solto ${classe}`]);
  });

  it.each(['text-[length:10px]', 'sm:text-[length:18px]'])('acusa letra em px escrita com length: %s', (classe) => {
    expect(conferir(`<p className="${classe}">a</p>`)).toEqual([`1 letra-em-px ${classe}`]);
  });

  it.each(['text-[0.6rem]', 'dark:text-[.7rem]', 'text-[0.8em]', 'text-[length:0.6rem]', '[font-size:10px]', 'sm:[font-size:2rem]'])(
    'acusa tamanho de letra escrito à mão: %s',
    (classe) => {
      expect(conferir(`<p className="${classe}">a</p>`)).toEqual([`1 letra-arbitraria ${classe}`]);
    }
  );

  it.each([
    ['<p style={{ fontSize: 10 }}>a</p>', '10'],
    ['<p style={{ fontSize: \'11px\' }}>a</p>', '11px'],
    ['<p style={{ fontSize: \'0.6rem\' }}>a</p>', '0.6rem'],
    ['<p style={{ fontSize: ligado ? 16 : 9 }}>a</p>', '9'],
    ["const miudo = { 'font-size': '0.5em' };", '0.5em'],
  ])('acusa letra menor que 12 px no style: %s', (codigo, valor) => {
    expect(conferir(codigo)).toEqual([`1 letra-pequena-no-style ${valor}`]);
  });

  it.each([
    'bg-teal-600 text-white/95',
    'bg-teal-500 dark:text-white/80',
    'bg-[#0d9488] text-white',
    'dark:bg-[#0D9488]/90 text-white/95',
  ])('acusa branco sobre teal claro: %s', (classes) => {
    expect(conferir(`<button className="${classes}">a</button>`).map((a) => a.split(' ')[1])).toEqual(['teal-claro-com-branco']);
  });

  it.each([
    '<p style={{ fontSize: 12 }}>a</p>',
    "<p style={{ fontSize: '1rem', minHeight: 10 }}>a</p>",
    '<p style={{ fontSize: tamanho }}>a</p>',
    '<p className="text-[#0d9488] text-[color:var(--ac)]">a</p>',
    '<button className="bg-[#0f766e] text-white/95">a</button>',
    '<button className="bg-teal-600 text-white-ish">a</button>',
  ])('deixa passar o que não é letra pequena nem branco em teal claro: %s', (codigo) => {
    expect(conferir(codigo)).toEqual([]);
  });

  it('deixa o text-xs no arquivo das constantes, mas não a letra em px', () => {
    const arquivo = 'src/components/common/estilos.ts';
    expect(conferir(`export const selo = 'text-xs font-bold';`, arquivo)).toEqual([]);
    expect(conferir(`export const selo = 'text-[11px]';`, arquivo)).toEqual(['1 letra-em-px text-[11px]']);
    expect(conferir(`export const selo = 'text-xs';`, 'src/components/auth/estilos.ts')).toEqual(['1 text-xs-solto text-xs']);
  });

  it.each([
    'bg-teal-600 text-white',
    'bg-teal-500 text-white',
    'bg-teal-600/90 text-white',
    'text-white dark:bg-teal-600',
    'hover:bg-teal-500 dark:text-white',
  ])('acusa teal claro com branco: %s', (classes) => {
    expect(conferir(`<button className="${classes}">a</button>`).map((a) => a.split(' ')[1])).toEqual(['teal-claro-com-branco']);
  });

  it('acha o par dividido entre a parte fixa e um ramo do template, com a linha do teal', () => {
    const codigo = ['<button', '  className={`text-white ${', '    ligado', "      ? 'bg-teal-600'", "      : 'bg-slate-700'", '  }`}', '/>'].join('\n');
    expect(conferir(codigo)).toEqual(['4 teal-claro-com-branco bg-teal-600']);
  });

  it('acha o texto de classe guardado numa constante', () => {
    expect(conferir(`const campo =\n  'w-full text-[11px]';`)).toEqual(['2 letra-em-px text-[11px]']);
  });

  it.each([
    '<p className="text-sm sm:text-base text-slate-600">a</p>',
    '<button className="bg-teal-700 hover:bg-teal-800 text-white">a</button>',
    '<button className="bg-[#0f766e] text-white">a</button>',
    '<div className="bg-teal-50 text-teal-800"><Icone className="text-white" /></div>',
    // Ramos diferentes de um ternário não são a mesma classe.
    "<button className={ligado ? 'bg-teal-600 text-slate-900' : 'bg-white text-white'} />",
    '// text-xs num comentário não é classe\nconst a = 1;',
  ])('deixa passar: %s', (codigo) => {
    expect(conferir(codigo)).toEqual([]);
  });
});
