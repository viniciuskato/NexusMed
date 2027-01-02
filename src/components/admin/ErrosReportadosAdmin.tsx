import React, { useMemo, useState } from 'react';
import {
  materialErrorReportsRepository,
  type ReporteDeErro,
} from '../../repositories/MaterialErrorReportsRepository';
import { useServerLoad } from '../../hooks/useServerLoad';
import { ConnectionNotice } from '../common/ConnectionNotice';
import { getErrorMessage } from '../../utils/errorMessage';
import { dataDoEnvio } from '../material/ListaDeEnvios';
import { MATERIAIS_NA_TELA } from '../../config/materiaisNaTela';
import { bloco, botaoSecundarioForma, cartao, leitura, quebra, recuo, textoSuave } from '../common/estilos';

// Aba "Erros reportados" da Área Editorial (44-G): os erros que os usuários
// apontaram em materiais publicados, com o material, o trecho, o texto, quem e
// quando. O admin marca como resolvido. O texto é de um usuário: aparece só como
// texto puro (nunca HTML nem Markdown).

export const ErrosReportadosAdmin: React.FC = () => {
  const [reportes, setReportes] = useState<ReporteDeErro[]>([]);
  const [ocupadoId, setOcupadoId] = useState<string | null>(null);
  const [aviso, setAviso] = useState('');
  const { status, reload } = useServerLoad(async () => {
    const lista = await materialErrorReportsRepository.listAll();
    // D-18 (QUEST-1): sem materiais na tela, só os erros apontados em questões aparecem (os de material seguem no banco).
    return () => setReportes(MATERIAIS_NA_TELA ? lista : lista.filter((r) => r.questionId));
  }, 'erros-reportados-admin');

  // Abertos primeiro; dentro de cada grupo, do mais novo para o mais antigo (a lista já vem assim).
  const ordenados = useMemo(
    () => [...reportes].sort((a, b) => Number(a.status === 'resolvido') - Number(b.status === 'resolvido')),
    [reportes],
  );
  const abertos = reportes.filter((r) => r.status === 'aberto').length;

  const resolver = async (reporte: ReporteDeErro) => {
    setOcupadoId(reporte.id);
    setAviso('');
    try {
      await materialErrorReportsRepository.resolve(reporte.id);
      await reload();
    } catch (err) {
      setAviso(`Não foi possível marcar como resolvido. ${getErrorMessage(err)}`);
    } finally {
      setOcupadoId(null);
    }
  };

  return (
    <div id="admin-erros-reportados" className="space-y-4">
      <div className={`${cartao} ${recuo} ${quebra} elev-xs`}>
        <h3 className="font-serif-reading text-lg font-bold text-stone-900 dark:text-slate-100">Erros reportados</h3>
        <p className={`${leitura} ${textoSuave}`}>
          {MATERIAIS_NA_TELA
            ? 'Erros que usuários apontaram em materiais e questões publicados.'
            : 'Erros que usuários apontaram em questões publicadas.'} Abertos primeiro.{' '}
          <span data-testid="erros-abertos">
            {abertos === 0 ? 'Nenhum erro aberto.' : `${abertos} aberto${abertos > 1 ? 's' : ''}.`}
          </span>
        </p>
      </div>
      <ConnectionNotice status={status} />
      {aviso && (
        <p role="alert" className={`${leitura} text-rose-800 dark:text-rose-300`}>
          {aviso}
        </p>
      )}
      {reportes.length === 0 ? (
        <p className={`${leitura} ${textoSuave}`}>Nenhum erro foi reportado ainda.</p>
      ) : (
        <ul id="admin-erros-lista" className="space-y-3">
          {ordenados.map((r) => (
            <li
              key={r.id}
              data-status={r.status}
              className={`${cartao} ${recuo} ${quebra} flex flex-col gap-2`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="min-w-0 text-base font-semibold text-slate-900 dark:text-slate-100">
                  {r.materialTitle}
                </p>
                <p
                  className={`shrink-0 px-2 py-0.5 rounded-md ${bloco} ${
                    r.status === 'aberto'
                      ? 'bg-amber-100 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200'
                      : 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200'
                  }`}
                >
                  {r.status === 'aberto' ? 'Aberto' : 'Resolvido'}
                </p>
              </div>
              <p className={`${leitura} ${textoSuave}`}>
                Reportado em {dataDoEnvio(r.createdAt)}
                {r.reporter ? ` · por ${r.reporter.name || r.reporter.email}` : ''}
                {r.status === 'resolvido' && r.resolvedAt ? ` · resolvido em ${dataDoEnvio(r.resolvedAt)}` : ''}
              </p>
              <p data-testid="reporte-texto" className={`${leitura} text-slate-800 dark:text-slate-200 whitespace-pre-wrap`}>
                {r.description}
              </p>
              {r.excerpt && (
                <blockquote
                  data-testid="reporte-trecho"
                  className={`pl-3 border-l-2 border-slate-300 dark:border-slate-600 ${leitura} ${textoSuave} whitespace-pre-wrap`}
                >
                  {r.excerpt}
                </blockquote>
              )}
              {r.status === 'aberto' && (
                <div className="pt-1">
                  <button
                    type="button"
                    disabled={ocupadoId === r.id}
                    onClick={() => void resolver(r)}
                    className={`${botaoSecundarioForma} border-[#0f766e] bg-[#0f766e] hover:bg-[#115e59] text-white`}
                  >
                    {ocupadoId === r.id ? 'Marcando…' : 'Marcar como resolvido'}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
