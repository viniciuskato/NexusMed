# Plano de desenvolvimento do NexusMed

**Documento canônico.** Diz o que existe, o que está planejado e por quê
(o NexusMed é o caderno digital do dono: D-13), e em que estado está cada
parte. Substitui a antiga sequência de prompts e os documentos por
iniciativa.

**Última revisão da diretoria:** 13/12/2026 (D-18: aviso do topo e seções 0, 4, 5, 8, 12 e 13).
**Estado verificado no código:** 24/09/2026 (seção 2).

> **Desde a D-13 (03/10/2026), o NexusMed é o caderno digital do dono**, e o
> congelamento de funcionalidade da D-7 já tinha caído com a D-10
> (29/09/2026). Seção 5 e
> `docs/operacao/DECISIONS.md`, D-13.

> **Desde a D-18 (13/12/2026), o NexusMed é plataforma de questões de
> residência, não de materiais.** Os materiais saem das telas de forma
> reversível (QUEST-1), as questões são só de provas reais e a produção
> editorial está encerrada. Onde este plano falar do ciclo material →
> questões → erro, de trecho do material ou de produção de conteúdo, vale
> a D-18 (`docs/operacao/DECISIONS.md`).

Como ler, conforme o que você procura:
- **Entender o plano:** seções 1 a 4.
- **O que vem agora:** seção 5 (critério, o que está no ar e o estado das unidades) e seção 6
  (decisões em aberto).
- **O detalhe de uma unidade:** seções 7 a 11, uma por frente.
- **O que já foi feito:** seção 13 (registro).

---

## 0. Como este documento funciona

> **Publicação de software (D-8, D-9, D-12 e D-17).** A IA coordenadora
> faz o squash de um PR por vez, com plano aprovado, APROVADO independente
> no SHA exato, base conferida, rótulo `revisado`, CI verde e sem bloqueios.
> O dono aplica antes as migrations remotas necessárias e mantém funções,
> segredos e publicação manual. Consulte o [RUNBOOK](../operacao/RUNBOOK.md),
> seções 0 e 3. As instruções antigas de abertura de sessões são históricas.

### O que ele é

Um documento vivo com **unidades de implementação**. Cada unidade é uma
entrega com começo e fim, que uma sessão de execução consegue fazer num PR (ou
numa sequência curta de PRs) e que a pessoa consegue verificar olhando a tela.

A unidade diz **o quê** e **por quê**, com critério de aceite observável. O
**como** (arquivos, SQL, ordem dos passos) é derivado por quem executa, lendo o
código naquele momento — é isso que impede o plano de envelhecer.

### Formato de uma unidade

- **Por quê** — o problema de quem estuda ou de quem produz.
- **Aceite** — o comportamento que a pessoa vê na tela. É o que define
  "pronto".
- **Restrições e armadilhas conhecidas** — decisões e riscos que valem, com
  *onde conferir* no código em vez de copiar código.
- **Fora de escopo**, **Depende de**, **Estado**.

A unidade **não** contém nome de arquivo como instrução, SQL, comando, hash,
branch nem passo a passo.

### Estados

| Estado | Significa |
|---|---|
| Planejada | Definida, mas falta dependência ou decisão |
| Pronta | Definida e sem dependência pendente. Encaminhada quando o dono a pede ou aprova (D-10, D-13) |
| Em execução | Uma sessão de execução está trabalhando nela |
| Em PR | Implementada, esperando revisão e merge |
| Concluída | Mesclada em `main`; a coluna "publicado" do registro diz se já está em produção |
| Descartada | Não será feita; o motivo fica registrado |
| Congelada | Estado da D-7 (28/09), desfeito pela D-10 (29/09): hoje nenhuma unidade está congelada |

### Quem atualiza o quê

| Quem | Quando | O que muda aqui |
|---|---|---|
| **Diretoria** | Em lote, no PR de documentação da semana (D-7) | Registra unidade nova quando o dono a pede (D-10, D-13); descarta unidades; nunca muda o aceite de unidade concluída; atualiza a seção 5 conforme as decisões do dono; registra e resolve decisões em aberto (seção 6); atualiza "Onde o sistema está" (seção 2), a linha "Estado" das unidades e o registro (seção 13). Toda decisão durável também vai para `docs/operacao/DECISIONS.md`. |
| **Sessão de defeitos** | — | Nada aqui (D-7): conserta pela fila de issues; o registro é da diretoria. |
| **Revisão** | Antes do merge, por quem não escreveu o PR | Nada aqui. A diretoria publica o veredito do revisor no PR. |
| **Dono do produto** | Quando quiser | Lê, decide (seção 6), aplica migrations no remoto e faz as pendências reservadas ao dono (seção 11). |

### Como o código anda (D-10, D-13)

O código vem das unidades deste plano, quando o dono as pede ou aprova
(D-10, D-13), e da fila de defeitos (issues `bug` com gravidade; as regras de
defeito estão na `docs/operacao/DECISIONS.md`, D-7 item 3, e no
`EXECUTOR_PROTOCOL.md`): a sessão de defeitos (o `dev-junior`) conserta ou
implementa com teste e abre o PR. O `dev-revisor` revisa e a diretoria
registra o veredito e aplica `revisado` após APROVADO no SHA exato.
O dono aplica a migration, se houver. A diretoria faz o squash preso ao
SHA aprovado com base conferida, CI verde e sem bloqueios (D-17).
Protocolo: `docs/operacao/EXECUTOR_PROTOCOL.md`.

### Como abrir a diretoria e a sessão de defeitos

**Desde a D-8 (28/09), numa janela só:** toda janela do Claude Code no
computador do dono já abre como a diretoria (agente `dev-senior`), sem colar
linha nenhuma, e a sessão de defeitos não se abre mais: é o subagente
`dev-junior`, chamado pela diretoria. O texto abaixo fica como histórico da
D-7.

Os textos de abertura ficam em `docs/conteúdos/colar-no-claude/`, pasta local
que o git ignora (D-5): existem só no computador do dono, e a diretoria os
mantém sem PR. Por isso eles não concedem autorização: a da sessão de
defeitos está na linha que o dono cola; a da diretoria, no "sim" do dono à
pergunta da primeira rodada (D-7, item 8). Cada sessão é aberta no Claude
Code, na pasta do NexusMed, com o modelo mais capaz, colando uma linha (a
mesma do `docs/conteúdos/LEIA-ME.md`, "Janelas do Claude"):
- **Diretoria nova:** `Leia docs/conteúdos/colar-no-claude/abrir-diretoria.txt e siga, pulando a parte "Só hoje".`
  Uma janela só; toda segunda (ou quando o contexto encher), o dono fecha a
  antiga e abre uma nova.
- **Sessão de defeitos:** `Leia docs/conteúdos/colar-no-claude/abrir-defeitos.txt e siga. Até 09/10 eu autorizo: criar e usar o worktree .claude/worktrees/defeitos, usar o worktree .claude/worktrees/trilha-1 para o #93, push de branch, abrir PR, Docker e Supabase local, mandar mensagem à diretoria, comentar revisão e pôr o rótulo revisado no PR da diretoria que você revisar sem achado bloqueante. Nunca: merge, aplicar migration, escrever no Supabase remoto ou na Vercel.`

A sessão de materiais é o Gem "Redator NexusMed", no Gemini; os passos estão
em `docs/conteúdos/LEIA-ME.md` (local). As trilhas (23 a 28/09) não se abrem
mais.

### Relação com os outros documentos

| Documento | Papel |
|---|---|
| Este plano | O que existe, o que está planejado e por quê, e em que estado |
| `docs/operacao/DECISIONS.md` | Por que cada decisão durável foi tomada (log) |
| `docs/diretoria/BACKLOG-ESTRATEGICO.md` | Achados da auditoria, com o detalhe técnico de cada um (AUD-nn). A unidade que resolve cada achado mora aqui |
| `docs/operacao/TASKS.md` | Fila operacional: incidentes e pendências avulsas. Não repete as unidades deste plano |
| Issues do GitHub com o rótulo `bug` | Fila de defeitos (D-7, item 3), mantida pela diretoria |
| `docs/operacao/PROJECT_STATE.md` | Estado dos ambientes (produção, Supabase, CI) |
| `docs/operacao/EXECUTOR_PROTOCOL.md`, `RUNBOOK.md`, `AGENTS.md` | Como executar com segurança |
| `docs/editorial/PADRAO-NEXUSMED-CONTEUDOS.md`, `-QUESTOES.md` | Como produzir conteúdo |
| `docs/editorial/PLANO-ANTIMICROBIANOS.md` | Plano da produção editorial, encerrada pela D-18 (histórico) |

---

## 1. O que estamos construindo

O NexusMed é o **caderno digital do dono** (D-13, 03/10/2026): o caderno de
estudo dele para residência médica, com amigos aprovados lendo e estudando.
Não é produto comercial. A plataforma pretende ser altamente integrada:
material, questões e flashcards dos erros se ligam pelo trecho (seção) do
material. O ciclo, nas palavras do dono:

1. **"Quero estudar tal assunto."** Encontro o material.
2. **Leio e aprofundo até onde acho necessário.**
3. **Com base no que li nesta sessão, faço questões** para testar o que
   entendi — inclusive questões que cruzam mais de um material.
4. **O que errei vira flashcard**, ligado ao trecho do material.
5. **Todo dia entro e faço os flashcards do dia**, com a plataforma
   controlando a periodicidade.

**Quem publica.** Só o dono publica material e questões; o revisor de IA
aconselha e o dono publica com qualquer parecer. Em uso real por um grupo
fechado; produção de verdade, não protótipo.

**Escopo:** todo o conhecimento médico, construído por partes — um ramo de
cada vez, com um piloto (hoje, os β-lactâmicos) validando a forma antes de
escalar. A ordem dos ramos é da produção editorial (seção 12).

**Princípios** — valem para toda unidade:
- **Simples e óbvio.** Cada passo do ciclo tem um clique claro a partir do
  anterior.
- **O que o estudante faz não se perde.** Resposta, nota, anotação e progresso
  sobrevivem a rede ruim, clique duplo e troca de aparelho.
- **O parecer do revisor acompanha o que o dono publica.** O selo "Revisado
  por IA" só aparece com parecer "apto"; erro de fato ou de dose em conteúdo
  publicado se corrige na hora.
- **Produzir é importar.** Material e questões entram por arquivo, escritos
  com ajuda de IA a partir de um padrão autocontido.
- **O banco cresce sem duplicar e sem envelhecer.** Um material mora num
  lugar; o padrão tem versão; atualizar é barato.
- **A plataforma é a fonte da verdade.** Arquivos locais são só formato de
  troca.

## 2. Onde o sistema está (verificado em 24/09/2026)

### O ciclo de estudo

| Passo | Estado |
|---|---|
| 1. Encontrar | Parcial. Biblioteca e árvore funcionam. A busca (Ctrl+K) procura a frase exata, diferencia acento e letra grega, não ordena por relevância, não mostra trecho nem abre na seção. |
| 2. Ler e aprofundar | Pronto. Caminho de navegação no topo e "Aprofunde-se" (filhos) no fim. |
| 3. Testar o que li | **Não existe.** "Resolver questões" pega o tema inteiro; só 9 de 420 questões têm vínculo com material; a questão aceita um material só. |
| 4. Erro vira flashcard | Pronto — automático ao errar. |
| 5. Cards do dia | Pronto — repetição espaçada e contagem de vencidos existem; falta uma entrada única e óbvia. |

### Produção de conteúdo

- **Pronto:** importação de material (`.md` e `.yaml`) já posicionada na
  árvore; importação de questões em lote; revisão e atestação obrigatórias;
  publicação de cima para baixo na árvore; "Salvar" sem mudança não altera
  nada; padrão de conteúdos v2, autocontido, que pode ser entregue a uma IA.
