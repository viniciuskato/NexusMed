-- ============================================================================
-- HIGIA-8 — motivo do erro informado pela pessoa (error_notebook.informed_reason)
-- e edição de questão em rascunho (update_question_draft).
-- Migration 20270102120000. Tudo numa transação desfeita no fim.
-- ============================================================================

begin;

create extension if not exists pgtap;
create schema if not exists tests;

create or replace function tests.create_user(p_email text, p_role text default 'student', p_status text default 'pending')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := gen_random_uuid();
  v_email text := p_email || '+' || v_id::text;
begin
  insert into auth.users (id, email, encrypted_password, raw_user_meta_data, created_at, updated_at, aud, role)
  values (
    v_id, v_email, extensions.crypt('senha-teste-123', extensions.gen_salt('bf')),
    jsonb_build_object('display_name', p_email), now(), now(), 'authenticated', 'authenticated'
  );
  update public.profiles set role = p_role, status = p_status where id = v_id;
  return v_id;
end;
$$;

create or replace function tests.authenticate_as(p_uid uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid::text, 'role', 'authenticated')::text, false);
  perform set_config('role', 'authenticated', false);
end;
$$;

create or replace function tests.authenticate_as_anon()
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', '', false);
  perform set_config('role', 'anon', false);
end;
$$;

create or replace function tests.clear_auth()
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', '', false);
  reset role;
end;
$$;

-- Alternativas nas letras pedidas, na ordem pedida, com uma correta.
create or replace function tests.h8_alternativas(p_letras text[], p_certa text)
returns jsonb
language sql
as $$
  select jsonb_agg(jsonb_build_object(
    'letter', l, 'text', 'Texto ' || l, 'explanation', 'Explicação ' || l, 'is_correct', l = p_certa
  ) order by n)
  from unnest(p_letras) with ordinality as t(l, n);
$$;

-- Rascunho completo, criado pelo mesmo caminho do Admin.
create or replace function tests.h8_criar(p_id uuid, p_disc uuid, p_theme uuid, p_letras text[], p_certa text)
returns public.questions
language sql
as $$
  select public.import_question_draft(
    p_id, p_disc, p_theme, 'internato_residencia', 'medio', 'ENARE', 2025, 'Vinheta',
    'Comando original', 'Comentário original', 'Lembrar original', array['a'],
    tests.h8_alternativas(p_letras, p_certa)
  );
$$;

-- Edição que também troca os textos da questão: gravação parcial aparece no estado.
create or replace function tests.h8_salvar(
  p_id uuid, p_disc uuid, p_theme uuid, p_options jsonb,
  p_stem text default 'Comando editado', p_cycle text default 'internato_residencia', p_difficulty text default 'medio'
)
returns public.questions
language sql
as $$
  select public.update_question_draft(
    p_id, p_disc, p_theme, p_cycle, p_difficulty, 'USP-SP', 2024, 'Vinheta editada',
    p_stem, 'Comentário editado', 'Lembrar editado', array['b'], p_options
  );
$$;

-- Tudo o que existe sobre a questão (para provar que nada mudou).
create or replace function tests.h8_estado(p_question uuid)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'questao', (select to_jsonb(q) - 'updated_at' from public.questions q where q.id = p_question),
    'alternativas', (
      select jsonb_agg(
        (to_jsonb(o) - 'updated_at') || jsonb_build_object('is_correct', k.is_correct, 'explanation', k.explanation)
        order by o.sort_order)
      from public.question_options o
      left join public.question_option_keys k on k.option_id = o.id
      where o.question_id = p_question
    ),
    'gabarito', (select to_jsonb(a) - 'updated_at' from public.question_answer_keys a where a.question_id = p_question),
    'vinculos', (select jsonb_agg(to_jsonb(m) order by m.material_id) from public.question_materials m where m.question_id = p_question),
    'tentativas', (select jsonb_agg(to_jsonb(t) order by t.id) from public.question_attempts t where t.question_id = p_question),
    'caderno', (select jsonb_agg(to_jsonb(n) order by n.id) from public.error_notebook n where n.question_id = p_question),
    'simulado', (
      select jsonb_agg(to_jsonb(s) order by s.id)
      from public.simulation_answers s
      join public.simulation_questions sq on sq.id = s.simulation_question_id
      where sq.question_id = p_question
    )
  );
