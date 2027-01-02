import React, { useState, useEffect, useCallback, useMemo, useRef, Suspense } from 'react';
import {
  ShieldAlert,
} from 'lucide-react';
import {
  SimuladoConfig,
  ThemeMode,
  MigrationSummary,
  Question,
  QuestionAnswerRecord,
  QuestionAttemptSummary,
  LastReadingSession,
} from './types';
import { StorageService } from './services/storage';
import { registerSyncHandlers } from './services/syncHandlers';
import * as syncQueueDebug from './services/syncQueue';
import { supabase as supabaseDebugClient } from './lib/supabaseClient';
import { notesRepository } from './repositories/NotesRepository';
import { bookmarksRepository } from './repositories/BookmarksRepository';
import { readingProgressRepository } from './repositories/ReadingProgressRepository';
import { errorNotebookRepository } from './repositories/ErrorNotebookRepository';
import { simuladosRepository } from './repositories/SimuladosRepository';
import { feedbackRepository } from './repositories/FeedbackRepository';
import { questionReactionsRepository } from './repositories/QuestionReactionsRepository';
import { buildSimuladoSelection, SimuladoSelectionResult } from './services/simuladoSelection';
import {
  respostasDasQuestoes,
  soQuestoesDeResidencia,
  TEXTO_SEM_QUESTOES_DE_RESIDENCIA,
} from './utils/questoesDeResidencia';
import { questionMatchesMaterialScope } from './utils/questionMaterials';
import { esquecerRolagem } from './hooks/useScrollMemory';
import { jaEntrouNestaAba, marcarEntradaNestaAba } from './utils/navEntrada';
import type { SimuladoExitGuard } from './components/questions/SimuladoSession';
import { MATERIAIS_NA_TELA } from './config/materiaisNaTela';

registerSyncHandlers();

// ============================================================================
// Ponte de depuração SÓ PARA TESTE (Prompt 07-C2, ampliada no 07-E2), nunca
// no bundle de produção: `import.meta.env.DEV` é `false` em `vite build` e o
// bloco inteiro é eliminado por tree-shaking (confirmado com `npm run build`
// — a string "__syncDebug" não aparece no bundle publicado). Permite a
// testes reais de navegador (Playwright/Chromium) ler o estado real da fila
// (`localStorage`/`syncQueue`), forçar condições de erro determinísticas e
// chamar os repositórios das categorias 3-9 (`notesRepository` etc.,
// ampliado no 07-F2 com `feedbackRepository`/`questionReactionsRepository`
// para testar a RPC `submit_feedback`) do MESMO jeito que os componentes
// React fazem — ainda é o caminho client-side
// real (grava local -> enfileira -> handler -> RPC), só disparado pelo
// console em vez de um clique, para cenários de concorrência entre
// dispositivos que não têm como ser exercitados clicando um botão só (ex.:
// duas edições offline da mesma nota). Nunca usado por código de produção —
// só por scripts de teste externos ao repositório.
// ============================================================================
if (import.meta.env.DEV) {
  (window as unknown as { __syncDebug?: unknown }).__syncDebug = {
    ...syncQueueDebug,
    supabase: supabaseDebugClient,
    notesRepository,
    bookmarksRepository,
    readingProgressRepository,
    errorNotebookRepository,
    simuladosRepository,
    feedbackRepository,
    questionReactionsRepository,
    storage: StorageService,
  };
}
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { LoadingScreen } from './components/common/LoadingScreen';
import { LoginView } from './components/auth/LoginView';
import { EmailVerificationScreen } from './components/auth/EmailVerificationScreen';
import { MigrateDataModal } from './components/auth/MigrateDataModal';
import { AwaitingApprovalView } from './components/auth/AwaitingApprovalView';
import { SetNewPasswordView } from './components/auth/SetNewPasswordView';
import { ProfileRefreshNotice } from './components/auth/ProfileRefreshNotice';
import { BlockedAccountView } from './components/auth/BlockedAccountView';
import { FeedbackModal } from './components/feedback/FeedbackModal';

// Header & Navigation
import { Header } from './components/Header';
import { MobileBottomNav } from './components/navigation/MobileBottomNav';
import { GlobalSearchModal } from './components/GlobalSearchModal';

// Views
import { DashboardView } from './components/dashboard/DashboardView';
import { IntegratedCadernoErros } from './components/dashboard/IntegratedCadernoErros';
import { CreateSimuladoModal } from './components/questions/CreateSimuladoModal';
import { TestarOQueLiModal } from './components/testar/TestarOQueLiModal';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { ConnectionNotice } from './components/common/ConnectionNotice';
import { useAppData } from './hooks/useAppData';
import { lazyWithReload } from './lib/lazyWithReload';

// Telas carregadas sob demanda: o bundle inicial leva só o painel. O CMS
// (com o parser YAML do importador) nunca é baixado por quem não é admin.
const CompendiumView = lazyWithReload(() => import('./components/compendium/CompendiumView').then((m) => ({ default: m.CompendiumView })));
const CompendiumReader = lazyWithReload(() => import('./components/compendium/CompendiumReader').then((m) => ({ default: m.CompendiumReader })));
const QuestionsView = lazyWithReload(() => import('./components/questions/QuestionsView').then((m) => ({ default: m.QuestionsView })));
const SimuladoSession = lazyWithReload(() => import('./components/questions/SimuladoSession').then((m) => ({ default: m.SimuladoSession })));
const RefazerQuestao = lazyWithReload(() => import('./components/revisao/RefazerQuestao').then((m) => ({ default: m.RefazerQuestao })));
const RevisaoDoDia = lazyWithReload(() => import('./components/revisao/RevisaoDoDia').then((m) => ({ default: m.RevisaoDoDia })));
const SimuladosView = lazyWithReload(() => import('./components/simulados/SimuladosView').then((m) => ({ default: m.SimuladosView })));
const AdminCMSView = lazyWithReload(() => import('./components/admin/AdminCMSView').then((m) => ({ default: m.AdminCMSView })));
// 44-D: "Como escrever um material" traz o padrão e os prompts como texto do
// build; fica fora do bundle inicial.
const EnviarMaterialView = lazyWithReload(() => import('./components/material/EnviarMaterialView').then((m) => ({ default: m.EnviarMaterialView })));
const ComoEscreverQuestoesView = lazyWithReload(() => import('./components/material/ComoEscreverQuestoesView').then((m) => ({ default: m.ComoEscreverQuestoesView })));
const ComoEscreverMaterialView = lazyWithReload(() => import('./components/material/ComoEscreverMaterialView').then((m) => ({ default: m.ComoEscreverMaterialView })));

