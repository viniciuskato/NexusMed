import React, { useEffect, useRef, useState } from 'react';
import { ShieldCheck, X, FileCheck2, Plus, Link2 } from 'lucide-react';
import {
  Claim,
  ClaimDecision,
  ClaimKind,
  ClaimSource,
  ConsultationBasis,
  EvidenceRelation,
  ProvenanceStatus,
  RiskCategory,
  SourceSummary,
} from '../../types';
import { contentProvenanceRepository } from '../../repositories/ContentProvenanceRepository';
import { getErrorMessage } from '../../utils/errorMessage';
import SourceSelector from './SourceSelector';
import { SafeMarkdown } from '../common/SafeMarkdown';
import {
  bloco,
  botaoDeIcone,
  botaoDeLink,
  botaoSecundarioForma,
  campo,
  quebra,
  recuo,
  selo,
  textoSuave,
} from '../common/estilos';

const EVIDENCE_RELATION_LABEL: Record<EvidenceRelation, string> = {
  supports: 'Sustenta',
  contextualizes: 'Contextualiza',
  contradicts: 'Contradiz',
};

const CONSULTATION_BASIS_LABEL: Record<ConsultationBasis, string> = {
  directly_consulted: 'Consultada diretamente',
  indirectly_reported: 'Reportada indiretamente',
};

// ============================================================================
// ProvenanceReviewPanel (Prompt 23-B)
// ============================================================================
//
// Menor fluxo vertical completo de revisão/atestação editorial, para
// material OU questão (nunca material_section isolada — decisão da
// diretoria em 23-A). Fica DENTRO da Área Editorial, aberto por um botão
// "Revisão" ao lado de Publicar/Despublicar — não substitui nem refatora o
// form grande de edição de conteúdo.
//
// Sem essa aprovação, publish_material()/publish_question() rejeitam a
// publicação (gate no banco, não só aqui) — este painel é o único lugar da
// UI onde dá pra: criar uma revisão (snapshot do estado atual), decidir cada
// claim, vincular fontes, e atestar (aprovar/rejeitar) a revisão.
// ============================================================================

const STATUS_LABEL: Record<ProvenanceStatus, string> = {
  legacy_unmapped: 'Legado não mapeado',
  em_revisao: 'Em revisão',
  aprovado_para_esta_versao: 'Aprovado para esta versão',
  aprovacao_desatualizada: 'Aprovação desatualizada',
};

const STATUS_CLASS: Record<ProvenanceStatus, string> = {
  legacy_unmapped: 'bg-stone-100 dark:bg-[#1A2845] text-stone-700 dark:text-slate-300',
  em_revisao: 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300',
  aprovado_para_esta_versao: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300',
  aprovacao_desatualizada: 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300',
};

const botaoCheio = `${botaoSecundarioForma} border-[#0f766e] bg-[#0f766e] hover:bg-[#115e59] text-white`;
// Selo dentro de item de lista: em maiúsculas, como rótulo de bloco (12 px).
const seloDeLista = `${bloco} px-2 py-0.5 rounded`;
const seloNeutro = `${seloDeLista} bg-stone-100 dark:bg-[#1A2845] text-stone-700 dark:text-slate-300`;

const CLAIM_KIND_LABEL: Record<ClaimKind, string> = {
  source_claim: 'Afirmação de fonte',
  synthesized_claim: 'Síntese',
  inference: 'Inferência',
};

interface ProvenanceContentOption {
  locator: string;
  label: string;
  /** Texto real (Markdown) da seção/parte, para preview sem sair do painel. */
  content: string;
}

interface ProvenanceReviewPanelProps {
  target: { materialId: string } | { questionId: string };
  title: string;
  onClose: () => void;
  onChanged?: () => void;
  /**
   * Seções (material) ou partes (enunciado/alternativas de questão) do
   * conteúdo atual, para preencher "Localização estável" e um texto de claim
   * sugerido por seleção, e para exibir o próprio conteúdo em preview — evita
   * alternar entre este painel e "Visualizar" para decidir um claim. Opcional:
   * sem isso, os campos continuam 100% de texto livre e sem preview.
   */
  contentOptions?: ProvenanceContentOption[];
}

