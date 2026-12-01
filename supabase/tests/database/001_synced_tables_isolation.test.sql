-- doc 05 section 5.5: for every synced table, as user A insert a row; as user B assert that select returns
-- nothing of A's, that update and delete touch zero rows, and that inserting with A's user_id fails.
-- For every composite foreign key, B cannot insert a row that points at A's parent.
begin;

create extension if not exists pgtap with schema extensions;
select plan(122);

-- Two users. The new-user trigger gives each one a profile and a user_preferences row.
insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'a@example.test'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'b@example.test');

-- One fixture per synced table, in dependency order. $ID = row id, $U = user id.
create temp table fx (n int primary key, tbl text not null, cols text not null, vals text not null, has_parent boolean not null);
insert into fx values
  (1,  'workspaces',       'id, user_id, name, position',
       $q$'$ID','$U','Home','a0'$q$, false),
  (2,  'projects',         'id, user_id, workspace_id, name, position',
       $q$'$ID','$U','10000000-0000-4000-8000-000000000001','Project','a0'$q$, true),
  (3,  'sections',         'id, user_id, project_id, name, position',
       $q$'$ID','$U','10000000-0000-4000-8000-000000000002','Section','a0'$q$, true),
  (4,  'categories',       'id, user_id, name, position',
       $q$'$ID','$U','Deep work','a0'$q$, false),
  (5,  'tags',             'id, user_id, name',
       $q$'$ID','$U','urgent'$q$, false),
  (6,  'saved_filters',    'id, user_id, name, definition, position',
       $q$'$ID','$U','View','{}','a0'$q$, false),
  (7,  'goals',            'id, user_id, title, position',
       $q$'$ID','$U','Goal','a0'$q$, false),
  (8,  'milestones',       'id, user_id, goal_id, title, position',
       $q$'$ID','$U','10000000-0000-4000-8000-000000000007','Milestone','a0'$q$, true),
  (9,  'tasks',            'id, user_id, title, position, project_id',
       $q$'$ID','$U','Task','a0','10000000-0000-4000-8000-000000000002'$q$, true),
  (10, 'task_tags',        'id, user_id, task_id, tag_id',
       $q$'$ID','$U','10000000-0000-4000-8000-000000000009','10000000-0000-4000-8000-000000000005'$q$, true),
  (11, 'task_completions', 'id, user_id, task_id, occurrence_date, completed_at, priority',
       $q$'$ID','$U','10000000-0000-4000-8000-000000000009','2026-12-01',now(),0$q$, true),
  (12, 'reminders',        'id, user_id, task_id, kind, remind_at',
       $q$'$ID','$U','10000000-0000-4000-8000-000000000009','absolute',now()$q$, true),
  (13, 'attachments',      'id, user_id, task_id, storage_path, file_name, mime_type, size_bytes',
       $q$'$ID','$U','10000000-0000-4000-8000-000000000009','p','f.png','image/png',10$q$, true),
  (14, 'task_comments',    'id, user_id, task_id, body',
       $q$'$ID','$U','10000000-0000-4000-8000-000000000009','note'$q$, true),
  (15, 'time_blocks',      'id, user_id, task_id, start_at, end_at',
       $q$'$ID','$U','10000000-0000-4000-8000-000000000009',now(),now() + interval '1 hour'$q$, true),
  (16, 'habits',           'id, user_id, name, schedule_type, start_date, position',
       $q$'$ID','$U','Read','daily','2026-12-01','a0'$q$, false),
  (17, 'habit_logs',       'id, user_id, habit_id, log_date',
       $q$'$ID','$U','10000000-0000-4000-8000-000000000016','2026-12-01'$q$, true),
  (18, 'habit_pauses',     'id, user_id, habit_id, start_date',
       $q$'$ID','$U','10000000-0000-4000-8000-000000000016','2026-12-01'$q$, true),
  -- Created by the new-user trigger; id = user_id.
  (19, 'user_preferences', 'id, user_id', $q$'$U','$U'$q$, false);
grant select on fx to authenticated;

-- The fixture list covers every synced table, no more and no fewer.
select is(
  (select array_agg(tbl order by tbl) from fx),
  (select array_agg(c.relname::text order by c.relname::text)
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'
      and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'server_updated_at' and not a.attisdropped)),
  'fixtures cover exactly the tables that carry server_updated_at');

-- Every synced table has RLS enabled, the cursor trigger and the pull index.
select is((select count(*)::int from fx join pg_class c on c.relname = fx.tbl and c.relnamespace = 'public'::regnamespace where c.relrowsecurity),
          19, 'all 19 synced tables have RLS enabled');
