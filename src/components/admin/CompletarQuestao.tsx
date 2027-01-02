import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, Loader2 } from 'lucide-react';
import type { Discipline, Theme } from '../../types';
import { questionsRepository } from '../../repositories/QuestionsRepository';
import { StorageService } from '../../services/storage';
import { isConnectionError } from '../../services/connectivity';
import { useServerLoad } from '../../hooks/useServerLoad';
import { getErrorMessage } from '../../utils/errorMessage';
import {
  Digitado,
  ItemQueFalta,
  Versao,
  camposDe,
  faltaParaPublicar,
  mesmaVersao,
  mesmosCampos,
  montarGravacao,
  problemaDaQuestao,
  rotuloDoItem,
  temaDaDisciplina,
  textoPendente,
  versaoDe,
} from '../../utils/faltaNaQuestao';
import { ConnectionNotice } from '../common/ConnectionNotice';
import { parseInline } from '../common/SafeMarkdown';
import {
  botaoDeIcone,
  botaoPrincipal,
  botaoSecundario,
  campo,
  cartao,
  leitura,
  quebra,
  recuoDoCartao,
  rotulo,
  selo,
  textoSuave,
} from '../common/estilos';

// HIGIA-12b — "Completar questão": quem publica vê o que falta num rascunho, preenche, salva e publica.
//
// O que foi digitado e não salvo fica neste aparelho, por conta e por questão, junto com o conteúdo do
// servidor em que nasceu. Nada é gravado se o servidor já não tem esse conteúdo.

const CHAVE = 'completar_questoes';

interface Guardado {
  base: Versao;
  digitado: Digitado;
}

const lerTodos = () => StorageService.getUIState<Record<string, Guardado>>(CHAVE, {});
const ler = (id: string): Guardado | null => lerTodos()[id] ?? null;
function guardar(id: string, guardado: Guardado | null): void {
  const todos = lerTodos();
  if (guardado) todos[id] = guardado;
  else delete todos[id];
  StorageService.setUIState(CHAVE, todos);
}

/** Questões com texto por salvar neste aparelho, desta conta. */
export const idsComTextoPorSalvar = (): Set<string> => new Set(Object.keys(lerTodos()));
export const esquecerTextoGuardado = (id: string): void => guardar(id, null);

/** Por que o servidor não fez, em português e sem o ponto final. */
export function motivoDaRecusa(err: unknown): string {
  if (isConnectionError(err)) return 'sem conexão';
  const code = (err as { code?: unknown } | null)?.code;
  const mensagem = getErrorMessage(err);
  // P0001: as recusas das funções do banco, já em português.
  if (code === 'P0001' || code === 'PGRST202') return mensagem.replace(/\.$/, '');
  if (code === '23514' && mensagem.includes('year')) return 'o ano precisa ficar entre 1980 e 2100';
  return code ? `o servidor não aceitou o pedido (código ${code})` : 'o servidor não respondeu como esperado';
}

// Envio em curso por conta e questão: quem reabre a tela antes da resposta espera por ele, em vez de ler a
// versão velha e depois achar que a questão mudou.
const emCurso = new Map<string, Promise<unknown>>();

interface Tela {
  /** `null`: a questão não existe mais e não há texto para mostrar. */
  base: Versao | null;
  digitado: Digitado;
  mudou: boolean;
  recuperado: boolean;
  excluida: boolean;
}

const SEM_TEXTO: Digitado = { explicacoes: {}, comentario: '', resumo: '', tema: '' };

const chaveDoItem = (item: ItemQueFalta) => (item.tipo === 'explicacao' ? `explicacao-${item.letra}` : item.tipo);

interface CompletarQuestaoProps {
  questionId: string;
  disciplines: Discipline[];
  themes: Theme[];
  onVoltar: () => void;
  /** Publicada por esta tela, ainda aberta. */
  onPublicada: () => void;
  /** O conteúdo no servidor mudou: a lista precisa reler. */
  onAlterada: () => void;
}

