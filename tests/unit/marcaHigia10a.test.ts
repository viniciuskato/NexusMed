import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { newCompendiumFormState } from '../../src/utils/compendiumForm';
import { getSupabaseAuthErrorMessage } from '../../src/utils/supabaseAuthErrors';
import { resolverLigacoesDoArquivo } from '../../src/utils/questionsImport';
import type { Compendium } from '../../src/types';

// HIGIA-10a: aba, atalho do celular, prévia de link, privacidade, mensagens de entrada e autor
// sugerido dizem "Hígia". Endereços, cores e nomes dos ícones não mudam, para quem já instalou.

const ler = (arquivo: string) => readFileSync(path.resolve(process.cwd(), arquivo), 'utf8');

describe('HIGIA-10a — nome fora das telas React', () => {
  it('index.html: título, og:title e nome do atalho são "Hígia"; cor e ícones não mudam', () => {
    const html = ler('index.html');
    expect(html).toContain('<title>Hígia</title>');
    expect(html).toContain('<meta property="og:title" content="Hígia" />');
    expect(html).toContain('<meta name="apple-mobile-web-app-title" content="Hígia" />');
    expect(html).toContain('<link rel="manifest" href="/manifest.json" />');
    expect(html).toContain('<meta name="theme-color" content="#0d9488" />');
    expect(html).toContain('href="/favicon-32.png"');
    expect(html).toContain('href="/icon-192.png"');
    expect(html).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png" />');
  });

  it('manifest.json: name e short_name são "Hígia"; endereços, cores e ícones não mudam', () => {
    const manifest = JSON.parse(ler('public/manifest.json'));
    expect(manifest.name).toBe('Hígia');
    expect(manifest.short_name).toBe('Hígia');
    expect(manifest.start_url).toBe('/');
    expect(manifest.scope).toBe('/');
    expect(manifest.background_color).toBe('#0F172A');
    expect(manifest.theme_color).toBe('#0d9488');
    expect(manifest.icons.map((i: { src: string; sizes: string }) => `${i.src} ${i.sizes}`)).toEqual([
      '/icon-192.png 192x192',
      '/icon-512.png 512x512',
    ]);
  });

  it('página de privacidade: título e apresentação dizem "Hígia", a data fica', () => {
    const html = ler('public/privacidade.html');
    expect(html).toContain('<title>Política de Privacidade — Hígia</title>');
    expect(html).toContain('<h1>Política de Privacidade — Hígia</h1>');
    expect(html).toContain('A Hígia é uma plataforma de estudos para estudantes e residentes de Medicina.');
    expect(html).toContain('Última atualização: 06 de setembro de 2026.');
    expect(html).not.toMatch(/SynapseMed|NexusMed/);
  });

  it('e-mail já usado e conta Google sem verificação citam a Hígia', () => {
    expect(getSupabaseAuthErrorMessage({ code: 'email_exists' })).toBe(
      'Este endereço de e-mail já está cadastrado na Hígia. Faça login com sua senha ou utilize a recuperação de senha.',
    );
    expect(getSupabaseAuthErrorMessage({ code: 'provider_email_needs_verification' })).toBe(
      'Sua conta do Google usa um e-mail que ainda precisa ser verificado antes de ser vinculado à Hígia. Verifique o e-mail associado à sua conta Google e tente novamente.',
    );
  });

  it('importar com título repetido em dois materiais avisa em nome da Hígia', () => {
    const repetidos = [
      { id: 'a', title: 'DPOC' },
      { id: 'b', title: 'DPOC' },
    ] as Compendium[];
    expect(resolverLigacoesDoArquivo([{ title: 'DPOC', sectionTitle: null }], repetidos).erros).toEqual([
      'O título "DPOC" pertence a mais de um material: a Hígia não sabe qual é.',
    ]);
  });

  it('material novo sugere o autor "Equipe Editorial Hígia"', () => {
    expect(newCompendiumFormState({ disciplineId: 'd', themeId: 't' }).author).toBe('Equipe Editorial Hígia');
  });
});