$$;

-- letra -> id da alternativa.
create or replace function tests.h8_ids(p_question uuid)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select jsonb_object_agg(letter, id) from public.question_options where question_id = p_question;
$$;

grant usage on schema tests to anon, authenticated;
grant execute on all functions in schema tests to public;

select plan(80);

-- ----------------------------------------------------------------------------
-- Fixtures
-- ----------------------------------------------------------------------------

select tests.clear_auth();

select tests.create_user('h8.admin@test.local', 'admin', 'active') as v_admin \gset
select tests.create_user('h8.admin.blocked@test.local', 'admin', 'blocked') as v_admin_blocked \gset
select tests.create_user('h8.s1@test.local', 'student', 'active') as v_s1 \gset
select tests.create_user('h8.s2@test.local', 'student', 'active') as v_s2 \gset

insert into public.disciplines (name, code, cycle)
values ('Disciplina H8', 'H8A-' || substr(gen_random_uuid()::text, 1, 8), 'clinico') returning id as v_disc \gset
insert into public.themes (discipline_id, name) values (:'v_disc', 'Tema H8') returning id as v_theme \gset
insert into public.disciplines (name, code, cycle)
values ('Disciplina H8 outra', 'H8B-' || substr(gen_random_uuid()::text, 1, 8), 'basico') returning id as v_disc2 \gset
insert into public.themes (discipline_id, name) values (:'v_disc2', 'Tema H8 outro') returning id as v_theme2 \gset
insert into public.materials (discipline_id, theme_id, title)
values (:'v_disc', :'v_theme', 'Material H8') returning id as v_material \gset

select gen_random_uuid() as q_hist, gen_random_uuid() as q4, gen_random_uuid() as q4b, gen_random_uuid() as q4c,
       gen_random_uuid() as q5, gen_random_uuid() as q5p, gen_random_uuid() as q5a, gen_random_uuid() as q7,
       gen_random_uuid() as v_nada \gset

select tests.authenticate_as(:'v_admin');
select tests.h8_criar(:'q_hist', :'v_disc', :'v_theme', array['A','B','C','D'], 'A');
select tests.h8_criar(:'q4', :'v_disc', :'v_theme', array['A','B','C','D'], 'A');
select tests.h8_criar(:'q4c', :'v_disc', :'v_theme', array['A','B','C','D'], 'A');
select tests.h8_criar(:'q5', :'v_disc', :'v_theme', array['A','B','C','D'], 'A');
select tests.h8_criar(:'q5p', :'v_disc', :'v_theme', array['A','B','C','D'], 'A');
select tests.h8_criar(:'q5a', :'v_disc', :'v_theme', array['A','B','C','D'], 'A');
select tests.h8_criar(:'q7', :'v_disc', :'v_theme', array['A','B','C','D','E'], 'A');
-- Rascunho incompleto (4b): sem vinheta, comentário, "para lembrar" nem explicações.
select public.import_question_draft(
  :'q4b', :'v_disc', :'v_theme', 'internato_residencia', 'medio', 'ENARE', 2025, '',
  'Comando original', '', '', array['a'],
  '[{"letter":"A","text":"Texto A","explanation":"","is_correct":true},
    {"letter":"B","text":"Texto B","explanation":"","is_correct":false}]'::jsonb
);

select public.publish_question(:'q_hist');
select public.publish_question(:'q5p');

select tests.clear_auth();
update public.questions set status = 'archived' where id = :'q5a';

-- ============================================================================
-- ACEITE 1 — linha nova nasce sem motivo informado
-- ============================================================================

select is(
  (select data_type || '/' || is_nullable || '/' || coalesce(column_default, 'sem default')
     from information_schema.columns
    where table_schema = 'public' and table_name = 'error_notebook' and column_name = 'informed_reason'),
  'text/YES/sem default',
  'informed_reason é texto, aceita nulo e não tem valor padrão'
);

select tests.h8_ids(:'q_hist') as h_ids \gset

select tests.authenticate_as(:'v_s1');
select lives_ok(
  format($$ select public.submit_question_attempt(%L, %L, 30) $$, :'q_hist', (:'h_ids'::jsonb)->>'C'),
  'estudante erra marcando C'
);
select tests.authenticate_as(:'v_s2');
select lives_ok(
  format($$ select public.submit_question_attempt(%L, %L, 30) $$, :'q_hist', (:'h_ids'::jsonb)->>'A'),
  'outro estudante acerta marcando A'
);

