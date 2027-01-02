import { useSyncExternalStore } from 'react';
import { StorageService } from '../services/storage';

// "Mostrar a Hígia" (HIGIA-10b): uma escolha por conta, guardada neste aparelho e ligada de fábrica. Quem
// desenha o interruptor (hoje o menu da conta) e quem desenha a Hígia leem daqui, e mudam juntos.

const CHAVE = 'mostrar_higia';
const ouvintes = new Set<() => void>();

const assinar = (ouvinte: () => void) => {
  ouvintes.add(ouvinte);
  return () => {
    ouvintes.delete(ouvinte);
  };
};

// Sem conseguir ler a escolha, vale a de fábrica: ela nunca derruba a tela que a consulta.
function ler(): boolean {
  try {
    return StorageService.getUIState<boolean>(CHAVE, true) !== false;
  } catch {
    return true;
  }
}

function guardar(mostrar: boolean): void {
  StorageService.setUIState(CHAVE, mostrar);
  ouvintes.forEach((ouvinte) => ouvinte());
}

export function useMostrarHigia(): readonly [boolean, (mostrar: boolean) => void] {
  return [useSyncExternalStore(assinar, ler), guardar] as const;
}
