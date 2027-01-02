import React, { useState } from 'react';
import { ClipboardCopy, Check } from 'lucide-react';
import type { Discipline, Theme } from '../../types';
import type { MaterialReviewView, MaterialSubmission } from '../../repositories/MaterialSubmissionsRepository';
import type { QuestionSubmission } from '../../repositories/QuestionSubmissionsRepository';
import { estadoEmPalavras } from '../../utils/envioDeMaterial';
import { dividirEmBlocos } from '../../utils/padraoMaterial';
import { copiarTexto } from '../../utils/areaDeTransferencia';
import { SafeMarkdown } from '../common/SafeMarkdown';
import type { ResultadoDaAcao } from '../../utils/publicarEnvioPeloAdmin';
import { PublicarEnvioDoAdmin } from './PublicarEnvioDoAdmin';
import {
  bloco as estiloDeBloco,
  botaoSecundario,
  botaoSecundarioForma,
  cartao,
  leitura,
  quebra,
  recuo,
  textoSuave,
} from '../common/estilos';

// O cartão é item de lista: o texto dele é de leitura (16 px); os selos vão em maiúsculas (12 px).
const selo = `${estiloDeBloco} px-2 py-0.5 rounded-md`;
const botaoVazado = `${botaoSecundarioForma} border-teal-700 dark:border-teal-500 text-teal-800 dark:text-teal-300 bg-white dark:bg-slate-900 hover:bg-teal-50 dark:hover:bg-teal-950/40`;
const botaoCheio = `${botaoSecundarioForma} border-[#0f766e] bg-[#0f766e] hover:bg-[#115e59] text-white`;

// Lista de envios — a mesma para "Meus envios" (estudante) e para a aba de
// envios da Área Editorial (admin, que também publica o envio, P8).
//
// 44-G: envio "publicado" tem o link para o material; o recado do servidor (ex.:
// título repetido) aparece junto do estado.
//
// 44-F: cada envio mostra o veredito da revisão de IA em palavras leigas, os
// achados e o bloco de correção. O texto vem da IA: é renderizado só por
// SafeMarkdown (AGENTS.md, risco 15) e por <pre> de texto puro para código —
// nunca como HTML.

/** Os dois tipos de envio (o de questões traz `kind: 'questoes'`). */
export type EnvioDaLista = MaterialSubmission | QuestionSubmission;

interface ListaDeEnviosProps {
  id: string;
  envios: EnvioDaLista[];
  disciplines: Discipline[];
  themes: Theme[];
  /** Admin: mostra quem enviou. */
  mostrarAutor?: boolean;
  vazio: string;
  /** Frase que explica por que os envios "aguardando revisão" esperam (limite de custo). */
  avisoDaFila?: string | null;
  /** Estudante: substituir o texto de um envio "não apto" ou "erro". */
  onCorrigir?: (envio: EnvioDaLista) => void;
  /** Estudante: mandar o mesmo texto de novo (envio "erro"). */
  onTentarDeNovo?: (envio: EnvioDaLista) => void;
  /** 44-G: abre o material publicado a partir deste envio. */
  onAbrirMaterial?: (materialId: string) => void;
  /** 44-H2: abre as questões que o servidor publicou a partir de um envio de questões. */
  onAbrirQuestoes?: (questionIds: string[]) => void;
  ocupadoId?: string | null;
  /** 44-B: os materiais publicados, para dizer de qual deles o envio é a atualização. */
  materiais?: Array<{ id: string; title: string }>;
  /** P8, admin: publica o envio (ou aplica a atualização) com qualquer parecer do revisor. */
  onPublicar?: (envio: EnvioDaLista) => Promise<ResultadoDaAcao>;
}

