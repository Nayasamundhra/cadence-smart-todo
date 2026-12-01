-- doc 05 section 5.2 "Server-side tables" and 5.5: owners read their own rows, nobody reads anyone else's,
-- and clients write only what the blueprint allows. Also profiles (plan is not client-writable).
begin;

create extension if not exists pgtap with schema extensions;
select plan(48);

insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'a@example.test'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'b@example.test');

-- Rows for A, written as the service role would.
insert into public.goals (id, user_id, title, position)
  values ('10000000-0000-4000-8000-000000000007', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Goal', 'a0');
insert into public.tasks (id, user_id, title, position)
  values ('10000000-0000-4000-8000-000000000009', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Task', 'a0');
insert into public.reminders (id, user_id, task_id, kind, remind_at)
  values ('10000000-0000-4000-8000-000000000012', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          '10000000-0000-4000-8000-000000000009', 'absolute', now());
insert into public.processed_mutations (mutation_id, user_id) values (gen_random_uuid(), 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
insert into public.push_devices (user_id, expo_push_token, platform) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'ExponentPushToken[a]', 'android');
insert into public.notifications (id, user_id, type, title, body, dedupe_key)
  values ('50000000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'task_reminder', 'T', 'B', 'k1');
insert into public.ai_conversations (id, user_id) values ('50000000-0000-4000-8000-000000000002', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
insert into public.ai_messages (user_id, conversation_id, role, content)
  values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '50000000-0000-4000-8000-000000000002', 'user', '[]');
insert into public.ai_proposals (id, user_id, capability, title, operations)
  values ('50000000-0000-4000-8000-000000000003', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'breakdown', 'P', '[]');
insert into public.ai_usage_events (user_id, request_id, capability, provider, model, status)
  values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', gen_random_uuid(), 'parse_task', 'fake', 'fake', 'ok');
insert into public.ai_memories (id, user_id, kind, content)
  values ('50000000-0000-4000-8000-000000000004', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'fact', 'likes mornings');
insert into public.ai_suggestions (id, user_id, type, payload, dedupe_key)
  values ('50000000-0000-4000-8000-000000000005', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'stale_tasks', '{}', 'k1');
insert into public.daily_stats (user_id, stat_date) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-12-01');
insert into public.weekly_reports (user_id, week_start, data) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-11-30', '{}');
insert into public.goal_progress_snapshots (goal_id, user_id, snapshot_date, progress)
  values ('10000000-0000-4000-8000-000000000007', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-12-01', 10);
insert into public.rate_limit_counters (user_id, bucket, window_start) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'api', now());
insert into public.ai_models (id, provider, model_id, tier) values ('test:model', 'test', 'model', 'fast');

create temp table srv (tbl text primary key);
insert into srv values
  ('user_sync_state'), ('processed_mutations'), ('push_devices'), ('notifications'), ('ai_conversations'),
  ('ai_messages'), ('ai_proposals'), ('ai_usage_events'), ('ai_memories'), ('ai_suggestions'),
  ('daily_stats'), ('weekly_reports'), ('goal_progress_snapshots'), ('profiles');
grant select on srv to authenticated;

-- All server-side tables are RLS-enabled and have no anon access.
select is((select count(*)::int from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and not c.relrowsecurity),
          0, 'every table in public has RLS enabled');
select is((select count(*)::int from information_schema.role_table_grants where table_schema = 'public' and grantee = 'anon'),
          0, 'the anon role holds no table privileges in public');

-- ---- As user A ----------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;

select cmp_ok((select count(*)::int from public.user_sync_state), '=', 1, 'A reads their sync-state row');
select cmp_ok((select count(*)::int from public.profiles), '=', 1, 'A reads only their profile');
select cmp_ok((select count(*)::int from public.notifications), '=', 1, 'A reads their notification');
select cmp_ok((select count(*)::int from public.ai_proposals), '=', 1, 'A reads their proposal');
select cmp_ok((select count(*)::int from public.ai_models), '>=', 1, 'A can read the model list');

select lives_ok($$update public.profiles set display_name = 'Ada' where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$$, 'A can edit their display name');
select throws_ok($$update public.profiles set plan = 'pro' where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$$, '42501', null, 'A cannot change their plan');
select lives_ok($$update public.notifications set read_at = now() where id = '50000000-0000-4000-8000-000000000001'$$, 'A can mark a notification read');
select throws_ok($$update public.notifications set title = 'x' where id = '50000000-0000-4000-8000-000000000001'$$, '42501', null, 'A cannot rewrite a notification');
select lives_ok($$update public.ai_suggestions set status = 'dismissed' where id = '50000000-0000-4000-8000-000000000005'$$, 'A can dismiss a suggestion');
select throws_ok($$update public.ai_suggestions set payload = '{"x":1}' where id = '50000000-0000-4000-8000-000000000005'$$, '42501', null, 'A cannot rewrite a suggestion');
select lives_ok($$insert into public.processed_mutations (mutation_id, user_id) values (gen_random_uuid(), 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')$$, 'A can record a processed mutation for themselves');
select throws_ok($$insert into public.processed_mutations (mutation_id, user_id) values (gen_random_uuid(), 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')$$, '42501', null, 'A cannot record one for B');

-- Writes that belong to the server are refused.
select throws_ok($$insert into public.ai_proposals (user_id, capability, title, operations) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','x','x','[]')$$, '42501', null, 'A cannot create a proposal directly');
select throws_ok($$update public.ai_proposals set status = 'applied'$$, '42501', null, 'A cannot resolve a proposal directly');
select throws_ok($$insert into public.ai_usage_events (user_id, request_id, capability, provider, model, status) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', gen_random_uuid(),'x','x','x','ok')$$, '42501', null, 'A cannot write usage events');
select throws_ok($$insert into public.notifications (user_id, type, title, body, dedupe_key) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','task_reminder','x','x','k9')$$, '42501', null, 'A cannot create notifications');
select throws_ok($$insert into public.push_devices (user_id, expo_push_token, platform) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','t','ios')$$, '42501', null, 'A cannot write push_devices directly');
select throws_ok($$insert into public.ai_models (id, provider, model_id, tier) values ('x:y','x','y','fast')$$, '42501', null, 'A cannot write the model list');
select throws_ok($$select * from public.rate_limit_counters$$, '42501', null, 'A cannot read rate-limit counters');
select throws_ok($$insert into public.profiles (id) values (gen_random_uuid())$$, '42501', null, 'A cannot insert profiles');

-- reminders.safety_sent_at is server-only.
select throws_ok(
  $$insert into public.reminders (id, user_id, task_id, kind, remind_at, safety_sent_at) values
    (gen_random_uuid(), 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '10000000-0000-4000-8000-000000000009', 'absolute', now(), now())$$,
  '42501', null, 'A cannot insert a reminder with safety_sent_at');
select throws_ok(
  $$update public.reminders set safety_sent_at = now() where id = '10000000-0000-4000-8000-000000000012'$$,
  '42501', null, 'A cannot set safety_sent_at');
select lives_ok(
  $$update public.reminders set remind_at = now() + interval '1 hour' where id = '10000000-0000-4000-8000-000000000012'$$,
  'A can still move their own reminder');

-- Deleting one's own memory is allowed.
select lives_ok($$delete from public.ai_memories where id = '50000000-0000-4000-8000-000000000004'$$, 'A can delete a memory');
select is((select count(*)::int from public.ai_memories), 0, 'the memory is gone');

reset role;

-- A memory B tries to delete, below, needs to exist again.
insert into public.ai_memories (id, user_id, kind, content)
  values ('50000000-0000-4000-8000-000000000004', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'fact', 'likes mornings');

-- ---- As user B ----------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","role":"authenticated"}', true);
set local role authenticated;

select is_empty(
  case tbl when 'profiles' then $f$select 1 from public.profiles where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$f$
           else format($f$select 1 from public.%I where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$f$, tbl) end,
  'B cannot read A''s rows in ' || tbl)
from srv order by tbl;

select is_empty($$with d as (delete from public.ai_memories where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' returning 1) select * from d$$, 'B cannot delete A''s memories');
select is_empty($$with u as (update public.notifications set read_at = now() where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' returning 1) select * from u$$, 'B cannot mark A''s notifications read');
select is_empty($$with u as (update public.ai_suggestions set status = 'acted' where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' returning 1) select * from u$$, 'B cannot change A''s suggestions');
select is_empty($$with u as (update public.profiles set display_name = 'hax' where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' returning 1) select * from u$$, 'B cannot edit A''s profile');

reset role;

select is((select display_name from public.profiles where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 'Ada', 'A''s profile is unchanged by B');
select is((select count(*)::int from public.ai_memories where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 1, 'A''s memory survived B');

select * from finish();
rollback;
