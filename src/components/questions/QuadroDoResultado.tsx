// O que se lê depois de responder (HIGIA-13): por que a marcada está errada, por que a certa é a certa, a pergunta do
// motivo (HIGIA-12a), quando a questão volta, o resumo, o comentário e, atrás de um botão, as explicações das outras. Cada texto aparece uma
// vez, e o que falta não deixa título sozinho nem vira frase inventada.
import React, { useState } from 'react';
import { CheckCircle2, ChevronDown, Sparkles, Tag, Timer, XCircle } from 'lucide-react';
import type { QuestionOption, QuestionReviewResult } from '../../types';
import { textoDaQuestao } from '../../utils/errosDoCaderno';
import { parseInline } from '../common/SafeMarkdown';
import { botaoSecundario, leitura, quebra } from '../common/estilos';

const FOI_PARA_O_CADERNO = 'Esta questão foi para o seu caderno de erros.';
const GABARITO_MUDOU = 'O gabarito desta questão mudou depois da sua resposta.';

interface Texto {
  explicacao: string;
  mecanismo: string;
}

const Explicacao: React.FC<{ texto: Texto }> = ({ texto }) => (
  <>
    {texto.explicacao && <p>{parseInline(texto.explicacao)}</p>}
    {texto.mecanismo && <p className="text-sm font-mono italic">Mecanismo: {parseInline(texto.mecanismo)}</p>}
  </>
);

const CORES = {
  certa:
    'bg-emerald-50 dark:bg-[#062a24] border-emerald-500 dark:border-emerald-600 text-emerald-900 dark:text-emerald-200',
  errada: 'bg-rose-50 dark:bg-[#2a0d1c] border-rose-500 dark:border-rose-700 text-rose-900 dark:text-rose-200',
};

const Quadro: React.FC<{
  tom: keyof typeof CORES;
  titulo: string;
  aviso?: string | false;
  /** A Hígia (HIGIA-10b), entre o título e a explicação. */
  fala?: React.ReactNode;
  texto?: Texto | null;
}> = ({ tom, titulo, aviso, fala, texto }) => {
  const Icone = tom === 'certa' ? CheckCircle2 : XCircle;
  return (
    <div data-quadro={tom} className={`p-3.5 rounded-2xl border space-y-2 ${leitura} ${quebra} ${CORES[tom]}`}>
      <p className="flex items-start gap-2 text-sm font-extrabold">
        <Icone className="w-[18px] h-[18px] shrink-0 mt-px" aria-hidden="true" />
        <span className="min-w-0">{titulo}</span>
      </p>
      {aviso && <p className="font-semibold">{aviso}</p>}
      {fala}
      {texto && <Explicacao texto={texto} />}
    </div>
  );
};

interface Props {
  /** As alternativas da questão, na ordem dela. A explicação nunca sai daqui: só o mecanismo. */
  opcoes: QuestionOption[];
  /** Nulo até haver o que mostrar; a área de anúncio fica na página mesmo assim. */
  review: QuestionReviewResult | null;
  marcada: string | null;
  acertou: boolean;
  /** O gabarito de hoje discorda do que foi gravado na resposta. */
  gabaritoMudou: boolean;
  /** A frase de quando a questão volta (HIGIA-11b); só depois de uma resposta dada agora, no cartão avulso. */
  quandoVolta: string | null;
  /** A Hígia e o balão dela; no erro, dizem o que a frase do caderno diria, e ela não se repete. */
  fala: React.ReactNode;
  /** O primeiro quadro fica dentro desta área, que o leitor de tela anuncia; é também para onde a tela desce. */
  anuncioRef: React.Ref<HTMLDivElement>;
  anunciar: 'polite' | 'off';
  /** "Por que você errou?" (HIGIA-12a): depois dos quadros, antes de quando volta, fora da área de anúncio. */
  pergunta?: React.ReactNode;
}

