import React, { useState } from 'react';
import { parecerEmPalavras, podePublicarEnvio, type ResultadoDaAcao } from '../../utils/publicarEnvioPeloAdmin';
import { botaoSecundario, botaoSecundarioForma, leitura, textoSuave } from '../common/estilos';

// P8 — "Publicar" / "Aplicar atualização" no envio, para o admin (o dono). Funciona com qualquer parecer do revisor
// (ele só aconselha): o parecer aparece ao lado do botão e, quando NÃO é "apto", o botão pede confirmação antes de
// publicar. Sem o parecer "apto", o conteúdo vai ao ar sem o selo "Revisado por IA" (o banco decide o selo).

interface PublicarEnvioDoAdminProps {
  titulo: string;
  status: string;
  /** O veredito do revisor para o texto atual do envio, se houve. */
  veredito: 'apto' | 'nao_apto' | 'erro' | null | undefined;
  tipo: 'material' | 'questoes' | 'atualizacao';
  /** Faz a publicação (ou a aplicação) e devolve o resultado em palavras leigas. */
  onPublicar: () => Promise<ResultadoDaAcao>;
}

const TEXTOS_DO_TIPO = {
  material: { botao: 'Publicar', objeto: 'material', noAr: 'O material vai ao ar para os estudantes' },
  questoes: { botao: 'Publicar', objeto: 'lote de questões', noAr: 'As questões vão ao ar para os estudantes' },
  atualizacao: { botao: 'Aplicar atualização', objeto: 'atualização', noAr: 'O conteúdo que está no ar é trocado pelo desta atualização' },
} as const;

export const PublicarEnvioDoAdmin: React.FC<PublicarEnvioDoAdminProps> = ({ titulo, status, veredito, tipo, onPublicar }) => {
  const [confirmando, setConfirmando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [resultado, setResultado] = useState<ResultadoDaAcao | null>(null);
  const textos = TEXTOS_DO_TIPO[tipo];
  const parecer = parecerEmPalavras(veredito, status);

  const executar = async () => {
    setConfirmando(false);
    setOcupado(true);
    setResultado(null);
    try {
      setResultado(await onPublicar());
    } finally {
      setOcupado(false);
    }
  };

  const clicou = () => {
    if (ocupado) return;
    if (veredito === 'apto') void executar();
    else setConfirmando(true);
  };

  const podePublicar = podePublicarEnvio(status);
  if (!podePublicar && !resultado) {
    if (status !== 'em_revisao') return null;
    return (
      <p data-testid="publicar-indisponivel" className={`${leitura} ${textoSuave}`}>
        O revisor está lendo este envio agora. Quando o parecer chegar, você poderá publicá-lo.
      </p>
    );
  }

  return (
    <div className="pt-1 space-y-2" data-testid="publicar-envio-do-admin">
      {podePublicar && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <button
            type="button"
            data-testid="publicar-envio"
            disabled={ocupado || confirmando}
            onClick={clicou}
            aria-label={`${textos.botao}: ${titulo}`}
            className={`${botaoSecundarioForma} border-transparent bg-[#0f766e] hover:bg-[#115e59] text-white disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:text-slate-500`}
          >
            {ocupado ? 'Publicando…' : textos.botao}
          </button>
          <span data-testid="parecer-do-revisor" data-parecer={veredito ?? 'sem_parecer'} className="text-base text-slate-700 dark:text-slate-300">
            Parecer do revisor: <strong>{parecer}</strong>
          </span>
        </div>
      )}
      {confirmando && (
        <div
          role="group"
          aria-label="Confirmar publicação sem parecer favorável"
          data-testid="confirmar-publicacao"
          className="p-3 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-700 space-y-2"
        >
          <p className={`${leitura} text-amber-900 dark:text-amber-200`}>
            O parecer do revisor é: {parecer}. {textos.noAr}
            {tipo === 'atualizacao' ? ' e perde o selo “Revisado por IA”' : ' sem o selo “Revisado por IA”'}. O revisor só aconselha: quem decide é você.
            Publicar este {textos.objeto} mesmo assim?
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="confirmar-publicar"
              onClick={() => void executar()}
              className={`${botaoSecundarioForma} border-amber-700 bg-amber-700 hover:bg-amber-800 text-white`}
            >
              Publicar mesmo assim
            </button>
            <button
              type="button"
              data-testid="cancelar-publicar"
              onClick={() => setConfirmando(false)}
              className={botaoSecundario}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
      {resultado && (
        <p
          role={resultado.ok ? 'status' : 'alert'}
          data-testid="resultado-da-publicacao"
          data-ok={resultado.ok ? 'sim' : 'nao'}
          className={
            resultado.ok
              ? `${leitura} text-emerald-800 dark:text-emerald-300`
              : `${leitura} text-rose-800 dark:text-rose-300`
          }
        >
          {resultado.texto}
        </p>
      )}
    </div>
  );
};
