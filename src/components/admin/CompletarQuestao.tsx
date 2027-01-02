import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, Loader2 } from 'lucide-react';
import type { Discipline, Theme } from '../../types';
import { questionsRepository } from '../../repositories/QuestionsRepository';
import { StorageService } from '../../services/storage';
import { isConnectionError } from '../../services/connectivity';
import { useServerLoad } from '../../hooks/useServerLoad';
import { getErrorMessage } from '../../utils/errorMessage';
import {
  Alterado,
  Digitado,
  ItemQueFalta,
  Versao,
  alteradoDe,
  camposDe,
  faltaParaPublicar,
  impressaoDe,
  mesmosCampos,
  montarGravacao,
  problemaDaQuestao,
  rotuloDoItem,
  sobrepor,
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
// O que foi digitado e não salvo fica neste aparelho, por conta e por questão: só os campos mudados e a
// impressão da versão do servidor em que nasceram — nem a questão nem o gabarito, porque fica no aparelho
// depois de sair da conta. Nada é gravado se o servidor já não tem aquela versão.
//
// Cada tela que escreve tem o seu lugar (`autor`), para uma aba não apagar nem trocar de versão o texto da
// outra. Uma tela só mexe no que ela escreveu e no que mostrou e ninguém mudou desde então.

const CHAVE = 'completar_questoes';

interface Guardado {
  impressao: string;
  digitado: Alterado;
  quando: number;
}
type DaQuestao = Record<string, Guardado>;

const lerTodos = () => StorageService.getUIState<Record<string, DaQuestao>>(CHAVE, {});
const ler = (id: string): DaQuestao => lerTodos()[id] ?? {};
function guardar(id: string, autor: string, texto: { impressao: string; digitado: Alterado } | null): void {
  const todos = lerTodos();
  const daQuestao = todos[id] ?? {};
  // Sempre maior que o anterior, para "o mais recente" não empatar.
  const quando = Math.max(Date.now(), ...Object.values(daQuestao).map((g) => g.quando + 1));
  if (texto) daQuestao[autor] = { ...texto, quando };
  else delete daQuestao[autor];
  if (Object.keys(daQuestao).length > 0) todos[id] = daQuestao;
  else delete todos[id];
  StorageService.setUIState(CHAVE, todos);
}

/** Questões com texto por salvar neste aparelho, desta conta. */
export const idsComTextoPorSalvar = (): Set<string> => new Set(Object.keys(lerTodos()));
export function esquecerTextoGuardado(id: string): void {
  const todos = lerTodos();
  delete todos[id];
  StorageService.setUIState(CHAVE, todos);
}

/** A entrada que a tela mostrou sem ter escrito, como estava. */
interface Lido {
  autor: string;
  retrato: string;
}
function apagarSeIgual(id: string, lido: Lido | null): void {
  if (lido && JSON.stringify(ler(id)[lido.autor]) === lido.retrato) guardar(id, lido.autor, null);
}

// Qual texto a tela mostrava, para recarregar a página trazer o mesmo.
const textoNoHistorico = (): string | undefined => window.history.state?.texto;
function anotarNoHistorico(id: string, autor: string): void {
  const estado = window.history.state;
  if (estado?.completarQuestao === id && estado.texto !== autor) window.history.replaceState({ ...estado, texto: autor }, '');
}

/** Sem a leitura do servidor (sem rede ao abrir, questão excluída): só os campos digitados, sem a questão. */
const soODigitado = (alterado: Alterado): Versao => ({
  status: 'draft',
  disciplineId: '',
  themeId: '',
  cycle: 'internato_residencia',
  difficulty: 'medio',
  institution: '',
  year: 0,
  clinicalVignette: '',
  questionStem: '',
  tags: [],
  generalCommentary: '',
  highYieldSummary: '',
  options: Object.keys(alterado.explicacoes ?? {})
    .sort()
    .map((letter) => ({ letter: letter as Versao['options'][number]['letter'], text: '', isCorrect: false, explanation: '' })),
});

/** Por que o servidor não fez, em português e sem o ponto final. */
export function motivoDaRecusa(err: unknown): string {
  if (isConnectionError(err)) return 'sem conexão';
  const code = (err as { code?: unknown } | null)?.code;
  const mensagem = getErrorMessage(err);
  // P0001: as recusas das funções do banco, já em português.
  // Algumas citam o nome da coluna ou da tabela: essas saem nas palavras da tela.
  if (code === 'P0001' || code === 'PGRST202') {
    if (mensagem.includes('general_commentary')) return 'o comentário não pode ficar vazio';
    if (mensagem.includes('high_yield_summary')) return 'o "Para lembrar" não pode ficar vazio';
    if (/question_(option|answer)_keys/.test(mensagem)) return 'a questão está com dados incompletos no banco';
    if (!/[a-z]_[a-z]/.test(mensagem)) return mensagem.replace(/\.$/, '');
  }
  if (code === '23514' && mensagem.includes('year')) return 'o ano precisa ficar entre 1980 e 2100';
  return code ? `o servidor não aceitou o pedido (código ${code})` : 'o servidor não respondeu como esperado';
}

// Envio ou publicação em curso, por conta e questão: quem reabre a tela antes da resposta espera por ele, em
// vez de ler a versão velha e depois achar que a questão mudou.
const emCurso = new Map<string, Promise<unknown>>();

interface Tela {
  /** `null`: a questão não existe mais e não há texto para mostrar. */
  base: Versao | null;
  /** A versão do servidor em que a edição nasceu; `mudou` quando já não é a de `base`. */
  impressao: string;
  digitado: Digitado;
  mudou: boolean;
  recuperado: boolean;
  excluida: boolean;
  /** `base` não veio do servidor: só há o digitado. */
  parcial: boolean;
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
  const publicandoRef = useRef(false);
  const autorRef = useRef<string | null>(null);
  autorRef.current ??= crypto.randomUUID();
  const meu = autorRef.current;
  const lidoRef = useRef<Lido | null>(null);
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
  const limpa = (base: Versao): Tela => ({
    base,
    impressao: impressaoDe(base),
    digitado: camposDe(base, themes),
    mudou: false,
    recuperado: false,
    excluida: false,
    parcial: false,
  });
  const porSalvar = (t: Tela) => !!t.base && !mesmosCampos(t.digitado, camposDe(t.base, themes));
  const podeSalvar = (t: Tela) =>
    !!t.base && !t.mudou && !t.excluida && porSalvar(t) && (t.parcial || (t.base.status === 'draft' && t.digitado.tema !== ''));

  // O que esta tela mostra: o que ela escreveu; senão, o que já mostrava; senão, o mais recente.
  const escolher = (): [string, Guardado] | null => {
    const todos = ler(questionId);
    const preferido = [meu, lidoRef.current?.autor, textoNoHistorico()].find((autor) => autor && todos[autor]);
    if (preferido) return [preferido, todos[preferido]];
    return Object.entries(todos).sort((a, b) => b[1].quando - a[1].quando)[0] ?? null;
  };
  const anotarLido = (autor: string, guardado: Guardado) => {
    lidoRef.current = autor === meu ? null : { autor, retrato: JSON.stringify(guardado) };
    anotarNoHistorico(questionId, autor);
  };
  const escrever = (impressao: string, digitado: Alterado) => {
    guardar(questionId, meu, { impressao, digitado });
    // O texto que a tela mostrava passa a ser o dela.
    apagarSeIgual(questionId, lidoRef.current);
    lidoRef.current = null;
    anotarNoHistorico(questionId, meu);
  };
  /** Apaga o que está na tela; o texto de outra aba fica. */
  const esquecer = () => {
    guardar(questionId, meu, null);
    apagarSeIgual(questionId, lidoRef.current);
    lidoRef.current = null;
  };
  const semServidor = (guardado: Guardado, excluida: boolean): Tela => {
    const base = soODigitado(guardado.digitado);
    const digitado = sobrepor(camposDe(base, themes), guardado.digitado);
    return { base, impressao: guardado.impressao, digitado, mudou: false, recuperado: false, excluida, parcial: true };
  };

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
      // Só quando "voltar" desceu para baixo do título (o arranjo da tela estreita com letra grande).
      const recuo =
        voltar.offsetTop >= titulo.offsetTop + titulo.offsetHeight
          ? Math.min(voltar.offsetTop, acoes.offsetTop) - parseFloat(getComputedStyle(barra).paddingTop)
          : 0;
      barra.style.top = recuo > 0 ? `calc(var(--app-header-height, 0px) - ${recuo}px)` : '';
    };
    const observador = new ResizeObserver(ajustar);
    observador.observe(barra);
    return () => observador.disconnect();
  }, []);

  const aplicar = (atual: Awaited<ReturnType<typeof questionsRepository.getQuestion>>) => {
    const descartar = descartarRef.current;
    descartarRef.current = false;
    if (descartar) esquecer();
    const versao = atual && versaoDe(atual);
    let achado = descartar ? null : escolher();
    // Texto que já é igual ao do servidor some, e o próximo guardado (de outra aba) é olhado no lugar dele.
    while (versao && achado) {
      const [autor, { impressao, digitado }] = achado;
      const doServidor = camposDe(versao, themes);
      if (impressao !== impressaoDe(versao) || !mesmosCampos(sobrepor(doServidor, digitado), doServidor)) break;
      anotarLido(autor, achado[1]);
      esquecer();
      achado = escolher();
    }
    if (achado) anotarLido(...achado);
    const guardado = achado?.[1];
    if (!versao) {
      mostrar(
        guardado
          ? semServidor(guardado, true)
          : { base: null, impressao: '', digitado: SEM_TEXTO, mudou: false, recuperado: false, excluida: true, parcial: true }
      );
    } else if (!guardado) {
      // Aberta pelo histórico, já publicada ou sem conserto por aqui: fica na lista.
      if (!descartar && (versao.status !== 'draft' || problemaDaQuestao(versao.options))) onVoltar();
      else mostrar(limpa(versao));
    } else {
      const digitado = sobrepor(camposDe(versao, themes), guardado.digitado);
      if (guardado.impressao !== impressaoDe(versao)) {
        mostrar({ ...limpa(versao), impressao: guardado.impressao, digitado, mudou: true });
      } else {
        mostrar({ ...limpa(versao), digitado, recuperado: true });
      }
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
      // Sem leitura, o que ficou guardado continua à vista, só para ler.
      const achado = escolher();
      if (achado && !telaRef.current && vivoRef.current) {
        anotarLido(...achado);
        mostrar(semServidor(achado[1], false));
      }
      throw err;
    }
  }, questionId);

  const digitar = (mudanca: Partial<Digitado>) => {
    const atual = telaRef.current;
    // Publicando, os campos estão só para leitura: o que entrasse aqui não iria ao ar.
    if (!atual?.base || atual.parcial || publicandoRef.current) return;
    descartarRef.current = false;
    setSalvo(false);
    const nova = { ...atual, digitado: { ...atual.digitado, ...mudanca } };
    // Com envio em curso o texto fica guardado mesmo igual ao de antes: depois da resposta ele é outro.
    if (!porSalvar(nova) && !ocupadoRef.current && !nova.mudou && !nova.excluida) {
      esquecer();
      nova.recuperado = false;
    } else {
      escrever(atual.impressao, alteradoDe(nova.digitado, camposDe(atual.base, themes)));
    }
    mostrar(nova);
  };

  /** A versão em que a edição nasceu ainda é a do servidor? Se não, avisa na tela. */
  const conferir = async (impressao: string): Promise<'igual' | 'mudou' | 'excluida'> => {
    const atual = await questionsRepository.getQuestion(questionId);
    if (!atual) return 'excluida';
    return impressaoDe(versaoDe(atual)) === impressao ? 'igual' : 'mudou';
  };
  const avisar = (conferencia: 'mudou' | 'excluida') =>
    mostrar({ ...telaRef.current!, mudou: conferencia === 'mudou', excluida: conferencia === 'excluida', recuperado: false });

  const naFila = async <T,>(tarefa: Promise<T>): Promise<T> => {
    const chave = chaveDoEnvio();
    emCurso.set(chave, tarefa);
    try {
      return await tarefa;
    } finally {
      emCurso.delete(chave);
    }
  };

  const salvar = async () => {
    let t = telaRef.current;
    if (ocupadoRef.current || !t?.base || !podeSalvar(t)) return;
    ocupadoRef.current = true;
    setGravando('salvando');
    setErro(null);
    setSalvo(false);
    try {
      if (t.parcial) {
        // A tela ainda não tem a questão: primeiro ela, e com ela o aviso, se for o caso.
        aplicar(await questionsRepository.getQuestion(questionId));
        t = telaRef.current;
        if (!t?.base || t.parcial || !podeSalvar(t)) return;
      }
      const velha = t.base!;
      const impressao = t.impressao;
      const envio = montarGravacao(questionId, velha, t.digitado);
      const lido = lidoRef.current;
      const resultado = await naFila(
        (async () => {
          const conferencia = await conferir(impressao);
          if (conferencia !== 'igual') return conferencia;
          await questionsRepository.updateQuestionDraft(envio);
          // A comparação passa a ser com o que acabou de ser gravado, inclusive para o que se digitou no meio.
          const nova = versaoDe(envio);
          const escrito = ler(questionId)[meu];
          if (escrito?.impressao === impressao) {
            const resta = alteradoDe(sobrepor(camposDe(velha, themes), escrito.digitado), camposDe(nova, themes));
            guardar(questionId, meu, Object.keys(resta).length > 0 ? { impressao: impressaoDe(nova), digitado: resta } : null);
          }
          apagarSeIgual(questionId, lido);
          return nova;
        })()
      );
      if (resultado === 'mudou' || resultado === 'excluida') {
        avisar(resultado);
      } else {
        lidoRef.current = null;
        mostrar({ ...telaRef.current!, base: resultado, impressao: impressaoDe(resultado), recuperado: false });
        setSalvo(true);
        onAlterada();
      }
    } catch (err) {
      setErro(`Não deu para salvar: ${motivoDaRecusa(err)}. O que você escreveu continua aqui.`);
      if (!telaRef.current!.parcial && !porSalvar(telaRef.current!)) esquecer();
    } finally {
      ocupadoRef.current = false;
      setGravando(null);
    }
  };

  const publicar = async () => {
    const t = telaRef.current;
    if (ocupadoRef.current || !t?.base || t.parcial) return;
    ocupadoRef.current = true;
    publicandoRef.current = true;
    setGravando('publicando');
    setErro(null);
    setSalvo(false);
    const { base, impressao } = t;
    try {
      const resultado = await naFila(
        (async () => {
          const conferencia = await conferir(impressao);
          if (conferencia !== 'igual') return conferencia;
          await questionsRepository.publishQuestion(questionId);
          // Só some o texto guardado que é igual ao que foi ao ar.
          const publicado = camposDe(base, themes);
          for (const [autor, g] of Object.entries(ler(questionId))) {
            if (mesmosCampos(sobrepor(publicado, g.digitado), publicado)) guardar(questionId, autor, null);
          }
          return 'publicada' as const;
        })()
      );
      if (resultado !== 'publicada') avisar(resultado);
      else if (vivoRef.current) onPublicada();
      else onAlterada();
    } catch (err) {
      setErro(`Não publicada: ${motivoDaRecusa(err)}`);
    } finally {
      ocupadoRef.current = false;
      publicandoRef.current = false;
      setGravando(null);
    }
  };

  const descartarRecuperado = () => {
    const t = telaRef.current;
    if (!t?.base) return;
    esquecer();
    mostrar(limpa(t.base));
  };

  const verVersaoAtual = () => {
    descartarRef.current = true;
    setErro(null);
    setSalvo(false);
    void reload();
  };

  const voltar = () => {
    if (telaRef.current?.excluida) esquecerTextoGuardado(questionId);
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
  const parcial = !!tela?.parcial;
  const falta = base && !parcial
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
  const podePublicar = rascunho && !parcial && !interrompida && !alterado && falta.length === 0 && gravando !== 'salvando';
  const temaErrado = !!base && rascunho && !parcial && !temaDaDisciplina(base, themes);
  const soLeitura = !rascunho || parcial || gravando === 'publicando';
  const disciplina = disciplines.find((d) => d.id === base?.disciplineId)?.name ?? '';
  const temasDaDisciplina = themes.filter((t) => t.disciplineId === base?.disciplineId);
  const origem = base ? [base.institution, base.year ? `(${base.year})` : ''].filter(Boolean).join(' ') : '';

  // O âmbar entra no lugar do cinza do campo comum: com as duas classes de cor, vencia o cinza.
  const caixaDeTexto = (valor: string) =>
    `${
      rascunho && textoPendente(valor)
        ? campo.replace('border-slate-500', 'border-dashed border-amber-600 dark:border-amber-500')
        : campo
    } py-3 leading-relaxed`;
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

        {base && rascunho && !parcial && !tela?.excluida && (falta.length > 0 || !tela?.mudou) && (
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
                  readOnly={soLeitura}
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
                readOnly={soLeitura}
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
                readOnly={soLeitura}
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
