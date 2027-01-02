import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Discipline, Question, Theme } from '../../src/types';

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30000 });

// HIGIA-12b — completar a questão colada e publicar só a completa (ACEITE 1 e 3 a 18, e 21).

vi.mock('../../src/lib/supabaseClient', async () => ({
  supabase: (await import('./servidorFalso12b')).supabaseFalso,
  isSupabaseConfigured: true,
}));

import { SEM_REDE, servidor } from './servidorFalso12b';
import { AdminCMSView } from '../../src/components/admin/AdminCMSView';
import { CompletarQuestao } from '../../src/components/admin/CompletarQuestao';
import { StorageService } from '../../src/services/storage';

const COMENTARIO_PADRAO = 'Comentário cadastrado via Painel Administrativo.';
const RESUMO_PADRAO = 'Conceito chave adicionado pelo autor.';
const LINHA_DE_Q = 'Falta: explicação de B, C e D, o comentário e o "Para lembrar".';
const MUDOU = 'Esta questão mudou desde que você abriu. Nada foi salvo.';
const RECUPERADO = 'Recuperamos o que você não tinha salvado.';

const disciplina = (id: string, name: string) =>
  ({ id, name, code: id, icon: 'pill', description: '', cycle: 'basico', color: 'teal' }) as unknown as Discipline;
const disciplinas = [disciplina('d1', 'Cardiologia'), disciplina('d2', 'Nefrologia'), disciplina('d3', 'Genética')];
const tema = (id: string, disciplineId: string, name: string): Theme => ({ id, disciplineId, name, description: '', highYield: false, order: 1 });
// A lista geral de temas começa pelo da disciplina 2 (ACEITE 19).
const temas = [tema('t3', 'd2', 'T3'), tema('t1', 'd1', 'T1'), tema('t2', 'd1', 'T2')];

/** Q: rascunho colado, alternativas A a D, B certa, só A com explicação, comentário e "Para lembrar" padrão. */
const q = (extra: Partial<Question> = {}): Question => ({
  id: 'q',
  disciplineId: 'd1',
  themeId: 't1',
  compendiumRefId: '',
  cycle: 'internato_residencia',
  difficulty: 'dificil',
  institution: 'ENARE',
  year: 2024,
  clinicalVignette: 'Caso fictício.',
  questionStem: 'Enunciado de exemplo',
  options: ['A', 'B', 'C', 'D'].map((letter) => ({
    letter,
    text: `Texto da ${letter}`,
    isCorrect: letter === 'B',
    explanation: letter === 'A' ? 'Explicação A pronta.' : '',
  })),
  generalCommentary: COMENTARIO_PADRAO,
  highYieldSummary: RESUMO_PADRAO,
  tags: ['Admin', 'CMS', 'Custom'],
  publicationStatus: 'draft',
  ...extra,
});

const completa = (extra: Partial<Question> = {}): Question =>
  q({
    options: q().options.map((o) => ({ ...o, explanation: `Explicação ${o.letter} pronta.` })),
    generalCommentary: 'Comentário pronto.',
    highYieldSummary: 'Resumo pronto.',
    ...extra,
  });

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

const abrirArea = (...iniciais: Question[]) => {
  servidor.reiniciar(iniciais);
  return render(<Area />);
};
/** Saiu pelo menu e voltou: outra entrada do histórico, sem a tela de completar. */
const voltarDoInicio = (desmontar: () => void) => {
  desmontar();
  window.history.pushState(null, '', '#/admin');
  return render(<Area />);
};

/** Recarregar a página: o React não desmonta nada, e a entrada do histórico fica como estava. */
const recarregar = (desmontar: () => void) => {
  const entrada = window.history.state;
  desmontar();
  window.history.replaceState(entrada, '');
  return render(<Area />);
};

const botao = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const semBotao = (name: string | RegExp) => expect(screen.queryByRole('button', { name })).toBeNull();
const clicar = (name: string | RegExp) => fireEvent.click(botao(name));
const campo = (name: string) => screen.getByRole('textbox', { name }) as HTMLTextAreaElement;
const explicacao = (letra: string) => campo(`Explicação da alternativa ${letra}`);
const digitar = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const salvar = () => botao('Salvar');

const completar = async (rotulo = 'Completar') => {
  clicar(rotulo);
  await screen.findByRole('textbox', { name: 'Explicação da alternativa A' });
};
const preencherTudo = (b = 'b1') => {
  digitar(explicacao('B'), b);
  digitar(explicacao('C'), 'c1');
  digitar(explicacao('D'), 'd1');
  digitar(campo('Comentário da questão'), 'Comentário escrito.');
  digitar(campo('Para lembrar'), 'Resumo escrito.');
};
const salvarEEsperar = async () => {
  fireEvent.click(salvar());
  await screen.findByText('Salvo.');
};
const guardado = () => StorageService.getUIState<Record<string, unknown>>('completar_questoes', {});