select tests.authenticate_as(:'v_s1');
select id as v_note from public.error_notebook where user_id = :'v_s1' and question_id = :'q_hist' \gset
select is(
  (select coalesce(informed_reason, '<nulo>') || '/' || error_reason from public.error_notebook where id = :'v_note'),
  '<nulo>/lacuna_teorica',
  'linha criada por submit_question_attempt nasce com informed_reason nulo'
);

-- ============================================================================
-- ACEITE 2 — o dono grava os 3 valores e volta a nulo
-- ============================================================================

with u as (update public.error_notebook set informed_reason = 'nao_sabia' where id = :'v_note' returning *)
select is((select informed_reason from u), 'nao_sabia', 'dono grava nao_sabia');
with u as (update public.error_notebook set informed_reason = 'confundi' where id = :'v_note' returning *)
select is((select informed_reason from u), 'confundi', 'dono grava confundi');
with u as (update public.error_notebook set informed_reason = null where id = :'v_note' returning *)
select is((select coalesce(informed_reason, '<nulo>') from u), '<nulo>', 'dono volta a nulo');
with u as (update public.error_notebook set informed_reason = 'li_rapido' where id = :'v_note' returning *)
select is((select informed_reason from u), 'li_rapido', 'dono grava li_rapido');

select throws_ok(
  format($$ update public.error_notebook set informed_reason = 'lacuna_teorica' where id = %L $$, :'v_note'),
  '23514', NULL::text,
  'valor fora dos 3 é recusado'
);

-- ============================================================================
-- ACEITE 3 — só o dono; nada além das colunas liberadas
-- ============================================================================

select tests.authenticate_as(:'v_s2');
select is(
  (select count(*)::int from public.error_notebook where id = :'v_note'),
  0, 'outro estudante não lê a linha'
);
with u as (update public.error_notebook set informed_reason = 'confundi' where id = :'v_note' returning 1)
select is(count(*)::int, 0, 'outro estudante não muda a linha') from u;

select tests.authenticate_as_anon();
select throws_ok(
  format($$ update public.error_notebook set informed_reason = 'confundi' where id = %L $$, :'v_note'),
  '42501', NULL::text,
  'anon não muda o motivo'
);

select tests.authenticate_as(:'v_s1');
select is(
  (select informed_reason from public.error_notebook where id = :'v_note'),
  'li_rapido', 'o motivo do dono continua o mesmo'
);
select throws_ok(
  format($$ update public.error_notebook set error_reason = 'pegadinha' where id = %L $$, :'v_note'),
  '42501', NULL::text,
  'dono continua sem poder mudar error_reason'
);
select throws_ok(
  format($$ update public.error_notebook set correct_option_id = %L where id = %L $$, (:'h_ids'::jsonb)->>'B', :'v_note'),
  '42501', NULL::text,
  'dono continua sem poder mudar correct_option_id'
);
select lives_ok(
  format($$ update public.error_notebook set resolved = true, user_notes = 'anotação' where id = %L $$, :'v_note'),
  'dono segue mudando resolved e user_notes'
);

-- ============================================================================
-- ACEITE 4 — editar textos, resposta certa, explicação e acrescentar alternativa
-- ============================================================================

select tests.authenticate_as(:'v_admin');
select public.set_question_materials(:'q4', jsonb_build_array(jsonb_build_object('material_id', :'v_material')));
select tests.clear_auth();
update public.questions set provenance = 'prov-h8', source = 'fonte-h8', license = 'licença-h8' where id = :'q4';
select tests.h8_ids(:'q4') as ids4 \gset
select tests.h8_estado(:'q4')->'vinculos' as vinc4 \gset

\set opts4 '[{"letter":"A","text":"Texto A","explanation":"Explicação A","is_correct":false},{"letter":"B","text":"Texto B","explanation":"Explicação B","is_correct":true},{"letter":"C","text":"Texto C","explanation":"Explicação nova de C","is_correct":false},{"letter":"D","text":"Texto D","explanation":"Explicação D","is_correct":false},{"letter":"E","text":"Texto E","explanation":"Explicação E","is_correct":false}]'