// Views que podem ser restauradas depois de um reload (Prompt 22-A). É uma
// lista de PERMISSÃO: qualquer outro valor salvo (inclusive um valor futuro
// ainda não conhecido, ou lixo gravado por outra versão) cai no Início.
// Sessões efêmeras ficam deliberadamente de fora — 'simulado-session' e
// 'compendium-reader' dependem de estado em memória (seleção sorteada,
// compêndio ativo) que não sobrevive ao reload; restaurá-las abriria uma tela
// sem o conteúdo correspondente. 'flashcards' e 'thematic-study' saíram do app
// (CORTE-1, D-14): um link ou estado salvo que aponte para elas cai no Início.
//
// 'dashboard' é o Início, a tela de entrada (PAINEL-2, D-14). A restauração
// acima vale para o RELOAD: a abertura nova da aba (sem link direto) entra pelo
// Início, ver a restauração de navegação abaixo. 'today' ("Hoje") e 'desempenho'
// ("Meu desempenho") deixaram de ser telas: link ou estado salvo delas vira o Início.
const VIEW_INICIAL = 'dashboard';
// Refazer às cegas uma questão do caderno (HIGIA-11a) ou as de hoje (HIGIA-11b). Efêmera, como o simulado:
// recarregar abre o Início.
const VIEW_REFAZER = 'refazer-questao';
// D-18 (QUEST-1): sem materiais na tela, a Biblioteca, a leitura e "Como escrever um material" também viram o Início.
const VIEWS_DE_MATERIAL: readonly string[] = ['compendiums', 'compendium-reader', 'como-escrever-material'];
const VIEWS_QUE_VIRARAM_O_INICIO: readonly string[] = [
  'today',
  'desempenho',
  ...(MATERIAIS_NA_TELA ? [] : VIEWS_DE_MATERIAL),
];
const PERSISTED_VIEWS = [
  'dashboard',
  'compendiums',
  'questions',
  'simulados',
  'errors',
  'como-escrever-material',
  'como-escrever-questoes',
  'enviar-material',
  'admin',
] as const;

// P6 (03/10): só o dono (admin) envia material e questões. As telas de envio, e as de "como escrever"
// que levam a elas, não existem para quem não é admin; o banco recusa o envio de qualquer forma (RLS).
const VIEWS_DE_ENVIO: readonly string[] = ['como-escrever-material', 'como-escrever-questoes', 'enviar-material'];

/** Nome de tela vindo de fora (link, estado salvo): as telas aposentadas viram o Início. */
function viewConhecida(view: string): string {
  return VIEWS_QUE_VIRARAM_O_INICIO.includes(view) ? VIEW_INICIAL : view;
}