beforeEach(() => {
  localStorage.clear();
  StorageService.setActiveUser('u1');
  window.history.replaceState(null, '', '#/admin');
  Element.prototype.scrollIntoView = vi.fn();
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  StorageService.setUIState('admin_active_tab', 'questions');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  StorageService.setActiveUser(null);
});

describe('lista', () => {
  it('ACEITE 1 (regressão HIGIA-VAL, achado 1): a questão colada diz o que falta, tem "Completar" e não tem "Publicar"', async () => {
    abrirArea(q());
    expect(await screen.findByText(LINHA_DE_Q)).toBeTruthy();
    expect(botao('Completar')).toBeTruthy();
    semBotao('Publicar');
    semBotao('Editar');
    expect(botao('Publicar rascunhos (0)').disabled).toBe(true);
  });

  it.each([
    ['1 alternativa', { options: completa().options.slice(1, 2) }, 'tem menos de 2 alternativas'],
    ['C sem texto', { options: completa().options.map((o) => (o.letter === 'C' ? { ...o, text: ' ' } : o)) }, 'a alternativa C está sem texto'],
    ['sem certa', { options: completa().options.map((o) => ({ ...o, isCorrect: false })) }, 'não tem alternativa certa marcada'],
    ['duas certas', { options: completa().options.map((o) => ({ ...o, isCorrect: o.letter < 'C' })) }, 'tem mais de uma alternativa certa'],
  ])('ACEITE 13: %s', async (_nome, extra, motivo) => {
    abrirArea(completa(extra));
    expect(await screen.findByText(`Esta questão não pode ser completada aqui: ${motivo}. Exclua e importe de novo.`)).toBeTruthy();
    semBotao('Completar');
    semBotao('Editar');
    semBotao('Publicar');
    expect(botao('Excluir questão')).toBeTruthy();
    expect(botao('Publicar rascunhos (0)').disabled).toBe(true);
  });

  it('ACEITE 14: arquivada sem ações de rascunho; publicada só despublica; despublicada completa publica e edita', async () => {
    const { unmount } = abrirArea(completa({ publicationStatus: 'archived' }));
    await screen.findByText('Enunciado de exemplo');
    for (const nome of ['Completar', 'Editar', 'Publicar', 'Despublicar']) semBotao(nome);
    unmount();

    abrirArea(completa({ publicationStatus: 'published' }));
    await screen.findByText('Enunciado de exemplo');
    for (const nome of ['Completar', 'Editar', 'Publicar']) semBotao(nome);
    clicar('Despublicar');
    expect(await screen.findByRole('button', { name: 'Publicar' })).toBeTruthy();
    expect(botao('Editar')).toBeTruthy();
    semBotao('Completar');
  });

  it('ACEITE 12: "Publicar rascunhos (N)" conta e envia só os completos; a falha aparece na tela', async () => {
    const um = completa({ id: 'um', questionStem: 'Rascunho completo' });
    const dois = q({ id: 'dois', questionStem: 'Rascunho com falta' });
    const tres = completa({ id: 'tres', questionStem: 'Rascunho sem texto em C', options: completa().options.map((o) => (o.letter === 'C' ? { ...o, text: '' } : o)) });
    const quatro = completa({ id: 'quatro', questionStem: 'Arquivada completa', publicationStatus: 'archived' });
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(true);
    abrirArea(um, dois, tres, quatro);
    servidor.falhar('publish_question', { code: 'P0001', message: 'general_commentary não pode estar vazio' });
    await screen.findByText('Rascunho completo');
    clicar('Publicar rascunhos (1)');
    expect(confirmar).toHaveBeenCalledWith('Publicar 1 questão completa? Ela fica visível para os estudantes na hora.');
    expect(await screen.findByText('Não publicadas: 1')).toBeTruthy();
    const falhas = screen.getByText('Não publicadas: 1').parentElement!;
    expect(falhas.textContent).toContain('Rascunho completo');
    // O banco cita a coluna; a tela diz o mesmo nas palavras de quem usa.
    expect(falhas.textContent).toContain('o comentário não pode ficar vazio');
    expect(falhas.textContent).not.toContain('general_commentary');
    expect(servidor.de('publish_question')).toEqual([{ p_question_id: 'um' }]);
  });

  it('ACEITE 12: duas completas falam no plural; com texto por salvar na completa, ela sai da conta', async () => {
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { unmount } = abrirArea(completa({ id: 'um' }), completa({ id: 'outra' }));
    await screen.findByRole('button', { name: 'Publicar rascunhos (2)' });
    clicar('Publicar rascunhos (2)');
    expect(confirmar).toHaveBeenCalledWith('Publicar 2 questões completas? Elas ficam visíveis para os estudantes na hora.');
    unmount();

    abrirArea(completa());
    await completar('Editar');
    digitar(explicacao('B'), 'mudei');
    clicar('Voltar à lista');
    expect((await screen.findByRole('button', { name: 'Publicar rascunhos (0)' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('ACEITE 15: "Publicar" na lista com texto por salvar abre a tela com o texto, sem publicar', async () => {
    abrirArea(completa());
    await completar('Editar');
    digitar(explicacao('B'), 'ainda não salvei');
    clicar('Voltar à lista');
    await screen.findByRole('button', { name: 'Publicar' });
    clicar('Publicar');
    await screen.findByRole('textbox', { name: 'Explicação da alternativa B' });
    expect(explicacao('B').value).toBe('ainda não salvei');
    expect(screen.getByText(RECUPERADO)).toBeTruthy();
    expect(servidor.de('publish_question')).toHaveLength(0);
  });
});

describe('tela de completar', () => {
  it('ACEITE 3: abre com o que falta, campos padrão vazios, "Salvar" desligado; a conta acompanha o que se digita', async () => {
    abrirArea(q());
    await completar();
    expect(screen.getByRole('heading', { name: 'Completar questão' })).toBeTruthy();
    expect(screen.getByText('ENARE (2024)')).toBeTruthy();
    expect(screen.getByText('B · gabarito')).toBeTruthy();
    expect(screen.getByText('Falta para publicar: 5')).toBeTruthy();
    expect([explicacao('B').value, campo('Comentário da questão').value, campo('Para lembrar').value]).toEqual(['', '', '']);
    expect(document.body.textContent).not.toContain(COMENTARIO_PADRAO);
    expect(document.body.textContent).not.toContain(RESUMO_PADRAO);
    expect(salvar().disabled).toBe(true);
    expect(guardado()).toEqual({});
    clicar('Explicação C');
    expect(document.activeElement).toBe(explicacao('C'));
    digitar(explicacao('B'), 'b1');
    expect(screen.getByText('Falta para publicar: 4')).toBeTruthy();
    expect(salvar().disabled).toBe(false);
    digitar(explicacao('B'), '');
    expect(screen.getByText('Falta para publicar: 5')).toBeTruthy();
    expect(salvar().disabled).toBe(true);
    expect(guardado()).toEqual({});
  });

  it('ACEITE 4: salvar incompleta manda um envio inteiro, com o que a tela não mostra igual ao do servidor', async () => {
    abrirArea(q());
    await completar();
    digitar(explicacao('B'), '  b1  ');
    await salvarEEsperar();
    expect(servidor.de('update_question_draft')).toEqual([
      {
        p_id: 'q',
        p_discipline_id: 'd1',
        p_theme_id: 't1',
        p_cycle: 'internato_residencia',
        p_difficulty: 'dificil',
        p_institution: 'ENARE',
        p_year: 2024,
        p_clinical_vignette: 'Caso fictício.',
        p_question_stem: 'Enunciado de exemplo',
        p_general_commentary: '',
        p_high_yield_summary: '',
        p_tags: ['Admin', 'CMS', 'Custom'],
        p_options: [
          { letter: 'A', text: 'Texto da A', explanation: 'Explicação A pronta.', is_correct: false },
          { letter: 'B', text: 'Texto da B', explanation: 'b1', is_correct: true },
          { letter: 'C', text: 'Texto da C', explanation: '', is_correct: false },
          { letter: 'D', text: 'Texto da D', explanation: '', is_correct: false },
        ],
      },
    ]);
    expect(screen.getByText('Falta para publicar: 4')).toBeTruthy();
    expect(salvar().disabled).toBe(true);
    expect(guardado()).toEqual({});
  });

  it('ACEITE 5: "Publicar" só com tudo salvo, e publica uma vez, depois do envio', async () => {
    abrirArea(q());
    await completar();
    preencherTudo();
    semBotao('Publicar');
    expect(screen.getByText('Nada falta. Salve para poder publicar.')).toBeTruthy();
    await salvarEEsperar();
    expect(screen.getByText('Questão completa.')).toBeTruthy();
    expect(botao('Publicar')).toBeTruthy();
    digitar(explicacao('B'), 'b2');
    semBotao('Publicar');
    await salvarEEsperar();
    clicar('Publicar');
    expect(await screen.findByText('Questão publicada — visível para estudantes agora.')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Explicação da alternativa B' })).toBeNull();
    expect(servidor.chamadas.map((c) => c.nome)).toEqual(['update_question_draft', 'update_question_draft', 'publish_question']);
    expect(servidor.questao('q')?.options[1].explanation).toBe('b2');
  });

  it('ACEITE 6: o que se digita com o envio em curso continua por salvar, e volta depois de remontar', async () => {
    const { unmount } = abrirArea(q());
    await completar();
    preencherTudo('b1');
    const soltar = servidor.segurar('update_question_draft');
    fireEvent.click(salvar());
    await waitFor(() => expect(servidor.de('update_question_draft')).toHaveLength(1));
    expect(salvar().disabled).toBe(true);
    expect(explicacao('B').disabled).toBe(false);
    digitar(explicacao('B'), 'b2');
    await act(async () => soltar());
    await screen.findByText('Salvo.').catch(() => undefined);
    await waitFor(() => expect(salvar().disabled).toBe(false));
    expect(explicacao('B').value).toBe('b2');
    semBotao('Publicar');
    recarregar(unmount);
    expect(await screen.findByText(RECUPERADO)).toBeTruthy();
    expect(explicacao('B').value).toBe('b2');
    expect(screen.queryByText(MUDOU)).toBeNull();
  });

  it('sair com o envio em curso e voltar antes da resposta: sem aviso falso de mudança', async () => {
    const { unmount } = abrirArea(q());
    await completar();
    digitar(explicacao('B'), 'b1');
    const soltar = servidor.segurar('update_question_draft');
    fireEvent.click(salvar());
    await waitFor(() => expect(servidor.de('update_question_draft')).toHaveLength(1));
    voltarDoInicio(unmount);
    clicar('Completar');
    await act(async () => soltar());
    await screen.findByRole('textbox', { name: 'Explicação da alternativa B' });
    expect(explicacao('B').value).toBe('b1');
    expect(screen.queryByText(MUDOU)).toBeNull();
    expect(screen.queryByText(RECUPERADO)).toBeNull();
    expect(guardado()).toEqual({});
  });

  it('ACEITE 7: salvar, editar e salvar de novo não acusa mudança', async () => {
    abrirArea(q({ institution: 'ENARE ' }));
    await completar();
    digitar(explicacao('B'), 'primeiro');
    await salvarEEsperar();
    digitar(explicacao('B'), 'segundo');
    await salvarEEsperar();
    const envios = servidor.de('update_question_draft');
    expect(envios).toHaveLength(2);
    expect((envios[1].p_options as { explanation: string }[])[1].explanation).toBe('segundo');
    expect(screen.queryByText(MUDOU)).toBeNull();
  });

  it('ACEITE 8: publicação recusada fica na tela, com o motivo', async () => {
    abrirArea(completa());
    await completar('Editar');
    servidor.falhar('publish_question', { code: 'P0001', message: 'todas as alternativas precisam de explicação preenchida' });
    clicar('Publicar');
    expect(await screen.findByText('Não publicada: todas as alternativas precisam de explicação preenchida')).toBeTruthy();
    expect(explicacao('B').value).toBe('Explicação B pronta.');
    expect(servidor.questao('q')?.publicationStatus).toBe('draft');
    expect(screen.queryByText('Questão publicada — visível para estudantes agora.')).toBeNull();
  });

  it.each<[string, Partial<Question>]>([
    ['outra aba salvou', { generalCommentary: 'Comentário da outra aba.' }],
    ['só as etiquetas mudaram', { tags: ['Outra'] }],
    ['outra aba publicou', { publicationStatus: 'published' as const, generalCommentary: 'Comentário da outra aba.' }],
  ])('ACEITE 9: %s — nada é gravado, o digitado fica e "Ver a versão atual" mostra o novo', async (_nome, mudanca) => {
    abrirArea(q());
    await completar();
    digitar(explicacao('B'), 'meu texto');
    servidor.alterar('q', mudanca);
    fireEvent.click(salvar());
    expect(await screen.findByText(MUDOU)).toBeTruthy();
    expect(explicacao('B').value).toBe('meu texto');
    expect(salvar().disabled).toBe(true);
    expect(servidor.de('update_question_draft')).toHaveLength(0);
    clicar('Ver a versão atual');
    await waitFor(() => expect(screen.queryByText(MUDOU)).toBeNull());
    expect(explicacao('B').value).toBe('');
    if (mudanca.generalCommentary) expect(campo('Comentário da questão').value).toBe('Comentário da outra aba.');
    expect(guardado()).toEqual({});
    if (mudanca.publicationStatus) {
      expect(salvar().disabled).toBe(true);
      expect(explicacao('B').readOnly).toBe(true);
      expect(screen.getByText('publicada')).toBeTruthy();
      semBotao('Publicar');
    }
  });

  it('ACEITE 9: outra aba excluiu — nada é gravado e só resta "Voltar à lista"', async () => {
    abrirArea(q());
    await completar();
    digitar(explicacao('B'), 'meu texto');
    servidor.apagar('q');
    fireEvent.click(salvar());
    expect(await screen.findByText('Esta questão não existe mais.')).toBeTruthy();
    expect(explicacao('B').value).toBe('meu texto');
    expect(salvar().disabled).toBe(true);
    semBotao('Ver a versão atual');
    expect(screen.getAllByRole('button', { name: 'Voltar à lista' })).toHaveLength(2);
    expect(servidor.de('update_question_draft')).toHaveLength(0);
  });

  it('ACEITE 10: texto recuperado sobre versão mais nova avisa e não grava', async () => {
    const { unmount } = abrirArea(q());
    await completar();
    digitar(explicacao('B'), 'digitado antes');
    clicar('Voltar à lista');
    unmount();
    servidor.alterar('q', { generalCommentary: 'Comentário novo.' });
    window.history.pushState(null, '', '#/admin');
    const segunda = render(<Area />);
    await completar();
    expect(screen.getByText(MUDOU)).toBeTruthy();
    expect(explicacao('B').value).toBe('digitado antes');
    expect(screen.queryByText(RECUPERADO)).toBeNull();
    expect(salvar().disabled).toBe(true);
    fireEvent.click(salvar());
    clicar('Ver a versão atual');
    await waitFor(() => expect(campo('Comentário da questão').value).toBe('Comentário novo.'));
    expect(explicacao('B').value).toBe('');
    voltarDoInicio(segunda.unmount);
    await completar();
    expect(explicacao('B').value).toBe('');
    expect(screen.queryByText(RECUPERADO)).toBeNull();
    expect(servidor.de('update_question_draft')).toHaveLength(0);
  });

  it('ACEITE 11: o digitado volta depois de sair ou remontar, por conta; "Descartar" traz o do servidor', async () => {
    let tela = abrirArea(q());
    await completar();
    digitar(explicacao('B'), 'guardado');
    tela = voltarDoInicio(tela.unmount);
    await completar();
    expect(explicacao('B').value).toBe('guardado');
    expect(screen.getByText(RECUPERADO)).toBeTruthy();
    tela = recarregar(tela.unmount);
    expect(await screen.findByText(RECUPERADO)).toBeTruthy();
    expect(explicacao('B').value).toBe('guardado');

    StorageService.setActiveUser('u2');
    StorageService.setUIState('admin_active_tab', 'questions');
    tela = voltarDoInicio(tela.unmount);
    await completar();
    expect(explicacao('B').value).toBe('');
    expect(screen.queryByText(RECUPERADO)).toBeNull();

    StorageService.setActiveUser('u1');
    tela = voltarDoInicio(tela.unmount);
    await completar();
    clicar('Descartar');
    expect(explicacao('B').value).toBe('');
    expect(screen.queryByText(RECUPERADO)).toBeNull();
    expect(guardado()).toEqual({});

    digitar(explicacao('B'), 'salvo');
    await salvarEEsperar();
    voltarDoInicio(tela.unmount);
    await completar();
    expect(explicacao('B').value).toBe('salvo');
    expect(screen.queryByText(RECUPERADO)).toBeNull();
  });

  it('ACEITE 16: volta à lista com a mesma busca, o mesmo filtro e a mesma rolagem, pela seta e pelo voltar do navegador', async () => {
    let y = 0;
    Object.defineProperty(window, 'scrollY', { configurable: true, get: () => y });
    const rolar = async (para: number) => {
      y = para;
      fireEvent.scroll(window);
      await act(() => new Promise<void>((ok) => requestAnimationFrame(() => ok())));
    };
    const ultimaRolagem = () => vi.mocked(window.scrollTo).mock.calls.at(-1);
    abrirArea(q());
    await screen.findByText(LINHA_DE_Q);
    fireEvent.change(screen.getByPlaceholderText('Buscar por enunciado, instituição, ano ou tag...'), { target: { value: 'exemplo' } });
    clicar(/^Não publicadas/);
    const conferirLista = async () => {
      expect((screen.getByPlaceholderText('Buscar por enunciado, instituição, ano ou tag...') as HTMLInputElement).value).toBe('exemplo');
      expect(botao(/^Não publicadas/).getAttribute('aria-pressed')).toBe('true');
      await waitFor(() => expect(ultimaRolagem()).toEqual([0, 900]));
    };

    await rolar(900);
    await completar();
    await rolar(300);
    clicar('Voltar à lista');
    await conferirLista();

    await rolar(900);
    await completar();
    digitar(explicacao('B'), 'fica comigo');
    await rolar(300);
    act(() => window.history.back());
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Explicação da alternativa B' })).toBeNull());
    await conferirLista();
    await completar();
    expect(explicacao('B').value).toBe('fica comigo');
    // Sem entrada sobrando: a lista está logo abaixo.
    clicar('Voltar à lista');
    await waitFor(() => expect(window.history.state).toBeNull());
  });

  it('saiu pela barra do app: um "voltar" chega à lista, sem entrada sobrando, e o texto fica guardado', async () => {
    const primeira = abrirArea(q());
    await completar();
    digitar(explicacao('B'), 'fica comigo');
    // Como o App faz ao trocar de tela pelo menu: a área sai e só depois vem a entrada da outra tela.
    primeira.unmount();
    window.history.pushState(null, '', '#/dashboard');
    const voltou = new Promise((ok) => window.addEventListener('popstate', ok, { once: true }));
    act(() => window.history.back());
    await act(async () => void (await voltou));
    render(<Area />);

    expect(await screen.findByText(LINHA_DE_Q)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Completar questão' })).toBeNull();
    await waitFor(() => expect(window.history.state).toBeNull());
    await completar();
    expect(explicacao('B').value).toBe('fica comigo');
  });

  it('ACEITE 17: dois toques em "Salvar" mandam um envio; sem rede, o aviso e o texto intacto', async () => {
    abrirArea(q());
    await completar();
    digitar(explicacao('B'), 'b1');
    servidor.falhar('update_question_draft', SEM_REDE);
    fireEvent.click(salvar());
    fireEvent.click(salvar());
    expect(await screen.findByText('Não deu para salvar: sem conexão. O que você escreveu continua aqui.')).toBeTruthy();
    expect(servidor.de('update_question_draft')).toHaveLength(1);
    expect(explicacao('B').value).toBe('b1');
    expect(salvar().disabled).toBe(false);
    expect(Object.keys(guardado())).toEqual(['q']);
  });

  it('sem rede ao abrir: aviso, o digitado continua à vista, e "Salvar" não grava', async () => {
    const { unmount } = abrirArea(q());
    await completar();
    digitar(explicacao('B'), 'b1');
    servidor.semRede = true;
    voltarDoInicio(unmount);
    clicar('Completar');
    expect(await screen.findByRole('button', { name: 'Tentar agora' })).toBeTruthy();
    expect(explicacao('B').value).toBe('b1');
    fireEvent.click(salvar());
    expect(await screen.findByText('Não deu para salvar: sem conexão. O que você escreveu continua aqui.')).toBeTruthy();
    expect(servidor.de('update_question_draft')).toHaveLength(0);
  });

  it('ACEITE 18: cada campo tem nome próprio, a conta é anunciada e os controles são de teclado', async () => {
    abrirArea(q());
    await completar();
    const nomes = screen.getAllByRole('textbox').map((e) => e.getAttribute('aria-label') ?? (e as HTMLTextAreaElement).labels?.[0]?.textContent);
    expect(nomes).toEqual([
      'Explicação da alternativa A',
      'Explicação da alternativa B',
      'Explicação da alternativa C',
      'Explicação da alternativa D',
      'Comentário da questão',
      'Para lembrar',
    ]);
    const anuncio = screen.getByText('Falta para publicar: 5').closest('[role="status"]');
    expect(anuncio).not.toBeNull();
    for (const nome of ['Voltar à lista', 'Salvar', 'Explicação B', 'Comentário', 'Para lembrar']) {
      expect(botao(nome).tagName).toBe('BUTTON');
      expect(botao(nome).tabIndex).toBe(0);
    }
  });

  it('ACEITE 21: tema de outra disciplina — escolhe quem completa, e só então salva', async () => {
    abrirArea(completa({ themeId: 't3' }));
    expect(await screen.findByText('Falta: o tema.')).toBeTruthy();
    semBotao('Publicar');
    expect(botao('Publicar rascunhos (0)').disabled).toBe(true);
    await completar();
    const recado = 'O tema desta questão é de outra disciplina. Escolha um tema de Cardiologia para poder salvar.';
    expect(screen.getByText(recado)).toBeTruthy();
    const select = screen.getByRole('combobox', { name: 'Tema' }) as HTMLSelectElement;
    expect(select.value).toBe('');
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Escolha o tema', 'T1', 'T2']);
    expect(screen.getByText('Falta para publicar: 1')).toBeTruthy();
    clicar('Tema');
    expect(document.activeElement).toBe(select);
    digitar(explicacao('B'), 'outro texto');
    expect(salvar().disabled).toBe(true);
    fireEvent.change(select, { target: { value: 't2' } });
    expect(salvar().disabled).toBe(false);
    await salvarEEsperar();
    expect(servidor.de('update_question_draft')).toHaveLength(1);
    expect(servidor.de('update_question_draft')[0].p_theme_id).toBe('t2');
    expect(botao('Publicar')).toBeTruthy();
    clicar('Voltar à lista');
    await completar('Editar');
    expect(screen.queryByText(recado)).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Tema' })).toBeNull();
  });

  it('ACEITE 21: tema certo nunca mostra o campo; disciplina sem tema tem o seu recado e não salva', async () => {
    const { unmount } = abrirArea(q());
    await completar();
    expect(screen.queryByRole('combobox', { name: 'Tema' })).toBeNull();
    unmount();

    window.history.replaceState(null, '', '#/admin');
    localStorage.removeItem('synapse_u1_ui_completar_questoes_v1');
    abrirArea(q({ disciplineId: 'd3' }));
    await completar();
    expect(screen.getByText('Genética ainda não tem nenhum tema, então não dá para salvar esta questão.')).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'Tema' })).toBeNull();
    digitar(explicacao('B'), 'b1');
    expect(salvar().disabled).toBe(true);
  });
});

/** A tela de completar sozinha, como em outra aba do mesmo navegador: o mesmo aparelho e o mesmo servidor. */
const abrirAba = async () => {
  const aba = render(
    <CompletarQuestao
      questionId="q"
      disciplines={disciplinas}
      themes={temas}
      onVoltar={vi.fn()}
      onPublicada={vi.fn()}
      onAlterada={vi.fn()}
    />,
    { container: document.body.appendChild(document.createElement('div')) }
  );
  const na = within(aba.container);
  const caixa = (letra: string) => na.getByRole('textbox', { name: `Explicação da alternativa ${letra}` }) as HTMLTextAreaElement;
  await na.findByRole('textbox', { name: 'Explicação da alternativa B' });
  return {
    na,
    caixa,
    fechar: aba.unmount,
    salvar: () => na.getByRole('button', { name: 'Salvar' }) as HTMLButtonElement,
    salvarEEsperar: async () => {
      fireEvent.click(na.getByRole('button', { name: 'Salvar' }));
      await na.findByText('Salvo.');
    },
  };
};
const explicacaoNoServidor = (letra: string) => servidor.questao('q')?.options.find((o) => o.letter === letra)?.explanation;

describe('duas abas', () => {
  it.each([
    ['a segunda escreve antes da primeira', false],
    ['a primeira escreve antes da segunda', true],
  ])('B1: %s — salvar na primeira não apaga o texto da outra nem o deixa gravar por cima', async (_nome, primeiraAntes) => {
    servidor.reiniciar([q()]);
    const um = await abrirAba();
    const dois = await abrirAba();
    if (primeiraAntes) digitar(um.caixa('B'), 'da aba 1');
    digitar(dois.caixa('C'), 'da aba 2');
    dois.fechar();
    if (!primeiraAntes) digitar(um.caixa('B'), 'da aba 1');
    await um.salvarEEsperar();
    um.fechar();

    const de_novo = await abrirAba();
    expect(de_novo.caixa('C').value).toBe('da aba 2');
    expect(de_novo.na.getByText(MUDOU)).toBeTruthy();
    expect(de_novo.salvar().disabled).toBe(true);
    fireEvent.click(de_novo.salvar());
    expect(servidor.de('update_question_draft')).toHaveLength(1);
    expect(explicacaoNoServidor('B')).toBe('da aba 1');
  });

  it('B1: as duas escrevem e nenhuma salva — os dois textos ficam, um de cada vez', async () => {
    servidor.reiniciar([q()]);
    const um = await abrirAba();
    const dois = await abrirAba();
    digitar(um.caixa('B'), 'da aba 1');
    digitar(dois.caixa('C'), 'da aba 2');
    // O que está aberto na tela não some por causa da outra.
    expect(um.caixa('B').value).toBe('da aba 1');
    expect(um.caixa('C').value).toBe('');
    um.fechar();
    dois.fechar();

    const terceira = await abrirAba();
    expect(terceira.caixa('C').value).toBe('da aba 2');
    expect(terceira.caixa('B').value).toBe('');
    fireEvent.click(terceira.na.getByRole('button', { name: 'Descartar' }));
    terceira.fechar();
    const quarta = await abrirAba();
    expect(quarta.caixa('B').value).toBe('da aba 1');
    expect(quarta.na.getByText(RECUPERADO)).toBeTruthy();
  });

  it('B2: publicar não apaga o texto diferente que outra aba deixou', async () => {
    servidor.reiniciar([completa()]);
    const um = await abrirAba();
    const dois = await abrirAba();
    digitar(dois.caixa('C'), 'ainda não salvo');
    dois.fechar();
    fireEvent.click(um.na.getByRole('button', { name: 'Publicar' }));
    await waitFor(() => expect(servidor.questao('q')?.publicationStatus).toBe('published'));
    expect(JSON.stringify(guardado())).toContain('ainda não salvo');
  });
});

describe('durante a publicação (B2)', () => {
  it('os campos ficam só para leitura, sem perder o foco nem o texto; recusada, voltam a ser editáveis', async () => {
    abrirArea(completa());
    await completar('Editar');
    servidor.falhar('publish_question', { code: 'P0001', message: 'general_commentary não pode estar vazio' });
    const soltar = servidor.segurar('publish_question');
    explicacao('B').focus();
    clicar('Publicar');
    await waitFor(() => expect(servidor.de('publish_question')).toHaveLength(1));
    const campos = screen.getAllByRole('textbox') as HTMLTextAreaElement[];
    expect(campos.map((c) => [c.readOnly, c.disabled])).toEqual(campos.map(() => [true, false]));
    expect(salvar().disabled).toBe(true);
    expect(botao('Publicar').disabled).toBe(true);
    digitar(explicacao('B'), 'digitado no meio');
    expect(explicacao('B').value).toBe('Explicação B pronta.');
    expect(document.activeElement).toBe(explicacao('B'));

    await act(async () => soltar());
    // A recusa do banco cita a coluna: na tela, em português de quem usa.
    expect(await screen.findByText('Não publicada: o comentário não pode ficar vazio')).toBeTruthy();
    expect(explicacao('B').readOnly).toBe(false);
    digitar(explicacao('B'), 'agora vale');
    expect(explicacao('B').value).toBe('agora vale');
    expect(salvar().disabled).toBe(false);
  });
});

describe('o que fica no aparelho (D3)', () => {
  const tudoNoAparelho = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.getItem(localStorage.key(i)!)!).join('\n');

  it('só o digitado e a impressão da versão: nem a questão nem o gabarito', async () => {
    abrirArea(q());
    await completar();
    digitar(explicacao('B'), 'só isto é meu');
    const dado = tudoNoAparelho();
    expect(dado).toContain('só isto é meu');
    for (const daQuestao of ['Enunciado de exemplo', 'Caso fictício', 'Texto da ', 'isCorrect', 'Explicação A pronta', 'ENARE', COMENTARIO_PADRAO]) {
      expect(dado).not.toContain(daQuestao);
    }
  });

  it.each([
    ['as etiquetas', { tags: ['Outra'] }],
    ['a alternativa certa', { options: q().options.map((o) => ({ ...o, isCorrect: o.letter === 'C' })) }],
    ['o status', { publicationStatus: 'published' as const }],
  ] as [string, Partial<Question>][])('mudou só %s no servidor: reabrir avisa e não grava', async (_nome, mudanca) => {
    servidor.reiniciar([q()]);
    const um = await abrirAba();
    digitar(um.caixa('B'), 'antes da mudança');
    um.fechar();
    servidor.alterar('q', mudanca);
    const dois = await abrirAba();
    expect(dois.na.getByText(MUDOU)).toBeTruthy();
    expect(dois.caixa('B').value).toBe('antes da mudança');
    expect(dois.salvar().disabled).toBe(true);
    expect(servidor.de('update_question_draft')).toHaveLength(0);
  });
});

describe('campo vazio', () => {
  it('a borda tracejada é âmbar, sem o cinza do campo comum por cima', async () => {
    abrirArea(q());
    await completar();
    expect(explicacao('B').className).toContain('border-amber-600');
    expect(explicacao('B').className).not.toContain('border-slate-500');
    expect(explicacao('A').className).toContain('border-slate-500');
  });
});