select tests.authenticate_as(:'v_admin');
select lives_ok(
  format($$ select tests.h8_salvar(%L, %L, %L, %L::jsonb) $$, :'q4', :'v_disc', :'v_theme', :'opts4'),
  'administrador salva o rascunho editado'
);
select is(
  (select jsonb_agg(jsonb_build_object('letter', o.letter, 'text', o.option_text, 'explanation', k.explanation, 'is_correct', k.is_correct) order by o.sort_order)
     from public.question_options o join public.question_option_keys k on k.option_id = o.id
    where o.question_id = :'q4'),
  :'opts4'::jsonb,
  'alternativas lidas de volta: certa agora é B, explicação nova em C e E acrescentada'
);
select is(
  (select jsonb_build_array(q.question_stem, a.general_commentary, a.high_yield_summary)
     from public.questions q join public.question_answer_keys a on a.question_id = q.id where q.id = :'q4'),
  jsonb_build_array('Comando editado', 'Comentário editado', 'Lembrar editado'),
  'enunciado, comentário e "para lembrar" lidos de volta'
);
select is(tests.h8_ids(:'q4') - 'E', :'ids4'::jsonb, 'A, B, C e D mantêm os ids');
select is(
  (select jsonb_build_array(status, provenance, source, license) from public.questions where id = :'q4'),
  jsonb_build_array('draft', 'prov-h8', 'fonte-h8', 'licença-h8'),
  'segue rascunho, com a mesma proveniência'
);
select is(tests.h8_estado(:'q4')->'vinculos', :'vinc4'::jsonb, 'o vínculo com material não muda');

select tests.h8_estado(:'q4') as e4 \gset
select lives_ok(
  format($$ select tests.h8_salvar(%L, %L, %L, %L::jsonb) $$, :'q4', :'v_disc', :'v_theme', :'opts4'),
  'salvar de novo os mesmos dados é aceito'
);
select is(tests.h8_estado(:'q4'), :'e4'::jsonb, 'segunda chamada: mesmo resultado e mesmos ids');

-- ============================================================================
-- ACEITE 4b — rascunho incompleto e todos os parâmetros
-- ============================================================================

select lives_ok(
  format(
    $$ select public.update_question_draft(%L, %L, %L, 'internato_residencia', 'medio', 'ENARE', 2025, '', 'Comando original', '', '', array['a'], %L::jsonb) $$,
    :'q4b', :'v_disc', :'v_theme',
    '[{"letter":"A","text":"Texto A","explanation":"","is_correct":true},{"letter":"B","text":"Texto B","explanation":"","is_correct":false}]'
  ),
  'rascunho com comentário, "para lembrar" e explicações vazios é salvo ainda vazio'
);
select is(
  (select jsonb_build_array(
            a.general_commentary, a.high_yield_summary,
            (select jsonb_agg(k.explanation) from public.question_option_keys k where k.question_id = a.question_id))
     from public.question_answer_keys a where a.question_id = :'q4b'),
  '["", "", ["", ""]]'::jsonb,
  'comentário, "para lembrar" e explicações continuam vazios'
);

\set opts4b '[{"letter":"A","text":"A nova","explanation":"exp A nova","is_correct":false},{"letter":"B","text":"B nova","explanation":"exp B nova","is_correct":true}]'