select is((select count(*)::int from fx where exists (
             select 1 from pg_trigger g where g.tgrelid = ('public.' || fx.tbl)::regclass and g.tgname = fx.tbl || '_server_ts')),
          19, 'all 19 synced tables have the server_updated_at trigger');
select is((select count(*)::int from fx where exists (
             select 1 from pg_indexes i where i.schemaname = 'public' and i.tablename = fx.tbl and i.indexname = fx.tbl || '_pull_idx')),
          19, 'all 19 synced tables have the pull index');

-- ---- As user A ----------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;

select lives_ok(
  format('insert into public.%I (%s) values (%s)', tbl, cols,
         replace(replace(vals, '$ID', '10000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0')),
                 '$U', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')),
  'A can insert into ' || tbl)
from fx where n < 19 order by n;

select is((select count(*)::int from public.tasks), 1, 'A sees their task');
select is((select count(*)::int from public.user_preferences), 1, 'A sees their preferences row');

reset role;

-- ---- As user B ----------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","role":"authenticated"}', true);
set local role authenticated;

select is_empty(
  format($f$select 1 from public.%I where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$f$, tbl),
  'B cannot select A''s rows in ' || tbl)
from fx order by n;

select is_empty(
  format($f$with u as (update public.%I set updated_at = now() where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' returning 1) select * from u$f$, tbl),
  'B cannot update A''s rows in ' || tbl)
from fx order by n;

select is_empty(
  format($f$with d as (delete from public.%I where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' returning 1) select * from d$f$, tbl),
  'B cannot delete A''s rows in ' || tbl)
from fx order by n;

select throws_ok(
  format('insert into public.%I (%s) values (%s)', tbl, cols,
         replace(replace(vals, '$ID', '20000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0')),
                 '$U', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')),
  '42501', null,
  'B cannot insert a row owned by A into ' || tbl)
from fx order by n;

-- Composite foreign keys: B inserts a row of their own that points at A's parent.
select throws_ok(
  format('insert into public.%I (%s) values (%s)', tbl, cols,
         replace(replace(vals, '$ID', '30000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0')),
                 '$U', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')),
  '23503', null,
  'B cannot point a row in ' || tbl || ' at A''s parent')
from fx where has_parent order by n;

-- The remaining task references, one by one (the generic check above trips on the project reference).
select throws_ok(
  $$insert into public.tasks (id, user_id, title, position, category_id) values
    ('30000000-0000-4000-8000-0000000000a1','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','t','a0','10000000-0000-4000-8000-000000000004')$$,
  '23503', null, 'B cannot give a task A''s category');
select throws_ok(
  $$insert into public.tasks (id, user_id, title, position, goal_id) values
    ('30000000-0000-4000-8000-0000000000a2','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','t','a0','10000000-0000-4000-8000-000000000007')$$,
  '23503', null, 'B cannot give a task A''s goal');
select throws_ok(
  $$insert into public.tasks (id, user_id, title, position, milestone_id) values
    ('30000000-0000-4000-8000-0000000000a3','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','t','a0','10000000-0000-4000-8000-000000000008')$$,
  '23503', null, 'B cannot give a task A''s milestone');
select throws_ok(
  $$insert into public.tasks (id, user_id, title, position, section_id) values
    ('30000000-0000-4000-8000-0000000000a4','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','t','a0','10000000-0000-4000-8000-000000000003')$$,
  '23503', null, 'B cannot give a task A''s section');
select throws_ok(
  $$insert into public.tasks (id, user_id, title, position, parent_task_id) values
    ('30000000-0000-4000-8000-0000000000a5','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','t','a0','10000000-0000-4000-8000-000000000009')$$,
  '23503', null, 'B cannot make a task a subtask of A''s task');
select throws_ok(
  $$insert into public.goals (id, user_id, title, position, workspace_id) values
    ('30000000-0000-4000-8000-0000000000a6','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','g','a0','10000000-0000-4000-8000-000000000001')$$,
  '23503', null, 'B cannot attach a goal to A''s workspace');

-- B still has their own working row after all of that.
select is((select count(*)::int from public.user_preferences), 1, 'B sees only their own preferences row');
select is((select count(*)::int from public.tasks), 0, 'B sees no tasks');

reset role;

-- A's data is untouched by B's attempts.
select is((select count(*)::int from public.tasks where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 1, 'A''s task survived');
select is((select count(*)::int from public.projects where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 1, 'A''s project survived');

select * from finish();
rollback;