function viewFromHash(): string {
  return viewConhecida(window.location.hash.replace(/^#\/?/, ''));
}

function AuthenticatedApp() {
  const { user, profile, loading, isEmailVerified, passwordRecovery } = useAuth();

  // Navigation State
  const [activeView, setActiveView] = useState<string>(VIEW_INICIAL);
  // P6: só o admin abre as telas de envio; a ref deixa o handler do histórico (sem dependências) saber.
  const canSendRef = useRef(false);
  useEffect(() => {
    canSendRef.current = profile?.role === 'admin' && profile?.status === 'active';
  }, [profile?.role, profile?.status]);
  const [navStateRestored, setNavStateRestored] = useState(false);
  // Escopo de material aplicado às Questões.
  const [scopeCompendiumForQuestions, setScopeCompendiumForQuestions] = useState<string | undefined>(undefined);
  // 43-C: recorte por ids ("Testar o que li" e a questão aberta pela busca ou pelo caderno).
  const [scopeQuestionIdsForQuestions, setScopeQuestionIdsForQuestions] = useState<string[] | undefined>(undefined);
  // Número da abertura quando o recorte por ids é uma questão aberta; muda a cada abertura.
  const [aberturaDeQuestao, setAberturaDeQuestao] = useState<number | undefined>(undefined);
  const aberturasRef = useRef(0);
  const [idasAQuestoesPeloMenu, setIdasAQuestoesPeloMenu] = useState(0);
  // HIGIA-11a: as questões que a tela de refazer abriu, guardadas como estavam no toque (sair do ar no meio
  // não fecha a tela), e o número da abertura, que a faz começar do zero. Com `tentativas`, as que o caderno leu
  // ao montar a lista, é a revisão do dia (HIGIA-11b).
  const [refazer, setRefazer] = useState<{
    abertura: number;
    questoes: Question[];
    tentativas?: QuestionAttemptSummary[];
  } | null>(null);
  const [isTestarOpen, setIsTestarOpen] = useState(false);
  // HIGIA-10b: a disciplina com que o caderno abre quando se vem da sugestão da Hígia. Vale só para essa ida.
  const [disciplinaDoCaderno, setDisciplinaDoCaderno] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (activeView !== 'errors') setDisciplinaDoCaderno(undefined);
  }, [activeView]);

  // Deep-link / Context State
  const [selectedCompendiumId, setSelectedCompendiumId] = useState<string | null>(null);
  // 44-H1: qual aba de "Enviar material" abre (a de questões, quando se vem de "Como escrever questões").
  const [modoDoEnvio, setModoDoEnvio] = useState<'material' | 'questoes'>(MATERIAIS_NA_TELA ? 'material' : 'questoes');
  const [selectedSectionId, setSelectedSectionId] = useState<string | undefined>(undefined);
  // Qual tela da Biblioteca estava ativa por último — 'reader' enquanto o
  // usuário está lendo um compêndio, mesmo depois de navegar temporariamente
  // pra outra seção (Cards, Início...) e voltar. Só volta pra 'list' quando o
  // usuário sai do leitor explicitamente (botão de voltar). Sem isso, clicar
  // em "Biblioteca" na barra inferior sempre forçava a lista de seleção,
  // mesmo no meio da leitura (bug relatado pelo usuário em 2026-09-11).
  const [libraryLastView, setLibraryLastView] = useState<'list' | 'reader'>('list');
  const [activeSimuladoConfig, setActiveSimuladoConfig] = useState<SimuladoConfig | null>(null);
  // Questões já filtradas/sorteadas/cortadas por config (Prompt 07-E5 — ver
  // src/services/simuladoSelection.ts). Resolvida UMA VEZ em
  // handleStartCustomSimulado, nunca recalculada a cada render, para que a
  // MESMA sessão nunca re-sorteie (ver comentário da função para a garantia
  // de estabilidade). `activeSimuladoSelection` guarda também quantas
  // questões elegíveis existiam, para a UI avisar quando pedir mais do que
  // o banco tem disponível.
  const [activeSimuladoSelection, setActiveSimuladoSelection] = useState<SimuladoSelectionResult | null>(null);
  // RESID-1: recado de um simulado que não abriu por não ter nenhuma questão de residência elegível.
  const [avisoSimuladoVazio, setAvisoSimuladoVazio] = useState<string | null>(null);
  const [filterThemeForQuestions, setFilterThemeForQuestions] = useState<string | undefined>(undefined);
  const [focusQuestionId, setFocusQuestionId] = useState<string | undefined>(undefined);
  // "Treinar Apenas Questões Erradas" (Prompt 10-A): antes, esse botão criava
  // um SimuladoConfig (isExamMode: false) e abria <SimuladoSession>, que tem
  // cronômetro incondicional — pressão temporal indevida para o que é, na
  // prática, revisão de estudo comum, não uma prova. Corrigido para abrir a
  // MESMA <QuestionsView> usada no banco de questões (sem cronômetro), só
  // pré-filtrada para status "incorreta". Ver AGENTS.md, armadilha nova
  // registrada nesta sessão.
  const [filterStatusForQuestions, setFilterStatusForQuestions] = useState<
    'all' | 'unanswered' | 'correct' | 'incorrect' | 'bookmarked' | undefined
  >(undefined);

  // Sai de qualquer recorte (por material ou por ids). Abrir uma questão ou
  // "Treinar erradas" é saída explícita: senão a questão aberta que não cobre o
  // material sumia da lista, e os erros ficavam só os daquele material (43-B).
  const clearQuestionsScope = () => {
    setScopeCompendiumForQuestions(undefined);
    setScopeQuestionIdsForQuestions(undefined);
    setAberturaDeQuestao(undefined);
  };

  // HIGIA-7: com um simulado no meio na tela, a saída espera a resposta da janela; senão, sai direto.
  const simuladoExitRef = useRef<SimuladoExitGuard>(null);
  const sairDaTela = (sair: () => void) => {
    if (!simuladoExitRef.current?.ask(sair)) sair();
  };

  const handleSelectView = (view: string) => {
    // P6: quem não é admin não abre as telas de envio (menu escondido; isto cobre atalhos e links).
    if (VIEWS_DE_ENVIO.includes(view) && !canSendRef.current) return;
    sairDaTela(() => abrirTela(view));
  };

  const abrirTela = (view: string) => {
    // O menu "Enviar material" abre sempre na aba Material; quem quer a aba Questões a pede depois
    // ("Como escrever questões"), com setModoDoEnvio('questoes') logo em seguida.
    // D-18 (QUEST-1): sem materiais na tela, o envio abre sempre em Questões.
    if (view === 'enviar-material') setModoDoEnvio(MATERIAIS_NA_TELA ? 'material' : 'questoes');
    // Navegar pelo menu principal é sempre uma saída explícita do escopo de um
    // material — sem isso, "Questões" no menu continuaria mostrando só as questões
    // do último material aberto, sem o usuário ter pedido esse recorte.
    if (view === 'questions') {
      clearQuestionsScope();
      setFilterThemeForQuestions(undefined);
      // "Só erradas" não sobrevive ao menu, nem com a tela já aberta.
      setFilterStatusForQuestions(undefined);
      setIdasAQuestoesPeloMenu((n) => n + 1);
    }
    // PAINEL-2: "Hoje" e "Meu desempenho" não são mais telas; quem os pede cai no Início.
    if (VIEWS_QUE_VIRARAM_O_INICIO.includes(view)) {
      setActiveView(VIEW_INICIAL);
      return;
    }
    if (view === 'compendiums' && libraryLastView === 'reader' && selectedCompendiumId) {
      setActiveView('compendium-reader');
      return;
    }
    setActiveView(view);
  };

  // Contexto de retorno ao revisar materiais na biblioteca
  const [libraryOrigin, setLibraryOrigin] = useState<{
    view: string;
    questionId?: string;
    label?: string;
  } | null>(null);

  // Modals
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isFeedbackOpen, setIsFeedbackOpen] = useState(false);
  const [isCreateSimuladoOpen, setIsCreateSimuladoOpen] = useState(false);

  // Migration State
  const [migrationSummary, setMigrationSummary] = useState<MigrationSummary | null>(null);

  // Sessão de leitura em andamento para retorno contextual fluido
  const [lastReadingSession, setLastReadingSession] = useState<LastReadingSession | null>(() =>
    StorageService.getLastReadingSession()
  );

  // Estado de SESSÃO deste componente raiz, que nunca desmonta entre logout
  // e login (`App()` monta `<AuthenticatedApp/>` uma única vez). Sem isto,
  // trocar de conta com a carga do usuário novo falhando deixava a tela na
  // view (e no conteúdo em memória: seleção de simulado,
  // compêndio aberto...) que a conta ANTERIOR tinha — o único portão antes do
  // render normal era `dataLoading`, que `useAppData` volta a `false` ao fim
  // de toda tentativa, mesmo numa carga que falhou (revisão do #93, item 2).
  const [shownForUserId, setShownForUserId] = useState<string | null>(user?.id ?? null);
  if (shownForUserId !== (user?.id ?? null)) {
    setShownForUserId(user?.id ?? null);
    setActiveView(VIEW_INICIAL);
    setNavStateRestored(false);
    setActiveSimuladoConfig(null);
    setActiveSimuladoSelection(null);
    setAvisoSimuladoVazio(null);
    setSelectedCompendiumId(null);
    setSelectedSectionId(undefined);
    setLibraryLastView('list');
    setLibraryOrigin(null);
    setFocusQuestionId(undefined);
    setFilterThemeForQuestions(undefined);
    setFilterStatusForQuestions(undefined);
    setScopeCompendiumForQuestions(undefined);
    // Recorte por ids (43-C e questão aberta): escolhido por esta conta.
    setScopeQuestionIdsForQuestions(undefined);
    setAberturaDeQuestao(undefined);
    setRefazer(null);
    // "Continuar lendo" e o aviso de dados antigos são desta conta
    // especificamente — sem isto, a conta B via o card de retomada de
    // leitura e/ou o modal de migração da conta A (achado do revisor e meu,
    // rodada 2). `lastReadingSession` é relido (não só zerado): o
    // `StorageService` já isola por UID ativo (`setActiveUser`, no
    // `AuthContext`), então o valor novo é o de B, não um vazio à toa.
    setLastReadingSession(StorageService.getLastReadingSession());
    setMigrationSummary(null);
    // Modais abertos (busca, feedback, criar simulado) não
    // guardam dado de outra conta, mas um formulário aberto no meio da troca
    // é um estado órfão — fecha todos, como o resto da tela.
    setIsSearchOpen(false);
    setIsFeedbackOpen(false);
    setIsCreateSimuladoOpen(false);
    // O "Testar o que li" (43-C) mostra as leituras da conta que o abriu e só
    // as busca ao montar: fechá-lo o desmonta, e a próxima abertura já é da
    // conta nova.
    setIsTestarOpen(false);
  }

  // Core Data State (carregados do StorageService / Supabase)
  const [theme, setTheme] = useState<ThemeMode>(() => StorageService.getTheme());
  // Carregamento do servidor (45-G, D-2): troca de usuário limpa o estado
  // antes de carregar; numa falha, o aviso aparece e a carga tenta de novo
  // sozinha; `dataReady` diz se os dados na tela são deste usuário. Ver
  // useAppData.
  const {
    disciplines,
    themes,
    compendiums,
    questions: todasAsQuestoes,
    answers,
    loading: dataLoading,
    ready: dataReady,
    status: dataStatus,
    refresh,
  } = useAppData(user?.id ?? null);

  // RESID-1 (D-14): as telas de estudo só veem questões de residência (banca e
  // ano de prova reais). O filtro é este, num ponto só; a Área Editorial
  // (admin) continua com `todasAsQuestoes`, inclusive rascunhos e autorais.
  const questions = useMemo(() => soQuestoesDeResidencia(todasAsQuestoes), [todasAsQuestoes]);

  // Nunca lança: as telas chamam isto como `onUpdate` depois de gravar.
  const refreshData = useCallback(async () => {
    await refresh();
    setTheme(StorageService.getTheme());
  }, [refresh]);

  // Quando o usuário autenticado muda (a carga dos dados dele é do useAppData)
  useEffect(() => {
    if (user?.id) {
      setNavStateRestored(false);
      setTheme(StorageService.getTheme());
      const legacySummary = StorageService.checkLegacyDataSummary(user.id);
      if (legacySummary.hasLegacyData) {
        setMigrationSummary(legacySummary);
      }
    }
  }, [user?.id]);

  // ── Restauração de navegação depois de um reload (Prompt 22-A) ─────────────
  // Só roda depois que os dados do usuário terminaram de carregar: a view é
  // validada contra a lista de permissão (e contra o papel real, no caso de
  // 'admin'). O estado é lido do StorageService, que já isola por UID.
  // Espera os dados DESTE usuário terem vindo do servidor (`dataReady`) e o perfil DESTA conta lido
  // como ativo (#171): o AuthContext troca o usuário antes de ler o perfil, e até lá o perfil é nulo,
  // o da conta anterior ou o de reserva (pendente), que não decidem nada.
  useEffect(() => {
    if (!user?.id || dataLoading || !dataReady || navStateRestored) return;
    if (profile?.uid !== user.id || profile.status !== 'active') return;

    // Link direto (#/questoes etc.) tem prioridade sobre a tela salva. Sem
    // link, quem RECARREGOU a página volta à tela salva (22-A); quem ABRIU o
    // app agora (aba nova, primeira vez, outra conta) entra pelo Início (43-E, PAINEL-2).
    const hashView = viewFromHash();
    const reloaded = jaEntrouNestaAba(user.id);
    const savedView = (PERSISTED_VIEWS as readonly string[]).includes(hashView)
      ? hashView
      : reloaded
      ? viewConhecida(StorageService.getUIState<string>('nav_active_view', VIEW_INICIAL))
      : VIEW_INICIAL;
    const isAllowedView = (PERSISTED_VIEWS as readonly string[]).includes(savedView);
    const canUseAdmin = profile?.role === 'admin' && profile?.status === 'active';
    const restoredView =
      isAllowedView && (savedView !== 'admin' || canUseAdmin) && (!VIEWS_DE_ENVIO.includes(savedView) || canUseAdmin)
        ? savedView
        : VIEW_INICIAL;

    // Quem já saiu do Início antes de a restauração rodar (a primeira carga dos dados falhou e a
    // segunda deu certo) fica onde está.
    if (activeView === VIEW_INICIAL) setActiveView(restoredView);
    marcarEntradaNestaAba(user.id);
    setNavStateRestored(true);
  }, [user?.id, dataLoading, dataReady, navStateRestored, profile?.uid, profile?.role, profile?.status, activeView]);

  // Persistência só começa depois da restauração — gravar antes sobrescreveria
  // o valor salvo com o Início do estado inicial.
  useEffect(() => {
    if (!navStateRestored) return;
    StorageService.setUIState(
      'nav_active_view',
      (PERSISTED_VIEWS as readonly string[]).includes(activeView) ? activeView : VIEW_INICIAL
    );
  }, [activeView, navStateRestored]);

  // Histórico do navegador: cada troca de tela vira uma entrada (#/tela), para
  // o "voltar" do navegador/celular navegar dentro do app em vez de sair dele.
  // Ao sair de uma sessão efêmera (simulado, revisão, leitor), a entrada dela
  // é substituída — "voltar" nunca reabre uma sessão cujo estado já acabou.
  const previousViewRef = useRef<string | null>(null);
  // A tela de refazer está logo depois do caderno no histórico: sair por ela é voltar.
  const refazerSobreOCadernoRef = useRef(false);
  useEffect(() => {
    if (!navStateRestored) return;
    const target = `#/${activeView}`;
    const previous = previousViewRef.current;
    previousViewRef.current = activeView;
    if (window.location.hash === target) return;
    const leavingEphemeral = previous !== null && !(PERSISTED_VIEWS as readonly string[]).includes(previous);
    refazerSobreOCadernoRef.current = activeView === VIEW_REFAZER && previous === 'errors';
    if (previous === null || leavingEphemeral) {
      window.history.replaceState(null, '', target);
    } else {
      window.history.pushState(null, '', target);
    }
  }, [activeView, navStateRestored]);

  // "Sair" do simulado pelo voltar do navegador: a volta é refeita, agora sem perguntar.
  const voltaConfirmadaRef = useRef(false);
  useEffect(() => {
    const onPopState = () => {
      const view = viewFromHash();
      const confirmada = voltaConfirmadaRef.current;
      voltaConfirmadaRef.current = false;
      if ((PERSISTED_VIEWS as readonly string[]).includes(view) && !(VIEWS_DE_ENVIO.includes(view) && !canSendRef.current)) {
        // HIGIA-7: o navegador já trocou o endereço. Com um simulado no meio, a entrada dele é reposta e a
        // janela pergunta; voltar com ela aberta a fecha.
        const guarda = confirmada ? null : simuladoExitRef.current;
        const voltar = () => {
          voltaConfirmadaRef.current = true;
          window.history.back();
        };
        if (guarda && (guarda.dismiss() || guarda.ask(voltar))) {
          window.history.pushState(null, '', '#/simulado-session');
          return;
        }
        setActiveView(view);
      } else {
        // Entrada de sessão efêmera (via "avançar"): o estado dela não existe
        // mais — permanece na tela atual.
        window.history.replaceState(null, '', `#/${previousViewRef.current ?? VIEW_INICIAL}`);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // HIGIA-7: toda saída do simulado recarrega os dados, para o caderno e o Início mostrarem os erros novos; a da
  // tela de refazer (HIGIA-11a), só se algo foi confirmado e ainda não se releu. A troca de conta
  // não: a carga da nova é do useAppData.
  const confirmouNoRefazerRef = useRef(false);
  const telaAnteriorRef = useRef({ view: activeView, userId: user?.id });
  useEffect(() => {
    const anterior = telaAnteriorRef.current;
    telaAnteriorRef.current = { view: activeView, userId: user?.id };
    if (anterior.view === activeView || anterior.userId !== user?.id) return;
    if (anterior.view === VIEW_REFAZER) {
      setRefazer(null);
      if (confirmouNoRefazerRef.current) void refreshData();
      return;
    }
    if (anterior.view !== 'simulado-session') return;
    void refreshData();
    // O material aberto pelo cartão volta ao mesmo simulado ("Retornar ao Simulado").
    if (!VIEWS_DE_MATERIAL.includes(activeView)) setActiveSimuladoSelection(null);
  }, [activeView, user?.id, refreshData]);

  // Dark Mode synchronization
  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    StorageService.setTheme(theme);
  }, [theme]);

  // Atualizar sessão de leitura ativa sempre que trocar de tela ou focar na aba
  useEffect(() => {
    setLastReadingSession(StorageService.getLastReadingSession());
  }, [activeView]);

  useEffect(() => {
    const handleFocus = () => {
      setLastReadingSession(StorageService.getLastReadingSession());
    };
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, []);

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  // "Só erradas" vale enquanto a pessoa está na tela de Questões.
  useEffect(() => {
    if (activeView !== 'questions') setFilterStatusForQuestions(undefined);
  }, [activeView]);

  // Abrir uma questão começa do topo, também com Questões já na tela. Em efeito, e não no clique, para
  // vir depois de o modal de busca devolver o foco.
  useEffect(() => {
    if (aberturaDeQuestao !== undefined) window.scrollTo(0, 0);
  }, [aberturaDeQuestao]);

  // Keyboard shortcut for Ctrl+K
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Se a tela de loading estiver ativa no AuthContext
  if (loading) {
    return <LoadingScreen message="Autenticando e inicializando ambiente seguro..." />;
  }

  // Se o usuário não estiver logado, exibe a tela de login
  if (!user) {
    return <LoginView />;
  }

  // Abriu o link do e-mail de "Esqueci a senha" (45-F): define a senha nova antes de qualquer
  // outra tela. Não libera nada — depois dela, o gate de e-mail e de status vale como sempre.
  if (passwordRecovery) {
    return <SetNewPasswordView />;
  }

  // Bloqueio de acesso enquanto o e-mail não estiver verificado
  const hasVerifiedEmail = Boolean(user.email_confirmed_at) || isEmailVerified;
  if (!hasVerifiedEmail) {
    return <EmailVerificationScreen />;
  }

  // Acesso aguardando aprovação pela moderação (fluxo privado)
  if (profile?.status === 'pending') {
    return <AwaitingApprovalView />;
  }

  // Gate fail-closed: só `status === 'active'` acessa o app. Qualquer outro
  // valor (`blocked`, ausente, ou um valor inesperado que não seja nem
  // 'pending' nem 'active') cai aqui e NUNCA renderiza a aplicação normal —
  // não é uma lista de exclusão de estados conhecidos, é uma lista de
  // permissão de um único estado conhecido. O backend (RLS/RPCs) continua
  // sendo a autoridade de segurança; este gate é defesa em profundidade da UI.
  if (profile?.status !== 'active') {
    return <BlockedAccountView />;
  }

  // Dados pessoais/de conteúdo (Supabase) ainda carregando
  if (dataLoading) {
    return <LoadingScreen message="Carregando seus dados de estudo..." />;
  }

  // `isAdmin` exige simultaneamente role E status ativo — um admin bloqueado
  // nunca deve ser tratado como admin pela interface (embora o gate acima já
  // impeça qualquer perfil não-`active` de chegar até aqui, esta checagem
  // explícita evita que a UI administrativa dependa só do gate de nível
  // superior para essa garantia).
  const isAdmin = profile?.role === 'admin' && profile?.status === 'active';

  // Calculate badges
  // Só respostas a questões de residência contam (a resposta antiga a questão de estudo não entra em conta nenhuma).
  const errorCount = (Object.values(respostasDasQuestoes(answers, questions)) as QuestionAnswerRecord[]).filter(
    (a) => !a.isCorrect
  ).length;

  // Navigators
  const handleOpenCompendium = (compendiumId?: string, sectionId?: string, originQuestionId?: string) => {
    // D-18 (QUEST-1): sem materiais na tela, nada abre material (os botões já não aparecem; isto cobre o resto).
    if (!MATERIAIS_NA_TELA) return;
    if (
      activeView === 'questions' ||
      activeView === 'errors' ||
      activeView === 'simulado-session' ||
      activeView === 'admin'
    ) {
      setLibraryOrigin({
        view: activeView,
        questionId: originQuestionId,
        label:
          activeView === 'errors'
            ? 'Retornar ao Caderno de Erros'
            : activeView === 'simulado-session'
            ? 'Retornar ao Simulado'
            : activeView === 'admin'
            ? 'Retornar à Área Editorial'
            : 'Retornar às Questões',
      });
    }

    if (!compendiumId) {
      setLibraryLastView('list');
      setActiveView('compendiums');
      return;
    }
    setSelectedCompendiumId(compendiumId);
    setSelectedSectionId(sectionId);
    setLibraryLastView('reader');
    setActiveView('compendium-reader');
  };

  // 44-G: o servidor publica o material fora desta sessão, então a lista carregada
  // ainda não o tem: recarrega antes de abrir.
  // 44-H2: "Abrir as questões publicadas" a partir de um envio de questões.
  const handleAbrirQuestoesPublicadas = async (questionIds: string[]) => {
    if (!questionIds.every((id) => todasAsQuestoes.some((q) => q.id === id))) await refreshData();
    handleStartTestarOQueLi(questionIds);
  };

  // PAINEL-2: o admin sem questões de residência chega à importação pelo Início: abre a Área Editorial
  // já na aba de questões (a aba é lembrada em 'admin_active_tab', lida quando a tela monta).
  const handleAbrirImportarQuestoes = () => {
    StorageService.setUIState('admin_active_tab', 'questions');
    setActiveView('admin');
  };

  const handleAbrirMaterialPublicado = async (materialId: string) => {
    if (!compendiums.some((c) => c.id === materialId)) await refreshData();
    handleOpenCompendium(materialId);
  };

  const handleReturnToQuestions = () => {
    if (libraryOrigin) {
      const targetView = libraryOrigin.view;
      if (libraryOrigin.questionId) {
        setFocusQuestionId(libraryOrigin.questionId);
      }
      setLibraryOrigin(null);
      setActiveView(targetView);
    } else {
      setActiveView('questions');
    }
  };

  const handleResumeReading = () => {
    if (!MATERIAIS_NA_TELA) return;
    const session = StorageService.getLastReadingSession();
    if (session?.compendiumId) {
      handleOpenCompendium(session.compendiumId, session.sectionId);
    } else {
      setLibraryLastView('list');
      setActiveView('compendiums');
    }
  };

  const handleOpenQuestionsForTheme = (themeId: string) => {
    setFilterThemeForQuestions(themeId);
    setFocusQuestionId(undefined);
    // Recorte por tema, nunca herdado de um pack aberto antes.
    clearQuestionsScope();
    setActiveView('questions');
  };

  // 43-B: "Resolver questões" a partir de um material traz as questões que
  // cobram aquele material (uma questão pode cobrar vários). Sem nenhuma,
  // cai no tema, como antes — questões sem vínculo seguem acessíveis por lá.
  const handleOpenQuestionsForMaterial = (compendiumId: string, themeId: string) => {
    if (!questions.some((q) => questionMatchesMaterialScope(q, compendiumId))) {
      handleOpenQuestionsForTheme(themeId);
      return;
    }
    setFilterThemeForQuestions(undefined);
    setFocusQuestionId(undefined);
    clearQuestionsScope();
    setScopeCompendiumForQuestions(compendiumId);
    setActiveView('questions');
  };

  // 43-C: "Testar o que li" abre a lista recortada pelas questões escolhidas
  // no modal — a mesma tela de sempre.
  const handleStartTestarOQueLi = (questionIds: string[]) => {
    setIsTestarOpen(false);
    setFilterThemeForQuestions(undefined);
    setFilterStatusForQuestions(undefined);
    setFocusQuestionId(undefined);
    clearQuestionsScope();
    setScopeQuestionIdsForQuestions(questionIds);
    setActiveView('questions');
  };

  // Mostra só a questão aberta, pelo recorte por ids; a lista começa do topo.
  const handleOpenQuestion = (questionId: string) => {
    clearQuestionsScope();
    setFilterThemeForQuestions(undefined);
    setFilterStatusForQuestions(undefined);
    setFocusQuestionId(undefined);
    setScopeQuestionIdsForQuestions([questionId]);
    aberturasRef.current += 1;
    setAberturaDeQuestao(aberturasRef.current);
    esquecerRolagem('questions');
    setActiveView('questions');
  };

  // HIGIA-11a: do caderno, a questão abre às cegas numa tela própria.
  const handleRefazer = (questionIds: string[], tentativas?: QuestionAttemptSummary[]) => {
    const questoes = questionIds.flatMap((id) => questions.find((q) => q.id === id) ?? []);
    if (questoes.length === 0) return;
    confirmouNoRefazerRef.current = false;
    refazerSobreOCadernoRef.current = false;
    aberturasRef.current += 1;
    setRefazer({ abertura: aberturasRef.current, questoes, tentativas });
    setActiveView(VIEW_REFAZER);
  };

  // Voltar no histórico, em vez de trocar de tela, não deixa o caderno repetido nele. O segundo toque, dado
  // antes de o navegador voltar, não pode passar do caderno.
  const handleVoltarAoCaderno = () => {
    if (!refazerSobreOCadernoRef.current) {
      setActiveView('errors');
      return;
    }
    refazerSobreOCadernoRef.current = false;
    window.history.back();
  };

  const handleTrainMistakesUntimed = () => {
    clearQuestionsScope();
    setFilterThemeForQuestions(undefined);
    setFocusQuestionId(undefined);
    setFilterStatusForQuestions('incorrect');
    setActiveView('questions');
  };

  const handleStartCustomSimulado = (config: SimuladoConfig) => {
    // Corrige a armadilha #17 (AGENTS.md): antes, a config era gravada mas
    // as questões passadas para <SimuladoSession> eram o array cheio do
    // banco, sem nenhum filtro. `buildSimuladoSelection` aplica disciplina/
    // tema/dificuldade/ciclo/apenas-erros e corta por questionCount uma
    // única vez aqui — o resultado fica em estado (não recalculado a cada
    // render), preservando a mesma seleção/ordem enquanto esta sessão
    // permanecer montada.
    const selection = buildSimuladoSelection(questions, config, answers);
    // D-14: sem nenhuma questão de residência elegível não se abre sessão (e, portanto, nada é gravado).
    if (selection.selected.length === 0) {
      setActiveSimuladoConfig(null);
      setActiveSimuladoSelection(null);
      setIsCreateSimuladoOpen(false);
      setAvisoSimuladoVazio(
        questions.length === 0
          ? TEXTO_SEM_QUESTOES_DE_RESIDENCIA
          : 'Nenhuma questão de residência corresponde a este simulado. Ajuste os filtros ou escolha outro.'
      );
      setActiveView('simulados');
      return;
    }
    setAvisoSimuladoVazio(null);
    setActiveSimuladoConfig(config);
    setActiveSimuladoSelection(selection);
    setIsCreateSimuladoOpen(false);
    setActiveView('simulado-session');
  };

  // Material aberto no leitor. Sem fallback para outro material (45-H): um link
  // para material inexistente ou despublicado mostra "não encontrado", nunca o
  // primeiro da lista no lugar dele.
  const activeCompendium = compendiums.find((c) => c.id === selectedCompendiumId);

  return (
    <div className="min-h-screen bg-[#F6F7F9] dark:bg-[#0B1220] text-[#172033] dark:text-[#E5E7EB] font-sans flex flex-col selection:bg-teal-500 selection:text-white antialiased transition-colors max-w-full overflow-x-hidden">
      {/* Top Application Header */}
      <Header
        onOpenSearch={() => setIsSearchOpen(true)}
        errorLogCount={errorCount}
        activeView={activeView === VIEW_REFAZER ? 'questions' : activeView}
        onSelectView={handleSelectView}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onOpenFeedback={() => setIsFeedbackOpen(true)}
        onBeforeLogout={sairDaTela}
      />

      {/* Main Workspace - Full Width with Centered Reading Layout */}
      <div className="flex-1 flex flex-col w-full min-w-0">
        <main
          className={`flex-1 min-w-0 w-full ${
            activeView === 'compendium-reader'
              ? 'p-0'
              : // O fim de qualquer tela fica acima da barra de baixo: o `pb-24` vale em toda largura.
                'max-w-7xl mx-auto px-4 pt-4 sm:px-6 sm:pt-6 lg:px-8 lg:pt-8 pb-24'
          }`}
        >

          <ProfileRefreshNotice className="mb-4" />
          <ConnectionNotice status={dataStatus} className="mb-4" />

          {/* View Router */}
          <AppErrorBoundary resetKey={activeView}>
          <Suspense
            fallback={
              <div className="flex items-center justify-center py-24 text-sm text-slate-500 dark:text-slate-400" role="status">
                Carregando…
              </div>
            }
          >
          {activeView === 'dashboard' && (
            <DashboardView
              userId={user.id}
              disciplines={disciplines}
              questions={questions}
              dadosProntos={dataReady}
              compendiums={compendiums}
              lastReadingSession={lastReadingSession}
              onSelectView={handleSelectView}
              onAbrirCaderno={(disciplinaId) => {
                // Do topo, e não de onde a pessoa tinha parado (R5).
                esquecerRolagem('errors');
                setDisciplinaDoCaderno(disciplinaId);
                handleSelectView('errors');
              }}
              onOpenCompendium={(compendiumId, sectionId) => handleOpenCompendium(compendiumId, sectionId)}
              onTestarOQueLi={MATERIAIS_NA_TELA ? () => setIsTestarOpen(true) : undefined}
              onImportarQuestoes={isAdmin ? handleAbrirImportarQuestoes : undefined}
            />
          )}

          {MATERIAIS_NA_TELA && activeView === 'compendiums' && (
            <CompendiumView
              compendiums={compendiums}
              disciplines={disciplines}
              themes={themes}
              onOpenCompendium={handleOpenCompendium}
              onOpenQuestionsForTheme={handleOpenQuestionsForTheme}
              returnToQuestionsContext={libraryOrigin}
              onReturnToQuestions={libraryOrigin ? handleReturnToQuestions : undefined}
              lastReadingSession={lastReadingSession}
            />
          )}

          {MATERIAIS_NA_TELA && activeView === 'compendium-reader' && !activeCompendium && (
            <div
              id="material-nao-encontrado"
              className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center max-w-lg mx-auto my-12 elev-md"
            >
              <h2 className="text-xl font-bold font-serif-reading text-slate-900 dark:text-white mb-2">
                Material não encontrado
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed mb-6">
                Este material não existe ou não está mais publicado.
              </p>
              <button
                type="button"
                onClick={() => {
                  setLibraryLastView('list');
                  setSelectedCompendiumId(null);
                  setSelectedSectionId(undefined);
                  setLibraryOrigin(null);
                  setActiveView('compendiums');
                }}
                className="px-5 py-2.5 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-semibold cursor-pointer transition-colors elev-xs"
              >
                Ir para a Biblioteca
              </button>
            </div>
          )}

          {MATERIAIS_NA_TELA && activeView === 'compendium-reader' && activeCompendium && (
            <CompendiumReader
              compendium={activeCompendium}
              compendiums={compendiums}
              onOpenCompendium={(id) => handleOpenCompendium(id)}
              disciplines={disciplines}
              themes={themes}
              onBack={() => {
                setLibraryLastView('list');
                if (libraryOrigin) {
                  handleReturnToQuestions();
                } else {
                  setActiveView('compendiums');
                }
              }}
              onOpenQuestionsForTheme={handleOpenQuestionsForTheme}
              onOpenQuestionsForMaterial={handleOpenQuestionsForMaterial}
              onTestarOQueLi={() => setIsTestarOpen(true)}
              targetSectionId={selectedSectionId}
              onSectionJumpHandled={() => setSelectedSectionId(undefined)}
              returnToQuestionsContext={libraryOrigin}
              onReturnToQuestions={libraryOrigin ? handleReturnToQuestions : undefined}
              // ED-2: depois de salvar uma seção na leitura, a lista do app é recarregada; sem isso a Área Editorial
              // (SectionEditor, "Metadados e posição na árvore") partiria do texto antigo e o regravaria.
              onSectionSaved={() => void refreshData()}
              onMaterialAtualizado={() => void refreshData()}
            />
          )}

          {activeView === 'questions' && (
            <QuestionsView
              questions={questions}
              dadosProntos={dataReady}
              disciplines={disciplines}
              themes={themes}
              compendiums={compendiums}
              onOpenCompendium={handleOpenCompendium}
              onOpenCreateSimulado={() => setIsCreateSimuladoOpen(true)}
              onOpenSimulados={() => handleSelectView('simulados')}
              filterThemeId={filterThemeForQuestions}
              filterCompendiumId={scopeCompendiumForQuestions}
              scopeQuestionIds={scopeQuestionIdsForQuestions}
              aberturaDeQuestao={aberturaDeQuestao}
              idasPeloMenu={idasAQuestoesPeloMenu}
              focusQuestionId={focusQuestionId}
              initialStatusFilter={filterStatusForQuestions}
              onClearScope={clearQuestionsScope}
              returnToCompendiumContext={MATERIAIS_NA_TELA ? lastReadingSession : null}
              onReturnToCompendium={() => {
                if (lastReadingSession) {
                  handleOpenCompendium(lastReadingSession.compendiumId, lastReadingSession.sectionId);
                }
              }}
            />
          )}

          {activeView === 'simulados' && (
            <SimuladosView
              disciplines={disciplines}
              themes={themes}
              questions={questions}
              answers={answers}
              dadosProntos={dataReady}
              aviso={avisoSimuladoVazio}
              onOpenCreateModal={() => setIsCreateSimuladoOpen(true)}
              onStartCustomSimulado={handleStartCustomSimulado}
              onUpdate={refreshData}
            />
          )}

          {activeView === 'simulado-session' && activeSimuladoConfig && activeSimuladoSelection && (
            <SimuladoSession
              config={activeSimuladoConfig}
              questions={activeSimuladoSelection.selected}
              eligibleCount={activeSimuladoSelection.eligibleCount}
              requestedCount={activeSimuladoSelection.requestedCount}
              disciplines={disciplines}
              themes={themes}
              compendiums={compendiums}
              onFinishSession={setActiveView}
              exitGuardRef={simuladoExitRef}
              onSavedAfterExit={refreshData}
              onOpenCompendium={handleOpenCompendium}
            />
          )}

          {activeView === VIEW_REFAZER && refazer?.tentativas && (
            <RevisaoDoDia
              key={refazer.abertura}
              questoes={refazer.questoes}
              tentativasDoComeco={refazer.tentativas}
              questoesNoAr={questions}
              userId={user.id}
              disciplines={disciplines}
              themes={themes}
              compendiums={compendiums}
              onOpenCompendium={handleOpenCompendium}
              onConfirmada={() => {
                confirmouNoRefazerRef.current = true;
              }}
              onFim={() => {
                // Relidos aqui, não precisam ser relidos de novo ao sair.
                confirmouNoRefazerRef.current = false;
                void refreshData();
              }}
              onVoltar={handleVoltarAoCaderno}
            />
          )}

          {activeView === VIEW_REFAZER && refazer && !refazer.tentativas && (
            <RefazerQuestao
              key={refazer.abertura}
              questao={refazer.questoes[0]}
              disciplines={disciplines}
              themes={themes}
              compendiums={compendiums}
              onOpenCompendium={handleOpenCompendium}
              onConfirmada={() => {
                confirmouNoRefazerRef.current = true;
              }}
              onVoltar={handleVoltarAoCaderno}
            />
          )}

          {/* PAINEL-2: o caderno de erros é tela própria, aberta pelo Início. */}
          {activeView === 'errors' && (
            <IntegratedCadernoErros
              questions={questions}
              dadosProntos={dataReady}
              disciplines={disciplines}
              themes={themes}
              compendiums={compendiums}
              onOpenCompendium={handleOpenCompendium}
              onOpenQuestion={(questionId) => handleRefazer([questionId])}
              onComecarRevisao={handleRefazer}
              onFazerQuestoes={() => handleSelectView('questions')}
              userId={user.id}
              disciplinaInicial={disciplinaDoCaderno}
              onStartErrorSimulado={handleTrainMistakesUntimed}
              onUpdate={refreshData}
              onSwitchToOverview={() => setActiveView(VIEW_INICIAL)}
            />
          )}

          {/* 44-D: qualquer usuário ativo (o gate de status vem antes, no topo do componente) */}
          {MATERIAIS_NA_TELA && activeView === 'como-escrever-material' && isAdmin && (
            <ComoEscreverMaterialView
              disciplines={disciplines}
              themes={themes}
              onAbrirEnvio={() => {
                setModoDoEnvio('material');
                handleSelectView('enviar-material');
              }}
            />
          )}

          {/* 44-H1: idem, para questões */}
          {activeView === 'como-escrever-questoes' && isAdmin && (
            <ComoEscreverQuestoesView
              disciplines={disciplines}
              themes={themes}
              compendiums={compendiums}
              onAbrirEnvio={() => {
                handleSelectView('enviar-material');
                setModoDoEnvio('questoes');
              }}
            />
          )}

          {/* 44-E: qualquer usuário ativo envia material; o envio só é guardado, não publica nada. */}
          {activeView === 'enviar-material' && isAdmin && (
            <EnviarMaterialView
              disciplines={disciplines}
              themes={themes}
              compendiums={compendiums}
              modoInicial={modoDoEnvio}
              onAbrirComoEscrever={MATERIAIS_NA_TELA ? () => handleSelectView('como-escrever-material') : undefined}
              onAbrirComoEscreverQuestoes={() => handleSelectView('como-escrever-questoes')}
              onAbrirMaterial={MATERIAIS_NA_TELA ? handleAbrirMaterialPublicado : undefined}
              onAbrirQuestoes={handleAbrirQuestoesPublicadas}
            />
          )}

          {/* Admin CMS - Apenas para papel admin */}
          {activeView === 'admin' && (
            isAdmin ? (
              <AdminCMSView
                disciplines={disciplines}
                themes={themes}
                questions={todasAsQuestoes}
                compendiums={compendiums}
                onRefreshData={refreshData}
                onOpenCompendium={(compendiumId) => handleOpenCompendium(compendiumId)}
              />
            ) : (
              <div
                id="admin-access-denied-box"
                className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center max-w-lg mx-auto my-12 elev-md"
              >
                <div className="w-12 h-12 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto mb-4">
                  <ShieldAlert className="w-6 h-6" />
                </div>
                <h2 className="text-xl font-bold font-serif-reading text-slate-900 dark:text-white mb-2">
                  Acesso Restrito ao Painel
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed mb-6">
                  Seu perfil atual é de <strong>Estudante</strong>. O Painel de Administração e Gestão de Conteúdo é reservado exclusivamente para administradores autorizados do corpo clínico.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveView('dashboard')}
                  className="px-5 py-2.5 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-semibold cursor-pointer transition-colors elev-xs"
                >
                  Voltar ao Painel de Estudos
                </button>
              </div>
            )
          )}
          </Suspense>
          </AppErrorBoundary>
        </main>
      </div>

      {/* Floating Thumb Dock & Navigation Hub */}
      <MobileBottomNav
        activeView={activeView}
        onSelectView={handleSelectView}
        errorLogCount={errorCount}
        lastReadingSession={!MATERIAIS_NA_TELA || activeView === VIEW_INICIAL ? null : lastReadingSession}
        onResumeReading={handleResumeReading}
        onOpenSearch={() => setIsSearchOpen(true)}
        onOpenCreateSimulado={() => setIsCreateSimuladoOpen(true)}
        theme={theme}
        onToggleTheme={handleToggleTheme}
      />

      {/* Global Modals */}
      <GlobalSearchModal
        isOpen={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
        disciplines={disciplines}
        questions={questions}
        onNavigateToCompendium={(cid, sid) => {
          handleOpenCompendium(cid, sid);
          setIsSearchOpen(false);
        }}
        onNavigateToQuestion={(qid) => {
          sairDaTela(() => handleOpenQuestion(qid));
          setIsSearchOpen(false);
        }}
      />

      {MATERIAIS_NA_TELA && isTestarOpen && (
        <TestarOQueLiModal
          compendiums={compendiums}
          themes={themes}
          questions={questions}
          onClose={() => setIsTestarOpen(false)}
          onStart={handleStartTestarOQueLi}
          onOpenQuestionsForTheme={(themeId) => {
            setIsTestarOpen(false);
            handleOpenQuestionsForTheme(themeId);
          }}
        />
      )}

      <CreateSimuladoModal
        isOpen={isCreateSimuladoOpen}
        onClose={() => setIsCreateSimuladoOpen(false)}
        disciplines={disciplines}
        themes={themes}
        totalAvailableQuestions={questions.length}
        mistakesCount={errorCount}
        onStartSimulado={handleStartCustomSimulado}
      />

      <FeedbackModal
        isOpen={isFeedbackOpen}
        onClose={() => setIsFeedbackOpen(false)}
      />

      {/* Modal de Migração de Dados Pessoais */}
      {migrationSummary && user?.id && (
        <MigrateDataModal
          summary={migrationSummary}
          userUid={user.id}
          userName={user.user_metadata?.display_name ?? null}
          onComplete={() => {
            setMigrationSummary(null);
            refreshData();
          }}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AuthenticatedApp />
    </AuthProvider>
  );
}
