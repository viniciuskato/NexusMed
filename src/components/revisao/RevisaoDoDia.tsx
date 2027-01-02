import React, { useEffect, useRef, useState } from 'react';
import { Question, QuestionAttemptSummary } from '../../types';
import { esquecerRolagem } from '../../hooks/useScrollMemory';
import { answersRepository } from '../../repositories/AnswersRepository';
import { tentativasNovas } from '../../utils/revisaoDoDia';
import { FimDaRevisao } from './FimDaRevisao';
import { QuestaoAsCegas, type DadosDoCartao } from './QuestaoAsCegas';
import { respostasNaFila } from './useRespostasNaFila';

interface RevisaoDoDiaProps extends DadosDoCartao {
  /** As de hoje, na ordem em que aparecem. A lista é a do começo: não se refaz à meia-noite. */
  questoes: Question[];
  /** O histórico lido quando a lista foi montada: tentativa que não está nele é nova. */
  tentativasDoComeco: QuestionAttemptSummary[];
  /** As questões no ar agora, para a conta do fim. */
  questoesNoAr: Question[];
  userId: string | null;
  onConfirmada: () => void;
  /** A revisão acabou: os dados do app precisam ser relidos. */
  onFim: () => void;
  onVoltar: () => void;
}

/** Quanto a próxima questão espera pela releitura; se ela chegar depois, vale do mesmo jeito. */
const ESPERA_DA_RELEITURA_MS = 3_000;

interface Andamento {
  confirmadas: string[];
  /** Respondidas em outra aba ou aparelho enquanto a revisão corria. */
  puladas: string[];
  /** Nula no fim. */
  atual: string | null;
}

/**
 * A revisão do dia (HIGIA-11b): as de hoje em sequência, às cegas. Não há pular: só sai da lista a questão que
 * outra aba ou aparelho respondeu. Quem usa monta com uma `key` por abertura.
 */
export const RevisaoDoDia: React.FC<RevisaoDoDiaProps> = ({
  questoes,
  tentativasDoComeco,
  questoesNoAr,
  userId,
  onConfirmada,
  onFim,
  onVoltar,
  ...doCartao
}) => {
  const [andamento, setAndamento] = useState<Andamento>(() => ({
    confirmadas: [],
    puladas: [],
    atual: questoes[0]?.id ?? null,
  }));
  const [corrigidas, setCorrigidas] = useState<Record<string, boolean>>({});
  const [avancando, setAvancando] = useState(false);
  const avancandoRef = useRef(false);

  const queFaltam = ({ confirmadas, puladas }: Andamento) =>
    questoes.map((q) => q.id).filter((id) => !confirmadas.includes(id) && !puladas.includes(id));

  // Compara com a leitura do começo, nunca com o relógio: o horário da tentativa é o do servidor. A questão
  // confirmada nesta tela fica fora da comparação.
  const tirarAsRespondidasFora = async () => {
    let respondidas = respostasNaFila(userId);
    try {
      const agora = await answersRepository.getAttempts();
      respondidas = respondidas.concat(tentativasNovas(tentativasDoComeco, agora).map((t) => t.questionId));
    } catch {
      // Sem a releitura, segue com a lista que tem.
    }
    setAndamento((a) => {
      const novas = queFaltam(a).filter((id) => respondidas.includes(id));
      if (novas.length === 0) return a;
      const depois = { ...a, puladas: [...a.puladas, ...novas] };
      const atualSaiu = a.atual !== null && novas.includes(a.atual);
      return atualSaiu ? { ...depois, atual: queFaltam(depois)[0] ?? null } : depois;
    });
  };
  const tirarRef = useRef(tirarAsRespondidasFora);
  useEffect(() => {
    tirarRef.current = tirarAsRespondidasFora;
  });

  useEffect(() => {
    esquecerRolagem('errors');
    // A lista pode ter ficado aberta no caderno enquanto outra aba respondia.
    void tirarRef.current();
    const aoVoltar = () => {
      if (document.visibilityState === 'visible') void tirarRef.current();
    };
    document.addEventListener('visibilitychange', aoVoltar);
    return () => document.removeEventListener('visibilitychange', aoVoltar);
  }, []);

  const { confirmadas, atual } = andamento;
  const questao = questoes.find((q) => q.id === atual);
  if (!questao) {
    return (
      <FimDaRevisao
        confirmadas={confirmadas}
        corrigidas={corrigidas}
        tentativasDoComeco={tentativasDoComeco}
        questoesNoAr={questoesNoAr}
        userId={userId}
        onFim={onFim}
        onVoltar={onVoltar}
      />
    );
  }

  const confirmada = confirmadas.includes(questao.id);
  const faltam = queFaltam(andamento).length;

  const avancar = async () => {
    if (avancandoRef.current) return;
    avancandoRef.current = true;
    setAvancando(true);
    if (faltam > 0) {
      await Promise.race([
        tirarAsRespondidasFora(),
        new Promise((seguir) => setTimeout(seguir, ESPERA_DA_RELEITURA_MS)),
      ]);
    }
    setAndamento((a) => ({ ...a, atual: queFaltam(a)[0] ?? null }));
    avancandoRef.current = false;
    setAvancando(false);
  };

  return (
    <QuestaoAsCegas
      {...doCartao}
      titulo="Revisão de hoje"
      contagem={`Questão ${confirmadas.length + (confirmada ? 0 : 1)} de ${confirmadas.length + faltam}`}
      questao={questao}
      sair="Sair da revisão"
      onSair={onVoltar}
      onConfirmada={() => {
        setAndamento((a) =>
          a.confirmadas.includes(questao.id) ? a : { ...a, confirmadas: [...a.confirmadas, questao.id] }
        );
        onConfirmada();
      }}
      onCorrigida={(acertou) => setCorrigidas((c) => ({ ...c, [questao.id]: acertou }))}
      seguir={
        confirmada
          ? { nome: faltam > 0 ? 'Próxima questão' : 'Terminar', ocupado: avancando, onClick: () => void avancar() }
          : null
      }
    />
  );
};
