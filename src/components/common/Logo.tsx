import React from 'react';

interface LogoProps {
  className?: string;
}

/**
 * Marca da Hígia: o rosto dela, a mesma imagem do ícone do app (public/icon-192.png).
 * O texto alternativo é vazio porque o nome vem escrito ao lado, e o leitor de tela
 * não deve dizê-lo duas vezes.
 */
export const Logo: React.FC<LogoProps> = ({ className = 'w-8 h-8' }) => (
  <img src="/icon-192.png" alt="" className={className} />
);