select lives_ok(
  format(
    $$ select public.update_question_draft(%L, %L, %L, 'basico', 'dificil', 'USP-SP', 2024, 'Vinheta nova', 'Comando novo', 'Comentário novo', 'Lembrar novo', array['b','c'], %L::jsonb) $$,
    :'q4b', :'v_disc2', :'v_theme2', :'opts4b'
  ),
  'salva mudando todos os parâmetros'
);
select is(
  (select jsonb_build_object(
            'discipline_id', discipline_id, 'theme_id', theme_id, 'cycle', cycle, 'difficulty', difficulty,
            'institution', institution, 'year', year, 'clinical_vignette', clinical_vignette,
            'question_stem', question_stem, 'tags', tags, 'status', status)
     from public.questions where id = :'q4b'),
  jsonb_build_object(
    'discipline_id', :'v_disc2', 'theme_id', :'v_theme2', 'cycle', 'basico', 'difficulty', 'dificil',
    'institution', 'USP-SP', 'year', 2024, 'clinical_vignette', 'Vinheta nova',
    'question_stem', 'Comando novo', 'tags', array['b','c'], 'status', 'draft'),
  'cada campo da questão lido de volta com o valor novo'
);
select is(
  (select jsonb_build_array(general_commentary, high_yield_summary) from public.question_answer_keys where question_id = :'q4b'),
  jsonb_build_array('Comentário novo', 'Lembrar novo'),
  'comentário e "para lembrar" novos'
);
select is(
  (select jsonb_agg(jsonb_build_object('letter', o.letter, 'text', o.option_text, 'explanation', k.explanation, 'is_correct', k.is_correct) order by o.sort_order)
     from public.question_options o join public.question_option_keys k on k.option_id = o.id
    where o.question_id = :'q4b'),
  :'opts4b'::jsonb,
  'alternativas, explicações e resposta certa novas'
);
select lives_ok(
  format($$ select public.publish_question(%L) $$, :'q4b'),
  'o rascunho completado passa em publish_question'
);
select is((select status from public.questions where id = :'q4b'), 'published', 'e fica publicado');

-- ============================================================================
-- ACEITE 4c — tirar alternativa sem resposta e trocar a ordem
-- ============================================================================

select tests.h8_ids(:'q4c') as ids4c \gset
select lives_ok(
  format($$ select tests.h8_salvar(%L, %L, %L, tests.h8_alternativas(array['D','A','C'], 'D')) $$, :'q4c', :'v_disc', :'v_theme'),
  'salva com D, A e C, nessa ordem'
);
select is(
  (select jsonb_agg(jsonb_build_array(letter, sort_order, id) order by sort_order)
     from public.question_options where question_id = :'q4c'),
  jsonb_build_array(
    jsonb_build_array('D', 0, (:'ids4c'::jsonb)->>'D'),
    jsonb_build_array('A', 1, (:'ids4c'::jsonb)->>'A'),
    jsonb_build_array('C', 2, (:'ids4c'::jsonb)->>'C')),
  'a ordem é a enviada e A, C e D mantêm os ids'
);
select is(
  (select count(*)::int from public.question_options where id = ((:'ids4c'::jsonb)->>'B')::uuid)
  + (select count(*)::int from public.question_option_keys where option_id = ((:'ids4c'::jsonb)->>'B')::uuid),
  0, 'B e a chave dela saíram'
);
select is((select count(*)::int from public.question_option_keys where question_id = :'q4c'), 3, 'restam 3 chaves');

-- ============================================================================
-- ACEITE 4d — validações da questão
-- ============================================================================

select tests.h8_estado(:'q5') as e5 \gset
\set opts5 '[{"letter":"A","text":"Outra A","explanation":"x","is_correct":false},{"letter":"B","text":"Outra B","explanation":"y","is_correct":true}]'

select throws_ok(
  format($$ select tests.h8_salvar(%L, %L, %L, %L::jsonb) $$, :'q5', :'v_disc', :'v_theme2', :'opts5'),
  'P0001', 'o tema informado não pertence à disciplina informada',
  'tema de outra disciplina é recusado'
);
select throws_ok(
  format($$ select tests.h8_salvar(%L, %L, %L, %L::jsonb, '   ') $$, :'q5', :'v_disc', :'v_theme', :'opts5'),
  'P0001', 'comando da questão (pergunta) é obrigatório',
  'comando vazio é recusado'
);
select throws_ok(
  format($$ select tests.h8_salvar(%L, %L, %L, %L::jsonb, 'x', 'outro') $$, :'q5', :'v_disc', :'v_theme', :'opts5'),
  'P0001', 'ciclo inválido: outro',
  'ciclo inválido é recusado'
);
select throws_ok(
  format($$ select tests.h8_salvar(%L, %L, %L, %L::jsonb, 'x', 'basico', 'extrema') $$, :'q5', :'v_disc', :'v_theme', :'opts5'),
  'P0001', 'dificuldade inválida: extrema',
  'dificuldade inválida é recusada'
);
select throws_ok(
  format($$ select tests.h8_salvar(%L, %L, %L, %L::jsonb) $$, :'q5', :'v_nada', :'v_theme', :'opts5'),
  'P0001', 'disciplina não encontrada: ' || :'v_nada',
  'disciplina inexistente é recusada'
);
select throws_ok(
  format($$ select tests.h8_salvar(%L, %L, %L, %L::jsonb) $$, :'q5', :'v_disc', :'v_nada', :'opts5'),
  'P0001', 'tema não encontrado: ' || :'v_nada',
  'tema inexistente é recusado'
);
select is(tests.h8_estado(:'q5'), :'e5'::jsonb, 'validações da questão: nada mudou');

