import { useEffect, useState } from 'react';
import { diaLocal } from '../../utils/diaLocal';

/** O dia de hoje (AAAA-MM-DD). Com a tela aberta de um dia para o outro, muda quando a pessoa volta a ela. */
export function useDiaDoAparelho(): string {
  const [dia, setDia] = useState(() => diaLocal(new Date()));
  useEffect(() => {
    const conferir = () => setDia(diaLocal(new Date()));
    document.addEventListener('visibilitychange', conferir);
    return () => document.removeEventListener('visibilitychange', conferir);
  }, []);
  return dia;
}