- **Falta:** o formulário ainda pede campos que não servem ao estudo; um
  material só aparece numa disciplina; não há como exportar um material nem
  atualizá-lo a partir de arquivo; nada aponta quais materiais estão fora do
  padrão.

### Confiabilidade

Em 24/09 foram publicadas as correções do tempo esgotado no simulado, do
corte em 1000 linhas, da revisão que atestava o item errado e a 45-A inteira:
clique duplo não duplica mais resposta, revisão de flashcard nem simulado; com
rede lenta a tela mostra "correção pendente" em vez de contar a resposta como
errada; a nota do simulado é calculada no servidor. Seguem **21 achados
abertos** da auditoria. Os mais graves:
- excluir um material apaga dados de todos os alunos e a trilha de
  atestação;
- editar material publicado muda na hora o que o estudante lê, sem revisão;
- com a rede oscilando, uma edição antiga pode sobrescrever a nova;
- um PR com migration pode ser mesclado sem ela estar no remoto — aconteceu
  três vezes, em 21/09, 24/09 e na noite de 24/09 (INC-2026-003 a
  INC-2026-005; na última, a busca ficou fora do ar até a manhã seguinte); a
  46-E fecha isso.

### Base técnica

React 19 + Vite + TypeScript estrito; Supabase (Postgres com RLS, RPCs,
testes pgTAP); testes unitários, de componente e E2E (Playwright contra
Supabase local); CI com dois checks obrigatórios; deploy automático a cada
merge em `main`. O componente raiz do app segue com cerca de 970 linhas, sem
roteador — o plano de decomposição (46-A) não começou.

## 3. Decisões de modelo em vigor

O porquê de cada uma está em `docs/operacao/DECISIONS.md`, na data indicada.

**Estudo**
- **A árvore fica.** Pai → filhos é o "aprofundar até onde achar
  necessário". Um pai por material, filhos em ordem. *(22/09 e 23/09)*
- **Ligações cadastradas entre materiais congelam.** "Estude antes", "Veja
  também" e "tipo do nó" saem do formulário e da importação; o que existe
  continua visível; nada é apagado. *(23/09)*
- **A conexão que importa é questão ↔ materiais.** Uma questão cobra um ou
  vários materiais; daí saem o "testar o que li", as questões entre
  materiais e, se fizer falta, um "Veja também" calculado. *(23/09)*
- **Busca no banco, como em base de artigos científicos.** *(23/09)*
- **Sem leitura offline, por ora.** Sem rede, a tela diz "sem conexão";
  responder, anotar e marcar leitura offline continuam funcionando e sobem
  quando a rede volta. Pode voltar como unidade própria se o uso pedir.
  *(23/09, D-2)*

**Base de materiais**
- **Cobertura: todo o conhecimento médico, por partes.** Um ramo de cada
  vez; a ordem é da produção editorial. *(23/09)*
- **Casa:** cada material tem uma disciplina-casa, a do ramo inteiro — o
  material mora onde o conceito é definido (fármaco em Farmacologia).
  *(23/09)*
- **"Também aparece em":** um ramo pode ser mostrado em outras disciplinas,
  sem cópia. *(23/09)*
- **Padrão versionado:** aparência se resolve no leitor; formato, no
  importador; só mudança editorial exige reescrever — apontada por checagem
  e feita por arquivo, sobre o mesmo material. *(23/09)*
- **O texto do material não cita a estrutura.** *(23/09)*

**Garantia editorial**
- **O hash de atestação cobre o que o revisor lê**, não como o item é
  alcançado: posição na árvore, rótulo curto e "também aparece em" ficam
  fora. *(23/09)*
- **"Salvar" sem mudança é no-op.** *(23/09)*
- **Editar material publicado gera um rascunho à parte.** O estudante
  continua lendo a versão atestada, por todos os caminhos, até a edição ser
  atestada; aí ela entra de uma vez. O que fica fora do hash (posição,
  ordem, rótulo curto, "também aparece em") vale na hora, sem rascunho.
  *(23/09, D-1)*

**Processo**
- **Toda mudança entra por PR com CI verde**; merge em `main` é deploy.
  *(18/09)*
- **Unidades com aceite, não prompts.** *(23/09)*
- **Decomposição do componente raiz em duas janelas:** passos 1 a 4 antes
  das telas novas do ciclo; passos 5 a 12 depois da 45-G. *(23/09, D-3)*
- ~~**Execução em trilhas por área do código**, com o modelo mais capaz, uma
  unidade por PR e revisão em sessão nova antes do merge. Diretoria sob
  demanda, não por unidade.~~ *(23/09; revista pela D-7)*
- **Conteúdo é o produto:** diretoria (a única janela do dono), sessão de
  defeitos (o único código de produto: conserta, não constrói) e sessão de
  materiais (o Gemini). Revisão por quem não escreveu, antes do merge.
  *(28/09, D-7; o congelamento de funcionalidade nova caiu na D-10, 29/09)*
- **Migration vai para o Supabase remoto antes do merge**, e a produção
  continua funcionando com ela. O CI passa a conferir isso no remoto, com
  credencial só de leitura (46-E). *(24/09, D-4)*
- **Sistema e conteúdo evoluem em paralelo.** O conteúdo é operado pelo dono,
  com o Gemini como redator; a interface entre as frentes é o padrão e o
  arquivo `.md` — o Gemini não opera no repositório. Fluxo e regras na seção
  12. *(24/09, D-5; desde a D-7, o sistema é a sessão de defeitos, e a
  diretoria é a mesa editorial)*

## 4. As frentes

| Frente | Objetivo | Unidades |
|---|---|---|
| **43 — Ciclo de estudo** | O estudante percorre os cinco passos com um clique cada | 43-A a 43-E |
| **44 — Base de materiais** | O banco cresce sem duplicar nem envelhecer. Desde a D-18, tirar os materiais das telas | 44-A, 44-B, 44-C1, 44-C2; QUEST-1 e QUEST-2 (D-18) |
| **45 — Confiabilidade** | O que o estudante faz não se perde; a atestação é sempre do item certo | 45-A a 45-K |
| **46 — Base técnica e operação** | Código mais barato de mudar; backup e rollback | 46-A a 46-E |
| **Pendências do dono** | O que só a conta dona do projeto consegue fazer | P-1, P-2 e P-4 |
| **Produção editorial** | Encerrada pela D-18 (13/12/2026); histórico | seção 12 |

A numeração continua a sequência histórica de entregas (40, 41, 42…) e não
muda quando a ordem muda.

## 5. Sequência (D-13, desde 03/10/2026)

**D-18 (13/12/2026).** O NexusMed fica só com questões de residência. A
próxima unidade de produto é a QUEST-1 (materiais fora das telas, de forma
reversível); a QUEST-2 (remover o código de materiais) vem depois, quando o
dono a pedir. Canceladas: 44-A e 44-C2. Seguem planejadas as unidades
técnicas 45-I, 46-A, 46-C e 46-D, e a 46-B segue em andamento. O critério
abaixo é o da D-13 e vale no que não fala de material.

**Critério.** O NexusMed é o caderno digital do dono (D-13): o código serve
ao ciclo material → questões → erro → flashcard, ligado pelo trecho (seção)
do material. **Não há congelamento de funcionalidade:** o da D-7 foi revisto
pela D-10 (29/09), e a unidade que o dono pedir entra na fila. A fila de
defeitos (issues `bug`) segue as regras da D-7, item 3, em
`docs/operacao/DECISIONS.md`, e o `EXECUTOR_PROTOCOL.md`. Revisão, rótulo, merge e migration seguem como estão (D-8, D-9, D-12):
nada se mescla sem CI verde e sem revisão por quem não escreveu o PR.

**Modelo de publicação (D-13).** Só o dono publica material e questões; o
revisor de IA aconselha e o dono publica com qualquer parecer; o selo
"Revisado por IA" só aparece com "apto".

