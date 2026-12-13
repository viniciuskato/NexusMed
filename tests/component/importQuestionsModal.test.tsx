import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';

// QUEST-1 (D-18): este arquivo testa telas de material que ficam guardadas atrás do interruptor
// `MATERIAIS_NA_TELA` (desligado em produção). Aqui ele vem ligado, para provar que `true` traz as
// telas de volta como eram; o comportamento desligado está em `materiaisForaDaTela*Quest1.test.tsx`.
vi.mock('../../src/config/materiaisNaTela', () => ({ MATERIAIS_NA_TELA: true }));
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Compendium, Discipline, Question, Theme } from '../../src/types';

// Importação assistida de QUESTÕES ("Importar questões" — equivalente de
// ImportMaterialModal, antes inexistente para questões).
//
// Prova o fluxo do wizard sem precisar de Supabase real: mocka
// `questionsRepository.importQuestionDraft` (gravação atômica dedicada) e
// simula a seleção de um arquivo via `File`/`FileReader` (jsdom). Cobre:
// lote válido -> pré-visualização em lista -> confirmar cria só as linhas
// prontas; linha sem tema exige seleção manual antes de contar como pronta;
// arquivo inválido -> erro em linguagem simples, sem gravação; cancelar
// antes de confirmar -> nenhuma gravação.

const importQuestionDraftMock = vi.fn().mockImplementation((q: unknown) => Promise.resolve(q));
vi.mock('../../src/repositories/QuestionsRepository', () => ({
  questionsRepository: {
    importQuestionDraft: (...args: unknown[]) => importQuestionDraftMock(...args),
  },
}));

import { ImportQuestionsModal } from '../../src/components/admin/ImportQuestionsModal';

const discipline: Discipline = {
  id: 'disc-pneumo',
  name: 'Pneumologia',
  code: 'PNEUMO',
  icon: 'lungs',
  description: '',
  cycle: 'clinico',
  color: '#000',
};

const theme: Theme = {
  id: 'tema-espirometria',
  disciplineId: 'disc-pneumo',
  name: 'Espirometria',
  description: '',
  highYield: false,
  order: 1,
};

const validBatch = `
## Questão 1

**Disciplina:** Pneumologia
**Tema:** Espirometria
**Instituição / Banca:** ENARE
**Ano:** 2025

**Comando da Questão (Pergunta):**
Qual o padrão espirométrico esperado?

**A)** Padrão restritivo
**Explicação A:** Incorreto.
**B)** Padrão obstrutivo [GABARITO]
**Explicação B:** Correto.

## Questão 2

**Disciplina:** Pneumologia
**Instituição / Banca:** USP-SP
**Ano:** 2024

**Comando da Questão (Pergunta):**
Segunda pergunta, sem tema informado.

**A)** X
**B)** Y [GABARITO]
`;

function makeMarkdownFile(contents: string, name = 'questoes.md'): File {
  const file = new File([contents], name, { type: 'text/markdown' });
  // jsdom (ambiente destes testes) ainda não implementa File.prototype.text() —
  // API padrão em navegadores reais, usada pelo componente para ler o arquivo.
  Object.defineProperty(file, 'text', { value: () => Promise.resolve(contents) });
  return file;
}

async function selectFile(file: File) {
  const input = screen.getByLabelText(/selecionar arquivo/i, { selector: 'input' }) as HTMLInputElement;
  await fireEvent.change(input, { target: { files: [file] } });
}

afterEach(() => {
  cleanup();
  importQuestionDraftMock.mockClear();
});

const material = (id: string, title: string): Compendium => ({
  id, disciplineId: 'disc-pneumo', themeId: 'tema-espirometria', title, subtitle: '',
  estimatedReadTimeMinutes: 10, lastUpdated: '', author: '', sections: [], references: [],
  publicationStatus: 'published',
});
const materiais = [material('mat-espiro', 'Espirometria'), material('mat-dpoc', 'DPOC')];

