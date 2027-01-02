-- ============================================================================
-- HIGIA-8 — Motivo do erro informado pela pessoa e edição de questão em rascunho
--
-- 1. `error_notebook.informed_reason`: o motivo que a própria pessoa informa
--    ('nao_sabia', 'confundi', 'li_rapido'). Nulo = não informado. O dono da
--    linha lê, muda e volta a nulo, pela permissão de coluna que já vale para
--    `resolved` e `user_notes`. `error_reason` fica como está.
-- 2. `public.update_question_draft`: o administrador ativo altera, numa
--    transação, os textos, a resposta certa e as alternativas de uma questão em
--    rascunho. Não publica, não muda status e não mexe em vínculo com material,
--    proveniência ou atestação.
--
-- EFEITO NO DADO EXISTENTE: nenhuma linha é alterada nem apagada. A coluna nova
-- nasce nula em todas (sem valor padrão e sem UPDATE) e a função só grava quando
-- um administrador a chama.
--
-- COMO DESFAZER (primeiro tirar do ar o app que usa os dois):
--   drop function public.update_question_draft(
--     uuid, uuid, uuid, text, text, text, int, text, text, text, text, text[], jsonb);
--   alter table public.error_notebook drop column informed_reason;
-- A última linha apaga os motivos informados já gravados. O que a função tiver
-- gravado nas questões fica: é o conteúdo delas.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Motivo informado
-- ----------------------------------------------------------------------------

alter table public.error_notebook
  add column informed_reason text
    check (informed_reason in ('nao_sabia', 'confundi', 'li_rapido'));

comment on column public.error_notebook.informed_reason is
  'HIGIA-8: motivo do erro informado pela própria pessoa. Nulo = não informado.';

-- Grant de coluna se soma aos de `resolved` e `user_notes`.
grant update (informed_reason) on public.error_notebook to authenticated;

-- ----------------------------------------------------------------------------
-- 2. Edição de questão em rascunho
-- ----------------------------------------------------------------------------

-- Mesmas validações de `app.criar_questao_rascunho`. A alternativa é
-- identificada pela letra: a que continua mantém o id (tentativas, caderno e
-- simulados seguem apontando para ela).
create function public.update_question_draft(
  p_id uuid,
  p_discipline_id uuid,
  p_theme_id uuid,
  p_cycle text,
  p_difficulty text,
  p_institution text,
  p_year int,
  p_clinical_vignette text,
  p_question_stem text,
  p_general_commentary text,
  p_high_yield_summary text,
  p_tags text[],
  p_options jsonb
)
returns public.questions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_theme_discipline_id uuid;
  v_question public.questions;
  v_option jsonb;
  v_option_id uuid;
  v_letter text;
  v_letters text[] := '{}';
  v_correct_count int := 0;
  v_referenced text;
  v_below int;
  v_position int := 0;
