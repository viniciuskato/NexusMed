-- ============================================================================
-- HIGIA-14 (NexusMed#166) — submit_question_attempt sem alternativa
--
-- O app passa a chamar a RPC com p_selected_option_id nulo quando a busca da
-- alternativa volta vazia (questão retirada do ar). Prova, com conta ativa:
--   (a) questão publicada: recusa P0001 e nenhuma tentativa gravada;
--   (b) questão fora do ar: recusa P0001 e nenhuma tentativa gravada;
--   (c) client_op_id de tentativa já gravada: devolve a correção dela, sem
--       gravar outra — também com a questão já fora do ar.
--
-- Roda antes de rls_policies.test.sql (ordem alfabética): helpers próprios, e
-- tudo numa transação desfeita, para não deixar questão publicada no banco.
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

create or replace function tests.clear_auth()
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', '', false);
  perform set_config('role', 'postgres', false);
end;
$$;

-- Sozinho o arquivo não herda grant de nenhum outro, e os helpers são chamados
-- já no papel `authenticated` (desfeito no `rollback`, como o resto).
grant usage on schema tests to authenticated;
grant execute on all functions in schema tests to authenticated;

select plan(9);

select tests.clear_auth();
select tests.create_user('higia14.aluno@test.local', 'student', 'active') as v_user \gset

insert into public.disciplines (name, code, cycle)
values ('Disciplina HIGIA-14', 'H14-' || substr(gen_random_uuid()::text, 1, 8), 'clinico')
returning id as v_disc \gset
insert into public.themes (discipline_id, name) values (:'v_disc', 'Tema HIGIA-14')
returning id as v_theme \gset

insert into public.questions (discipline_id, theme_id, cycle, difficulty, clinical_vignette, question_stem)
values (:'v_disc', :'v_theme', 'clinico', 'medio', 'Vinheta HIGIA-14', 'Enunciado HIGIA-14')
returning id as v_q \gset
insert into public.question_options (question_id, letter, option_text, sort_order)
values (:'v_q', 'A', 'Correta', 1) returning id as v_ok \gset
insert into public.question_options (question_id, letter, option_text, sort_order)
values (:'v_q', 'B', 'Errada', 2) returning id as v_wrong \gset
insert into public.question_answer_keys (question_id, general_commentary, high_yield_summary)
values (:'v_q', 'Comentário HIGIA-14', 'Resumo');
update public.question_option_keys set is_correct = true, explanation = 'ok' where option_id = :'v_ok';
update public.question_option_keys set explanation = 'errada' where option_id = :'v_wrong';
update public.questions set status = 'published' where id = :'v_q';

select gen_random_uuid() as v_op_nova \gset
select gen_random_uuid() as v_op_fora \gset
select gen_random_uuid() as v_op_gravada \gset

-- (a) publicada, sem alternativa
select tests.authenticate_as(:'v_user');
select throws_ok(
  format($$ select public.submit_question_attempt(%L, null, 20, null, null, null, null, %L) $$, :'v_q', :'v_op_nova'),
  'P0001', 'alternativa não pertence à questão informada',
  '(a) questão publicada sem alternativa é recusada'
);
select tests.clear_auth();
select is(
  (select count(*)::int from public.question_attempts where user_id = :'v_user'),
  0,
  '(a) nenhuma tentativa gravada'
);

-- (b) fora do ar, sem alternativa
update public.questions set status = 'draft' where id = :'v_q';
select tests.authenticate_as(:'v_user');
select throws_ok(
  format($$ select public.submit_question_attempt(%L, null, 20, null, null, null, null, %L) $$, :'v_q', :'v_op_fora'),
  'P0001', 'questão não está publicada',
  '(b) questão fora do ar é recusada'
);
select tests.clear_auth();
select is(
  (select count(*)::int from public.question_attempts where user_id = :'v_user'),
  0,
  '(b) nenhuma tentativa gravada'
);

-- (c) tentativa já gravada, reenviada sem alternativa
update public.questions set status = 'published' where id = :'v_q';
select tests.authenticate_as(:'v_user');
select lives_ok(
  format($$ select public.submit_question_attempt(%L, %L, 20, null, null, null, null, %L) $$, :'v_q', :'v_wrong', :'v_op_gravada'),
  '(c) tentativa com alternativa válida é gravada'
);
select is(
  (select jsonb_build_array(r->'is_correct', r->'correct_option_id')
     from public.submit_question_attempt(:'v_q', null, 20, null, null, null, null, :'v_op_gravada') as r),
  jsonb_build_array(false, :'v_ok'::uuid),
  '(c) o reenvio sem alternativa devolve a correção da tentativa gravada'
);
select tests.clear_auth();
select is(
  (select count(*)::int from public.question_attempts where user_id = :'v_user'),
  1,
  '(c) continua exatamente uma tentativa'
);

update public.questions set status = 'draft' where id = :'v_q';
select tests.authenticate_as(:'v_user');
select is(
  (select jsonb_build_array(r->'is_correct', r->'correct_option_id')
     from public.submit_question_attempt(:'v_q', null, 20, null, null, null, null, :'v_op_gravada') as r),
  jsonb_build_array(false, :'v_ok'::uuid),
  '(c) com a questão já fora do ar, o reenvio ainda devolve a correção'
);
select tests.clear_auth();
select is(
  (select count(*)::int from public.question_attempts where user_id = :'v_user'),
  1,
  '(c) continua exatamente uma tentativa com a questão fora do ar'
);

select * from finish();

rollback;