**No ar (PRs #107 a #112).**

Caderno pessoal (03/10): P6 — admin publica sem 'apto' (revisor aconselha), envio só admin, verso do card do erro — PR #107
Caderno pessoal: P7 — revisor local aconselha (D-12) — PR #108
Caderno pessoal: P8 — Publicar envio pelo admin; ajustes do revisor local — PR #109
Caderno pessoal: P9 — padrão v3, prompt novo e figuras — PR #110
Caderno pessoal: P10 — erro → trecho → card do trecho — PR #111
Caderno pessoal: P11 — conta e sessão (45-F) — PR #112

**Estado das unidades** (tabela da seção 13).
- **Concluídas** (as que mudaram de estado; a lista completa está na tabela
  da seção 13): 44-B, 44-D, 44-E, 44-F, 44-G, 44-H1, 44-H2, 45-F, 45-H, 46-E.
- **Canceladas:** 45-K (o #97 foi fechado); 44-A e 44-C2 (D-18, 13/12/2026).
- **Pronta:** QUEST-1 (D-18). **Planejada:** QUEST-2 (D-18).
- **Planejadas, sem congelamento da D-7:** 45-I (com a parte
  LGPD, AUD-30.3 e 30.4, pendente), 46-A, 46-D.
  46-B segue em andamento e a 46-C segue esperando a P-2.

O Supabase local continua um só para todas as worktrees: banco de teste,
pgTAP e E2E com a trava de `EXECUTOR_PROTOCOL.md`. Migration com data
anterior à última do remoto: `RUNBOOK.md`, seção 3. A sequência por trilhas
(23 a 28/09) está no histórico deste arquivo e na D-6.

## 6. Decisões em aberto

Cada uma bloqueia unidades. A diretoria recomenda; o dono decide. Resolvida,
vira entrada em `DECISIONS.md` e sai daqui. A numeração continua (a próxima é
D-10; da D-6, de 25/09, à D-9, de 29/09, estão em `DECISIONS.md`).

**Nenhuma em aberto.** D-1 (editar material publicado → rascunho à parte), D-2
(leitura offline → não, por ora) e D-3 (46-A em duas janelas) foram decididas
pelo dono em 23/09, todas conforme a recomendação; estão na seção 3 e em
`DECISIONS.md`. D-4 (o CI confere se a migration está no remoto antes do
merge, com credencial só de leitura) foi levantada e decidida em 24/09 → 46-E.
D-5 (conteúdo em paralelo, com o Gemini como redator) foi decidida pelo dono em
24/09 → seção 12 e 44-C1.

---

## 7. Frente 43 — Ciclo de estudo

### 43-A — Formulário do material mais curto

**Por quê.** Classificar um material hoje exige nove decisões (disciplina,
tema, tags, pai, ordem, rótulo curto, tipo, "Estude antes", "Veja também"). Três
delas não servem ao estudo, e duas têm resposta óbvia que a plataforma sabe
dar sozinha.

**Aceite — quem produz vê:**
- No formulário de edição **e** no modal "Importar material", **não aparecem**
  mais "Tipo do nó", "Estude antes" e "Veja também".
- Ao escolher um pai, **disciplina e tema passam a ser os do pai** (tema ainda
  pode ser trocado). A lista de pais permite achar material de qualquer
  disciplina. Sem pai (raiz), disciplina e tema são escolhidos como hoje.
- Ao escolher um pai sem mexer na ordem, o material vai **para o fim** dos
  irmãos. A ordem continua editável, mas não é mais uma decisão obrigatória.
- O campo de tags passa a se chamar **"Palavras-chave (sinônimos, siglas,
  nomes comerciais)"**; na importação `.md`, um bloco `### Palavras-chave` é
  aceito como equivalente de `### Tags`.
- O padrão de conteúdos descreve o formulário novo. Ele já manda **não
  preencher** os três campos congelados (seção 2.2) e já trata tags como
  palavras-chave (1.6); basta tirar o aviso de "vão sair da tela" e
  descrever o pai que define disciplina e tema. O padrão é autocontido — sem
  caminho de arquivo, nome de função ou jargão interno (AGENTS.md, risco 19).

**Restrições.**
- **Congelar não é apagar.** Um material que já tem "Estude antes", "Veja
  também" ou tipo do nó, aberto e salvo sem mudança, mantém tudo isso intacto.
  A garantia de ida e volta sem perda do formulário precisa cobrir esses
  campos.
- Nada nesta unidade pode mudar o hash de atestação de material já aprovado.
- O estudante continua vendo as caixas "Estude antes"/"Veja também" dos
  vínculos que já existem.

**Fora de escopo.** Busca, questões, tela inicial.
**Depende de.** 45-B (mesma Área Editorial; pequena).
**Achados da execução.** Disciplina e tema entram no hash de atestação. Por
decisão do dono (24/09), na edição de um material que já existe um pai da
mesma disciplina não muda o tema, e um pai de outra disciplina leva disciplina
e tema, com aviso de que a atestação cai; em material novo e na importação, o
pai define os dois (registrar em `DECISIONS.md`). Bugs antigos, fora do
escopo: tempo de leitura desconhecido aparece como 0 num campo de mínimo 1, e
o navegador recusa salvar o material sem mudar o tempo — o que muda o hash
(provado no E2E); trocar a disciplina à mão não troca o tema, e a gravação
pela edição, ao contrário da importação, não confere se o tema é da
disciplina (lido no código). Com as ligações congeladas, nada as remove pela
tela: o aviso de exclusão bloqueada por "Estude antes" manda remover uma
ligação que ninguém consegue remover (olhar na 45-D), e um "Estude antes"
antigo impede pôr o material abaixo do alvo dele (o formulário avisa). O
seletor de vários materiais das ligações ficou sem uso; a 43-B pode
reaproveitá-lo.
**Estado.** Concluída — PR #79.

---

### 43-B — Questão cobre um ou vários materiais

**Por quê.** É a base do "testar o que li" e das questões entre materiais.
Hoje a questão aceita um material só, a importação de questões não aceita
nenhum, e só 9 de 420 questões estão ligadas. Chegar tarde significa produzir
questões sem vínculo e ter de revisitá-las depois.

**Aceite — quem produz vê:**
- Uma questão pode cobrar **um ou vários** materiais (seção opcional por
  material), escolhidos por busca e clique — nunca por título digitado.
- No modal "Importar questões", um campo **"Materiais cobrados por este
  lote"** vale para todas as questões do arquivo. Ajuste por questão, depois,
  pela edição do vínculo.
- Os 9 vínculos existentes continuam valendo.
- O padrão de conteúdos (seção 2.6) deixa de dizer "um material por questão"
  e passa a descrever a escolha no lote.

**Aceite — o estudante vê:**
- "Resolver questões" a partir de um material traz as questões que cobram
  aquele material. Questões sem vínculo continuam acessíveis por tema e em
  simulados.

**Restrições e armadilhas conhecidas.**
- **O hash de atestação da questão inclui o vínculo com material** (conferir
  na função que monta o snapshot da questão). Mudar onde o vínculo mora não
  pode invalidar questão aprovada — mesma decisão tomada para materiais: o
  hash cobre o que o revisor lê, não como o item é alcançado. Decidir e
  registrar antes de migrar.
- O vínculo atual é lido em vários lugares (packs do Estudo Temático, caderno
  de erros, flashcards, leitor, Área Editorial). Levantar todos antes de
  trocar.
- Tabela nova em `public` exige `revoke ... from anon`; RPC nova exige `revoke
  ... from public, anon` (AGENTS.md, riscos 13 e 14).
- Migration aplicada no remoto **antes** do merge.

**Fora de escopo.** A tela "Testar o que li" (43-C). Vincular em massa as 420
questões antigas (tarefa editorial; sugestão automática pode vir depois).
**Depende de.** 43-A.
**Estado.** Concluída — PR #94.
**Achados da execução.** Decisão registrada (migration e PR): o vínculo mora em `question_materials`, fora do hash de atestação — mesma regra dos materiais; `app.build_question_snapshot` não mudou e as colunas antigas `questions.material_id`/`material_section_id` ficam congeladas só como registro, então nenhuma aprovação muda. Consequência: o vínculo passa a ser ajustável com a questão publicada (o E2E do 21-D que provava o bloqueio foi reescrito). O botão "Resolver questões" do leitor abre as questões do material e cai no tema quando nenhuma o cobra; o "Resolver Questões deste Tema" do fim do material continua por tema. Isso tocou `App.tsx` (área da trilha 3, pausada). Material cobrado por questões não é excluído (entrou na guarda da 45-D). O formulário de questão nova vinculava sozinho ao primeiro material da disciplina (ou a um id inválido); o palpite saiu. O #94 foi mesclado antes da triagem da revisão; as 8 correções vieram em PR próprio, com o SQL em migration nova (`20260927130000`). Revisão do PR #94, adiado por triagem da diretoria: a lista de questões do Admin recalcula os materiais de cada questão com busca linear no catálogo a cada render (custo cresce com questões × vínculos × materiais).

---

### 43-C — "Testar o que li"

**Por quê.** É o passo 3 do ciclo, o único que não existe.

**Aceite — o estudante vê:**
- Um botão **"Testar o que li"** no leitor e na tela inicial.
- Ele mostra os materiais lidos **hoje**, cada um marcado, e o estudante pode
  desmarcar algum. O número de questões disponíveis aparece antes de começar.
- Entram as questões que cobram materiais marcados. **Questão que cobra vários
  materiais só entra se todos estiverem marcados** — é assim que as questões
  entre materiais aparecem naturalmente, quando o estudante leu tudo que elas
  exigem.
- Errar gera flashcard, como já acontece hoje.
- Sem questões para os materiais lidos, a tela diz isso claramente e oferece
  "Resolver questões do tema".

**Restrições.** "Lido" usa o progresso de leitura que já existe (seções lidas,
data da última leitura). "Hoje" segue o fuso do estudante. Sem tabela nova de
"sessão", a menos que se prove necessária.

**Fora de escopo.** Recomendação adaptativa, simulado cronometrado.
**Depende de.** 43-B. A D-6 (25/09) a antecipou para antes dos passos 1 a 4
da 46-A, que a D-3 preferia antes.
**Estado.** Concluída — PR #96.
**Achados da execução.** Sem migration: "lido hoje" é material com seção lida e `reading_progress.updated_at` no dia local; marcações ainda na fila contam como leitura de agora. A sessão é a lista de questões recortada pelos ids escolhidos (errar gera flashcard pelo caminho de sempre). O "Marcar lida" do leitor, no `main` de 27/09, volta a mostrar "Marcar lida" logo após o clique (relê o servidor antes de a fila subir) — a 45-G (#93) cobre. Adiados na triagem da revisão do #96: no modo local, sem Supabase, abrir o material conta como leitura (a produção usa Supabase); o recorte do "Testar" se perde ao recarregar a página — o estudante reabre pelo botão; entra quando a navegação guardar o recorte (46-A).

---

### 43-D — Busca como base de artigos científicos

**Por quê.** Passo 1 do ciclo. A busca atual falha no uso mais comum: várias
palavras, sem acento, sigla.

**Aceite — o estudante vê:**
- Várias palavras em qualquer ordem; aspas para frase exata.
- Sem diferença de acento, maiúscula ou letra grega: "betalactamico",
  "beta-lactâmico" e "β-lactâmicos" acham o mesmo material; "geracao" acha
  "geração"; um prefixo de 4+ letras ("cefalosp") já encontra.
- Palavras-chave (sinônimos, siglas, nomes comerciais) encontram o material.
- Ordem por relevância: título > palavras-chave > título de seção > texto.
- Cada resultado mostra título, **onde está na árvore**, trecho com os termos
  destacados e tempo de leitura. O clique abre **direto na seção** que casou.
- Filtros: disciplina; "só o que ainda não li".
- O estudante só encontra material publicado; o administrador encontra também
  rascunhos.

**Restrições e armadilhas conhecidas.**
- A busca roda no banco (busca textual do Postgres), não sobre o conteúdo
  baixado no navegador.
- O trecho destacado vem de texto escrito pelo admin: **nunca** renderizar
  como HTML cru. Usar marcadores próprios e montar o destaque no componente
  (AGENTS.md, risco 15).
- RPC nova: `revoke ... from public, anon`.
- Se a 44-A já estiver mesclada, o filtro de disciplina considera os ramos que
  aparecem naquela disciplina.
- O estudante nunca encontra a edição pendente de um material publicado
  (45-K) — só a versão atestada.
- Questões e flashcards na busca global continuam como estão.

**Fora de escopo.** Sinônimos em dicionário central (as palavras-chave de cada
material bastam por ora); busca dentro da biblioteca.
**Depende de.** Nada.
**Achados da execução.** Índice próprio fora da API, mantido por gatilhos, sem
tocar no snapshot de atestação; com 1.200 seções a busca responde em 5 a 190 ms.
Filtro de disciplina só pela casa (a 44-A precisa estendê-lo) e índice seguindo
as tabelas que o estudante lê (a 45-K precisa mantê-lo na versão atestada).
Corrigido de passagem: abrir o leitor numa seção voltava ao topo no quadro
seguinte.
**Estado.** Concluída — PR #80.

---

### 43-E — Tela "Hoje"

**Por quê.** O ciclo precisa de uma porta de entrada diária óbvia. As peças
existem, mas espalhadas.

**Aceite — o estudante vê, ao entrar:**
- **Continuar lendo** (último material, na seção onde parou).
- **Testar o que li** (se leu algo hoje sem testar).
- **N cards para hoje**, com um botão que abre a revisão.
- Com tudo feito no dia, a tela diz isso.

**Fora de escopo.** Metas, estatísticas novas, gamificação nova.
**Depende de.** 43-C.
**Estado.** Concluída — PR #102.

---

## 8. Frente 44 — Base de materiais

**Problema de origem (23/09).** Um assunto pertence a várias disciplinas
(antimicrobianos: Farmacologia e Infectologia), mas o material só pode estar
numa; e materiais feitos num padrão antigo ficam para trás, sem jeito de saber
quais nem de atualizá-los barato.

**Verificado no código em 23/09:** pai e filho precisam ter a mesma
disciplina e biblioteca e filtros usam só a do material; o padrão não tinha
versão; a importação confere regras só no arquivo que entra; importar título
repetido é bloqueado e não existe exportar nem atualizar por arquivo. O
salvamento já preserva o id das seções e casa referências por texto,
preservando vínculo com fonte curada — base pronta para a 44-B.

### 44-A — Casa e "também aparece em"

**Por quê.** Um ramo como Antibióticos serve a Farmacologia, Infectologia,
Pediatria e Terapia Intensiva. Hoje aparece numa só; a alternativa seria
copiar, e cópia diverge.

**Aceite — quem produz vê:**
- No formulário do material (e no cartão da Área Editorial), um campo
  **"Também aparece em"**: escolhe-se a disciplina e, nela, o tema sob o qual o
  ramo aparece — por clique, nunca por texto digitado.
- Um material de dentro de um ramo já marcado mostra **"Aparece também em
  Infectologia (herdado de Antibióticos — visão geral)"**, sem editar ali.
- A disciplina-casa continua sendo a do ramo; a regra "pai e filho na mesma
  disciplina" continua valendo.

**Aceite — o estudante vê:**
- Na biblioteca de Infectologia, o ramo inteiro aparece, com as mesmas
  páginas e o mesmo caminho de navegação.
- O filtro por disciplina (biblioteca, busca, Área Editorial) inclui os ramos
  que aparecem naquela disciplina.
- Progresso de leitura é um só: ler pela Infectologia conta como lido em
  qualquer lugar.
- Material em rascunho nunca aparece por esse caminho.

**Restrições e armadilhas conhecidas.**
- **Não entra no hash de atestação.**
- Marcar um ramo na própria casa, ou um ramo que já aparece naquela disciplina
  por um ancestral, é redundante: rejeitar com mensagem clara.
- Tabela nova em `public` exige `revoke ... from anon`; RPC nova exige `revoke
  ... from public, anon`.
- Se a 43-D já estiver mesclada, o filtro de disciplina dela passa a
  considerar os ramos marcados.
- Questões continuam com a disciplina delas.

**Fora de escopo.** Sugestão automática de onde um ramo deveria aparecer;
disciplina de questão derivada dos materiais que ela cobra.
**Depende de.** 43-A (mesmo formulário; é ela que faz o pai definir a
disciplina).
**Estado.** Cancelada pela D-18 (13/12/2026): os materiais saem das telas (QUEST-1).

---

### 44-B — Exportar e atualizar a partir de arquivo

**Por quê.** É o caminho barato para trazer um material antigo ao padrão atual
e para dividir um material grande em vários, com ajuda de IA, sem perder nada
do que já está ligado a ele (posição, questões, progresso de leitura).

**Aceite — quem produz vê:**
- Em cada material, **"Exportar .md"**: baixa o arquivo no formato do padrão
  vigente (metadados, seções, Pontos-Chave, Pérola, Alerta, palavras-chave,
  referências). Reimportado sem mudança, produz exatamente o mesmo conteúdo.
- Em cada material, **"Atualizar a partir de arquivo"**: escolhe um `.md`, vê
  uma prévia do que muda (seções novas, alteradas e removidas; referências
  novas e removidas) e grava por cima do **mesmo** material.
- Continua igual depois de atualizar: posição na árvore, filhos, "também
  aparece em", progresso de leitura, questões ligadas ao material.
- Seções casadas pelo título mantêm as questões ligadas a elas. A prévia avisa
  quantas questões apontam para seções que vão sumir.
- Referências de texto idêntico mantêm o vínculo com fonte curada.
- Em material publicado, a atualização vira a edição pendente da 45-K: o
  estudante continua lendo a versão atestada até a nova ser atestada. Arquivo
  idêntico ao atual não muda nada — nem a atestação.
- O padrão de conteúdos (Parte 2, seção 2.7) troca o passo a passo manual de
  "atualizar um material antigo" e "dividir um material grande" pelos botões
  novos.

**Restrições e armadilhas conhecidas.**
- Casar seção por título normalizado (sem acento, sem maiúscula). Título
  mudado é seção nova — a prévia mostra. Sem heurística de similaridade.
- "Importar material" continua bloqueando título repetido. Atualizar é ação
  explícita sobre o material escolhido, nunca adivinhada pelo título.
- Exportador e importador andam juntos: o teste de ida e volta (exportar →
  importar → mesmo conteúdo) é o aceite automático, e qualquer mudança futura
  de formato mexe nos dois.
- "Salvar" sem mudança é no-op (AGENTS.md, risco 17).

**Fora de escopo.** Exportar em lote; histórico de versões do material;
editar o `.md` dentro da plataforma.
**Depende de.** 43-A e 45-K.
**Estado.** Concluída — PR #104.

**Achados da execução.** Adaptação à D-11 (29/09, "tudo que vai ao ar passa pelo revisor"): "Exportar .md" é livre (admin e o autor do envio que publicou o material); "Atualizar a partir de arquivo" não grava no material nem vira "edição pendente da 45-K" — é um envio do tipo "atualização" (`target_material_id`), revisado pelo mesmo revisor de IA, e só com o "apto" do texto e do lugar atuais o servidor troca o conteúdo, numa transação com a nova proveniência (o material no ar nunca fica sem revisão válida; "não apto" não muda nada). Ids de seção casam pelo título normalizado, referências pelo texto idêntico (mantêm o vínculo com a fonte); posição na árvore, filhos, ligações, progresso, anotações e questões não são tocados. Arquivo igual ao que está no ar não muda nada. O envio guarda o hash do material no momento do envio: se o material mudar antes da aplicação, o servidor recusa com recado leigo. Editar pelo formulário do Admin continua na 45-K.

---

A antiga 44-C (versão do padrão e conformidade) foi dividida em 24/09 (D-5):
a checagem sobre o arquivo (44-C1) veio para a frente; o que depende da 44-B
ficou na 44-C2.

### 44-C1 — Checagem do padrão sobre o arquivo, antes de importar

**Origem.** D-5 (24/09): a produção de conteúdo começou em paralelo, com o
Gemini como redator. Primeira metade da antiga 44-C.

**Por quê.** Cada material chega de uma IA de fora e só uma pessoa atesta. Os
erros mecânicos do padrão não deveriam gastar a atenção de quem revisa, e hoje
nada os aponta antes da importação: o rascunho de IA dos β-lactâmicos tem 30
trechos em LaTeX, 3 citações com link quebrado, nenhuma linha de versão do
padrão — tudo aceito em silêncio ou visível só na tela depois de importado.

**Aceite — quem produz vê:**
- Com um comando sobre um arquivo `.md`, sem login nem Supabase, a lista de
  pendências do arquivo contra o padrão, cada uma com a seção e a linha onde
  está e o que corrigir. Arquivo sem pendências aparece como **"Conforme"**.
  Passando uma pasta, uma linha de resultado por arquivo.
- As pendências cobrem as regras mecânicas do padrão: citação sem link ou
  malformada (`[N]` solto, `(#ref-N]`); citação para referência inexistente;
  referência nunca citada; tabela sem frase de abertura citada; LaTeX;
  `<=`/`>=`; lista dentro de lista; subtítulo dentro de seção que não seja
  `####`; texto entre os metadados e a primeira seção (a importação
  descarta); mais de um bloco de Pontos-Chave, Pérola ou Alerta na mesma
  seção (a importação guarda só um); linha de versão do padrão ausente; tempo
  fora de 8–25 minutos; sem palavras-chave; título com numeração; texto que
  remete a outro material ("veja o material", "próximo módulo").
- Um arquivo que a importação recusaria aparece como erro, com a mesma
  mensagem que a importação daria.
- O jeito de rodar fica no RUNBOOK e na seção 12 deste plano — não no padrão,
  que é autocontido (AGENTS.md, risco 19).

**Restrições.**
- A checagem lê o arquivo pelo mesmo caminho da importação de material: o que
  ela aprova a importação aceita, e o que a importação recusa ela aponta.
  Conferir o importador e o leitor antes de escrever cada regra (AGENTS.md,
  risco 19).
- Uma lista só de regras, escrita para ser reusada pela 44-C2 sobre o conteúdo
  guardado — a 44-C2 não reescreve regra.
- Pendência orienta, não bloqueia nada. Não corrige o arquivo.
- Regras de julgamento (profundidade, o que cabe em cada nível) não viram
  checagem; ficam no checklist do padrão e na revisão.
- Cada regra com um teste que passa e um que falha; o exemplo do bloco de
  formato do padrão (seção 1.7) passa sem pendência.
- Aceite comprovado também sobre um arquivo real feito por IA, fornecido pelo
  dono, não só sobre os exemplos dos testes.

**Fora de escopo.** Selo, filtros e versão na Área Editorial (44-C2);
correção automática; nota de qualidade; checagem por IA.
**Depende de.** Nada.
**Estado.** Concluída — PR #85.
**Achados da execução.** O rascunho real dos β-lactâmicos também separa
citações por vírgula (`[1](#ref-1), [2](#ref-2)`) e usa `*` nos Pontos-Chave,
fora do que o padrão pede mas aceitos pela importação e pelo leitor; não viraram
regra (fora do aceite). Se a diretoria quiser, entram numa unidade futura.
Revisão do c11eb05, adiado por triagem da diretoria: `$5 a $10` lido como LaTeX; aviso impreciso com 3+ Pérolas/Alertas; e, para a 44-C2, regex repetidos do importador e do leitor (linha de metadado, citação, marcador de lista), arquivo lido duas vezes e regras de arquivo separadas das de conteúdo.

### 44-C2 — Versão do padrão e conformidade na Área Editorial

**Por quê.** Saber, a qualquer momento, quais materiais estão atrás do padrão
e o que falta em cada um — sem reler tudo. Quando o padrão ganhar uma regra
nova, ver na hora quais materiais ela afeta.

**Aceite — quem produz vê:**
- Cada material mostra a **versão do padrão** em que foi produzido. Material
  importado lê a linha `**Versão do padrão:**` do arquivo (o padrão pede essa
  linha desde a v2); material sem a linha aparece como "sem versão".
  Ajustável na revisão.
- No cartão do material, um selo **"Conforme"** ou **"N pendências"**, com a
  lista ao clicar. As pendências são as regras da 44-C1, aplicadas ao conteúdo
  guardado.
- Filtros na Área Editorial: **"Com pendências"** e **"Em versão antiga do
  padrão"**.
- A mesma lista de checagens roda na prévia da importação e da atualização por
  arquivo.

**Restrições.**
- Reusa as regras da 44-C1; nenhuma regra é reescrita.
- A checagem é calculada, não gravada: regra nova vale na hora para todos, sem
  mudar conteúdo nem hash de atestação.
- Pendência orienta, não bloqueia publicação — o gate continua sendo a
  atestação.
- Daqui em diante, toda regra mecânica nova no padrão vem com a checagem no
  mesmo PR (AGENTS.md, risco 19).

**Fora de escopo.** Correção automática; nota de qualidade; checagem por IA.
**Depende de.** 44-B e 44-C1.
**Estado.** Cancelada pela D-18 (13/12/2026): os materiais saem das telas (QUEST-1).

### 44-D — Como escrever um material, dentro do site

**Origem.** Pedido do dono (29/09): o NexusMed deve mostrar a estrutura do
material, não só quem está por trás do sistema, e oferecer um prompt para
criar material no padrão e um revisor que diz se ele está apto a entrar.

**Aceite.** Todo usuário ativo abre, pelo menu, "Como escrever um material":
a Parte 1 do padrão, as Disciplinas e os Temas do catálogo e dois textos para
copiar (prompt de criação e prompt revisor), cada um com a Parte 1 junto. O
padrão e os prompts vivem num arquivo só cada, lidos pelo site sem cópia; um
teste reprova jargão interno neles.

**Fora de escopo.** Enviar material (44-E); IA chamada pelo próprio site.
**Depende de.** Nada.
**Estado.** Concluída — PR #100.

### 44-E — Enviar material pelo site

**Origem.** Pedido do dono (29/09): qualquer usuário aprovado pode postar
material.

**Aceite.** Usuário ativo envia o `.md` pelo site; só entra arquivo aceito
pela importação e sem pendência da checagem do padrão. O envio fica guardado
com estado, visível só para quem enviou e para admin; no máximo 3 envios
esperando revisão por pessoa e 300 KB por texto, travados no banco.

**Fora de escopo.** Revisor de IA (44-F); publicar (44-G); questões.
**Depende de.** 44-D.
**Estado.** Concluída — PR #104.

### 44-F — Revisor de IA do NexusMed

**Origem.** Decisão do dono (29/09): tudo que for publicado passa por um
revisor de IA dentro do site, pago por revisão, com teto mensal na conta
(revisto pela D-12, 03/10: a revisão é feita pela equipe no Claude Code, com a
cota da conta, sem API paga; a Edge Function `revisar-envios` fica desligada).

**Aceite.** Cada envio é revisado no servidor com o prompt revisor e a Parte 1
do padrão, sem cópia; termina em apto, não apto ou erro (nunca apto por
engano: veredito ilegível é erro). O autor vê achados e correção e reenvia.
Tokens e buscas de cada revisão ficam guardados; limites por pessoa e mensal
no banco.

**Fora de escopo.** Publicar (44-G); questões.
**Depende de.** 44-E; segredo da API criado pelo dono.
**Estado.** Concluída — PR #104.

### 44-G — Publicar pelo veredito do revisor de IA

**Origem.** Decisão do dono (29/09): com o "apto" do revisor de IA o material
vai direto aos alunos, com selo e botão de reportar erro; a leitura dele deixa
de ser exigida para publicar.

**Aceite.** Envio com revisão apto do texto atual vira material publicado pelo
servidor, uma vez só. Nenhum material novo é publicado sem revisão apto,
inclusive pelo admin. Selo "Revisado por IA" no leitor (mais forte quando uma
pessoa atesta). "Reportar erro" para todo usuário ativo, com limite diário e
lista na Área Editorial.

**Fora de escopo.** Questões (44-H); editar publicado (45-K).
**Depende de.** 44-F.
**Estado.** Concluída — PR #104.

### 44-H1 — Questões: como escrever e enviar pelo site

**Origem.** Decisões do dono (29/09): qualquer usuário aprovado posta
conteúdo, e tudo que é publicado passa pelo revisor de IA.

**Aceite.** O site mostra o padrão de questões e dois prompts para copiar
(criar e revisar questões). Usuário ativo envia o `.md` de questões; só entra
arquivo aceito pela importação; o envio fica guardado com estado, com as
mesmas regras e limites dos envios de material.

**Fora de escopo.** Revisão por IA e publicação de questões (44-H2).
**Depende de.** 44-G.
**Estado.** Concluída — PR #104.

### 44-H2 — Questões: revisão por IA e publicação pelo veredito

**Origem.** Decisões do dono (29/09): tudo que é publicado passa pelo revisor
de IA; com o "apto", vai direto aos alunos, com selo e "reportar erro".

**Aceite.** Envio de questões é revisado pelo mesmo revisor (mesmos limites de
custo), e com apto do texto atual o servidor publica as questões ligadas aos
materiais, uma vez só. Nenhuma questão nova é publicada sem revisão apto,
inclusive pelo admin. Selo e "Reportar erro" nas questões.

**Fora de escopo.** Editar publicado (45-K).
**Depende de.** 44-H1.
**Estado.** Concluída — PR #104.

---

### MAT-1 — Datas, selo "Desatualizado" e versão nova de material

**Origem.** Pedido do dono (04/10/2026): há materiais antigos no ar (ex.: "Cardiac
anatomy", ainda em inglês) e não há como ver quais estão velhos nem um caminho
curto para atualizá-los. Plano aprovado em 04/10 (D-9); só o dono publica (D-13).

**Aceite.**
- Todo material mostra "Publicado em" e "Atualizado em" (dd/mm/aaaa), na
  biblioteca e na leitura, para qualquer pessoa. Os materiais que já existem são
  preenchidos com a melhor data registrada (envio que o criou, primeira
  atestação ou a criação); nada é apagado.
- O admin vê o selo "Desatualizado" quando a versão do padrão do material é
  desconhecida ou anterior à atual (`VERSAO_ATUAL_DO_PADRAO`); na versão atual,
  nenhum selo. Quem não é admin nunca vê o selo nem os botões.
- "Baixar para atualizar" (admin): UM `.txt` com a instrução de abertura, o prompt
  de criação de material, a Parte 1 do padrão e o material atual, para uma IA
  reescrevê-lo.
- "Enviar versão nova" (admin): o arquivo reescrito mostra o que muda e entra no ar
  na hora, sem esperar o parecer do revisor (que só aconselha). Posição na
  árvore, questões, cards e progresso continuam; cada seção que muda ganha uma
  versão no histórico; "Atualizado em" e a versão do padrão passam a ser as do
  arquivo novo.

**Regras que ficam.** `materials.published_at` nasce na primeira publicação e
nunca muda; `materials.updated_at` ("Atualizado em") anda quando uma seção entra,
sai ou muda de texto (gravar o mesmo não anda); `materials.standard_version` vem da
linha "**Versão do padrão:** N" do texto que foi ao ar (arquivo igual ao do ar,
"nada mudou", não grava versão). As três colunas ficam fora do hash da atestação.

**Fora de escopo.** Painel, flashcards, conteúdo dos materiais, revisor local.
**Depende de.** 44-B, P8.
**Estado.** Em revisão (PR aberto).

---

### CARD-1 — Cartão escrito pelo usuário (Frente/Verso) na leitura e nas questões

**Origem.** Pedido do dono (04/10/2026): o cartão gerado sozinho na leitura (frente
"[Disciplina] título", verso com todos os pontos-chave) é denso demais; ele quer
que o aluno escreva o próprio cartão, simples e direto. Plano aprovado em 04/10 (D-9).

**Aceite.**
- Cada seção da leitura e cada questão já respondida (inclusive a acertada) tem
  "Criar cartão": uma caixinha com "Frente", "Verso", Salvar e Cancelar; vale para
  todos os usuários. O "Gerar flashcard" automático da leitura deixou de existir.
- O cartão grava a frente e o verso exatamente como digitados, ligado ao material e
  à seção, ou à questão. Pode haver vários na mesma seção ou questão; reenviar o
  MESMO envio pela fila (mesmo id) não duplica.
- O cartão automático do erro de questão e os cartões que já existem seguem como
  estavam.

**Regras que ficam.** `flashcards.is_written` marca o cartão escrito; os índices
únicos "um por seção" (P10) e "um por questão" (45-A) valem só para o cartão
automático (`not is_written`), e o escrito nasce por `create_written_flashcard`,
idempotente pelo id.

**Fora de escopo.** Painel, página de Flashcards e o modal antigo dela, cartão
automático do erro, materiais e datas.
**Depende de.** P10, 45-A.
**Estado.** Em revisão (migration: aplicar no remoto antes do merge).

---

### PAINEL-1 — Painel enxuto, direto e visual

**Origem.** Pedido do dono (04/10/2026): "Simplifique o dashboard do nexusmed, está com
muitas informações. Quero ele mais direto e visual." Plano aprovado em 04/10 (D-9).

**Aceite.**
- O painel ("Início") tem três blocos: "Hoje" (cartões para revisar, "Fazer questões" e
  a sequência de dias), "Acertos por disciplina" (barras, da menor para a maior) e
  "Continue lendo" (até 3 materiais iniciados e não concluídos). Estados vazios com
  uma frase curta e um botão.
- O resto do painel antigo (nível/XP, KPIs, missão, perfil cognitivo, banca,
  especialidades, radar, erros recentes, desafios, SRS, conquistas e o caderno de
  erros) vive em "Meu desempenho": link no fim do painel e menu Recursos.
- Cabe em 360 px, em claro e escuro. Só frontend: sem migration nem dado novo.

**Fora de escopo.** Banco, flashcards, leitura, questões, tela Hoje, materiais.
**Estado.** Em revisão.

---

### QUEST-1 — Materiais fora das telas (D-18)

**Por quê.** O dono estuda pelos livros e diretrizes e decidiu que o
NexusMed é plataforma de questões de residência (D-18). Telas, botões e
buscas de material viram ruído e manutenção sem uso.

**Aceite — o estudante vê:**
- O menu e o painel não mostram mais materiais: sem biblioteca, sem leitura,
  sem "continue lendo", sem "Testar o que li" e sem a página "Como escrever
  um material" (44-D).
- A busca não traz materiais.
- O caderno de erros mostra só os erros (questão, resposta e comentário),
  sem levar a trecho de material.
- Questões, simulados, desempenho e caderno de erros continuam como estão.

**Aceite — quem produz vê:**
- A Área Editorial não mostra materiais, envios de material nem o vínculo
  de questão com material. Questões, importação de provas e usuários
  continuam.

**Restrições e armadilhas conhecidas.**
- Reversível: nenhum dado é apagado nem alterado (materiais, seções,
  figuras, histórico, envios e vínculos com questões ficam no banco). Sem
  migration. A volta é uma mudança de código, sem restaurar dado.
- Salvar uma questão pela Área Editorial não pode apagar o vínculo dela com
  material que já existe no banco (cuidado análogo ao do "Salvar" sem
  mudança do formulário de conteúdo, `AGENTS.md`, risco 17).
- As telas de estudo continuam recebendo só questões de residência
  (`AGENTS.md`, risco 24).

**Fora de escopo.** Apagar código ou dados de materiais (QUEST-2); mudar
questões, simulados ou o caderno de erros além de tirar a ligação com o
material; indicar livro ou diretriz no erro (D-18, item 2); a página "Como
escrever questões", que fica como está até o dono decidir.
**Depende de.** Nada.
**Estado.** Pronta (pedida pelo dono em 13/12/2026).

### QUEST-2 — Remover o código de materiais (D-18)

**Por quê.** Depois que a QUEST-1 estiver no ar e o dono confirmar que não
quer a volta dos materiais, o código que sobra só custa manutenção.

**Aceite.** Nada muda na tela em relação à QUEST-1; o código, os testes e
os documentos de materiais saem do repositório.

**Restrições.** Remover tabelas, funções ou dados do banco é decisão à
parte do dono; esta unidade só remove código.
**Fora de escopo.** Migration que apaga dados.
**Depende de.** QUEST-1 no ar e pedido do dono.
**Estado.** Planejada.

## 9. Frente 45 — Confiabilidade

**Origem.** Auditorias de 18/09 e 19/09 (`docs/diretoria/BACKLOG-ESTRATEGICO.md`).
Cada unidade aponta os achados (AUD-nn) que resolve; o detalhe técnico, a
reprodução e *onde olhar* estão no achado. Ao concluir, a execução muda o
estado do achado no backlog para "Concluído (unidade 45-X)".

**Regra da frente:** cada unidade traz o teste do próprio fluxo — de
preferência E2E — escrito para falhar antes da correção. As lacunas de teste
estão listadas na AUD-33, que não vira unidade própria.

### 45-A — Simulado e respostas que não se perdem

**Achados.** AUD-17 (crítico), AUD-18, AUD-20; parte da AUD-06 (nota
calculada no cliente).

**Por quê.** O estudante faz uma prova cronometrada inteira e, quando o tempo
acaba, nenhuma resposta é gravada e a nota fica 0. Com rede lenta, clica de
novo e duplica tentativas, revisões e estatísticas; e uma resposta certa pode
aparecer como errada e virar flashcard e caderno de erros indevidos.

**Aceite — o estudante vê:**
- No Modo Prova, quando o tempo acaba, todas as respostas marcadas são
  gravadas e a nota corresponde a elas.
- Clicar duas vezes em "Finalizar Prova", "Confirmar Resposta" ou na nota do
  flashcard registra uma vez só; o botão fica desativado enquanto grava.
- Com rede lenta ou sem rede, uma resposta nunca aparece como errada por falta
  de resposta do servidor: a tela mostra **"correção pendente"** e mostra o
  resultado quando o servidor responder. Nada vira flashcard ou caderno de
  erros antes disso.
- A nota do simulado é calculada no servidor a partir das tentativas gravadas.

**Restrições.**
- Cada ação precisa de um identificador estável, para o servidor reconhecer a
  repetição.
- Nota no servidor muda a gravação do simulado: migration no remoto antes do
  merge, com a produção funcionando nas duas versões.
- Existe uma correção antiga, nunca mesclada, de duplicação na criação de
  flashcards por repetição espaçada (`DECISIONS.md`, 2026-09-22; tarefa
  aberta em `TASKS.md`). Conferir antes de desenhar o identificador estável
  e propor ao dono o destino dela: aproveitar ou descartar com motivo.

**Fora de escopo.** Fila de sincronização em geral (45-E); leitura offline
(45-G).
**Depende de.** Nada.
**Achados da execução.** Parte 1 (tempo esgotado grava as respostas;
"Finalizar Prova" grava uma vez; falha ao gravar avisa e deixa tentar de
novo) feita só no simulado, sem migration. Parte 2: clique duplo em
"Confirmar Resposta" e na nota do flashcard com identificador estável,
"correção pendente" e nota no servidor. Por decisão do dono, a correção
antiga de flashcards foi reaproveitada conceitualmente, sem integrar a branch
obsoleta; ela fica preservada até o merge desta parte 2 e pode ser removida
depois. *(Diretoria, 24/09: removida; três correções menores que só existiam
nela foram para a 45-G e a 45-H — `DECISIONS.md`, 24/09. A migration da parte 2
foi aplicada no remoto cerca de 10 minutos depois do merge — INC-2026-004.)*
Revisão do #76, feita depois do merge, gerou quatro correções: falha
definitiva ao gravar resposta ou simulado aparece como falha, nunca como
"correção pendente" eterna; o rascunho do simulado só é apagado depois da nota
confirmada; revisão de flashcard feita offline num card que a reconciliação
removeu sobe para o card mantido (migration); reenviar uma operação já
sincronizada não trava mais na fila.
**Estado.** Parte 1 concluída — PR #74. Parte 2 concluída — PR #76.
Correções da revisão — PR #81.

---

### 45-B — A revisão atesta o item certo

**Achados.** AUD-23.

**Por quê.** Com o painel de revisão aberto num item, abrir a revisão de outro
troca o título, mas mantém status, claims e revisão do primeiro — "Aprovar"
atesta o item errado. A atestação humana é a garantia editorial do produto.

**Aceite — quem produz vê:**
- Abrir "Revisão" de outro item sempre mostra status, claims e revisão do
  item novo, nunca do anterior.
- O mesmo vale para o painel de referências.

**Restrições.** Teste de componente que troca de item com o painel aberto.
**Fora de escopo.** Qualquer mudança no fluxo de revisão.
**Depende de.** Nada.
**Estado.** Concluída — PR #71.

---

### 45-C — Leituras completas, sem corte em 1000 linhas

**Achados.** AUD-21.

**Por quê.** O banco devolve no máximo 1000 linhas por leitura. Um estudante
que faz 50 questões por dia passa disso em cerca de 3 semanas: questões
respondidas voltam como não respondidas, estatísticas e XP param, o caderno de
erros perde itens — sem nenhum erro na tela.

**Aceite — o estudante vê:**
- Com mais de 1000 tentativas, revisões ou itens no caderno de erros, tudo
  aparece: questões respondidas continuam respondidas, estatísticas e caderno
  completos.
- Onde a tela só precisa de números, eles vêm calculados no servidor, sem
  baixar a lista inteira.

**Restrições.** A leitura de questões já pagina e serve de modelo. O limite do
remoto não foi conferido (P-1): tratar como 1000. Teste com mais de 1000
linhas.
**Depende de.** Nada.
**Achados da execução.** As leituras completas resolvem a perda de dado da
AUD-21. Em 22/09 a produção tinha 836 seções de material: sem a correção, o
acervo cortaria para todos os estudantes ao passar de 1000. O segundo item do
aceite ("números calculados no servidor") é desempenho, não perda de dado, e
foi movido para a 46-D pela diretoria em 24/09.
**Estado.** Concluída — PR #73.

---

### 45-D — Material publicado protegido

**Achados.** AUD-22; AUD-24 na parte da URL da referência (a outra parte,
conteúdo publicado mudando sem revisão, é da 45-K).

**Por quê.** Um clique errado apaga, sem volta, anotações, favoritos e
progresso de todos os alunos no material, e a prova de quem o revisou. Salvar
um material publicado apaga seções (e as anotações nelas) sem checar nada.
Associar uma fonte curada sem URL apaga a URL da referência.

**Aceite — quem produz vê:**
- Excluir material publicado, ou com dado de aluno, é recusado com mensagem
  clara.
- A trilha de revisão e atestação nunca é apagada junto com o material.
- Associar referência a fonte curada sem URL mantém a URL original.

**Aceite — o estudante vê:**
- Anotações dele nunca são apagadas por uma edição. A anotação de uma seção
  que saiu do material continua aparecendo para ele no próprio material,
  indicada como de uma seção removida.

**Restrições.**
- Mesma lógica da guarda que já protege questões contra exclusão (conferir no
  banco).
- As ligações de navegação e a árvore entram na lista do que não pode ser
  apagado em cascata sem querer.
- "Salvar" sem mudança continua no-op.
- Até a 45-K, editar material publicado continua mudando o conteúdo na hora,
  como hoje — esta unidade não muda isso, só garante que nada de aluno se
  perde.
- Migration no remoto antes do merge.

**Fora de escopo.** Lixeira ou restauração de material excluído; a edição
pendente de material publicado (45-K).
**Depende de.** Nada.
**Estado.** Concluída — PR #92.
**Achados da execução.** Decisões do dono em 26/09: anotação de seção removida em linha própria (o app hoje só grava anotação do material, então isso protege dado vindo de outro caminho); material com trilha de revisão, ligações ou filhos também não é excluído (a trilha não pode existir sem o material, e as ligações estão congeladas). Bug anterior corrigido: desde a 43-A nenhuma exclusão de material pela Área Editorial funcionava (`clear_symmetric_material_links` sem permissão em `material_links`). Fica de fora: remover seção ainda apaga o histórico dela (`material_section_versions`), e excluir questão não publicada ainda apaga a trilha dela. Revisão do a4af38c, adiado por triagem da diretoria: o leitor faz uma segunda consulta a `notes` só para as anotações de seção removida; a dica de `material_links_target_fkey` ficou inalcançável pelo app (a guarda responde antes) e as FKs RESTRICT novas não têm dica.

---

### 45-E — Sincronização que não perde nem reordena

**Achados.** AUD-19, AUD-25, AUD-28.

**Por quê.** Com a rede oscilando, uma edição antiga pode sobrescrever a nova
em silêncio. Quem faz o que a tela pede ("faça login novamente") continua com
as respostas presas no aparelho. Responder offline e reabrir online pode
duplicar tentativas.

**Aceite — o estudante vê:**
- Uma anotação editada duas vezes com a rede oscilando termina sempre com o
  texto mais novo. O mesmo vale para favoritar e desfavoritar, marcar e
  desmarcar leitura, e reações.
- Depois de "faça login novamente", ao entrar de novo, tudo o que estava
  pendente sobe sozinho; o botão "tentar novamente" aparece sempre que há
  falha.
- Responder offline e reabrir online não duplica tentativas.

**Restrições.** Núcleo da sincronização: ler o risco 8 do AGENTS.md e
`docs/archive/SINCRONIZACAO-CONFIAVEL.md` antes de mexer. Reproduzir a AUD-28
antes de corrigir. Testes E2E de recarregar com operação pendente e de login
novamente com reenvio.
**Depende de.** 45-A (mesmo caminho de gravação de respostas) — concluída.
**Estado.** Concluída — PR #86.
**Achados da execução.** O envio e o enfileiramento da fila ficaram O(n²) no tamanho da fila (`findIndex`/`some` por operação); não pesa com a fila pequena do uso real — volta quando alguém medir fila longa (revisão do #86, item 9). `enqueueBefore` (recuperação legada de card antigo) ignora dependentes em `syncing`: se a recuperação rodar com o SRS do card em voo, a criação vai para o fim da fila e o SRS em backoff pode segurá-la — corrida de login rara; incluir `syncing` na busca resolve sem efeito colateral (observação da diretoria no #86).

---

### 45-F — Conta e sessão

**Achados.** AUD-01, AUD-26, AUD-27.

**Por quê.** "Esqueci a senha" manda e-mail, mas não deixa definir senha nova.
Uma falha momentânea ao ler o perfil (acontece a cada renovação de sessão)
manda o estudante ativo para "aguardando aprovação" no meio de um simulado.
Ao sair da conta, os dados do estudante continuam no navegador — ruim em
computador compartilhado de hospital.

**Aceite — o estudante vê:**
- O link do e-mail de "Esqueci a senha" abre uma tela para definir a senha
  nova, e ela funciona no login seguinte.
- Uma falha momentânea ao ler o perfil não tira o estudante ativo do app nem
  reinicia o simulado: a tela mantém o que tinha e oferece tentar de novo. Só
  quem nunca teve o perfil carregado vê "aguardando aprovação".
- Sair da conta apaga do aparelho respostas, anotações, fila e simulados do
  usuário.

**Restrições.** A trava de acesso continua negando por padrão (AGENTS.md,
risco 9). A URL de retorno do e-mail precisa ser liberada no painel do
Supabase (P-1).
**Depende de.** P-1, só para testar a senha nova em produção.
**Estado.** Concluída — PR #112.

---

### 45-G — Sem rede, a tela avisa; com rede, o estado é o do servidor

**Achados.** AUD-05, AUD-29. Implementa a D-2 (sem leitura offline, por ora).

**Por quê.** A leitura vinda do servidor não preenche o cache local; offline,
as telas leem um cache vazio ou velho. Isso já causa bug online: num aparelho
novo, clicar na estrela preenchida para remover o favorito grava "favoritar".
A D-2 decidiu não sustentar leitura offline: sem rede, a tela avisa.

**Aceite — o estudante vê:**
- Favoritar e marcar leitura fazem exatamente o que a tela mostra, em
  qualquer aparelho, inclusive num aparelho novo.
- Sem rede, a tela que precisa buscar dado diz claramente **"sem conexão"** e
  carrega sozinha quando a rede volta. Nunca uma tela vazia ou desatualizada
  sem aviso.
- O que já estava na tela quando a rede caiu continua ali (o material aberto
  não some no meio da leitura).
- Responder, anotar, favoritar e marcar leitura sem rede continuam funcionando
  e sobem quando a rede volta, como hoje.
- No caderno de erros, a falha ao carregar o gabarito de uma questão não
  esconde o gabarito das outras. *(Correção que ficou numa branch antiga
  nunca mesclada — `DECISIONS.md`, 24/09.)*

**Restrições e armadilhas conhecidas.**
- A leitura deixa de cair numa cópia local quando o servidor falha; é isso que
  simplifica a camada de dados da 46-A (passos 5 a 12).
- A fila de gravação offline fica exatamente como está (é da 45-E). Ao limpar
  as cópias locais de leitura nos aparelhos dos alunos, nunca tocar nas
  gravações pendentes.
- Favoritar e marcar leitura enviam o estado desejado, nunca "inverter" a
  partir de cópia local (AUD-29).

**Depende de.** 45-C e 45-E (mesmos repositórios). A correção do favorito pode
sair antes, sozinha.
**Estado.** Concluída — PR #93.
**Achados da execução.** A trilha 1 fez a unidade inteira, inclusive a leitura de materiais e questões e o carregamento do `App.tsx` (decisão do dono, 27/09). As cópias locais de leitura não são apagadas nos aparelhos (a fila e a recuperação legada ainda as usam); só deixam de ser lidas com Supabase configurado — a limpeza fica para a 46-A. `ErrorNotebookView` e `CadernoErrosView` não são usados por nenhuma tela (o caderno real é o `IntegratedCadernoErros`) e receberam a mesma correção; removê-los fica para a 46-A, que decompõe o componente raiz (triagem da revisão do #93). A nova tentativa automática ficou num hook só (`useAutoRetry`) por causa do item 4 da revisão; o `QuestionCard` e os cadernos ainda montam o próprio status em vez de usar `useServerLoad` — também para a 46-A.

---

### 45-H — Endurecimento do banco e do front

**Achados.** AUD-31, AUD-06, AUD-32, AUD-08, AUD-07.

**Por quê.** Nada disso é explorável hoje, mas são armadilhas prontas: a
próxima função do banco que esquecer uma linha fica chamável sem login; o
estudante consegue alterar pela API a nota de um simulado fechado; e há
feedback falso para o admin (busca de fonte que quebra com parênteses,
atualização que não gravou nada aparecendo como sucesso).

**Aceite — verificável por quem opera:**
- Função nova no banco não nasce chamável sem login, e um teste automático
  reprova se nascer.
- O estudante não altera pela API nota ou conclusão de simulado fechado,
  percentual de leitura nem status de feedback. Campos de texto livre têm
  limite de tamanho.
- A busca de fonte com parênteses ("Harrison (21ª ed.)") encontra a fonte.
- Atualização que não atinge nenhuma linha aparece como erro.
- Build de produção sem as variáveis do Supabase falha, em vez de abrir o modo
  demonstração.
- O script antigo que usava a chave de serviço e imprimia conteúdo sai do
  repositório público.
- O teto de intervalo da repetição espaçada é igual no cliente e no servidor.
- Link começando com `//` não é tratado como interno; a política de conteúdo
  só libera o projeto Supabase do NexusMed.
- Um link para material inexistente ou despublicado mostra "material não
  encontrado"; nunca abre outro material no lugar.
- Um DOI no fim de frase vira link sem a pontuação final.

*(Os dois últimos itens são correções que ficaram numa branch antiga nunca
mesclada — `DECISIONS.md`, 24/09.)*

**Restrições.** Pode ser dividida em 2 ou 3 PRs. Migrations no remoto antes do
merge.
**Depende de.** 45-A (a nota no servidor sai de lá) — concluída.
**Estado.** Concluída — PR #104 (substitui o #103; banco, guardas pgTAP e front). Inclui, por decisão da diretoria, `vite.config.ts` (CSP só do projeto; build sem variáveis do Supabase falha), o passo de build do CI e a remoção do script antigo de `docs/archive`. Voltou à fila pela D-10 (29/09).

---

### 45-I — Observabilidade e privacidade

**Achados.** AUD-30.

**Por quê.** Uma sincronização quebrada ou uma regra de acesso errada depois
de uma migration continuam invisíveis para o admin. A política de privacidade
promete apagar registros de erro em 90 dias, mas isso é manual, e ela não cita
tudo que é coletado (LGPD).

**Aceite:**
- Falhas de sincronização e leituras que caem no cache aparecem no registro de
  erros do admin.
- Um erro ocorrido sem sessão é enviado quando a sessão voltar.
- Registros de erro com mais de 90 dias são apagados automaticamente.
- A política de privacidade cita tudo que é coletado, inclusive o Google
  Fonts, usa a marca NexusMed e tem link no app.
- **Pendente, parte LGPD (AUD-30.3 e 30.4):** apagar os registros de erro com
  mais de 90 dias automaticamente e a política de privacidade citar tudo o
  que é coletado, inclusive o Google Fonts. Nenhum dos dois foi feito.

**Depende de.** 45-E (as falhas de sincronização mudam de forma lá).
**Estado.** Planejada. Sem congelamento da D-7 (D-10, 29/09).

---

### 45-J — Plantão de Foco sobre o menu no celular

**Origem.** Achado ao testar a navegação da árvore (TASK-2026-09-23-02).

**Por quê.** Em telas de cerca de 390 px, o widget flutuante "Plantão de
Foco" cobre o primeiro item do menu inferior ("Biblioteca"), e o clique não
chega ao destino.

**Aceite — o estudante vê:** em tela estreita, nenhum item do menu inferior
fica coberto, e o widget continua acessível.
**Depende de.** Nada.
**Estado.** Concluída — PR #72.

---

### 45-K — Editar material publicado sem mudar o que o estudante lê

**Achados.** AUD-24, na parte do conteúdo publicado que muda sem revisão.
Implementa a D-1 (23/09).

**Por quê.** Hoje, salvar um material publicado muda na hora o que o
estudante lê, sem revisão humana — contradiz a garantia central do produto.
Despublicar para editar tiraria o material do ar durante a revisão. A decisão
foi a edição ficar à parte até ser atestada.

**Aceite — quem produz vê:**
- Salvar com mudança de conteúdo um material publicado guarda a edição **à
  parte**. Na Área Editorial, o material mostra "Edição pendente de atestação
  — os alunos leem a versão atestada".
- Reabrir o material mostra a edição pendente, que pode ser continuada,
  enviada à revisão ou **descartada** — descartar volta ao atestado, sem
  mudar nada.
- A revisão mostra a edição pendente. Aprovar faz a edição entrar de uma vez:
  o material continua publicado e atestado, sem nenhum momento em que o
  estudante leia algo não atestado.
- Mudança só no que fica fora do hash (posição na árvore, ordem, rótulo curto,
  "também aparece em") vale na hora, sem edição pendente.
- Material não publicado continua sendo editado direto, como hoje.

**Aceite — o estudante vê:**
- Enquanto há edição pendente, nada muda para ele: leitor, biblioteca, árvore
  e busca mostram a versão atestada.
- Quando a edição é atestada, ele passa a ver a versão nova. Anotações,
  favoritos e progresso continuam; as de seção removida, como na 45-D.

**Restrições e armadilhas conhecidas.**
- **Nenhum caminho de leitura do estudante pode mostrar a edição pendente** —
  leitor, biblioteca, árvore, "Aprofunde-se", busca (43-D), "também aparece
  em" (44-A). O desenho de menor superfície é a edição pendente morar fora das
  tabelas que o estudante lê; guardá-la nas mesmas tabelas obriga a ensinar
  cada caminho de leitura, inclusive os que ainda vão existir, a ignorá-la.
- Achado da diretoria (23/09): a tabela de versões de seção registra edições
  **já gravadas** (antes e depois, só para admin); não serve para guardar
  edição pendente. O snapshot que o revisor atesta já contém a versão
  atestada inteira, com os ids das seções. Conferir os dois no banco antes de
  criar tabela nova.
- O hash atestado da edição pendente tem de ser igual ao hash do material
  depois que ela entra. Um teste prova isso.
- Seção que continua na edição mantém o id; anotações e progresso dependem
  disso. O salvamento já preserva ids: manter.
- "Salvar" sem mudança continua no-op e não cria edição pendente
  (AGENTS.md, risco 17).
- Migration no remoto antes do merge; a produção continua funcionando com o
  front antigo enquanto o novo não sai.

**Fora de escopo.** Comparação lado a lado entre versões; mais de uma edição
pendente por material; histórico de versões; o mesmo mecanismo para questões
(questão publicada já é imutável).
**Depende de.** 45-D (mesma gravação do material; a proteção das anotações
vem de lá).
**Estado.** Cancelada: o #97 foi fechado.

---

## 10. Frente 46 — Base técnica e operação

### 46-A — Componente raiz em partes e roteador

**Achados.** AUD-04. Plano detalhado em 12 passos:
`docs/diretoria/PLANO-AUD-04-APP-TSX.md` (18/09).

**Por quê.** O componente raiz do app (cerca de 970 linhas) é roteador e
armazenamento de estado ao mesmo tempo; as respostas do estudante são
buscadas em vários lugares, com várias fontes de verdade; cada funcionalidade
nova mexe nele e aumenta o risco de regressão.

**Aceite — o estudante não vê nada mudar**, exceto:
- endereços e botão voltar continuam funcionando, e links diretos abrem a
  tela certa;
- a partir do passo 5, uma resposta dada atualiza todas as telas sem
  recarregar.

Cada passo do plano é um PR com o próprio teste; o plano diz quais.

**Restrições.** O plano foi escrito em 18/09: reconferir cada passo contra o
código atual (a árvore de materiais e a importação mudaram desde então).
- **O plano de 18/09 presume leitura offline, e a D-2 decidiu o contrário.**
  O passo 5 prevê que, sem rede, a leitura "resolve do local sem pausar", e
  traz um teste disso. Com a D-2 e a 45-G, sem rede a leitura sinaliza "sem
  conexão"; só a fila de gravação offline continua. Ajustar o passo 5 e o
  teste dele antes de executar.
**Depende de.** Passos 1–4: na trilha 3, antes da 43-C. Passos 5–12: passos
1–4 e 45-G, em janela própria (D-3, seção 3).
**Estado.** Planejada — nenhum dos 12 passos executado (conferido em 23/09).
Sem congelamento da D-7 (D-10, 29/09).

---

### 46-B — Dependências

**Achados.** AUD-14.

**Por quê.** Majors atrasadas acumulam custo de migração e risco de segurança.

**Aceite.** TypeScript e ESLint nas versões atuais, com todos os gates verdes.
**Restrições.** Seguir o padrão de atualização de dependências do repositório
(`docs/operacao/standards/atualizacao-dependencias.md`).
**Estado.** Em andamento — o Dependabot está ativo, e as majors das actions e
do pacote de ícones já foram mescladas; faltam TypeScript e ESLint.
Sem congelamento da D-7 (D-10, 29/09).

---

### 46-C — Backup e ensaio de restauração

**Achados.** AUD-13.

**Por quê.** O conteúdo curado e auditado é o principal ativo do produto, e não
há cópia fora do Supabase nem restauração ensaiada. Perder o projeto, ou uma
escrita errada em massa, não tem volta.

**Aceite.** Uma cópia semanal do banco guardada fora do Supabase, e uma
restauração ensaiada no ambiente local, com o passo a passo no RUNBOOK.
**Depende de.** P-2.
**Estado.** Planejada — aguarda P-2. Quando a P-2 for resolvida, a diretoria
pergunta ao dono se ela entra como prevenção de perda de dado ou como
unidade comum.

---

### 46-D — Monitoramento e rollback de migration

**Achados.** AUD-34, itens 5 e 6; os pontos de carga citados nela.

**Por quê.** Um problema em produção só é descoberto quando um estudante
reclama, e uma migration errada não tem caminho de volta ensaiado.

**Aceite.**
- Aviso automático quando o site sai do ar.
- Procedimento de rollback de migration escrito e ensaiado no local.
- O login deixa de baixar todos os materiais com as seções completas, e o
  caderno de erros deixa de fazer uma chamada por questão.
- Onde a tela só precisa de números (contagens, acertos, XP), eles vêm
  calculados no servidor, sem baixar a lista inteira. *(Veio da 45-C em 24/09:
  depois das leituras completas, é só desempenho.)*

**Depende de.** P-1 (limites do plano).
**Estado.** Planejada. Sem congelamento da D-7 (D-10, 29/09).

---

### 46-E — O CI confere que a migration está no remoto antes do merge

**Origem.** INC-2026-003 (21/09), INC-2026-004 (24/09) e INC-2026-005 (24/09,
à noite); parte do item 1 da AUD-34 (paridade com o remoto). Decisão D-4 do
dono, 24/09 (`DECISIONS.md`).

**Por quê.** Merge em `main` é deploy imediato. Aplicar a migration no remoto
antes do merge é um passo manual que falhou três vezes em quatro dias, mesmo
escrito na primeira linha do PR, no RUNBOOK e no `AGENTS.md`: a produção
passou a chamar funções que não existiam no banco (importação de questões
parada; erro que não virava flashcard; simulado fechando com nota vazia; busca
de materiais fora do ar a noite toda). Com
três trilhas produzindo migrations em paralelo, a chance só cresce.

**Aceite — o dono vê:**
- Um PR que traz migration ainda não aplicada no remoto fica com um check
  obrigatório vermelho, que diz qual migration falta; o merge fica bloqueado.
- Depois de aplicar a migration, rodar o check de novo o deixa verde, sem
  commit novo.
- PR sem migration, inclusive do Dependabot, não muda em nada.
- No `main`, o CI avisa se alguma migration do repositório não está no remoto.

**Restrições.**
- Credencial mínima: um papel do banco que só lê o histórico de migrations do
  remoto. Nada de token de gerenciamento da conta. Papel novo herda o que
  `PUBLIC` concede, inclusive executar funções (`AGENTS.md`, risco 14):
  conferir e fechar.
- Repositório público: a credencial nunca aparece em log; o CI nunca escreve
  no remoto.
- Falha fechado: sem a credencial configurada, PR com migration reprova com
  mensagem clara, em vez de passar.
- Entra num check já obrigatório ou vira um novo — o que for mais simples;
  mudar o ruleset do `main` é passo do dono.
- O fluxo novo entra no RUNBOOK (seção 3), no mesmo PR.
- Aceite comprovado com o check vermelho (migration fora do remoto) e verde
  (depois de aplicada), não só verde.

**Fora de escopo.** Conferir conteúdo, grants e RLS do remoto (resto da
AUD-34 e 46-D); aplicar migration pelo CI.
**Depende de.** P-4 — o dono cria o papel e o segredo com os passos que a
sessão desta unidade entregar; o PR só mescla depois disso. O check entra no
ruleset depois do merge.
**Executa.** Sessão avulsa, fora das trilhas (CI não é área de nenhuma).
**Estado.** Concluída — PR da 46-E (INC-2026-006). Falta a P-4 e incluir o
check `migration-no-remoto` no ruleset; aceite verde/vermelho no primeiro PR com
migration depois dela.

---

## 11. Pendências do dono do produto

Nenhuma sessão de IA tem acesso de administrador ao Supabase de produção nem
ao painel do GitHub. Estas pendências destravam unidades.

**P-1 — Conferir o painel do Supabase de produção** (AUD-03 e AUD-34, itens 1
a 4):
- cadastro aberto ou fechado; exigência de confirmação de e-mail;
- URLs de retorno liberadas — incluir a da tela de senha nova (45-F);
- limite de linhas da API (45-C);
- quantas tentativas, revisões de flashcard e itens de caderno de erros o
  aluno mais ativo já tem, e quantas tentativas fez nos últimos 7 dias — mede
  o prazo real da 45-C (uma sessão de IA não lê dado de produção);
- se o login com Google usa PKCE;
- limites do plano (conexões, tráfego, limite de login);
- se as migrations do remoto batem com as do repositório.

Destrava: 45-C (confirmação do limite e do prazo), 45-F (senha nova em
produção), 46-D.

**P-2 — Autorizar o backup** (AUD-13): confirmar o plano do Supabase e criar,
no GitHub, o segredo com a conexão do banco usada pela rotina de backup.
Destrava: 46-C.

**P-4 — Credencial só de leitura para o CI conferir migrations** (46-E):
antes do merge da 46-E, criar no Supabase de produção o papel que só lê o
histórico de migrations e, no GitHub, o segredo com a conexão dele; depois do
merge, incluir o check no ruleset do `main` (antes, o check não existe e o PR
ficaria preso). Passos: `RUNBOOK.md`, seção 3.2.
Destrava: 46-E.

*A P-3 (pendências de 18/09, AUD-16) saiu em 23/09.* O dono definiu que o
NexusMed cobre todo o conhecimento médico, por partes: o material de
Equilíbrio Ácido-Base foi para a produção editorial (seção 12), sem prazo. O
teste autenticado da Área Editorial foi superado pelo uso real dela desde
então (importações e árvore, PRs #57 a #62). A leitura das métricas semanais
continua disponível como rotina no RUNBOOK.

---

## 12. Produção editorial

> **Encerrada pela D-18 (13/12/2026).** O NexusMed não recebe mais
> materiais e, por ora, nem questões autorais (suspensas, de forma
> reversível). O texto abaixo é histórico.

Conteúdo não é unidade de implementação: é uma frente paralela à do sistema,
operada pelo dono do produto, com o Gemini como redator (D-5, 24/09). Depende
do que é construído e dita prioridades.

**Desde a D-7 (28/09):** a diretoria é a mesa editorial — prepara cada
pedido, grava a resposta do Gemini sem redigitar, checa, faz a revisão médica
e escreve o roteiro de atestação; o dono lê o material inteiro antes de
importar; fontes só on-line; no máximo 2 materiais escritos e ainda não
publicados. Passo a passo: `docs/conteúdos/LEIA-ME.md` (local, fora do git).

**Fluxo de cada material** (revisto pela D-7):
1. **Escrever** — o Gemini (Gem "Redator NexusMed", que já tem o padrão)
   recebe o pedido, o rascunho antigo e, do 02 em diante, o material do pai;
   busca as fontes on-line e entrega o `.md` e a lista de pontos de risco. O
   dono não anexa fonte.
2. **Checar o formato** — a diretoria roda a checagem do padrão sobre o
   arquivo (44-C1).
3. **Revisão cruzada** — a diretoria, com um subagente Claude de contexto
   limpo, sem editar o arquivo: fato contra referência, referência que
   existe, escopo do nível. Os achados voltam ao Gemini, que entrega o
   arquivo corrigido; no máximo 2 voltas.
4. **Ler, importar, atestar e publicar** — o dono lê o material inteiro
   antes de importar; depois importa, atesta e publica na plataforma, de
   cima para baixo na árvore. A atestação humana continua o único portão.

**Regras da frente:**
- O Gemini não opera no repositório. A interface é o padrão e o arquivo: se o
  importador ou o leitor mudar, o padrão muda no mesmo PR (AGENTS.md, risco
  19) e o dono atualiza a cópia do padrão que o Gemini usa.
- Pedidos, rascunhos e fontes ficam em `docs/conteúdos/`, ignorada pelo git:
  o repositório é público. Desde 28/09, fontes só on-line, nenhum
  livro-texto (D-7). O que vale é a plataforma; a lista do que produzir é o
  plano editorial do ramo.
- No máximo 2 materiais escritos e ainda não publicados (D-7; antes, uma
  leva à frente da revisão) — o gargalo é a atestação, não a escrita.
- Questões depois dos materiais: só as já publicadas, ligadas uma a uma
  (D-7). O Gemini não escreve questões.

| Frente editorial | Plano | Estado | Se beneficia de |
|---|---|---|---|
| Antimicrobianos (piloto dos β-lactâmicos) | [`docs/editorial/PLANO-ANTIMICROBIANOS.md`](../editorial/PLANO-ANTIMICROBIANOS.md) | Em produção desde 24/09 — primeira leva (7 materiais), de cima para baixo | 44-C1 (checar cada arquivo), 43-A (pai define disciplina), 43-B (questões ligadas), 44-B (dividir o rascunho antigo), 44-A (aparecer em Infectologia) |
| Clínica: DPOC e Asma (Pneumologia), Injúria Renal Aguda (Nefrologia) | Sem plano ainda — anotadas pelo dono em 25/09 | Em fila: depois do piloto dos β-lactâmicos fechar o ciclo (D-6) | 44-C1, 43-B |
| Equilíbrio Ácido-Base (Nefrologia, tema Distúrbio Acidobásico) | Material pronto e auditado em 18/09, no formato anterior ao padrão v2 (`docs/editorial/acervo/as1/`) | Na fila, sem prazo — não importado; trazer ao padrão vigente antes de publicar | 44-C1 (conferir o arquivo) e 44-B (atualizar por arquivo) |

Temas futuros e acervos a migrar: `docs/editorial/BANCO-EDITORIAL-TEMAS-FUTUROS.md`
e `docs/archive/diretoria/AUDITORIA-BASE-DE-ESTUDOS-2026-09-21.md`.

---

## 13. Registro

A fonte do estado é a linha "Estado" de cada unidade, que a diretoria
atualiza em lote desde a D-7 (antes, a trilha, no PR). Esta tabela é o
resumo, atualizado pela diretoria em lote — assim PRs paralelos não
conflitam aqui. "Publicado" significa em produção
(deploy confirmado e, quando houver, migration aplicada no remoto).

*Em 03/10 (D-13), a coluna "Estado" foi atualizada com o que está no `main`
(PRs até o #112); "Publicado" segue como estava. Em dúvida, vale a linha
"Estado" de cada unidade.*

| Unidade | Estado | PR | Publicado |
|---|---|---|---|
| 43-A | Concluída | #79 | 24/09 |
| 43-B | Concluída | #94 | a conferir |
| 43-C | Concluída | #96 | a conferir |
| 43-D | Concluída | #80 | 25/09 (migration aplicada ~13h45 depois do merge — INC-2026-005) |
| 43-E | Concluída | #102 | a conferir |
| 44-A | Cancelada (D-18) | — | — |
| 44-B | Concluída | #104 | — |
| 44-C1 | Concluída | #85 | a conferir |
| 44-C2 | Cancelada (D-18) | — | — |
| 44-D | Concluída | #100 | a conferir |
| 44-E | Concluída | #104 | — |
| 44-F | Concluída | #104 | — |
| 44-G | Concluída | #104 | — |
| 44-H1 | Concluída | #104 | — |
| 44-H2 | Concluída | #104 | — |
| MAT-1 | Concluída | #117 | — |
| CARD-1 | Concluída; tela retirada pela D-14 (11/10) | #118 | — |
| PAINEL-1 | Concluída; será substituída pela PAINEL-2 | #119 | — |
| CORTE-1 | Concluída | #125 | — |
| RESID-1 | Concluída | #126 | — |
| IMPORT-2 | Concluída | #127 | — |
| PAINEL-2 | Concluída | #128 | — |
| QUEST-1 | Pronta (D-18) | — | — |
| QUEST-2 | Planejada (D-18) | — | — |
| EVID-1 | Concluída; sai das telas com a QUEST-1 (D-18) | #129 | — |
| 45-A | Concluída; correções da revisão do #76 no #81 | #74, #76, #81 | 24/09 (parte 2: migration depois do merge — INC-2026-004); correções: 25/09 (INC-2026-005) |
| 45-B | Concluída | #71 | 24/09 |
| 45-C | Concluída (item de desempenho movido para a 46-D) | #73 | 24/09 |
| 45-D | Concluída | #92 | a conferir |
| 45-E | Concluída | #86 | a conferir |
| 45-F | Concluída | #112 | — |
| 45-G | Concluída | #93 | a conferir |
| 45-H | Concluída (substitui o #103) | #104 | — |
| 45-I | Planejada (sem congelamento da D-7); pendente a parte LGPD (AUD-30.3 e 30.4) | — | — |
| 45-J | Concluída | #72 | 24/09 |
| 45-K | Cancelada (#97 fechado) | — | — |
| 46-A | Planejada (sem congelamento da D-7) | — | — |
| 46-B | Em andamento (faltam as majors de TypeScript e ESLint); sem congelamento da D-7 | vários (Dependabot) | parcial |
| 46-C | Planejada (P-2) | — | — |
| 46-D | Planejada (sem congelamento da D-7) | — | — |
| 46-E | Concluída; falta a P-4 e incluir o check `migration-no-remoto` no ruleset | #98 | a conferir |

**Concluído antes deste plano** (resumo; o detalhe está em
`docs/operacao/TASKS.md` e nos PRs):
- árvore de materiais, com as fases 1 a 3 da taxonomia (PRs #57, #58 e #60);
- "Salvar" sem perda e importação já posicionada na árvore (PR #62);
- CI resistente ao limite do registro de imagens (PR #63);
- padrão de conteúdos autocontido (PR #66);
- da auditoria: proteção do `main`, lint e acessibilidade, CI endurecido,
  tela em branco depois de deploy, registro de erros em produção, "hoje" no
  fuso local (AUD-02, AUD-09 a AUD-12, AUD-15).

## 14. O que não construir

Grafo visual da rede de materiais; pré-requisito automático; recomendação
adaptativa; novos tipos de ligação entre materiais; vários pais por material;
cópia de material entre disciplinas; sincronização de trechos entre
materiais; histórico e comparação de versões de conteúdo (além da edição
pendente única da 45-K); reescrita por IA dentro da plataforma. Só voltam à mesa se o uso
mostrar necessidade concreta.