-- ============================================================================
-- ACEITE 6 — erro nas alternativas não deixa nada pela metade
-- ============================================================================

select throws_ok(
  format($$ select tests.h8_salvar(%L, %L, %L, %L::jsonb) $$, :'q5', :'v_disc', :'v_theme',
    '[{"letter":"A","text":"x","is_correct":true},{"letter":"B","text":"y","is_correct":true}]'),
  'P0001', 'questão precisa de exatamente 1 alternativa correta (encontradas: 2)',
  'duas corretas são recusadas'
);
select throws_ok(
  format($$ select tests.h8_salvar(%L, %L, %L, %L::jsonb) $$, :'q5', :'v_disc', :'v_theme',
    '[{"letter":"A","text":"x","is_correct":false},{"letter":"B","text":"y","is_correct":false}]'),
  'P0001', 'questão precisa de exatamente 1 alternativa correta (encontradas: 0)',
  'nenhuma correta é recusada'
);
select throws_ok(
  format($$ select tests.h8_salvar(%L, %L, %L, %L::jsonb) $$, :'q5', :'v_disc', :'v_theme',
    '[{"letter":"A","text":"x","is_correct":true},{"letter":"A","text":"y","is_correct":false}]'),
  'P0001', 'letra de alternativa repetida: A',
  'letra repetida é recusada'
);
select throws_ok(
  format($$ select tests.h8_salvar(%L, %L, %L, %L::jsonb) $$, :'q5', :'v_disc', :'v_theme',
    '[{"letter":"A","text":"x","is_correct":true},{"letter":"B","text":"  ","is_correct":false}]'),
  'P0001', 'alternativa B sem texto',
  'alternativa sem texto é recusada'
);
select throws_ok(
  format($$ select tests.h8_salvar(%L, %L, %L, %L::jsonb) $$, :'q5', :'v_disc', :'v_theme',
    '[{"letter":"A","text":"x","is_correct":true},{"letter":"b","text":"y","is_correct":false}]'),
  'P0001', 'alternativa 2 com letra inválida',
  'letra inválida é recusada'
);
select throws_ok(
  format($$ select tests.h8_salvar(%L, %L, %L, %L::jsonb) $$, :'q5', :'v_disc', :'v_theme',
    '[{"letter":"A","text":"x","is_correct":true}]'),
  'P0001', 'questão precisa de ao menos 2 alternativas (encontradas: 1)',
  'uma alternativa só é recusada'
);
select throws_ok(
  format($$ select tests.h8_salvar(%L, %L, %L, %L::jsonb) $$, :'q5', :'v_disc', :'v_theme', '{}'),
  'P0001', 'lista de alternativas inválida',
  'alternativas que não são lista são recusadas'
);
select is(tests.h8_estado(:'q5'), :'e5'::jsonb, 'erros nas alternativas: nada mudou, nem o enunciado');

-- ============================================================================
-- ACEITE 5 — quem pode e em que questão
-- ============================================================================

select tests.authenticate_as(:'v_s1');
select throws_ok(
  format($$ select tests.h8_salvar(%L, %L, %L, %L::jsonb) $$, :'q5', :'v_disc', :'v_theme', :'opts5'),
  'P0001', 'apenas administradores ativos podem editar questões',
  'estudante é recusado'
);
select tests.authenticate_as(:'v_admin_blocked');
select throws_ok(
  format($$ select tests.h8_salvar(%L, %L, %L, %L::jsonb) $$, :'q5', :'v_disc', :'v_theme', :'opts5'),
  'P0001', 'apenas administradores ativos podem editar questões',
  'administrador inativo é recusado'
);
select tests.authenticate_as_anon();
select throws_ok(
  format(
    $$ select public.update_question_draft(%L, %L, %L, 'basico', 'medio', '', 2025, '', 'x', '', '', '{}'::text[], %L::jsonb) $$,
    :'q5', :'v_disc', :'v_theme', :'opts5'
  ),
  '42501', NULL::text,
  'anon é recusado'
);

