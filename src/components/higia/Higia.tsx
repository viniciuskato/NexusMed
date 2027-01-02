import React, { useCallback, useEffect, useRef, useState } from 'react';
import comemorando from '../../assets/higia/comemorando.webp';
import comemorandoParada from '../../assets/higia/comemorando-parada.webp';
import consolando from '../../assets/higia/consolando.webp';
import consolandoParada from '../../assets/higia/consolando-parada.webp';
import explicando from '../../assets/higia/explicando.webp';
import recebendo from '../../assets/higia/recebendo.webp';
import recebendoParada from '../../assets/higia/recebendo-parada.webp';
import type { ReacaoDaHigia } from '../../utils/falaDaHigia';

// A boneca (HIGIA-10b, R10). A imagem parada vem primeiro; a animação só é baixada quando ela está na tela,
// toca uma vez e volta à parada. Com "menos movimento" ou economia de dados, só a parada.

const PARADAS: Record<ReacaoDaHigia, string> = {
  recebendo: recebendoParada,
  comemorando: comemorandoParada,
  consolando: consolandoParada,
  explicando,
};
/** Duração de cada arquivo. "Explicando" não tem animação: faz um aceno (index.css). */
const ANIMACOES: Partial<Record<ReacaoDaHigia, { arquivo: string; ms: number }>> = {
  recebendo: { arquivo: recebendo, ms: 3000 },
  comemorando: { arquivo: comemorando, ms: 2400 },
  consolando: { arquivo: consolando, ms: 2300 },
};

const TAMANHOS = {
  grande: { width: 120, height: 143, classe: '-mt-1 -mb-1.5' },
  media: { width: 78, height: 93, classe: '-mx-1.5' },
  pequena: { width: 72, height: 86, classe: '-mx-2 -mt-1.5 -mb-0.5' },
};

// No Início, o movimento toca sozinho uma vez por abertura do site.
let jaTocouNaAbertura = false;

const podeMover = () =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches !== true &&
  (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData !== true;

export interface HigiaProps {
  reacao: ReacaoDaHigia;
  tamanho: keyof typeof TAMANHOS;
  /** Toca sozinha só na primeira vez desta abertura do site (Início). */
  umaVezPorAbertura?: boolean;
}

export const Higia: React.FC<HigiaProps> = ({ reacao, tamanho, umaVezPorAbertura = false }) => {
  const animacao = ANIMACOES[reacao];
  const movimento = podeMover();
  const [tocando, setTocando] = useState<string | null>(null);
  const [acenos, setAcenos] = useState(0);
  const [semImagem, setSemImagem] = useState(false);
  const alvoRef = useRef<HTMLSpanElement>(null);
  const naTelaRef = useRef(true);

  const tocar = useCallback(async () => {
    if (!podeMover()) return;
    const arquivo = ANIMACOES[reacao];
    if (!arquivo) {
      setAcenos((n) => n + 1);
      return;
    }
    try {
      // Um endereço novo a cada vez: o mesmo endereço montado de novo pode começar já no último quadro.
      const resposta = await fetch(arquivo.arquivo);
      if (!resposta.ok) return;
      const bytes = await resposta.blob();
      if (naTelaRef.current) setTocando(URL.createObjectURL(bytes));
    } catch {
      // Sem a animação, fica a parada.
    }
  }, [reacao]);

  useEffect(() => {
    naTelaRef.current = true;
    const sozinha = () => {
      if (umaVezPorAbertura) {
        if (jaTocouNaAbertura) return;
        if (podeMover()) jaTocouNaAbertura = true;
      }
      void tocar();
    };
    let observador: IntersectionObserver | undefined;
    if (typeof IntersectionObserver === 'undefined') sozinha();
    else if (alvoRef.current) {
      observador = new IntersectionObserver(
        (entradas) => {
          if (!entradas.some((e) => e.isIntersecting)) return;
          observador?.disconnect();
          sozinha();
        },
        { threshold: 0.6 }
      );
      observador.observe(alvoRef.current);
    }
    return () => {
      naTelaRef.current = false;
      observador?.disconnect();
    };
  }, [tocar, umaVezPorAbertura]);

  useEffect(() => {
    if (!tocando || !animacao) return;
    const fim = setTimeout(() => setTocando(null), animacao.ms);
    return () => {
      clearTimeout(fim);
      URL.revokeObjectURL(tocando);
    };
  }, [tocando, animacao]);

  if (semImagem) return null;

  const { width, height, classe } = TAMANHOS[tamanho];
  const imagem = (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- onError é do carregamento, não um gesto
    <img
      key={acenos}
      src={tocando ?? PARADAS[reacao]}
      alt=""
      width={width}
      height={height}
      // Parada que não baixa: fica só a fala. Animação que não abre: volta a parada.
      onError={() => (tocando ? setTocando(null) : setSemImagem(true))}
      className={`block max-w-none ${acenos > 0 ? 'higia-aceno' : ''}`}
    />
  );

  return (
    <span ref={alvoRef} data-higia={reacao} className={`block shrink-0 ${classe}`} style={{ width, height }}>
      {movimento ? (
        <button
          type="button"
          onClick={() => void tocar()}
          // O Enter dado aqui é da boneca, não do cartão da questão.
          onKeyDown={(e) => e.key === 'Enter' && e.stopPropagation()}
          aria-label="Repetir o movimento da Hígia"
          className="block cursor-pointer rounded-2xl"
        >
          {imagem}
        </button>
      ) : (
        imagem
      )}
    </span>
  );
};