describe('ImportQuestionsModal — materiais cobrados pelo lote (43-B)', () => {
  it('os materiais escolhidos por busca e clique valem para todas as questões do lote', async () => {
    render(
      <ImportQuestionsModal disciplines={[discipline]} themes={[theme]} compendiums={materiais} onClose={vi.fn()} onImported={vi.fn()} />
    );
    await selectFile(makeMarkdownFile(validBatch));
    await waitFor(() => screen.getByText(/2 questão\(ões\) encontrada\(s\)/i));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'tema-espirometria' } });

    const busca = screen.getByLabelText(/Materiais cobrados por este lote/i);
    fireEvent.change(busca, { target: { value: 'espiro' } });
    fireEvent.click(screen.getByRole('button', { name: /^Espirometria/ }));
    fireEvent.change(busca, { target: { value: 'dpoc' } });
    fireEvent.click(screen.getByRole('button', { name: /^DPOC/ }));

    fireEvent.click(screen.getByRole('button', { name: /importar 2 rascunho/i }));
    await waitFor(() => expect(importQuestionDraftMock).toHaveBeenCalledTimes(2));
    for (const call of importQuestionDraftMock.mock.calls) {
      const saved = call[0] as Question;
      expect(saved.materialLinks).toEqual([{ materialId: 'mat-espiro' }, { materialId: 'mat-dpoc' }]);
      // "O" material da questão (cartão, caderno de erros, flashcard) é o primeiro do lote.
      expect(saved.compendiumRefId).toBe('mat-espiro');
    }
  });

  it('sem material escolhido, as questões entram sem vínculo', async () => {
    render(
      <ImportQuestionsModal disciplines={[discipline]} themes={[theme]} compendiums={materiais} onClose={vi.fn()} onImported={vi.fn()} />
    );
    await selectFile(makeMarkdownFile(validBatch));
    await waitFor(() => screen.getByText(/2 questão\(ões\) encontrada\(s\)/i));
    fireEvent.click(screen.getByRole('button', { name: /importar 1 rascunho/i }));
    await waitFor(() => expect(importQuestionDraftMock).toHaveBeenCalledTimes(1));
    expect((importQuestionDraftMock.mock.calls[0][0] as Question).materialLinks).toEqual([]);
  });
});

describe('ImportQuestionsModal — a seção do material citada no arquivo (P10)', () => {
  const comSecoes: Compendium[] = [
    {
      ...material('mat-espiro', 'Espirometria'),
      sections: [
        { id: 'sec-obstrutivo', title: 'Padrão obstrutivo', content: '', keyTakeaways: [] },
        { id: 'sec-restritivo', title: 'Padrão restritivo', content: '', keyTakeaways: [] },
      ],
    },
    material('mat-dpoc', 'DPOC'),
  ];
  const lote = (materiais: string) => `
## Questão 1

**Disciplina:** Pneumologia
**Tema:** Espirometria
**Instituição / Banca:** ENARE
**Ano:** 2025
**Materiais cobertos:** ${materiais}

**Comando da Questão (Pergunta):**
Qual o padrão?

**A)** Restritivo
**Explicação A:** Incorreto.
**B)** Obstrutivo [GABARITO]
**Explicação B:** Correto.
`;

  it('"Material > Seção" do arquivo vira o vínculo com a seção, e vale no lugar do material do lote', async () => {
    render(
      <ImportQuestionsModal disciplines={[discipline]} themes={[theme]} compendiums={comSecoes} onClose={vi.fn()} onImported={vi.fn()} />
    );
    await selectFile(makeMarkdownFile(lote('Espirometria > padrao OBSTRUTIVO; DPOC')));
    await waitFor(() => screen.getByText(/1 questão\(ões\) encontrada\(s\)/i));
    fireEvent.click(screen.getByRole('button', { name: /importar 1 rascunho/i }));
    await waitFor(() => expect(importQuestionDraftMock).toHaveBeenCalledTimes(1));
    const saved = importQuestionDraftMock.mock.calls[0][0] as Question;
    expect(saved.materialLinks).toEqual([{ materialId: 'mat-espiro', sectionId: 'sec-obstrutivo' }, { materialId: 'mat-dpoc' }]);
    expect(saved.compendiumRefId).toBe('mat-espiro');
    expect(saved.compendiumSectionId).toBe('sec-obstrutivo');
  });

  it('seção que não existe no material bloqueia a linha com uma frase clara e nada é gravado', async () => {
    render(
      <ImportQuestionsModal disciplines={[discipline]} themes={[theme]} compendiums={comSecoes} onClose={vi.fn()} onImported={vi.fn()} />
    );
    await selectFile(makeMarkdownFile(lote('Espirometria > Padrão misto')));
    await waitFor(() => screen.getByText(/1 questão\(ões\) encontrada\(s\)/i));
    expect(screen.getByText('Bloqueada')).toBeTruthy();
    expect(screen.getByText(/A seção "Padrão misto" não existe no material "Espirometria"/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /importar 1 rascunho/i })).toBeNull();
    expect((screen.getByRole('button', { name: /importar 0 rascunho/i }) as HTMLButtonElement).disabled).toBe(true);
    expect(importQuestionDraftMock).not.toHaveBeenCalled();
  });
});