select tests.authenticate_as(:'v_admin');
select is(tests.h8_estado(:'q5'), :'e5'::jsonb, 'sem permissão: nada mudou');

select tests.h8_estado(:'q5p') as e5p \gset
select tests.h8_estado(:'q5a') as e5a \gset
select throws_ok(
  format($$ select tests.h8_salvar(%L, %L, %L, %L::jsonb) $$, :'q5p', :'v_disc', :'v_theme', :'opts5'),
  'P0001', 'só é possível editar questão em rascunho',
  'questão publicada é recusada'
);
select throws_ok(
  format($$ select tests.h8_salvar(%L, %L, %L, %L::jsonb) $$, :'q5a', :'v_disc', :'v_theme', :'opts5'),
  'P0001', 'só é possível editar questão em rascunho',
  'questão arquivada é recusada'
);
select throws_ok(
  format($$ select tests.h8_salvar(%L, %L, %L, %L::jsonb) $$, :'v_nada', :'v_disc', :'v_theme', :'opts5'),
  'P0001', 'questão não encontrada: ' || :'v_nada',
  'id inexistente é recusado'
);
select is(tests.h8_estado(:'q5p'), :'e5p'::jsonb, 'a publicada não mudou');
select is(tests.h8_estado(:'q5a'), :'e5a'::jsonb, 'a arquivada não mudou');
select is(
  (select count(*)::int from public.questions where id = :'v_nada')
  + (select count(*)::int from public.question_options where question_id = :'v_nada'),
  0, 'id inexistente não cria nada'
);

-- ============================================================================
-- ACEITE 7 — rascunho que já tem respostas
-- ============================================================================

-- A) Respondida de verdade (publicada) e devolvida a rascunho.
select tests.clear_auth();
update public.questions set status = 'draft' where id = :'q_hist';
select tests.h8_estado(:'q_hist') as eh \gset

\set optsh '[{"letter":"B","text":"Texto B","explanation":"Explicação B","is_correct":true},{"letter":"A","text":"Texto A","explanation":"Explicação A","is_correct":false},{"letter":"C","text":"Texto C corrigido","explanation":"Explicação C","is_correct":false},{"letter":"D","text":"Texto D","explanation":"Explicação D","is_correct":false},{"letter":"E","text":"Texto E","explanation":"Explicação E","is_correct":false}]'

select tests.authenticate_as(:'v_admin');
select lives_ok(
  format($$ select tests.h8_salvar(%L, %L, %L, %L::jsonb) $$, :'q_hist', :'v_disc', :'v_theme', :'optsh'),
  'com respostas: muda texto, certa e ordem e acrescenta E'
);
select is(tests.h8_ids(:'q_hist') - 'E', :'h_ids'::jsonb, 'as alternativas respondidas mantêm os ids');
select is(
  (select option_text from public.question_options where id = ((:'h_ids'::jsonb)->>'C')::uuid),
  'Texto C corrigido', 'o texto de C mudou no mesmo id'
);
select is(
  tests.h8_estado(:'q_hist')->'tentativas', (:'eh'::jsonb)->'tentativas',
  'tentativas antigas guardam a alternativa e o certo/errado da época'
);
select is(
  tests.h8_estado(:'q_hist')->'caderno', (:'eh'::jsonb)->'caderno',
  'caderno antigo guarda a marcada e a certa da época'
);

select tests.h8_estado(:'q_hist') as eh2 \gset
select throws_ok(
  format($$ select tests.h8_salvar(%L, %L, %L, tests.h8_alternativas(array['A','B','D','E'], 'B')) $$, :'q_hist', :'v_disc', :'v_theme'),
  'P0001', 'não é possível tirar a alternativa C: já há resposta registrada nela. Mantenha essa letra.',
  'tirar C, respondida, é recusado'
);
select is(tests.h8_estado(:'q_hist'), :'eh2'::jsonb, 'nada mudou e a tentativa segue lá');

