import React, { useEffect, useState } from 'react';
import { Question } from '../../types';
import { esquecerRolagem } from '../../hooks/useScrollMemory';
import { QuestaoAsCegas, type DadosDoCartao } from './QuestaoAsCegas';

interface RefazerQuestaoProps extends DadosDoCartao {
  questao: Question;
  /** A pessoa confirmou uma resposta: ao sair, os dados do app precisam ser relidos. */
  onConfirmada: () => void;
  onVoltar: () => void;
}

/**
 * Refazer sem gabarito (HIGIA-11a), uma questão só. Nada do que a pessoa já respondeu entra aqui: nem a
 * alternativa, nem a correção, nem a anotação do caderno. Quem usa monta com uma `key` por abertura, para
 * começar do zero.
 */
export const RefazerQuestao: React.FC<RefazerQuestaoProps> = ({ questao, onConfirmada, onVoltar, ...doCartao }) => {
  const [confirmou, setConfirmou] = useState(false);

  // O caderno já saiu da página e não grava mais a posição dele: na volta, abre do topo.
  useEffect(() => esquecerRolagem('errors'), []);

  return (
    <QuestaoAsCegas
      {...doCartao}
      titulo="Refazer questão"
      questao={questao}
      sair="Voltar ao caderno"
      onSair={onVoltar}
      onConfirmada={() => {
        setConfirmou(true);
        onConfirmada();
      }}
      seguir={confirmou ? { nome: 'Terminar', onClick: onVoltar } : null}
    />
  );
};
