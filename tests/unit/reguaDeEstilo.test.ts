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