/** Montar com `key={question.id}`: cada questão abre com as outras explicações fechadas. */
export const QuadroDoResultado: React.FC<Props> = ({
  opcoes,
  review,
  marcada,
  acertou,
  gabaritoMudou,
  quandoVolta,
  fala,
  anuncioRef,
  anunciar,
  pergunta,
}) => {
  const [aberto, setAberto] = useState(false);

  /** `null` quando não há o que mostrar daquela letra, inclusive quando o gabarito não a traz. */
  const textoDe = (letra: string | null): Texto | null => {
    const doGabarito = review?.options.find((o) => o.letter === letra);
    if (!doGabarito) return null;
    const presente = (t: string | undefined) => (t?.trim() ? t : '');
    const texto = {
      explicacao: presente(doGabarito.explanation),
      mecanismo: presente(opcoes.find((o) => o.letter === letra)?.mechanismReference),
    };
    return texto.explicacao || texto.mecanismo ? texto : null;
  };

  const certa = acertou ? marcada : review?.options.find((o) => o.isCorrect)?.letter ?? null;
  const textoMarcada = textoDe(marcada);
  const textoCerta = textoDe(certa);
  const outras = opcoes.flatMap(({ letter }) => {
    const texto = letter === marcada || letter === certa ? null : textoDe(letter);
    return texto ? [{ letra: letter, texto }] : [];
  });
  const letras = outras.map((o) => o.letra);
  const nomeDasOutras = letras.length > 1 ? `${letras.slice(0, -1).join(', ')} e ${letras.at(-1)}` : letras[0];
  const aviso = gabaritoMudou && GABARITO_MUDOU;
  const frase = gabaritoMudou ? null : quandoVolta ?? (acertou || fala ? null : FOI_PARA_O_CADERNO);
  const Marca = quandoVolta ? Timer : Tag;

  return (
    <>
      <div ref={anuncioRef} aria-live={anunciar}>
        {review &&
          (acertou ? (
            <Quadro tom="certa" titulo="Resposta correta" aviso={aviso} fala={fala} texto={textoMarcada} />
          ) : (
            <Quadro
              tom="errada"
              titulo={textoMarcada ? 'Por que a sua está errada' : 'Resposta incorreta'}
              aviso={aviso}
              fala={fala}
              texto={textoMarcada}
            />
          ))}
      </div>
      {review && (
        <>
          {!acertou && certa && (
            <Quadro
              tom="certa"
              titulo={textoCerta ? 'Por que esta é a certa' : `Resposta certa: ${certa}`}
              texto={textoCerta}
            />
          )}

          {pergunta}

          {frase && (
            <p className={`flex items-start gap-2 ${leitura} font-semibold text-slate-700 dark:text-slate-200`} aria-live="polite">
              <Marca className="w-5 h-5 shrink-0 mt-0.5 text-teal-700 dark:text-teal-400" aria-hidden="true" />
              <span className="min-w-0">{frase}</span>
            </p>
          )}

          {textoDaQuestao(review.highYieldSummary) && (
            <div
              className={`p-3.5 rounded-2xl border space-y-2 ${leitura} ${quebra} bg-teal-50 dark:bg-[#0a2a2e] border-teal-200 dark:border-teal-800 text-teal-900 dark:text-teal-200`}
            >
              <p className="flex items-center gap-1.5 text-sm font-extrabold">
                <Sparkles className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
                Para lembrar
              </p>
              <p>{parseInline(review.highYieldSummary)}</p>
            </div>
          )}

          {textoDaQuestao(review.generalCommentary) && (
            <div className={`space-y-1 ${quebra} text-slate-900 dark:text-slate-100`}>
              <p className="text-sm font-extrabold">Comentário da questão</p>
              <p className={leitura}>{parseInline(review.generalCommentary)}</p>
            </div>
          )}

          {outras.length > 0 && (
            <div className="space-y-2">
              <button type="button" aria-expanded={aberto} onClick={() => setAberto(!aberto)} className={`${botaoSecundario} w-full`}>
                <ChevronDown className={`w-[18px] h-[18px] shrink-0 ${aberto ? 'rotate-180' : ''}`} aria-hidden="true" />
                <span className="min-w-0">Explicação de {nomeDasOutras}</span>
              </button>
              {aberto &&
                outras.map(({ letra, texto }) => (
                  <div
                    key={letra}
                    className={`p-3.5 rounded-2xl border space-y-2 ${leitura} ${quebra} bg-slate-50 dark:bg-[#131F35] border-slate-300/80 dark:border-[#283C5A] text-slate-800 dark:text-slate-200`}
                  >
                    <p className="text-sm font-extrabold">Alternativa {letra}</p>
                    <Explicacao texto={texto} />
                  </div>
                ))}
            </div>
          )}
        </>
      )}
    </>
  );
};
