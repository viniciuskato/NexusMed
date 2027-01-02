import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Discipline, Theme } from '../../src/types';

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30000 });

// HIGIA-12b, ACEITE 19 e 20 — "Nova Questão" só cria o que dá para completar depois (R11).

vi.mock('../../src/lib/supabaseClient', async () => ({
  supabase: (await import('./servidorFalso12b')).supabaseFalso,
  isSupabaseConfigured: true,
}));

import { SEM_REDE, servidor } from './servidorFalso12b';
import { AdminCMSView } from '../../src/components/admin/AdminCMSView';
import { StorageService } from '../../src/services/storage';

const disciplina = (id: string, name: string) =>
  ({ id, name, code: id, icon: 'pill', description: '', cycle: 'basico', color: 'teal' }) as unknown as Discipline;
const disciplinas = [disciplina('d1', 'Cardiologia'), disciplina('d2', 'Nefrologia'), disciplina('d3', 'Genética')];
const tema = (id: string, disciplineId: string, name: string): Theme => ({ id, disciplineId, name, description: '', highYield: false, order: 1 });
const temas = [tema('t3', 'd2', 'T3'), tema('t1', 'd1', 'T1'), tema('t2', 'd1', 'T2')];

function Area() {
  const [questoes, setQuestoes] = useState(() => servidor.todas());
  return (
    <AdminCMSView
      disciplines={disciplinas}
      themes={temas}
      questions={questoes}
      compendiums={[]}
      onRefreshData={() => setQuestoes(servidor.todas())}
      onOpenCompendium={vi.fn()}
    />
  );
}

const SEM_TEMA = 'Esta disciplina ainda não tem nenhum tema. Escolha outra para salvar.';
const ANO = 'O ano precisa ficar entre 1980 e 2100.';
const SUCESSO = 'Questão cadastrada com sucesso e indexada no banco!';

const escrever = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const select = (name: string) => screen.getByRole('combobox', { name }) as HTMLSelectElement;
const opcoes = () => within(select('Tema')).queryAllByRole('option').map((o) => o.textContent);
const enunciado = () => screen.getByLabelText('Comando da Questão (Pergunta)') as HTMLInputElement;
const alternativa = (letra: string) => screen.getByPlaceholderText(`Texto da alternativa ${letra}`) as HTMLInputElement;
const salvarRascunho = () => fireEvent.click(screen.getByRole('button', { name: 'Salvar rascunho' }));

const abrirFormulario = () => {
  const tela = render(<Area />);
  fireEvent.click(screen.getByRole('button', { name: /Nova Questão/ }));
  escrever(enunciado(), 'Pergunta nova?');
  for (const letra of ['A', 'B', 'C', 'D']) escrever(alternativa(letra), `Opção ${letra}`);
  return tela;
};

beforeEach(() => {
  localStorage.clear();
  StorageService.setActiveUser('u1');
  window.history.replaceState(null, '', '#/admin');
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  StorageService.setUIState('admin_active_tab', 'questions');
  servidor.reiniciar();
});
afterEach(() => {
  cleanup();
  StorageService.setActiveUser(null);
});