begin
  if not app.is_admin_active(auth.uid()) then
    raise exception 'apenas administradores ativos podem editar questões';
  end if;
  if p_id is null then
    raise exception 'id da questão é obrigatório';
  end if;

  -- Trava a questão: outra edição (ou a publicação) espera esta terminar.
  select status into v_status from public.questions where id = p_id for update;
  if not found then
    raise exception 'questão não encontrada: %', p_id;
  end if;
  if v_status <> 'draft' then
    raise exception 'só é possível editar questão em rascunho';
  end if;

  if trim(coalesce(p_question_stem, '')) = '' then
    raise exception 'comando da questão (pergunta) é obrigatório';
  end if;
  if p_cycle is null or p_cycle not in ('basico', 'clinico', 'internato_residencia') then
    raise exception 'ciclo inválido: %', p_cycle;
  end if;
  if p_difficulty is null or p_difficulty not in ('facil', 'medio', 'dificil') then
    raise exception 'dificuldade inválida: %', p_difficulty;
  end if;

  perform 1 from public.disciplines where id = p_discipline_id;
  if not found then
    raise exception 'disciplina não encontrada: %', p_discipline_id;
  end if;

  select discipline_id into v_theme_discipline_id from public.themes where id = p_theme_id;
  if not found then
    raise exception 'tema não encontrado: %', p_theme_id;
  end if;
  if v_theme_discipline_id <> p_discipline_id then
    raise exception 'o tema informado não pertence à disciplina informada';
  end if;

  if p_options is null or jsonb_typeof(p_options) <> 'array' then
    raise exception 'lista de alternativas inválida';
  end if;

  for v_option in select * from jsonb_array_elements(p_options)
  loop
    v_letter := v_option->>'letter';
    if v_letter is null or v_letter !~ '^[A-Z]{1,3}$' then
      raise exception 'alternativa % com letra inválida', cardinality(v_letters) + 1;
    end if;
    -- Aqui a letra repetida atualizaria a mesma alternativa duas vezes.
    if v_letter = any (v_letters) then
      raise exception 'letra de alternativa repetida: %', v_letter;
    end if;
    if trim(coalesce(v_option->>'text', '')) = '' then
      raise exception 'alternativa % sem texto', v_letter;
    end if;
    if coalesce((v_option->>'is_correct')::boolean, false) then
      v_correct_count := v_correct_count + 1;
    end if;
    v_letters := v_letters || v_letter;
  end loop;

  if cardinality(v_letters) < 2 then
    raise exception 'questão precisa de ao menos 2 alternativas (encontradas: %)', cardinality(v_letters);
  end if;
  if v_correct_count <> 1 then
    raise exception 'questão precisa de exatamente 1 alternativa correta (encontradas: %)', v_correct_count;
  end if;

  -- Alternativa que sairia e que já tem resposta: recusa antes de gravar.
  select o.letter into v_referenced
  from public.question_options o
  where o.question_id = p_id
    and o.letter <> all (v_letters)
    and (
      exists (select 1 from public.question_attempts a where a.selected_option_id = o.id)
      or exists (select 1 from public.error_notebook n where o.id in (n.selected_option_id, n.correct_option_id))
      or exists (select 1 from public.simulation_answers s where s.selected_option_id = o.id)
    )
  order by o.sort_order
  limit 1;
  if found then
    raise exception 'não é possível tirar a alternativa %: já há resposta registrada nela. Mantenha essa letra.', v_referenced;
  end if;

  -- A chave de cada alternativa removida sai em cascata.
  delete from public.question_options where question_id = p_id and letter <> all (v_letters);

  -- unique (question_id, sort_order) é conferida linha a linha: as que ficam vão
  -- antes para posições abaixo de todas, para a ordem nova não colidir.
  select least(coalesce(min(sort_order), 0), 0) into v_below
  from public.question_options where question_id = p_id;
  update public.question_options o
  set sort_order = v_below - t.n
  from (
    select id, row_number() over (order by sort_order) as n
    from public.question_options where question_id = p_id
  ) t
  where o.id = t.id;

  -- No máximo 1 correta por questão (índice único): zera antes de marcar.
  update public.question_option_keys set is_correct = false where question_id = p_id and is_correct;

  for v_option in select * from jsonb_array_elements(p_options)
  loop
    insert into public.question_options as o (question_id, letter, option_text, sort_order)
    values (p_id, v_option->>'letter', trim(v_option->>'text'), v_position)
    on conflict (question_id, letter) do update
      set option_text = excluded.option_text, sort_order = excluded.sort_order, updated_at = pg_catalog.now()
    returning o.id into v_option_id;

    -- `trg_create_question_option_key` já criou a chave da letra nova
    -- (AGENTS.md, risco 16): upsert.
    insert into public.question_option_keys (option_id, is_correct, explanation)
    values (v_option_id, coalesce((v_option->>'is_correct')::boolean, false), coalesce(v_option->>'explanation', ''))
    on conflict (option_id) do update
      set is_correct = excluded.is_correct, explanation = excluded.explanation;

    v_position := v_position + 1;
  end loop;

  insert into public.question_answer_keys (question_id, general_commentary, high_yield_summary)
  values (p_id, coalesce(p_general_commentary, ''), coalesce(p_high_yield_summary, ''))
  on conflict (question_id) do update
    set general_commentary = excluded.general_commentary,
        high_yield_summary = excluded.high_yield_summary,
        updated_at = pg_catalog.now();

  update public.questions set
    discipline_id = p_discipline_id,
    theme_id = p_theme_id,
    cycle = p_cycle,
    difficulty = p_difficulty,
    institution = nullif(trim(coalesce(p_institution, '')), ''),
    year = p_year,
    clinical_vignette = coalesce(p_clinical_vignette, ''),
    question_stem = p_question_stem,
    tags = coalesce(p_tags, '{}')
  where id = p_id
  returning * into v_question;

  return v_question;
end;
$$;

revoke all on function public.update_question_draft(
  uuid, uuid, uuid, text, text, text, int, text, text, text, text, text[], jsonb
) from public, anon;
grant execute on function public.update_question_draft(
  uuid, uuid, uuid, text, text, text, int, text, text, text, text, text[], jsonb
) to authenticated;
