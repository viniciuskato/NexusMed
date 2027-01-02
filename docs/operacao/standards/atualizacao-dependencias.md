# Standard — atualização de dependências

## Objetivo

Manter dependências atualizadas sem aceitar árvores inválidas, mascarar
conflitos de peer dependencies ou transformar upgrades de toolchain em
mudanças automáticas de alto risco.

## Política

1. Atualizações `minor` e `patch` continuam sendo propostas pelo Dependabot,
   mensalmente, um PR aberto por vez em cada entrada (npm e GitHub Actions), e
   só entram com CI verde. A exceção é o `@anthropic-ai/sdk` (item 2).
2. Majors de `eslint`, `@eslint/js`, `typescript`, `vitest`,
   `@vitejs/plugin-react`, `vite`, `@types/node` e `jsdom` não são abertas
   automaticamente. Elas exigem uma tarefa de migração planejada (no caso de
   `vitest` e `@vitejs/plugin-react`, a migração coordenada do toolchain de
   teste e build). `vite` anda junto com `vitest` e os plugins; `@types/node` e
   `jsdom` andam junto com a versão de Node do projeto. O `@anthropic-ai/sdk`
   não tem atualização de rotina pelo Dependabot, em nível nenhum: ela é feita
   à mão, junto com a função `revisar-envios`
   (`supabase/functions/revisar-envios/deno.json`). Um pedido de segurança
   dele, se vier, é tratado como os outros.
3. Uma migração de toolchain deve atualizar em conjunto o pacote principal,
   seus presets, parsers e plugins compatíveis.
4. Nunca contornar `ERESOLVE` com `--force` ou `--legacy-peer-deps` para
   aprovar uma atualização.
5. Antes de publicar a branch, executar `npm ci`, `npm run verify:fast` e,
   quando o toolchain puder afetar E2E ou build, o gate completo do CI.

## Como executar uma major planejada

1. Confirmar as faixas de peer dependencies de todos os pacotes envolvidos.
2. Criar uma branch exclusiva a partir da `main` atualizada.
3. Atualizar o ecossistema como uma unidade e regenerar o lockfile com
   `npm install` sem flags de coerção.
4. Corrigir configuração, regras e código afetados pela nova major.
5. Validar instalação limpa e todos os gates.
6. Remover ou ajustar temporariamente o `ignore` em
   `.github/dependabot.yml` somente dentro da própria migração.

## Critério de rejeição

Fechar sem merge qualquer PR automático que:

- falhe no `npm ci` por incompatibilidade de peer dependency;
- atualize apenas uma parte de um toolchain acoplado;
- dependa de coerção do resolvedor para instalar;
- ainda não tenha suporte declarado pelos plugins adotados no projeto.