interface ClaimSourceLinkForm {
  source: SourceSummary | null;
  evidenceRelation: EvidenceRelation;
  consultationBasis: ConsultationBasis;
  sourceLocator: string;
}

const emptyLinkForm = (): ClaimSourceLinkForm => ({
  source: null,
  evidenceRelation: 'supports',
  consultationBasis: 'directly_consulted',
  sourceLocator: '',
});

export default function ProvenanceReviewPanel({
  target,
  title,
  onClose,
  onChanged,
  contentOptions,
}: ProvenanceReviewPanelProps) {
  const [status, setStatus] = useState<ProvenanceStatus | null>(null);
  const [revisionId, setRevisionId] = useState<string | null>(null);
  const [revisionAttested, setRevisionAttested] = useState<boolean | null>(null);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [claimText, setClaimText] = useState('');
  const [claimKind, setClaimKind] = useState<ClaimKind>('synthesized_claim');
  const [claimLocator, setClaimLocator] = useState('');
  const [claimRisk, setClaimRisk] = useState<RiskCategory | ''>('');
  const [claimRequiresSource, setClaimRequiresSource] = useState(false);
  const [selectedContentOption, setSelectedContentOption] = useState('');
  // Locators com preview de conteúdo aberto nos claims já existentes (por
  // padrão fechado, pra não poluir a lista quando não é preciso reler).
  const [expandedLocators, setExpandedLocators] = useState<Set<string>>(new Set());
  const contentByLocator = new Map((contentOptions ?? []).map((o) => [o.locator, o]));

  const [claimSourcesByClaim, setClaimSourcesByClaim] = useState<Record<string, ClaimSource[]>>({});
  const [sourcesById, setSourcesById] = useState<Map<string, SourceSummary>>(new Map());
  const [linkFormByClaim, setLinkFormByClaim] = useState<Record<string, ClaimSourceLinkForm>>({});

  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Traz o painel pra vista e move o foco pra ele assim que é aberto —
    // antes disso, um botão "Revisão" clicado na aba de questões abria o
    // painel renderizado só na aba de compêndios, invisível (21-D).
    panelRef.current?.focus();
    panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  const load = async () => {
    setLoading(true);
    try {
      const s = await contentProvenanceRepository.getProvenanceStatus(target);
      setStatus(s);

      const revisions = await contentProvenanceRepository.listRevisions(target);
      const latest = revisions[0] ?? null;
      if (latest) {
        setRevisionId(latest.id);
        const cs = await contentProvenanceRepository.listClaims(latest.id);
        setClaims(cs);
        // Uma revisão já atestada nunca tem claim editável (trigger no
        // banco bloqueia) — usamos "todo claim decidido" como sinal
        // aproximado; o estado real (aprovado_para_esta_versao/desatualizada)
        // já veio de get_provenance_status acima.
        setRevisionAttested(s === 'aprovado_para_esta_versao' || s === 'aprovacao_desatualizada');

        const claimSourcesLists = await Promise.all(cs.map((c) => contentProvenanceRepository.listClaimSources(c.id)));
        const byClaim: Record<string, ClaimSource[]> = {};
        const allSourceIds: string[] = [];
        cs.forEach((c, i) => {
          byClaim[c.id] = claimSourcesLists[i];
          allSourceIds.push(...claimSourcesLists[i].map((cSrc) => cSrc.sourceId));
        });
        setClaimSourcesByClaim(byClaim);
        setSourcesById(await contentProvenanceRepository.getSourcesByIds(allSourceIds));
      } else {
        setRevisionId(null);
        setClaims([]);
        setRevisionAttested(null);
        setClaimSourcesByClaim({});
      }
    } catch (err) {
      showToast(`Erro ao carregar proveniência: ${getErrorMessage(err)}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCreateRevision = async () => {
    setBusy(true);
    try {
      await contentProvenanceRepository.createRevision(target);
      showToast('Nova revisão criada a partir do conteúdo atual.');
      await load();
    } catch (err) {
      showToast(`Erro ao criar revisão: ${getErrorMessage(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleAddClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revisionId || !claimText.trim() || !claimLocator.trim()) return;
    setBusy(true);
    try {
      await contentProvenanceRepository.addClaim({
        contentRevisionId: revisionId,
        claimText: claimText.trim(),
        claimKind,
        contentLocator: claimLocator.trim(),
        riskCategory: claimRisk || null,
        requiresSource: claimRequiresSource,
        sortOrder: claims.length,
      });
      setClaimText('');
      setClaimLocator('');
      setClaimRisk('');
      setClaimRequiresSource(false);
      setSelectedContentOption('');
      await load();
    } catch (err) {
      showToast(`Erro ao adicionar claim: ${getErrorMessage(err)}`);
    } finally {
      setBusy(false);
    }
  };

  // Seleção de seção/parte do conteúdo real: preenche "Localização estável"
  // sempre, e sugere um texto de claim só quando o campo ainda está vazio —
  // não sobrescreve texto que o usuário já tenha digitado/ajustado à mão.
  // A sugestão difere por tipo de alvo: material usa a convenção de citação
  // inline `[N](#ref-N)` (SafeMarkdown), mas questão não tem essa convenção
  // — a fonte de uma questão vem de instituição/banca/ano declarados e de
  // `question_references` (estruturado), nunca de marcador `[N]` no texto.
  // Sugerir o texto de material para uma questão seria uma afirmação falsa
  // dentro do próprio claim de atestação.
  const handleSelectContentOption = (locator: string) => {
    setSelectedContentOption(locator);
    if (!locator) return;
    const option = contentOptions?.find((o) => o.locator === locator);
    if (!option) return;
    setClaimLocator(option.locator);
    if (!claimText.trim()) {
      const suggestion =
        'materialId' in target
          ? `Conteúdo de "${option.label}" corresponde às referências citadas inline (marcadores [N]).`
          : `Conteúdo de "${option.label}" corresponde à questão de origem declarada (instituição/banca e ano) e ao gabarito cadastrado.`;
      setClaimText(suggestion);
    }
  };

  const toggleContentPreview = (locator: string) => {
    setExpandedLocators((prev) => {
      const next = new Set(prev);
      if (next.has(locator)) {
        next.delete(locator);
      } else {
        next.add(locator);
      }
      return next;
    });
  };

  // Tipografia de leitura, perto da do compêndio real (CompendiumReader.tsx): o
  // preview aqui existe pra decidir um claim comparando com o texto real, então
  // precisa se parecer com o texto real, não com um campo de formulário.
  const renderContentPreview = (option: ProvenanceContentOption) => (
    <div className={`rounded-xl border border-stone-200 dark:border-[#243452] bg-white dark:bg-[#0F172A] ${recuo} max-h-80 overflow-y-auto`}>
      <p className={`${bloco} text-teal-700 dark:text-teal-400 mb-2`}>
        {option.label}
      </p>
      {/* Listas e código do SafeMarkdown em 16 px, marcador com contraste; sai quando SafeMarkdown.tsx for medido (HIGIA-15e). */}
      <div className="text-base leading-[1.7] text-stone-800 dark:text-slate-200 [&_:is(ul,ol,blockquote,code)]:text-base [&_ul.list-none>li>span:first-child]:text-teal-700 dark:[&_ul.list-none>li>span:first-child]:text-teal-400">
        <SafeMarkdown content={option.content} />
      </div>
    </div>
  );

  const handleDecideClaim = async (claimId: string, decision: ClaimDecision) => {
    setBusy(true);
    try {
      await contentProvenanceRepository.decideClaim(claimId, decision);
      await load();
    } catch (err) {
      showToast(`Erro ao decidir claim: ${getErrorMessage(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const getLinkForm = (claimId: string): ClaimSourceLinkForm => linkFormByClaim[claimId] ?? emptyLinkForm();

  const setLinkForm = (claimId: string, patch: Partial<ClaimSourceLinkForm>) => {
    setLinkFormByClaim((prev) => ({ ...prev, [claimId]: { ...getLinkForm(claimId), ...patch } }));
  };

  const handleAddSource = async (claimId: string) => {
    const form = getLinkForm(claimId);
    if (!form.source) return;
    setBusy(true);
    try {
      await contentProvenanceRepository.addClaimSource({
        claimId,
        sourceId: form.source.id,
        evidenceRelation: form.evidenceRelation,
        consultationBasis: form.consultationBasis,
        sourceLocator: form.sourceLocator.trim() || null,
      });
      setLinkFormByClaim((prev) => ({ ...prev, [claimId]: emptyLinkForm() }));
      await load();
    } catch (err) {
      showToast(`Erro ao vincular fonte: ${getErrorMessage(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleAttest = async (decision: 'aprovado' | 'rejeitado') => {
    if (!revisionId) return;
    setBusy(true);
    try {
      await contentProvenanceRepository.attestRevision(revisionId, decision);
      showToast(decision === 'aprovado' ? 'Revisão aprovada.' : 'Revisão rejeitada.');
      await load();
      onChanged?.();
    } catch (err) {
      showToast(`Não atestado: ${getErrorMessage(err)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      id="provenance-review-panel"
      ref={panelRef}
      tabIndex={-1}
      data-provenance-status={status ?? undefined}
      className={`bg-white dark:bg-[#0F172A] rounded-3xl border-2 border-teal-500/50 dark:border-teal-500/60 ${recuo} sm:p-8 elev-md space-y-5 text-base ${quebra} animate-in fade-in focus:outline-none`}
    >
      <div className="flex flex-wrap-reverse items-center justify-end gap-2 border-b border-stone-200 dark:border-[#243452] pb-3">
        <div className="flex min-w-0 grow basis-40 flex-wrap items-center gap-2">
          <ShieldCheck className="w-5 h-5 shrink-0 text-teal-700 dark:text-teal-400" />
          <h3 className="min-w-0 font-serif-reading text-lg font-bold text-stone-900 dark:text-slate-100">
            Revisão editorial — {title}
          </h3>
          {status && (
            <span className={`px-2 py-0.5 rounded-full ${selo} ${STATUS_CLASS[status]}`}>
              {STATUS_LABEL[status]}
            </span>
          )}
        </div>
        <button
          type="button"
          id="provenance-review-close"
          onClick={onClose}
          className={botaoDeIcone}
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {toast && (
        <div className="px-3 py-2 rounded-lg bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 font-semibold">
          {toast}
        </div>
      )}

      <p className={textoSuave}>
        Aprovação editorial de conteúdo — não é assinatura digital qualificada. A identidade do autor/revisor vem do
        login autenticado (nunca de texto digitado aqui). Publicar exige pelo menos um claim decidido e a revisão
        atestada como aprovada — isso vale mesmo quando o conteúdo já está correto: é um registro de decisão
        explícito, não uma busca por erros.
      </p>

      {loading ? (
        <p className={textoSuave}>Carregando…</p>
      ) : (
        <>
          {!revisionId || revisionAttested ? (
            <button
              type="button"
              onClick={handleCreateRevision}
              disabled={busy}
              className={`${botaoSecundarioForma} border-teal-200 dark:border-teal-900 bg-teal-50 dark:bg-teal-950/40 hover:bg-teal-100 dark:hover:bg-teal-900/50 text-teal-800 dark:text-teal-300`}
            >
              <FileCheck2 className="w-4 h-4 shrink-0" />
              <span>{revisionId ? 'Criar nova revisão (conteúdo atual)' : 'Criar primeira revisão'}</span>
            </button>
          ) : (
            <>
              <div className={`rounded-2xl border border-stone-200 dark:border-[#243452] ${recuo} space-y-3`}>
                <h4 className="font-bold text-stone-700 dark:text-slate-300">Claims desta revisão</h4>
                {claims.length === 0 ? (
                  <p className={textoSuave}>
                    Nenhum claim registrado ainda. Adicione ao menos um antes de conseguir atestar — um claim de
                    síntese por seção já basta quando o conteúdo está correto, não precisa achar um problema para
                    registrar.
                  </p>
                ) : (
                  <ul className="space-y-3">
                    {claims.map((c) => (
                      <li key={c.id} className="rounded-xl border border-stone-200 dark:border-[#243452] p-[min(0.75rem,3.5vw)] space-y-2">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <span className="min-w-0 flex-1 basis-40 font-semibold text-stone-800 dark:text-slate-200">{c.claimText}</span>
                          <p className={seloNeutro}>{CLAIM_KIND_LABEL[c.claimKind]}</p>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`min-w-0 font-mono-code ${textoSuave}`}>{c.contentLocator}</span>
                          {contentByLocator.has(c.contentLocator) && (
                            <button
                              type="button"
                              onClick={() => toggleContentPreview(c.contentLocator)}
                              className={`${botaoDeLink} underline`}
                            >
                              {expandedLocators.has(c.contentLocator) ? 'Ocultar conteúdo' : 'Ver conteúdo'}
                            </button>
                          )}
                        </div>
                        {expandedLocators.has(c.contentLocator) &&
                          contentByLocator.has(c.contentLocator) &&
                          renderContentPreview(contentByLocator.get(c.contentLocator)!)}
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={textoSuave}>Decisão: {c.decision}</span>
                          {c.requiresSource && (
                            <p className={`${seloDeLista} bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300`}>
                              exige fonte
                            </p>
                          )}
                        </div>
                        <div className="flex gap-2 flex-wrap">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleDecideClaim(c.id, 'aprovado')}
                            className={`${botaoSecundarioForma} flex-wrap border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300`}
                          >
                            Aprovar
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleDecideClaim(c.id, 'requer_correcao_ou_fonte')}
                            className={`${botaoSecundarioForma} flex-wrap border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-300`}
                          >
                            Requer correção/fonte
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleDecideClaim(c.id, 'inferencia_aceita')}
                            className={`${botaoSecundarioForma} flex-wrap border-sky-200 dark:border-sky-900 text-sky-800 dark:text-sky-300`}
                          >
                            Inferência aceita
                          </button>
                        </div>
                        {(claimSourcesByClaim[c.id]?.length ?? 0) > 0 && (
                          <ul className="space-y-1 pt-1">
                            {claimSourcesByClaim[c.id].map((cs) => {
                              const src = sourcesById.get(cs.sourceId);
                              return (
                                <li
                                  key={cs.id}
                                  className="flex items-center gap-1.5 flex-wrap px-2 py-2 rounded-xl bg-stone-50 dark:bg-[#0B1424] border border-stone-200 dark:border-[#243452]"
                                >
                                  <Link2 className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                                  <span className="min-w-0 font-semibold text-stone-700 dark:text-slate-300">
                                    {src?.citationText ?? cs.sourceId}
                                  </span>
                                  <p className="flex flex-wrap gap-1.5 uppercase">
                                    <span className={seloNeutro}>{EVIDENCE_RELATION_LABEL[cs.evidenceRelation]}</span>
                                    <span className={seloNeutro}>{CONSULTATION_BASIS_LABEL[cs.consultationBasis]}</span>
                                  </p>
                                  {cs.sourceLocator && (
                                    <span className={`font-mono-code ${textoSuave}`}>{cs.sourceLocator}</span>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        )}

                        {!revisionAttested && (
                          <div className="space-y-2 pt-2 border-t border-stone-100 dark:border-[#243452]">
                            <SourceSelector
                              id={`source-selector-${c.id}`}
                              selected={getLinkForm(c.id).source}
                              onSelect={(s) => setLinkForm(c.id, { source: s })}
                              onClear={() => setLinkForm(c.id, { source: null })}
                              disabled={busy}
                            />
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <select
                                id={`evidence-relation-${c.id}`}
                                value={getLinkForm(c.id).evidenceRelation}
                                onChange={(e) => setLinkForm(c.id, { evidenceRelation: e.target.value as EvidenceRelation })}
                                className={campo}
                              >
                                <option value="supports">Sustenta</option>
                                <option value="contextualizes">Contextualiza</option>
                                <option value="contradicts">Contradiz</option>
                              </select>
                              <select
                                id={`consultation-basis-${c.id}`}
                                value={getLinkForm(c.id).consultationBasis}
                                onChange={(e) => setLinkForm(c.id, { consultationBasis: e.target.value as ConsultationBasis })}
                                className={campo}
                              >
                                <option value="directly_consulted">Consultada diretamente</option>
                                <option value="indirectly_reported">Reportada indiretamente</option>
                              </select>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                type="text"
                                value={getLinkForm(c.id).sourceLocator}
                                onChange={(e) => setLinkForm(c.id, { sourceLocator: e.target.value })}
                                placeholder="Localização dentro da fonte (opcional, ex.: p. 12, tabela 3)"
                                className={`${campo} flex-1 min-w-0 basis-48`}
                              />
                              <button
                                type="button"
                                disabled={busy || !getLinkForm(c.id).source}
                                onClick={() => handleAddSource(c.id)}
                                className={botaoCheio}
                              >
                                Vincular fonte
                              </button>
                            </div>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}

                <form onSubmit={handleAddClaim} className="pt-2 border-t border-stone-200 dark:border-[#243452] space-y-2">
                  <div className="flex items-center gap-2">
                    <Plus className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                    <span className="font-bold text-stone-700 dark:text-slate-300">Adicionar claim</span>
                  </div>
                  {contentOptions && contentOptions.length > 0 && (
                    <select
                      value={selectedContentOption}
                      onChange={(e) => handleSelectContentOption(e.target.value)}
                      className={campo}
                    >
                      <option value="">Selecionar seção/trecho (preenche texto e localização abaixo)</option>
                      {contentOptions.map((o) => (
                        <option key={o.locator} value={o.locator}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  )}
                  {selectedContentOption &&
                    contentByLocator.has(selectedContentOption) &&
                    renderContentPreview(contentByLocator.get(selectedContentOption)!)}
                  <textarea
                    value={claimText}
                    onChange={(e) => setClaimText(e.target.value)}
                    placeholder="Texto do claim"
                    rows={2}
                    className={`${campo} py-3`}
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <select
                      value={claimKind}
                      onChange={(e) => setClaimKind(e.target.value as ClaimKind)}
                      className={campo}
                    >
                      <option value="source_claim">Afirmação de fonte</option>
                      <option value="synthesized_claim">Síntese</option>
                      <option value="inference">Inferência</option>
                    </select>
                    <input
                      type="text"
                      value={claimLocator}
                      onChange={(e) => setClaimLocator(e.target.value)}
                      placeholder="Localização estável (ex.: section:...:paragraph:1)"
                      className={campo}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <select
                      value={claimRisk}
                      onChange={(e) => setClaimRisk(e.target.value as RiskCategory | '')}
                      className={campo}
                    >
                      <option value="">Categoria de risco (opcional)</option>
                      <option value="alto">Alto</option>
                      <option value="medio">Médio</option>
                      <option value="baixo">Baixo</option>
                    </select>
                    <label className="flex min-h-11 items-center gap-2 text-stone-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={claimRequiresSource}
                        onChange={(e) => setClaimRequiresSource(e.target.checked)}
                        className="w-5 h-5 shrink-0 accent-[#0f766e]"
                      />
                      Exige fonte
                    </label>
                    <button
                      type="submit"
                      disabled={busy || !claimText.trim() || !claimLocator.trim()}
                      className={`ml-auto ${botaoCheio}`}
                    >
                      Adicionar
                    </button>
                  </div>
                </form>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-stone-200 dark:border-[#243452]">
                <button
                  type="button"
                  disabled={busy || claims.length === 0}
                  onClick={() => handleAttest('aprovado')}
                  className={`${botaoSecundarioForma} border-emerald-700 bg-emerald-700 hover:bg-emerald-800 text-white`}
                >
                  Atestar — Aprovar revisão
                </button>
                <button
                  type="button"
                  disabled={busy || claims.length === 0}
                  onClick={() => handleAttest('rejeitado')}
                  className={`${botaoSecundarioForma} flex-wrap border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-300`}
                >
                  Atestar — Rejeitar
                </button>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
