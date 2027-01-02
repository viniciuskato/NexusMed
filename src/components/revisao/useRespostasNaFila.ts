import { useEffect, useRef, useState } from 'react';
import { failedForGood, getOps, subscribe } from '../../services/syncQueue';

/** Questões cuja resposta ainda está na fila de envio deste aparelho; a recusada de vez não espera mais nada. */
export function respostasNaFila(userId: string | null): string[] {
  if (!userId) return [];
  return getOps(userId)
    .filter((op) => op.category === 'question_attempt' && op.state !== 'synced' && !failedForGood(op))
    .map((op) => (op.payload as { questionId?: string } | null)?.questionId ?? '');
}

/**
 * Acompanha a fila (HIGIA-11a, R7): refazer uma questão que ainda espera a correção gravaria duas tentativas.
 * `onSaiuDaFila` roda quando alguma delas teve resposta do servidor.
 */
export function useRespostasNaFila(userId: string | null, onSaiuDaFila: () => void): string[] {
  const [ids, setIds] = useState<string[]>(() => respostasNaFila(userId));
  const onSaiuRef = useRef(onSaiuDaFila);
  useEffect(() => {
    onSaiuRef.current = onSaiuDaFila;
  });

  useEffect(() => {
    if (!userId) return;
    let anteriores = ids;
    const conferir = () => {
      const agora = respostasNaFila(userId);
      const saiu = anteriores.some((id) => !agora.includes(id));
      anteriores = agora;
      setIds(agora);
      if (saiu) onSaiuRef.current();
    };
    const cancelar = subscribe(userId, conferir);
    conferir();
    return cancelar;
    // `ids` só serve de ponto de partida: o que mudou entre o primeiro desenho e este efeito.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  return ids;
}
