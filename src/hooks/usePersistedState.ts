import { useEffect, useState } from 'react';
import { StorageService } from '../services/storage';

// useState que sobrevive à troca de seção do app (App.tsx desmonta cada view
// ao trocar de activeView — ver AdminCMSView.tsx, CompendiumView.tsx,
// QuestionsView.tsx, que perdiam aba/filtro selecionado
// a cada navegação). Grava no localStorage isolado por usuário via
// StorageService.getUIState/setUIState — sobrevive a reload também, não só
// a troca de seção dentro da sessão.
//
// `comoGuardar` diz o que fica guardado quando o valor da tela não deve ser lembrado (vale na gravação e
// na leitura do que já estava guardado). Tem de ser uma função fixa, declarada fora do componente.
export function usePersistedState<T>(key: string, defaultValue: T, comoGuardar?: (value: T) => T) {
  const [value, setValue] = useState<T>(() => {
    const guardado = StorageService.getUIState<T>(key, defaultValue);
    return comoGuardar ? comoGuardar(guardado) : guardado;
  });

  useEffect(() => {
    StorageService.setUIState(key, comoGuardar ? comoGuardar(value) : value);
  }, [key, value, comoGuardar]);

  return [value, setValue] as const;
}
