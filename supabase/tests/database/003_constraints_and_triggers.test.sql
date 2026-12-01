-- Constraints, triggers and delete behaviour from doc 05 (5.1, 5.2), run as the table owner so the
-- checks are about the schema, not RLS (RLS is covered by 001 and 002).
begin;

create extension if not exists pgtap with schema extensions;
select plan(54);

-- New-user bootstrap -------------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data)
  values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'a@example.test', '{"name":"Ada"}');

select is((select count(*)::int from public.profiles where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 1, 'signup creates a profile');
select is((select display_name from public.profiles where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 'Ada', 'the profile takes its name from sign-up metadata');
select is((select plan from public.profiles where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 'free', 'new profiles are on the free plan');
select is((select count(*)::int from public.user_preferences where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' and user_id = id), 1, 'signup creates user_preferences with id = user_id');
select is((select count(*)::int from public.user_sync_state where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 1, 'signup creates a sync-state row');
select is((select notif ->> 'task_reminder' from public.user_preferences where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 'true', 'task reminders default on (N-02)');
select is((select notif ->> 'due_soon' from public.user_preferences where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 'false', 'due-soon defaults off (N-02)');

-- Fixtures -----------------------------------------------------------------------------------------
insert into public.workspaces (id, user_id, name, position) values
  ('10000000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Work', 'a0');
insert into public.projects (id, user_id, workspace_id, name, position) values
  ('10000000-0000-4000-8000-000000000002', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '10000000-0000-4000-8000-000000000001', 'P1', 'a0'),
  ('10000000-0000-4000-8000-000000000012', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '10000000-0000-4000-8000-000000000001', 'P2', 'a1');
insert into public.sections (id, user_id, project_id, name, position) values
  ('10000000-0000-4000-8000-000000000003', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '10000000-0000-4000-8000-000000000002', 'S1', 'a0');
insert into public.tasks (id, user_id, title, position, project_id, section_id) values
  ('10000000-0000-4000-8000-000000000009', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Parent', 'a0',
   '10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003'),
  ('10000000-0000-4000-8000-000000000019', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Other', 'a1', null, null);

-- Subtasks: one level, inherit placement ----------------------------------------------------------
insert into public.tasks (id, user_id, title, position, parent_task_id, project_id) values
  ('10000000-0000-4000-8000-00000000000a', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Child', 'a0',
   '10000000-0000-4000-8000-000000000009', '10000000-0000-4000-8000-000000000012');   -- wrong project on purpose

select is((select project_id from public.tasks where id = '10000000-0000-4000-8000-00000000000a'),
          '10000000-0000-4000-8000-000000000002'::uuid, 'a subtask takes its parent''s project, whatever it was given');
select is((select section_id from public.tasks where id = '10000000-0000-4000-8000-00000000000a'),
          '10000000-0000-4000-8000-000000000003'::uuid, 'a subtask takes its parent''s section');

select throws_ok(
  $$insert into public.tasks (id, user_id, title, position, parent_task_id) values
    (gen_random_uuid(), 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Grandchild', 'a0', '10000000-0000-4000-8000-00000000000a')$$,
  '23514', null, 'a subtask cannot have subtasks');
select throws_ok(
  $$update public.tasks set parent_task_id = '10000000-0000-4000-8000-000000000019' where id = '10000000-0000-4000-8000-000000000009'$$,
  '23514', null, 'a task that has subtasks cannot become a subtask');
select throws_ok(
  $$update public.tasks set parent_task_id = id where id = '10000000-0000-4000-8000-000000000019'$$,
  '23514', null, 'a task cannot be its own parent');

update public.tasks set project_id = '10000000-0000-4000-8000-000000000012', section_id = null
 where id = '10000000-0000-4000-8000-000000000009';
select is((select project_id from public.tasks where id = '10000000-0000-4000-8000-00000000000a'),
          '10000000-0000-4000-8000-000000000012'::uuid, 'moving a parent moves its subtasks (project)');
select is((select section_id from public.tasks where id = '10000000-0000-4000-8000-00000000000a'), null,
          'moving a parent moves its subtasks (section)');

update public.tasks set project_id = '10000000-0000-4000-8000-000000000002'
 where id = '10000000-0000-4000-8000-00000000000a';
select is((select project_id from public.tasks where id = '10000000-0000-4000-8000-00000000000a'),
          '10000000-0000-4000-8000-000000000012'::uuid, 'a subtask cannot be moved away from its parent');

update public.tasks set parent_task_id = null where id = '10000000-0000-4000-8000-00000000000a';
update public.tasks set project_id = '10000000-0000-4000-8000-000000000002' where id = '10000000-0000-4000-8000-00000000000a';
select is((select project_id from public.tasks where id = '10000000-0000-4000-8000-00000000000a'),
          '10000000-0000-4000-8000-000000000002'::uuid, 'a promoted subtask can be moved independently');
update public.tasks set parent_task_id = '10000000-0000-4000-8000-000000000009' where id = '10000000-0000-4000-8000-00000000000a';

-- Task check constraints ---------------------------------------------------------------------------
select throws_ok($$update public.tasks set due_time = '09:00' where id = '10000000-0000-4000-8000-000000000019'$$, '23514', null, 'due_time requires due_date');
select throws_ok($$update public.tasks set rrule = 'FREQ=DAILY', recurrence_mode = 'schedule' where id = '10000000-0000-4000-8000-000000000019'$$, '23514', null, 'a recurrence requires a due date');
select throws_ok($$update public.tasks set due_date = '2026-12-02', rrule = 'FREQ=DAILY' where id = '10000000-0000-4000-8000-000000000019'$$, '23514', null, 'rrule and recurrence_mode go together (rrule alone)');
select throws_ok($$update public.tasks set due_date = '2026-12-02', recurrence_mode = 'schedule' where id = '10000000-0000-4000-8000-000000000019'$$, '23514', null, 'rrule and recurrence_mode go together (mode alone)');
select lives_ok($$update public.tasks set due_date = '2026-12-02', rrule = 'FREQ=DAILY', recurrence_mode = 'completion' where id = '10000000-0000-4000-8000-000000000019'$$, 'a recurring task with a due date is accepted');
select throws_ok($$update public.tasks set priority = 5 where id = '10000000-0000-4000-8000-000000000019'$$, '23514', null, 'priority is 0 to 4');
select throws_ok($$update public.tasks set title = '' where id = '10000000-0000-4000-8000-000000000019'$$, '23514', null, 'title cannot be empty');
select throws_ok($$update public.tasks set title = repeat('x', 501) where id = '10000000-0000-4000-8000-000000000019'$$, '23514', null, 'title is at most 500 characters');
select throws_ok($$update public.tasks set duration_min = 0 where id = '10000000-0000-4000-8000-000000000019'$$, '23514', null, 'duration is at least a minute');
select throws_ok($$update public.tasks set source = 'robot' where id = '10000000-0000-4000-8000-000000000019'$$, '23514', null, 'source is from the allowed list');

-- Other check constraints --------------------------------------------------------------------------
select throws_ok(
  $$insert into public.reminders (id, user_id, task_id, kind, remind_at) values
    (gen_random_uuid(), 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '10000000-0000-4000-8000-000000000009', 'relative', now())$$,
  '23514', null, 'a relative reminder needs an offset');
select throws_ok(
  $$insert into public.reminders (id, user_id, task_id, kind, offset_min, remind_at) values
    (gen_random_uuid(), 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '10000000-0000-4000-8000-000000000009', 'absolute', 5, now())$$,
  '23514', null, 'an absolute reminder cannot carry an offset');
select throws_ok(
  $$insert into public.time_blocks (id, user_id, task_id, start_at, end_at) values
    (gen_random_uuid(), 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '10000000-0000-4000-8000-000000000009', now(), now())$$,
  '23514', null, 'a time block must end after it starts');
select throws_ok(
  $$insert into public.time_blocks (id, user_id, start_at, end_at) values
    (gen_random_uuid(), 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', now(), now() + interval '1 hour')$$,
  '23514', null, 'a free-standing time block needs a title');
select throws_ok(
  $$insert into public.habits (id, user_id, name, schedule_type, start_date, position) values
    (gen_random_uuid(), 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'H', 'weekdays', '2026-12-01', 'a0')$$,
  '23514', null, 'a weekdays habit needs weekdays');
select throws_ok(
  $$insert into public.habits (id, user_id, name, schedule_type, start_date, position) values
    (gen_random_uuid(), 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'H', 'interval', '2026-12-01', 'a0')$$,
  '23514', null, 'an interval habit needs interval_days');
select throws_ok(
  $$update public.user_preferences set work_end = '08:00' where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$$,
  '23514', null, 'working hours must end after they start');
select throws_ok(
  $$insert into public.attachments (id, user_id, task_id, storage_path, file_name, mime_type, size_bytes) values
    (gen_random_uuid(), 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '10000000-0000-4000-8000-000000000009', 'p', 'f', 'image/png', 26214401)$$,
  '23514', null, 'attachments are at most 25 MB');

-- Unique names, tombstones --------------------------------------------------------------------------
insert into public.tags (id, user_id, name) values ('10000000-0000-4000-8000-000000000005', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Urgent');
select throws_ok($$insert into public.tags (id, user_id, name) values (gen_random_uuid(), 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'urgent')$$,
                 '23505', null, 'tag names are unique ignoring case');
update public.tags set deleted_at = now() where id = '10000000-0000-4000-8000-000000000005';
select lives_ok($$insert into public.tags (id, user_id, name) values (gen_random_uuid(), 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'urgent')$$,
                'a deleted tag''s name can be reused');
select throws_ok($$insert into public.workspaces (id, user_id, name, position) values (gen_random_uuid(), 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'WORK', 'a1')$$,
                 '23505', null, 'workspace names are unique ignoring case');
insert into public.categories (id, user_id, name, position) values (gen_random_uuid(), 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Admin', 'a0');
select throws_ok($$insert into public.categories (id, user_id, name, position) values (gen_random_uuid(), 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin', 'a1')$$,
                 '23505', null, 'category names are unique ignoring case');
select throws_ok(
  $$insert into public.task_tags (id, user_id, task_id, tag_id) values
    (gen_random_uuid(), 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '10000000-0000-4000-8000-000000000009', '10000000-0000-4000-8000-000000000005'),
    (gen_random_uuid(), 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '10000000-0000-4000-8000-000000000009', '10000000-0000-4000-8000-000000000005')$$,
  '23505', null, 'a tag is attached to a task once');

-- Cursor trigger and ordering ----------------------------------------------------------------------
select ok(
  (select server_updated_at from public.tasks where id = '10000000-0000-4000-8000-000000000019') >
  (select created_at from public.tasks where id = '10000000-0000-4000-8000-000000000019'),
  'server_updated_at is set by the server clock on write');
update public.tasks set server_updated_at = '2000-01-01' where id = '10000000-0000-4000-8000-000000000019';
select ok((select server_updated_at from public.tasks where id = '10000000-0000-4000-8000-000000000019') > '2020-01-01',
          'a client cannot choose server_updated_at');

insert into public.categories (id, user_id, name, position) values
  (gen_random_uuid(), 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'c1', 'a1'),
  (gen_random_uuid(), 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'c2', 'B0'),
  (gen_random_uuid(), 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'c3', 'a0V');
select is((select array_agg(position order by position) from public.categories where name in ('c1', 'c2', 'c3')),
          array['B0', 'a0V', 'a1']::text[], 'positions sort byte-wise (COLLATE "C") so fractional keys order the same everywhere');

-- Delete behaviour (what the purge job and account deletion rely on) --------------------------------
insert into public.goals (id, user_id, title, position, workspace_id) values
  ('10000000-0000-4000-8000-000000000007', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'G', 'a0', '10000000-0000-4000-8000-000000000001');
insert into public.milestones (id, user_id, goal_id, title, position) values
  ('10000000-0000-4000-8000-000000000008', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '10000000-0000-4000-8000-000000000007', 'M', 'a0');
insert into public.categories (id, user_id, name, position) values
  ('10000000-0000-4000-8000-000000000004', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Cat', 'a9');
insert into public.tasks (id, user_id, title, position, project_id, section_id, category_id, goal_id, milestone_id) values
  ('10000000-0000-4000-8000-00000000001b', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Linked', 'a2',
   '10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003',
   '10000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000007', '10000000-0000-4000-8000-000000000008');
insert into public.reminders (id, user_id, task_id, kind, remind_at) values
  ('10000000-0000-4000-8000-000000000021', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '10000000-0000-4000-8000-00000000001b', 'absolute', now());
insert into public.task_tags (id, user_id, task_id, tag_id) values
  ('10000000-0000-4000-8000-000000000022', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '10000000-0000-4000-8000-00000000001b', '10000000-0000-4000-8000-000000000005');

delete from public.sections where id = '10000000-0000-4000-8000-000000000003';
select is((select section_id from public.tasks where id = '10000000-0000-4000-8000-00000000001b'), null, 'deleting a section leaves its tasks with no section');
select is((select project_id from public.tasks where id = '10000000-0000-4000-8000-00000000001b'),
          '10000000-0000-4000-8000-000000000002'::uuid, '... but still in the project');

delete from public.categories where id = '10000000-0000-4000-8000-000000000004';
select is((select category_id from public.tasks where id = '10000000-0000-4000-8000-00000000001b'), null, 'deleting a category clears it from tasks');

delete from public.milestones where id = '10000000-0000-4000-8000-000000000008';
select is((select goal_id from public.tasks where id = '10000000-0000-4000-8000-00000000001b'),
          '10000000-0000-4000-8000-000000000007'::uuid, 'deleting a milestone keeps the task linked to the goal');
select is((select milestone_id from public.tasks where id = '10000000-0000-4000-8000-00000000001b'), null, '... and clears the milestone');

delete from public.projects where id = '10000000-0000-4000-8000-000000000002';
select is((select project_id from public.tasks where id = '10000000-0000-4000-8000-00000000001b'), null, 'deleting a project moves its tasks to the Inbox (project_id null)');

delete from public.tags where id = '10000000-0000-4000-8000-000000000005';
select is((select count(*)::int from public.task_tags), 0, 'deleting a tag removes its task_tags rows only');
select is((select count(*)::int from public.tasks where id = '10000000-0000-4000-8000-00000000001b'), 1, '... and the task stays');

delete from public.goals where id = '10000000-0000-4000-8000-000000000007';
select is((select goal_id from public.tasks where id = '10000000-0000-4000-8000-00000000001b'), null, 'deleting a goal unlinks its tasks');

delete from public.tasks where id = '10000000-0000-4000-8000-000000000009';
select is((select count(*)::int from public.tasks where id = '10000000-0000-4000-8000-00000000000a'), 0, 'deleting a task deletes its subtasks');

delete from public.workspaces where id = '10000000-0000-4000-8000-000000000001';
select is((select count(*)::int from public.projects), 0, 'deleting a workspace deletes its projects');

-- Account deletion -----------------------------------------------------------------------------------
delete from auth.users where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
select is((select count(*)::int from public.tasks) + (select count(*)::int from public.reminders)
          + (select count(*)::int from public.profiles) + (select count(*)::int from public.user_preferences)
          + (select count(*)::int from public.user_sync_state), 0, 'deleting the auth user removes every row they own');

select * from finish();
rollback;