describe('Nova Questão', () => {
  it('ACEITE 19: o tema é sempre um da disciplina escolhida, já no primeiro', async () => {
    abrirFormulario();
    expect([select('Tema').value, opcoes()]).toEqual(['t1', ['T1', 'T2']]);
    escrever(select('Tema'), 't2');
    escrever(select('Disciplina'), 'd2');
    expect([select('Tema').value, opcoes()]).toEqual(['t3', ['T3']]);
    escrever(select('Disciplina'), 'd1');
    expect(select('Tema').value).toBe('t1');
    escrever(select('Disciplina'), 'd3');
    expect(screen.getByText(SEM_TEMA)).toBeTruthy();
    salvarRascunho();
    expect(servidor.chamadas).toEqual([]);
    escrever(select('Disciplina'), 'd2');
    salvarRascunho();
    await screen.findByText(SUCESSO);
    expect(servidor.chamadas).toHaveLength(1);
    expect(servidor.chamadas[0].params).toMatchObject({ p_theme_id: 't3', p_discipline_id: 'd2' });
  });

  it.each([1979, 2101])('ACEITE 20: ano %i não é enviado', (ano) => {
    abrirFormulario();
    escrever(screen.getByLabelText('Ano'), String(ano));
    salvarRascunho();
    expect(screen.getByText(ANO)).toBeTruthy();
    expect(servidor.chamadas).toEqual([]);
  });

  it.each([1980, 2100])('ACEITE 20: ano %i vale', async (ano) => {
    abrirFormulario();
    escrever(screen.getByLabelText('Ano'), String(ano));
    salvarRascunho();
    await screen.findByText(SUCESSO);
    expect(servidor.chamadas[0].params.p_year).toBe(ano);
    expect(screen.queryByText(ANO)).toBeNull();
  });

  it('ACEITE 20: alternativa só com espaços não é enviada, e a tela diz qual', () => {
    abrirFormulario();
    escrever(alternativa('C'), '   ');
    salvarRascunho();
    expect(screen.getByText('Escreva o texto da alternativa C.')).toBeTruthy();
    expect(servidor.chamadas).toEqual([]);
  });

  it.each([
    ['gravação recusada', { code: '23503', message: 'insert or update on table "questions" violates foreign key constraint' }, 'o servidor não aceitou o pedido (código 23503)'],
    ['sem rede', SEM_REDE, 'sem conexão'],
  ])('ACEITE 20: %s — o formulário fica, sem cópia local; de novo, grava uma questão só', async (_nome, erro, motivo) => {
    abrirFormulario();
    servidor.falhar('import_question_draft', erro);
    salvarRascunho();
    salvarRascunho();
    expect(await screen.findByText(`Não deu para salvar: ${motivo}. O que você escreveu continua aqui.`)).toBeTruthy();
    expect(document.body.textContent).not.toContain('violates');
    expect(screen.queryByText(SUCESSO)).toBeNull();
    expect(enunciado().value).toBe('Pergunta nova?');
    expect(alternativa('D').value).toBe('Opção D');
    expect(StorageService.getQuestions()).toEqual([]);
    expect(servidor.chamadas).toHaveLength(1);

    salvarRascunho();
    await screen.findByText(SUCESSO);
    expect(servidor.todas()).toHaveLength(1);
    expect(servidor.todas()[0].publicationStatus).toBe('draft');
    expect(StorageService.getQuestions()).toHaveLength(1);
    expect(screen.queryByText(/Não deu para salvar/)).toBeNull();
  });

  it('o servidor gravou e a resposta se perdeu: tentar de novo não cria a segunda', async () => {
    abrirFormulario();
    servidor.falhar('import_question_draft', SEM_REDE);
    salvarRascunho();
    await screen.findByText(/Não deu para salvar/);
    const [primeiro] = servidor.chamadas;
    // A primeira tinha chegado ao banco.
    await (await import('./servidorFalso12b')).supabaseFalso.rpc('import_question_draft', primeiro.params);
    escrever(enunciado(), 'Pergunta corrigida?');
    salvarRascunho();
    await screen.findByText(SUCESSO);
    expect(servidor.todas().map((q) => q.questionStem)).toEqual(['Pergunta corrigida?']);
  });

  it('ACEITE 20: "Salvar rascunho", "Para lembrar" e "Certa", sem os nomes antigos', async () => {
    abrirFormulario();
    escrever(screen.getByLabelText('Para lembrar'), 'Frase curta.');
    fireEvent.click(screen.getByRole('button', { name: 'Prévia' }));
    expect(screen.queryByRole('button', { name: 'Publicar Questão' })).toBeNull();
    expect(screen.queryByText(/Pérola High-Yield/)).toBeNull();
    expect(screen.queryByText('GABARITO')).toBeNull();
    expect(screen.getByText('Certa')).toBeTruthy();
    expect(screen.getAllByText('Para lembrar').length).toBeGreaterThanOrEqual(2);
    salvarRascunho();
    await waitFor(() => expect(servidor.chamadas).toHaveLength(1));
    expect(servidor.chamadas[0].params.p_high_yield_summary).toBe('Frase curta.');
  });

  it('"Fechar Formulário" desiste da questão como "Cancelar": a próxima não regrava a anterior', async () => {
    abrirFormulario();
    servidor.falhar('import_question_draft', SEM_REDE);
    salvarRascunho();
    await screen.findByText(/Não deu para salvar/);
    fireEvent.click(screen.getByRole('button', { name: 'Fechar Formulário' }));
    fireEvent.click(screen.getByRole('button', { name: /Nova Questão/ }));
    expect(screen.queryByText(/Não deu para salvar/)).toBeNull();
    salvarRascunho();
    await screen.findByText(SUCESSO);
    const ids = servidor.de('import_question_draft').map((p) => p.p_id);
    expect(ids).toHaveLength(2);
    expect(ids[1]).not.toBe(ids[0]);
  });

  it('"Publicar" da lista recusado pelo banco: o motivo sai em português, sem nome de coluna', async () => {
    servidor.reiniciar([
      {
        id: 'pronta',
        disciplineId: 'd1',
        themeId: 't1',
        compendiumRefId: '',
        cycle: 'internato_residencia',
        difficulty: 'medio',
        institution: 'ENARE',
        year: 2024,
        clinicalVignette: '',
        questionStem: 'Rascunho pronto',
        options: [
          { letter: 'A', text: 'Um', isCorrect: true, explanation: 'Porque sim.' },
          { letter: 'B', text: 'Dois', isCorrect: false, explanation: 'Porque não.' },
        ],
        generalCommentary: 'Comentário.',
        highYieldSummary: 'Resumo.',
        tags: [],
        publicationStatus: 'draft',
      },
    ]);
    servidor.falhar('publish_question', { code: 'P0001', message: 'high_yield_summary não pode estar vazio' });
    render(<Area />);
    fireEvent.click(screen.getByRole('button', { name: 'Publicar' }));
    expect(await screen.findByText('Não publicada: o "Para lembrar" não pode ficar vazio')).toBeTruthy();
  });
});
