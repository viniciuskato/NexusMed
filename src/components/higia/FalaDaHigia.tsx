import React from 'react';
import type { Fala } from '../../utils/falaDaHigia';
import { Higia, type HigiaProps } from './Higia';

// A Hígia com o balão dela. "Acima": ela em cima e a fala embaixo (Início). "Ao lado": lado a lado, e a fala
// desce quando não cabe (a medida é do espaço que sobrou, não da tela: ver index.css).

interface FalaDaHigiaProps extends Omit<HigiaProps, 'reacao'> {
  fala: Fala;
  disposicao: 'acima' | 'ao-lado';
}

export const FalaDaHigia: React.FC<FalaDaHigiaProps> = ({ fala, disposicao, ...boneca }) => (
  <div data-fala-da-higia className="higia-fala">
    <div className={disposicao === 'acima' ? 'higia-acima' : 'higia-ao-lado'}>
      <Higia reacao={fala.reacao} {...boneca} />
      <p className="higia-balao">{fala.texto}</p>
    </div>
  </div>
);
