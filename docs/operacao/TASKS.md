# TASKS.md — fila operacional

> Só o que está **aberto**: incidentes, pendências avulsas e decisões
> operacionais que não são unidades do plano. **As unidades de implementação
> não entram aqui** — estão no plano canônico,
> [`docs/produto/PLANO-DE-DESENVOLVIMENTO.md`](../produto/PLANO-DE-DESENVOLVIMENTO.md).
> Desde a D-7 (28/09), **defeito de código vai para uma issue** com o rótulo
> `bug` e a gravidade, não para cá.
> Tarefa concluída sai desta tabela; o PR é o registro dela. Tudo que foi
> executado até 2026-09-23 está preservado em
> [`docs/archive/TASKS-HISTORICO-2026-09-23.md`](../archive/TASKS-HISTORICO-2026-09-23.md).
>
> Estados: `pendente` · `em execução` · `em PR` · `bloqueado`. Não presumir
> avanço sem evidência (commit, PR, retorno) — ver
> [`SESSION_PROTOCOL.md`](SESSION_PROTOCOL.md).

## Fila

| ID | Prioridade | Estado | Dependência | Impacto em produção | Próxima ação |
|---|---|---|---|---|---|
| — | — | — | — | — | Nenhuma tarefa aberta. |

Encerradas em 2026-12-13, pela D-18 (o NexusMed fica só com questões de residência): as duas ondas editoriais **AS1** (temas 12 e 19; temas 1, 8 a 11 e 16). Os materiais continuam no banco e saem das telas com a QUEST-1.

Encerrada em 2026-10-03, pela diretoria: **TASK-2026-09-24-01** (simulados finalizados na janela do INC-2026-004 com nota vazia). A contagem só de leitura no remoto deu 0 simulados finalizados na janela e 0 sem nota: nada a corrigir.

Encerradas em 2026-09-24, pela diretoria: **TASK-2026-09-23-09** (destino
da `work/integracao-estabilizacao-11b`: correção reaproveitada na 45-A parte
2, PR #76; restos viraram aceite da 45-G e da 45-H; branch apagada) e
**TASK-2026-09-23-08** (`work/carga-conteudo-nativo-yaml` apagada do remoto) —
`DECISIONS.md`, 2026-09-24.

Encerradas antes: **TASK-2026-09-23-07** (decisões D-1 a
D-3, trilhas e enxugamento destes documentos — PRs #68 e #69, mesclados em
2026-09-24). Sem execução, na limpeza de 2026-09-23: **TASK-2026-09-17-06**
(worktree órfão `agent-abf9bcb34c941c5ba`) — a pasta não existe mais
(conferido em 2026-09-23).

## Como adicionar uma tarefa

Cada linha nova precisa de: identificador único e estável
(`TASK-AAAA-MM-DD-NN`), prioridade (`P0` bloqueia produção ou segurança,
`P1` é a fila normal, `P2` é melhoria sem urgência), estado, dependência
explícita (ou "nenhuma"), se toca produção ou dado real, e uma próxima ação
concreta — nunca "acompanhar" ou "ver depois". Se o que você vai registrar é
uma entrega com aceite, é uma unidade do plano, não uma tarefa.