-- B) Cada alternativa referenciada por uma origem só: A certa no caderno, B marcada
--    no caderno, C em tentativa, D em simulado; E sem referência.
select tests.clear_auth();
select tests.h8_ids(:'q7') as ids7 \gset
insert into public.error_notebook (user_id, question_id, selected_option_id, correct_option_id, error_reason)
values (:'v_s1', :'q7', ((:'ids7'::jsonb)->>'B')::uuid, ((:'ids7'::jsonb)->>'A')::uuid, 'lacuna_teorica');
insert into public.question_attempts (user_id, question_id, selected_option_id, is_correct)
values (:'v_s1', :'q7', ((:'ids7'::jsonb)->>'C')::uuid, false);
insert into public.simulations (user_id, name) values (:'v_s1', 'Simulado H8') returning id as v_sim \gset
insert into public.simulation_questions (simulation_id, question_id, position)
values (:'v_sim', :'q7', 0) returning id as v_simq \gset
insert into public.simulation_answers (simulation_question_id, selected_option_id)
values (:'v_simq', ((:'ids7'::jsonb)->>'D')::uuid);
select tests.h8_estado(:'q7') as e7 \gset

select tests.authenticate_as(:'v_admin');
select throws_ok(
  format($$ select tests.h8_salvar(%L, %L, %L, tests.h8_alternativas(array['B','C','D','E'], 'B')) $$, :'q7', :'v_disc', :'v_theme'),
  'P0001', 'não é possível tirar a alternativa A: já há resposta registrada nela. Mantenha essa letra.',
  'tirar a que é só certa no caderno é recusado'
);
select throws_ok(
  format($$ select tests.h8_salvar(%L, %L, %L, tests.h8_alternativas(array['A','C','D','E'], 'A')) $$, :'q7', :'v_disc', :'v_theme'),
  'P0001', 'não é possível tirar a alternativa B: já há resposta registrada nela. Mantenha essa letra.',
  'tirar a que é só marcada no caderno é recusado'
);
select throws_ok(
  format($$ select tests.h8_salvar(%L, %L, %L, tests.h8_alternativas(array['A','B','D','E'], 'A')) $$, :'q7', :'v_disc', :'v_theme'),
  'P0001', 'não é possível tirar a alternativa C: já há resposta registrada nela. Mantenha essa letra.',
  'tirar a que está só numa tentativa é recusado'
);
select throws_ok(
  format($$ select tests.h8_salvar(%L, %L, %L, tests.h8_alternativas(array['A','B','C','E'], 'A')) $$, :'q7', :'v_disc', :'v_theme'),
  'P0001', 'não é possível tirar a alternativa D: já há resposta registrada nela. Mantenha essa letra.',
  'tirar a que está só num simulado é recusado'
);
select is(tests.h8_estado(:'q7'), :'e7'::jsonb, 'as recusas não mudaram nada');
select lives_ok(
  format($$ select tests.h8_salvar(%L, %L, %L, tests.h8_alternativas(array['A','B','C','D'], 'B')) $$, :'q7', :'v_disc', :'v_theme'),
  'tirar a que não tem referência é aceito, mesmo com respostas nas outras'
);
select is(
  tests.h8_ids(:'q7'), (:'ids7'::jsonb) - 'E',
  'E saiu e as outras mantêm os ids'
);

-- ============================================================================
-- ACEITE 9 — quem executa a função
-- ============================================================================

select tests.clear_auth();

\set f 'public.update_question_draft(uuid, uuid, uuid, text, text, text, int, text, text, text, text, text[], jsonb)'
\set g 'public.import_question_draft(uuid, uuid, uuid, text, text, text, int, text, text, text, text, text[], jsonb, jsonb)'

select ok(not has_function_privilege('anon', :'f', 'EXECUTE'), 'anon não executa update_question_draft');
select ok(
  not exists (
    select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     where p.oid = (:'f')::regprocedure and a.grantee = 0 and a.privilege_type = 'EXECUTE'
  ),
  'PUBLIC não executa update_question_draft'
);
select ok(has_function_privilege('authenticated', :'f', 'EXECUTE'), 'authenticated executa');
select is(
  has_function_privilege('service_role', :'f', 'EXECUTE'),
  has_function_privilege('service_role', :'g', 'EXECUTE'),
  'service_role como em import_question_draft'
);
select is(
  (select prosecdef::text || ' ' || array_to_string(proconfig, ',') from pg_proc where oid = (:'f')::regprocedure),
  'true search_path=""',
  'security definer com search_path vazio'
);

select * from finish();
rollback;
