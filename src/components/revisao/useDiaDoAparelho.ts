import { useEffect, useState } from 'react';
import { diaLocal } from '../../utils/diaLocal';

const ateAMeiaNoite = (agora: Date) =>
  new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + 1).getTime() - agora.getTime();

/** O dia de hoje (AAAA-MM-DD). Com a tela aberta, vira à meia-noite do aparelho ou quando a pessoa volta a ela. */
export function useDiaDoAparelho(): string {
  const [dia, setDia] = useState(() => diaLocal(new Date()));
  useEffect(() => {
    let cronometro: ReturnType<typeof setTimeout>;
    const marcar = () => {
      clearTimeout(cronometro);
      cronometro = setTimeout(conferir, ateAMeiaNoite(new Date()));
    };
    const conferir = () => {
      setDia(diaLocal(new Date()));
      marcar();
    };
    marcar();
    document.addEventListener('visibilitychange', conferir);
    return () => {
      clearTimeout(cronometro);
      document.removeEventListener('visibilitychange', conferir);
    };
  }, []);
  return dia;
}