describe('ImportQuestionsModal', () => {
  it('mostra a lista de questões do lote e só grava as prontas após confirmar', async () => {
    const onImported = vi.fn();
    render(
      <ImportQuestionsModal disciplines={[discipline]} themes={[theme]} compendiums={[]} onClose={vi.fn()} onImported={onImported} />
    );

    await selectFile(makeMarkdownFile(validBatch));

    await waitFor(() => screen.getByText(/2 questão\(ões\) encontrada\(s\)/i));
    expect(importQuestionDraftMock).not.toHaveBeenCalled();

    // Questão 1 está pronta (disciplina e tema resolvidos); Questão 2 falta tema.
    expect(screen.getByText('Pronta')).toBeTruthy();
    expect(screen.getByText('Falta disciplina/tema')).toBeTruthy();
    expect(screen.getByRole('button', { name: /importar 1 rascunho/i })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /importar 1 rascunho/i }));

    await waitFor(() => expect(importQuestionDraftMock).toHaveBeenCalledTimes(1));
    const saved = importQuestionDraftMock.mock.calls[0][0] as Question;
    expect(saved.disciplineId).toBe('disc-pneumo');
    expect(saved.themeId).toBe('tema-espirometria');
    expect(saved.compendiumRefId).toBe(''); // sem palpite automático de vínculo
    expect(saved.options.filter((o) => o.isCorrect)).toHaveLength(1);
    expect(onImported).toHaveBeenCalledTimes(1);
    await waitFor(() => screen.getByText(/1 de 1 rascunho\(s\) criado\(s\) com sucesso/i));
  });

  it('selecionar o tema manualmente na linha incompleta a torna pronta e importável', async () => {
    render(
      <ImportQuestionsModal disciplines={[discipline]} themes={[theme]} compendiums={[]} onClose={vi.fn()} onImported={vi.fn()} />
    );

    await selectFile(makeMarkdownFile(validBatch));
    await waitFor(() => screen.getByText(/2 questão\(ões\) encontrada\(s\)/i));

    // Questão 1 já vem com disciplina/tema resolvidos (texto simples); só a
    // Questão 2 (sem "Tema:" no arquivo) renderiza um <select> — único combobox da tela.
    const themeSelect = screen.getByRole('combobox');
    fireEvent.change(themeSelect, { target: { value: 'tema-espirometria' } });

    await waitFor(() => expect(screen.getAllByText('Pronta')).toHaveLength(2));
    expect(screen.getByRole('button', { name: /importar 2 rascunho/i })).toBeTruthy();
  });

  it('mostra erro em linguagem simples quando o arquivo não tem nenhum bloco "## Questão"', async () => {
    render(
      <ImportQuestionsModal disciplines={[discipline]} themes={[theme]} compendiums={[]} onClose={vi.fn()} onImported={vi.fn()} />
    );

    await selectFile(makeMarkdownFile('Só um texto solto, sem heading nenhum.'));

    await waitFor(() => screen.getByText(/não foi possível importar/i));
    expect(screen.getByText(/## Questão/)).toBeTruthy();
    expect(importQuestionDraftMock).not.toHaveBeenCalled();
  });

  it('bloqueia uma linha sem Comando da Questão/alternativas suficientes, sem impedir as demais', async () => {
    const batch = `
## Questão 1

**Comando da Questão (Pergunta):**
Pergunta incompleta.

**A)** Única alternativa

## Questão 2

**Disciplina:** Pneumologia
**Tema:** Espirometria
**Comando da Questão (Pergunta):** Pergunta válida
**A)** X
**B)** Y [GABARITO]
`;
    render(
      <ImportQuestionsModal disciplines={[discipline]} themes={[theme]} compendiums={[]} onClose={vi.fn()} onImported={vi.fn()} />
    );

    await selectFile(makeMarkdownFile(batch));
    await waitFor(() => screen.getByText('Bloqueada'));
    expect(screen.getByText('Pronta')).toBeTruthy();
    expect(screen.getByRole('button', { name: /importar 1 rascunho/i })).toBeTruthy();
  });

  it('cancelar antes de confirmar fecha sem gravar nada', async () => {
    const onClose = vi.fn();
    render(
      <ImportQuestionsModal disciplines={[discipline]} themes={[theme]} compendiums={[]} onClose={onClose} onImported={vi.fn()} />
    );

    await selectFile(makeMarkdownFile(validBatch));
    await waitFor(() => screen.getByText(/2 questão\(ões\) encontrada\(s\)/i));

    fireEvent.click(screen.getByRole('button', { name: /^cancelar$/i }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(importQuestionDraftMock).not.toHaveBeenCalled();
  });

  it('falha na gravação de uma linha é reportada, sem travar as demais nem chamar onImported se nada foi salvo', async () => {
    importQuestionDraftMock.mockRejectedValueOnce(new Error('falha simulada de rede/servidor'));
    const onImported = vi.fn();
    const batch = `
## Questão 1

**Disciplina:** Pneumologia
**Tema:** Espirometria
**Comando da Questão (Pergunta):** Pergunta válida
**A)** X
**B)** Y [GABARITO]
`;
    render(
      <ImportQuestionsModal disciplines={[discipline]} themes={[theme]} compendiums={[]} onClose={vi.fn()} onImported={onImported} />
    );

    await selectFile(makeMarkdownFile(batch));
    await waitFor(() => screen.getByRole('button', { name: /importar 1 rascunho/i }));
    fireEvent.click(screen.getByRole('button', { name: /importar 1 rascunho/i }));

    await waitFor(() => screen.getByText(/0 de 1 rascunho\(s\) criado\(s\) com sucesso/i));
    expect(screen.getByText(/falha simulada de rede\/servidor/)).toBeTruthy();
    expect(onImported).not.toHaveBeenCalled();
  });
});