export const CompletarQuestao: React.FC<CompletarQuestaoProps> = ({
  questionId,
  disciplines,
  themes,
  onVoltar,
  onPublicada,
  onAlterada,
}) => {
  const [tela, setTela] = useState<Tela | null>(null);
  const [gravando, setGravando] = useState<'salvando' | 'publicando' | null>(null);
  const [salvo, setSalvo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const telaRef = useRef<Tela | null>(null);
  const ocupadoRef = useRef(false);
  const vivoRef = useRef(true);
  const descartarRef = useRef(false);
  const raizRef = useRef<HTMLDivElement>(null);
  const barraRef = useRef<HTMLDivElement>(null);
  const voltarRef = useRef<HTMLButtonElement>(null);
  const origemRef = useRef<HTMLDivElement>(null);
  const acoesRef = useRef<HTMLDivElement>(null);
  const tituloRef = useRef<HTMLHeadingElement>(null);
  const alvos = useRef(new Map<string, HTMLElement>());
  const id = useId();

  const mostrar = (nova: Tela) => {
    telaRef.current = nova;
    setTela(nova);
  };
  const limpa = (base: Versao): Tela => ({ base, digitado: camposDe(base, themes), mudou: false, recuperado: false, excluida: false });
  const porSalvar = (t: Tela) => !!t.base && !mesmosCampos(t.digitado, camposDe(t.base, themes));
  const podeSalvar = (t: Tela) =>
    !!t.base && t.base.status === 'draft' && !t.mudou && !t.excluida && t.digitado.tema !== '' && porSalvar(t);

  useEffect(() => {
    vivoRef.current = true;
    tituloRef.current?.focus({ preventScroll: true });
    return () => {
      vivoRef.current = false;
    };
  }, []);

  // O App embrulha as telas em `overflow-x: hidden`, que desliga o `sticky`. Só enquanto esta tela está
  // aberta, os que a contêm passam a `clip` (mesmo corte, sem virar caixa de rolagem): a barra com "Salvar"
  // fica à vista, abaixo do topo do app.
  useLayoutEffect(() => {
    const mudados: [HTMLElement, string][] = [];
    for (let el = raizRef.current?.parentElement; el; el = el.parentElement) {
      if (getComputedStyle(el).overflowX !== 'hidden') continue;
      mudados.push([el, el.style.overflowX]);
      el.style.overflowX = 'clip';
    }
    return () => mudados.forEach(([el, antes]) => (el.style.overflowX = antes));
  }, []);

  // Com a letra grande no celular a barra não cabe inteira na tela: o título passa para cima e sobe com a
  // página, e ficam presos abaixo do topo do app só "voltar" e os botões.
  useLayoutEffect(() => {
    const barra = barraRef.current;
    if (!barra || typeof ResizeObserver === 'undefined') return;
    const ajustar = () => {
      const voltar = voltarRef.current!;
      const titulo = origemRef.current!;
      const acoes = acoesRef.current!;
      const fimDoTitulo = titulo.offsetTop + titulo.offsetHeight;
      let recuo = 0;
      if (acoes.offsetTop >= fimDoTitulo) {
        const linha = voltar.offsetTop >= fimDoTitulo ? Math.min(voltar.offsetTop, acoes.offsetTop) : acoes.offsetTop;
        recuo = linha - parseFloat(getComputedStyle(barra).paddingTop);
      }
      barra.style.top = recuo > 0 ? `calc(var(--app-header-height, 0px) - ${recuo}px)` : '';
    };
    const observador = new ResizeObserver(ajustar);
    observador.observe(barra);
    return () => observador.disconnect();
  }, []);

  const aplicar = (atual: Awaited<ReturnType<typeof questionsRepository.getQuestion>>) => {
    const descartar = descartarRef.current;
    descartarRef.current = false;
    if (descartar) guardar(questionId, null);
    const guardado = ler(questionId);
    if (!atual) {
      mostrar({ base: null, digitado: SEM_TEXTO, ...guardado, mudou: false, recuperado: false, excluida: true });
      return;
    }
    const versao = versaoDe(atual);
    if (!guardado) {
      // Aberta pelo histórico, já publicada ou sem conserto por aqui: fica na lista.
      if (!descartar && (versao.status !== 'draft' || problemaDaQuestao(versao.options))) onVoltar();
      else mostrar(limpa(versao));
    } else if (!mesmaVersao(guardado.base, versao)) {
      mostrar({ ...guardado, mudou: true, recuperado: false, excluida: false });
    } else if (mesmosCampos(guardado.digitado, camposDe(versao, themes))) {
      guardar(questionId, null);
      mostrar(limpa(versao));
    } else {
      mostrar({ base: versao, digitado: guardado.digitado, mudou: false, recuperado: true, excluida: false });
    }
  };

  const chaveDoEnvio = () => `${StorageService.getActiveUser()}:${questionId}`;

  const { status, reload } = useServerLoad(async () => {
    await emCurso.get(chaveDoEnvio())?.catch(() => undefined);
    try {
      const atual = await questionsRepository.getQuestion(questionId);
      return () => {
        if (vivoRef.current) aplicar(atual);
      };
    } catch (err) {
      // Sem leitura, o que ficou guardado continua à vista (salvar relê o servidor antes de gravar).
      const guardado = ler(questionId);
      if (guardado && !telaRef.current && vivoRef.current) {
        mostrar({ ...guardado, mudou: false, recuperado: false, excluida: false });
      }
      throw err;
    }
  }, questionId);

  const digitar = (mudanca: Partial<Digitado>) => {
    const atual = telaRef.current;
    if (!atual?.base) return;
    descartarRef.current = false;
    setSalvo(false);
    const nova = { ...atual, digitado: { ...atual.digitado, ...mudanca } };
    // Com envio em curso o texto fica guardado mesmo igual ao de antes: depois da resposta ele é outro.
    if (!porSalvar(nova) && !ocupadoRef.current && !nova.mudou && !nova.excluida) {
      guardar(questionId, null);
      nova.recuperado = false;
    } else {
      guardar(questionId, { base: atual.base, digitado: nova.digitado });
    }
    mostrar(nova);
  };

  /** A versão em que a edição nasceu ainda é a do servidor? Se não, avisa na tela. */
  const conferir = async (base: Versao): Promise<'igual' | 'mudou' | 'excluida'> => {
    const atual = await questionsRepository.getQuestion(questionId);
    if (!atual) return 'excluida';
    return mesmaVersao(base, versaoDe(atual)) ? 'igual' : 'mudou';
  };
  const avisar = (conferencia: 'mudou' | 'excluida') =>
    mostrar({ ...telaRef.current!, mudou: conferencia === 'mudou', excluida: conferencia === 'excluida', recuperado: false });

  const salvar = async () => {
    const t = telaRef.current;
    if (ocupadoRef.current || !t?.base || !podeSalvar(t)) return;
    ocupadoRef.current = true;
    setGravando('salvando');
    setErro(null);
    setSalvo(false);
    const velha = t.base;
    const envio = montarGravacao(questionId, velha, t.digitado);
    const tarefa = (async () => {
      const conferencia = await conferir(velha);
      if (conferencia !== 'igual') return conferencia;
      await questionsRepository.updateQuestionDraft(envio);
      // A comparação passa a ser com o que acabou de ser gravado, inclusive para o que se digitou no meio.
      const nova = versaoDe(envio);
      const guardado = ler(questionId);
      if (guardado && mesmaVersao(guardado.base, velha)) {
        const igual = mesmosCampos(guardado.digitado, camposDe(nova, themes));
        guardar(questionId, igual ? null : { base: nova, digitado: guardado.digitado });
      }
      return nova;
    })();
    const chave = chaveDoEnvio();
    emCurso.set(chave, tarefa);
    try {
      const resultado = await tarefa;
      if (resultado === 'mudou' || resultado === 'excluida') {
        avisar(resultado);
      } else {
        mostrar({ ...telaRef.current!, base: resultado, recuperado: false });
        setSalvo(true);
        onAlterada();
      }
    } catch (err) {
      setErro(`Não deu para salvar: ${motivoDaRecusa(err)}. O que você escreveu continua aqui.`);
      if (!porSalvar(telaRef.current!)) guardar(questionId, null);
    } finally {
      emCurso.delete(chave);
      ocupadoRef.current = false;
      setGravando(null);
    }
  };

  const publicar = async () => {
    const t = telaRef.current;
    if (ocupadoRef.current || !t?.base) return;
    ocupadoRef.current = true;
    setGravando('publicando');
    setErro(null);
    setSalvo(false);
    try {
      const conferencia = await conferir(t.base);
      if (conferencia !== 'igual') {
        avisar(conferencia);
        return;
      }
      await questionsRepository.publishQuestion(questionId);
      guardar(questionId, null);
      if (vivoRef.current) onPublicada();
      else onAlterada();
    } catch (err) {
      setErro(`Não publicada: ${motivoDaRecusa(err)}`);
    } finally {
      ocupadoRef.current = false;
      setGravando(null);
    }
  };

  const descartarRecuperado = () => {
    const t = telaRef.current;
    if (!t?.base) return;
    guardar(questionId, null);
    mostrar(limpa(t.base));
  };

  const verVersaoAtual = () => {
    descartarRef.current = true;
    setErro(null);
    setSalvo(false);
    void reload();
  };

  const voltar = () => {
    if (telaRef.current?.excluida) guardar(questionId, null);
    onVoltar();
  };

  const registrar = (chave: string) => (el: HTMLElement | null) => {
    if (el) alvos.current.set(chave, el);
    else alvos.current.delete(chave);
  };
  const irPara = (item: ItemQueFalta) => {
    const alvo = alvos.current.get(chaveDoItem(item));
    alvo?.focus({ preventScroll: true });
    alvo?.scrollIntoView?.({ block: 'center' });
  };

  const base = tela?.base ?? null;
  const digitado = tela?.digitado ?? SEM_TEXTO;
  const rascunho = base?.status === 'draft';
  const falta = base
    ? faltaParaPublicar(
        {
          options: base.options.map((o) => ({ ...o, explanation: digitado.explicacoes[o.letter] ?? '' })),
          generalCommentary: digitado.comentario,
          highYieldSummary: digitado.resumo,
          disciplineId: base.disciplineId,
          themeId: digitado.tema || base.themeId,
        },
        themes
      )
    : [];
  const alterado = !!tela && porSalvar(tela);
  const interrompida = !!tela && (tela.mudou || tela.excluida);
  const podePublicar = rascunho && !interrompida && !alterado && falta.length === 0 && gravando !== 'salvando';
  const temaErrado = !!base && rascunho && !temaDaDisciplina(base, themes);
  const disciplina = disciplines.find((d) => d.id === base?.disciplineId)?.name ?? '';
  const temasDaDisciplina = themes.filter((t) => t.disciplineId === base?.disciplineId);
  const origem = base ? [base.institution, base.year ? `(${base.year})` : ''].filter(Boolean).join(' ') : '';

  const caixaDeTexto = (valor: string) =>
    `${campo} py-3 leading-relaxed ${rascunho && textoPendente(valor) ? 'border-dashed border-amber-600 dark:border-amber-500' : ''}`;
  const aviso = `rounded-xl border px-3 py-2 ${leitura} ${quebra}`;
  const alerta = `${aviso} border-amber-600 bg-amber-50 text-amber-900 dark:border-amber-600 dark:bg-amber-950 dark:text-amber-100`;

  return (
    <div ref={raizRef} id="completar-questao" className="@container space-y-4">
      <div ref={barraRef} className="sticky top-[var(--app-header-height,0px)] z-20 -mt-4 sm:-mt-6 lg:-mt-8 -mx-4 sm:-mx-6 lg:-mx-8 px-4 sm:px-6 lg:px-8 py-2 bg-white dark:bg-[#0B1220] border-b border-slate-200 dark:border-[#243452]">
        <div className="max-w-4xl mx-auto space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              ref={voltarRef}
              type="button"
              onClick={voltar}
              aria-label="Voltar à lista"
              title="Voltar à lista"
              className={`${botaoDeIcone} border border-slate-300 dark:border-[#243452]`}
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div ref={origemRef} className="min-w-0 flex-1 basis-32 @max-[15rem]:order-first @max-[15rem]:basis-full">
              <h1 ref={tituloRef} tabIndex={-1} className={`text-base font-bold text-slate-900 dark:text-white focus:outline-hidden ${quebra}`}>
                Completar questão
              </h1>
              {origem && <div className={`text-sm ${textoSuave} ${quebra}`}>{origem}</div>}
            </div>
            <div ref={acoesRef} className="ml-auto flex flex-wrap items-center justify-end gap-2 @max-[15rem]:flex-1 @max-[15rem]:min-w-0">
              {podePublicar && (
                <button type="button" onClick={publicar} disabled={gravando !== null} className={botaoSecundario}>
                  {gravando === 'publicando' && <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
                  Publicar
                </button>
              )}
              <button type="button" onClick={salvar} disabled={!tela || !podeSalvar(tela) || gravando !== null} className={botaoPrincipal}>
                {gravando === 'salvando' && <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
                Salvar
              </button>
            </div>
          </div>
          <div role="status">
            {salvo && <div className={`${leitura} font-bold text-teal-800 dark:text-teal-300`}>Salvo.</div>}
          </div>
          {erro && (
            <div role="alert" className={alerta}>
              {erro}
            </div>
          )}
          {tela?.mudou && (
            <div role="alert" className={`${alerta} flex flex-wrap items-center gap-2`}>
              <span className="flex-1 min-w-0 basis-56">Esta questão mudou desde que você abriu. Nada foi salvo.</span>
              <button type="button" onClick={verVersaoAtual} className={botaoSecundario}>
                Ver a versão atual
              </button>
            </div>
          )}
          {tela?.excluida && (
            <div role="alert" className={`${alerta} flex flex-wrap items-center gap-2`}>
              <span className="flex-1 min-w-0 basis-56">Esta questão não existe mais.</span>
              <button type="button" onClick={voltar} className={botaoSecundario}>
                Voltar à lista
              </button>
            </div>
          )}
        </div>
      </div>

      {/* A folga do fim fica aqui: como `padding` da raiz, o fim da página empurrava a barra para cima. */}
      <div className="max-w-4xl mx-auto space-y-4 pb-24">
        <ConnectionNotice status={status} />
        {!tela && status === 'ok' && (
          <div role="status" className="flex justify-center py-10">
            <Loader2 className="w-6 h-6 animate-spin motion-reduce:animate-none text-teal-700 dark:text-teal-400" aria-hidden="true" />
            <span className="sr-only">Carregando</span>
          </div>
        )}

        {tela?.recuperado && (
          <div className={`${alerta} flex flex-wrap items-center gap-2`}>
            <span className="flex-1 min-w-0 basis-56">Recuperamos o que você não tinha salvado.</span>
            <button type="button" onClick={descartarRecuperado} className={botaoSecundario}>
              Descartar
            </button>
          </div>
        )}

        {base && rascunho && !tela?.excluida && (falta.length > 0 || !tela?.mudou) && (
          <section
            className={`rounded-3xl border ${recuoDoCartao} space-y-3 ${
              falta.length > 0
                ? 'border-amber-600 bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-100'
                : 'border-teal-700 bg-teal-50 text-teal-900 dark:border-teal-500 dark:bg-teal-950 dark:text-teal-100'
            }`}
          >
            <div role="status">
              <h2 className={`text-base font-bold ${quebra}`}>
                {falta.length > 0
                  ? `Falta para publicar: ${falta.length}`
                  : alterado
                    ? 'Nada falta. Salve para poder publicar.'
                    : 'Questão completa.'}
              </h2>
            </div>
            {falta.length > 0 && (
              <>
                <div className="flex flex-wrap gap-2">
                  {falta.map((item) => (
                    <button key={chaveDoItem(item)} type="button" onClick={() => irPara(item)} className={botaoSecundario}>
                      {rotuloDoItem(item)}
                    </button>
                  ))}
                </div>
                <p className={`${leitura} ${quebra}`}>Quando nada faltar, aparece "Publicar".</p>
              </>
            )}
          </section>
        )}

        {temaErrado && (
          <section className={`${cartao} ${recuoDoCartao} space-y-2`}>
            {temasDaDisciplina.length === 0 ? (
              <p ref={registrar('tema')} tabIndex={-1} className={`${leitura} ${quebra} text-slate-900 dark:text-slate-100`}>
                {disciplina} ainda não tem nenhum tema, então não dá para salvar esta questão.
              </p>
            ) : (
              <>
                <p className={`${leitura} ${quebra} text-slate-900 dark:text-slate-100`}>
                  O tema desta questão é de outra disciplina. Escolha um tema de {disciplina} para poder salvar.
                </p>
                <label htmlFor={`${id}-tema`} className={`${rotulo} block text-slate-900 dark:text-slate-100`}>
                  Tema
                </label>
                <select
                  id={`${id}-tema`}
                  ref={registrar('tema')}
                  value={digitado.tema}
                  onChange={(e) => digitar({ tema: e.target.value })}
                  className={campo}
                >
                  <option value="">Escolha o tema</option>
                  {temasDaDisciplina.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </>
            )}
          </section>
        )}

        {base && (
          <section className={`${cartao} ${recuoDoCartao} space-y-5 text-slate-900 dark:text-slate-100`}>
            {!rascunho && (
              <span className={`${selo} inline-block rounded-lg border border-slate-500 px-2 py-1`}>
                {base.status === 'published' ? 'publicada' : 'arquivada'}
              </span>
            )}
            {base.clinicalVignette && (
              <div className={`${leitura} ${quebra} font-serif-reading whitespace-pre-line`}>{parseInline(base.clinicalVignette)}</div>
            )}
            <p className={`${leitura} ${quebra} font-bold whitespace-pre-line`}>{parseInline(base.questionStem)}</p>

            {base.options.map((o) => (
              <div key={o.letter} className="space-y-1.5">
                <div className={`${rotulo} ${o.isCorrect ? 'text-emerald-800 dark:text-emerald-300' : ''}`}>
                  {o.isCorrect ? `${o.letter} · gabarito` : o.letter}
                </div>
                <p id={`${id}-alternativa-${o.letter}`} className={`${leitura} ${quebra}`}>
                  {parseInline(o.text)}
                </p>
                <textarea
                  ref={registrar(`explicacao-${o.letter}`)}
                  aria-label={`Explicação da alternativa ${o.letter}`}
                  aria-describedby={`${id}-alternativa-${o.letter}`}
                  rows={3}
                  readOnly={!rascunho}
                  value={digitado.explicacoes[o.letter] ?? ''}
                  onChange={(e) => digitar({ explicacoes: { ...telaRef.current!.digitado.explicacoes, [o.letter]: e.target.value } })}
                  placeholder={o.isCorrect ? 'Por que está certa?' : 'Por que está errada?'}
                  className={caixaDeTexto(digitado.explicacoes[o.letter] ?? '')}
                />
              </div>
            ))}

            <div className="space-y-1.5">
              <label htmlFor={`${id}-comentario`} className={`${rotulo} block`}>
                Comentário da questão
              </label>
              <textarea
                id={`${id}-comentario`}
                ref={registrar('comentario')}
                rows={4}
                readOnly={!rascunho}
                value={digitado.comentario}
                onChange={(e) => digitar({ comentario: e.target.value })}
                placeholder="Escreva o comentário"
                className={caixaDeTexto(digitado.comentario)}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={`${id}-resumo`} className={`${rotulo} block`}>
                Para lembrar
              </label>
              <textarea
                id={`${id}-resumo`}
                ref={registrar('resumo')}
                rows={2}
                readOnly={!rascunho}
                value={digitado.resumo}
                onChange={(e) => digitar({ resumo: e.target.value })}
                placeholder="Uma frase curta"
                className={caixaDeTexto(digitado.resumo)}
              />
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
