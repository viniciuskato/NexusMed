import React, { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { SourceSummary } from '../../types';
import { contentProvenanceRepository } from '../../repositories/ContentProvenanceRepository';
import { botaoDeIcone, campo, quebra, textoSuave } from '../common/estilos';

// ============================================================================
// SourceSelector (Prompt 21-D)
// ============================================================================
//
// Seletor pesquisável de `sources`, reusado pelo painel de revisão (vínculo
// claim -> fonte) e pela associação de referência de material -> fonte.
// Busca por título/autoria/ano (embutidos em citation_text, o catálogo não
// tem campos estruturados separados) ou DOI/URL. Sem CRUD de fontes — se o
// catálogo não tiver a fonte procurada, mostra "fonte não cadastrada" e para
// por aí (nenhuma criação nem metadado inventado).
// ============================================================================

interface SourceSelectorProps {
  id?: string;
  selected: SourceSummary | null;
  onSelect: (source: SourceSummary) => void;
  onClear?: () => void;
  disabled?: boolean;
}

export default function SourceSelector({ id, selected, onSelect, onClear, disabled }: SourceSelectorProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SourceSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [searched, setSearched] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    const timeout = setTimeout(async () => {
      try {
        const r = await contentProvenanceRepository.searchSources(query);
        if (!cancelled) setResults(r);
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) {
          setLoading(false);
          setSearched(true);
        }
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [query, open]);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  return (
    <div ref={containerRef} className="relative">
      {selected ? (
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl border border-teal-200 dark:border-teal-900 bg-teal-50 dark:bg-teal-950/40">
          <div className={`flex-1 min-w-0 ${quebra}`}>
            <p className="text-base text-stone-800 dark:text-slate-200 font-semibold">{selected.citationText}</p>
            {selected.url && (
              <a
                href={selected.url}
                target="_blank"
                rel="noreferrer"
                className="flex min-h-11 items-center text-sm text-teal-800 dark:text-teal-300 underline"
              >
                {selected.url}
              </a>
            )}
          </div>
          {!disabled && onClear && (
            <button
              type="button"
              onClick={onClear}
              className={botaoDeIcone}
              title="Trocar fonte"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      ) : (
        <div className="relative">
          <Search className="w-4 h-4 text-slate-500 dark:text-slate-400 pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            id={id}
            type="text"
            disabled={disabled}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={() => setOpen(true)}
            placeholder="Buscar fonte por título, autoria, ano, DOI ou URL..."
            className={`${campo} pl-10 disabled:opacity-50`}
          />
        </div>
      )}

      {open && !selected && (
        <div className="absolute z-30 mt-1 w-full max-h-56 overflow-y-auto rounded-lg border border-stone-200 dark:border-[#243452] bg-white dark:bg-[#0F172A] elev-md">
          {loading ? (
            <p className={`px-3 py-2 text-base ${textoSuave}`}>Buscando…</p>
          ) : results.length === 0 ? (
            <p className={`px-3 py-2 text-base ${textoSuave}`}>
              {searched ? 'Fonte não cadastrada.' : 'Digite para buscar.'}
            </p>
          ) : (
            <ul>
              {results.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onSelect(s);
                      setQuery('');
                      setOpen(false);
                    }}
                    className={`w-full min-h-11 text-left px-3 py-2 hover:bg-stone-100 dark:hover:bg-[#1A2845] border-b border-stone-100 dark:border-[#243452] last:border-b-0 cursor-pointer ${quebra}`}
                  >
                    <p className="text-base text-stone-800 dark:text-slate-200 font-semibold">{s.citationText}</p>
                    <p className={`text-base ${textoSuave} flex flex-wrap items-center gap-x-2`}>
                      <span>{s.tipo}</span>
                      {s.url && <span className="min-w-0">{s.url}</span>}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