export function dataDoEnvio(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

/** Texto da IA (Markdown) sem HTML: código em <pre> de texto puro, o resto por SafeMarkdown. */
export const TextoDaIA: React.FC<{ texto: string }> = ({ texto }) => (
  <div className="space-y-3">
    {dividirEmBlocos(texto).map((bloco, i) =>
      bloco.tipo === 'codigo' ? (
        <pre
          key={i}
          className={`whitespace-pre-wrap p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 ${leitura} ${quebra} text-slate-800 dark:text-slate-200 font-mono`}
        >
          {bloco.conteudo}
        </pre>
      ) : (
        // Listas e código do SafeMarkdown em 16 px, marcador com contraste; sai quando SafeMarkdown.tsx for medido (HIGIA-15e).
        <SafeMarkdown key={i} content={bloco.conteudo} className="text-base wrap-anywhere [&_:is(ul,ol,blockquote,code)]:text-base [&_ul.list-none>li>span:first-child]:text-teal-700 dark:[&_ul.list-none>li>span:first-child]:text-teal-400" />
      ),
    )}
  </div>
);

const BlocoDeCorrecao: React.FC<{ texto: string; objeto: string }> = ({ texto, objeto }) => {
  const [copiado, setCopiado] = useState(false);
  return (
    <div className="space-y-2">
      <p className={`${leitura} font-semibold text-slate-800 dark:text-slate-200`}>Bloco de correção</p>
      <p className={`${leitura} ${textoSuave}`}>
        Cole este texto na conversa de quem escreveu {objeto} (a IA que os criou) para corrigir só o que a revisão
        apontou.
      </p>
      <pre
        data-testid="bloco-de-correcao"
        className={`max-h-72 overflow-y-auto whitespace-pre-wrap p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 ${leitura} ${quebra} text-slate-800 dark:text-slate-200 font-mono`}
      >
        {texto}
      </pre>
      <button
        type="button"
        onClick={async () => {
          setCopiado(await copiarTexto(texto));
        }}
        className={botaoSecundario}
      >
        {copiado ? <Check className="w-4 h-4" aria-hidden="true" /> : <ClipboardCopy className="w-4 h-4" aria-hidden="true" />}
        <span>{copiado ? 'Copiado' : 'Copiar bloco de correção'}</span>
      </button>
    </div>
  );
};

const RevisaoDoEnvio: React.FC<{ revisao: MaterialReviewView; objeto: string }> = ({ revisao, objeto }) => {
  if (!revisao.findingsText && !revisao.correctionBlock) return null;
  return (
    <details className="mt-1">
      <summary className="min-h-11 flex items-center text-base font-semibold text-teal-800 dark:text-teal-300 cursor-pointer select-none">
        Ver a revisão
      </summary>
      <div className="mt-2 space-y-4" data-testid="revisao-do-envio">
        {revisao.findingsText && <TextoDaIA texto={revisao.findingsText} />}
        {revisao.correctionBlock && <BlocoDeCorrecao texto={revisao.correctionBlock} objeto={objeto} />}
      </div>
    </details>
  );
};

export const ListaDeEnvios: React.FC<ListaDeEnviosProps> = ({
  id,
  envios,
  disciplines,
  themes,
  mostrarAutor = false,
  vazio,
  avisoDaFila,
  onCorrigir,
  onTentarDeNovo,
  onAbrirMaterial,
  onAbrirQuestoes,
  ocupadoId,
  materiais,
  onPublicar,
}) => {
  if (envios.length === 0) {
    return <p className={`${leitura} ${textoSuave}`}>{vazio}</p>;
  }
  return (
    <ul id={id} className="space-y-2">
      {envios.map((item) => {
        // O envio de questões não tem Disciplina, Tema nem material publicado; tem revisão e questões publicadas (44-H2).
        const questoes = 'kind' in item && item.kind === 'questoes';
        const envio = (questoes ? null : item) as MaterialSubmission | null;
        const idsPublicados = questoes ? ((item as QuestionSubmission).publishedQuestionIds ?? []) : [];
        const alvoDoEnvio = envio?.targetMaterialId ?? null;
        const base = estadoEmPalavras(item.status, questoes ? 'questoes' : 'material');
        // 44-B: na atualização, "publicado" é "o conteúdo no ar foi trocado" (ou já era igual).
        const estado =
          alvoDoEnvio && item.status === 'apto'
            ? { ...base, explicacao: 'O revisor de IA deu parecer favorável à atualização. Ela não é aplicada sozinha: o conteúdo que está no ar só muda quando o dono do site decidir.' }
            : alvoDoEnvio && item.status === 'publicado'
              ? { ...base, explicacao: 'O material que está no ar já tem o conteúdo desta atualização, com o selo de revisado por IA.' }
              : alvoDoEnvio && item.status === 'nao_apto'
                ? { ...base, explicacao: 'A atualização não foi aprovada: o material continua como estava. Corrija o arquivo, e use “Enviar versão nova” no material para enviar de novo.' }
                : base;
        const disciplina = envio ? disciplines.find((d) => d.id === envio.disciplineId)?.name : undefined;
        const tema = envio ? themes.find((t) => t.id === envio.themeId)?.name : undefined;
        // 44-B: envio de atualização (o alvo é um material publicado). O texto novo vem de outro arquivo, pelo botão do material.
        const alvoDaAtualizacao = envio?.targetMaterialId ?? null;
        const tituloDoAlvo = alvoDaAtualizacao ? materiais?.find((m) => m.id === alvoDaAtualizacao)?.title : undefined;
        const podeCorrigir = onCorrigir && !alvoDaAtualizacao && (item.status === 'nao_apto' || item.status === 'erro');
        const podeTentarDeNovo = onTentarDeNovo && item.status === 'erro';
        return (
          <li
            key={`${questoes ? 'q' : 'm'}-${item.id}`}
            data-status={item.status}
            data-tipo={questoes ? 'questoes' : 'material'}
            className={`${cartao} ${recuo} ${quebra} flex flex-col gap-2`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="min-w-0 text-base font-semibold text-slate-900 dark:text-slate-100">{item.title}</p>
              <p className="min-w-0 flex flex-wrap items-center gap-1.5 uppercase">
                {questoes && (
                  <span className={`${selo} border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-300`}>
                    Questões
                  </span>
                )}
                {alvoDaAtualizacao && (
                  <span
                    data-testid="envio-de-atualizacao"
                    className={`${selo} border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-300`}
                  >
                    {tituloDoAlvo ? `Atualização de “${tituloDoAlvo}”` : 'Atualização'}
                  </span>
                )}
                <span className={`${selo} bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200`}>
                  {estado.rotulo}
                </span>
              </p>
            </div>
            <p className={`${leitura} ${textoSuave}`}>
              Enviado em {dataDoEnvio(item.createdAt)}
              {disciplina ? ` · ${disciplina}` : ''}
              {tema ? ` › ${tema}` : ''}
              {mostrarAutor && item.author ? ` · por ${item.author.name || item.author.email}` : ''}
            </p>
            {estado.explicacao && (
              <p className={`${leitura} ${textoSuave}`}>{estado.explicacao}</p>
            )}
            {item.publicationNote && (item.status !== 'publicado' || alvoDoEnvio) && (
              <p data-testid="recado-do-servidor" className={`${leitura} text-amber-800 dark:text-amber-300`}>
                {item.publicationNote}
              </p>
            )}
            {questoes && item.status === 'publicado' && idsPublicados.length > 0 && (
              <div className="pt-1 space-y-1">
                <p data-testid="questoes-publicadas" className={`${leitura} ${textoSuave}`}>
                  {idsPublicados.length === 1 ? '1 questão publicada.' : `${idsPublicados.length} questões publicadas.`}
                </p>
                {onAbrirQuestoes && (
                  <button
                    type="button"
                    data-testid="abrir-questoes-publicadas"
                    onClick={() => onAbrirQuestoes(idsPublicados)}
                    className={botaoVazado}
                  >
                    Abrir as questões publicadas
                  </button>
                )}
              </div>
            )}
            {envio && envio.status === 'publicado' && (envio.publishedMaterialId ?? envio.targetMaterialId) && onAbrirMaterial && (
              <div className="pt-1">
                <button
                  type="button"
                  data-testid="abrir-material-publicado"
                  onClick={() => onAbrirMaterial((envio.publishedMaterialId ?? envio.targetMaterialId) as string)}
                  className={botaoVazado}
                >
                  Abrir o material publicado
                </button>
              </div>
            )}
            {item.status === 'aguardando_revisao' && avisoDaFila && (
              <p data-testid="aviso-da-fila" className={`${leitura} text-amber-800 dark:text-amber-300`}>
                {avisoDaFila}
              </p>
            )}
            {item.review && item.status !== 'aguardando_revisao' && item.status !== 'em_revisao' && (
              <RevisaoDoEnvio revisao={item.review} objeto={questoes ? 'as questões' : 'o material'} />
            )}
            {onPublicar && (
              <PublicarEnvioDoAdmin
                titulo={item.title}
                status={item.status}
                veredito={item.review?.verdict}
                tipo={questoes ? 'questoes' : alvoDaAtualizacao ? 'atualizacao' : 'material'}
                onPublicar={() => onPublicar(item)}
              />
            )}
            {(podeCorrigir || podeTentarDeNovo) && (
              <div className="flex flex-wrap gap-2 pt-1">
                {podeCorrigir && (
                  <button
                    type="button"
                    disabled={ocupadoId === item.id}
                    onClick={() => onCorrigir?.(item)}
                    className={botaoCheio}
                  >
                    Corrigir e enviar de novo
                  </button>
                )}
                {podeTentarDeNovo && (
                  <button
                    type="button"
                    disabled={ocupadoId === item.id}
                    onClick={() => onTentarDeNovo?.(item)}
                    className={botaoSecundario}
                  >
                    {ocupadoId === item.id ? 'Enviando…' : 'Tentar de novo com o mesmo texto'}
                  </button>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
};
