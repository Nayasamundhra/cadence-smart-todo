-- sync_push and sync_pull (doc 04 4.5, doc 05 5.3, doc 06 6.2): every row of the sync_push behaviour table,
-- the column whitelist, isolation between two users, paging, the cursor overlap, refetch, device stamping.
begin;

create extension if not exists pgtap with schema extensions;
select plan(75);

insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'a@example.test'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'b@example.test');

-- Helpers: build one mutation, read a status or code out of a result.
create function pg_temp.m(op text, tbl text, rid uuid, data jsonb default null, guard jsonb default null,
                          mid uuid default gen_random_uuid()) returns jsonb language sql as $$
  select jsonb_build_object('id', mid, 'table', tbl, 'op', op, 'rowId', rid)
    || case when data is null then '{}'::jsonb else jsonb_build_object('data', data) end
    || case when guard is null then '{}'::jsonb else jsonb_build_object('guard', guard) end
$$;
create function pg_temp.st(res jsonb, i int default 0) returns text language sql as $$
  select res -> 'results' -> i ->> 'status' $$;
create function pg_temp.cd(res jsonb, i int default 0) returns text language sql as $$
  select res -> 'results' -> i ->> 'code' $$;
create function pg_temp.push(variadic ms jsonb[]) returns jsonb language sql as $$
  select public.sync_push(to_jsonb(ms)) $$;
grant execute on function pg_temp.m(text, text, uuid, jsonb, jsonb, uuid) to authenticated;
grant execute on function pg_temp.st(jsonb, int) to authenticated;
grant execute on function pg_temp.cd(jsonb, int) to authenticated;
grant execute on function pg_temp.push(jsonb[]) to authenticated;

create temp table scratch (k text primary key, v jsonb, ts timestamptz);
grant all on scratch to authenticated;

-- Reminder with a server-only column, written as the table owner before any role switch.
insert into public.tasks (id, user_id, title, position) values
  ('20000000-0000-4000-8000-0000000000b1', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'B task', 'a0');
insert into public.workspaces (id, user_id, name, position) values
  ('20000000-0000-4000-8000-0000000000b2', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'B ws', 'a0');
insert into public.push_devices (id, user_id, expo_push_token, platform) values
  ('30000000-0000-4000-8000-00000000000a', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'ExponentPushToken[a1]', 'android'),
  ('30000000-0000-4000-8000-00000000000b', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'ExponentPushToken[b1]', 'ios');

-- ---- Not signed in -----------------------------------------------------------------------------------
set local role anon;
select throws_ok($$select public.sync_push('[]')$$, '42501', null, 'anon cannot call sync_push');
select throws_ok($$select public.sync_pull('{}')$$, '42501', null, 'anon cannot call sync_pull');

-- ---- As user A: the behaviour table -------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;

insert into scratch select 'sync0', null, (select last_change_at from public.user_sync_state where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

-- insert, row absent -> applied
insert into scratch select 'ins', pg_temp.push(pg_temp.m('insert', 'tasks', '20000000-0000-4000-8000-0000000000a1',
  '{"id":"20000000-0000-4000-8000-0000000000a1","title":"First","position":"a0","priority":2,"due_date":"2026-12-05","created_at":"2026-12-01T10:00:00Z","updated_at":"2026-12-01T10:00:00Z","deleted_at":null}',
  null, '10000000-0000-4000-8000-000000000001')), null;
select is(pg_temp.st((select v from scratch where k = 'ins')), 'applied', 'insert of an absent row is applied');
select is((select user_id from public.tasks where id = '20000000-0000-4000-8000-0000000000a1'),
          'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, 'the row is owned by the caller, never by what the client sent');
select is((select count(*)::int from public.processed_mutations where mutation_id = '10000000-0000-4000-8000-000000000001'),
          1, 'an applied mutation is recorded as processed');
select isnt((select last_change_at from public.user_sync_state where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
            (select ts from scratch where k = 'sync0'), 'an applied push touches the sync-state row (the Realtime signal)');

-- same id again -> duplicate
select is(pg_temp.st(pg_temp.push(pg_temp.m('insert', 'tasks', '20000000-0000-4000-8000-0000000000a1',
  '{"title":"Replay"}', null, '10000000-0000-4000-8000-000000000001'))), 'duplicate', 'a replayed mutation id is a duplicate');
select is((select title from public.tasks where id = '20000000-0000-4000-8000-0000000000a1'), 'First', 'a duplicate changes nothing');

insert into scratch select 'sync1', null, (select last_change_at from public.user_sync_state where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
select pg_temp.push(pg_temp.m('insert', 'tasks', '20000000-0000-4000-8000-0000000000a1', '{"title":"Replay"}', null, '10000000-0000-4000-8000-0000000000ff'));
-- (that one was applied as a patch, so the signal moved; reset the baseline)
insert into scratch select 'sync2', null, (select last_change_at from public.user_sync_state where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

-- insert, row exists -> data applied as a patch
select is((select title from public.tasks where id = '20000000-0000-4000-8000-0000000000a1'), 'Replay',
          'an insert for an existing row applies its data as a patch');
select is((select priority::int from public.tasks where id = '20000000-0000-4000-8000-0000000000a1'), 2,
          'a patch leaves the columns it does not mention alone');

-- update, row absent -> missing
select is(pg_temp.st(pg_temp.push(pg_temp.m('update', 'tasks', '20000000-0000-4000-8000-0000000000e1', '{"title":"x"}'))),
          'missing', 'an update of an absent row is missing');

-- update -> applied, only the named columns, and the server stamps the cursor column itself
insert into scratch select 'ssu0', null, (select server_updated_at from public.tasks where id = '20000000-0000-4000-8000-0000000000a1');
select is(pg_temp.st(pg_temp.push(pg_temp.m('update', 'tasks', '20000000-0000-4000-8000-0000000000a1',
  '{"priority":4,"updated_at":"2026-12-01T11:00:00Z"}'))), 'applied', 'an update is applied');
select is((select priority::int || ':' || title from public.tasks where id = '20000000-0000-4000-8000-0000000000a1'),
          '4:Replay', 'an update sets only the columns in data');
select ok((select server_updated_at from public.tasks where id = '20000000-0000-4000-8000-0000000000a1') >
          (select ts from scratch where k = 'ssu0'), 'server_updated_at moves forward on every applied change');

-- guard
select is(pg_temp.st(pg_temp.push(pg_temp.m('update', 'tasks', '20000000-0000-4000-8000-0000000000a1',
  '{"due_date":"2026-12-12"}', '{"due_date":"2026-12-05"}'))), 'applied', 'an update whose guard matches is applied');
select is(pg_temp.st(pg_temp.push(pg_temp.m('update', 'tasks', '20000000-0000-4000-8000-0000000000a1',
  '{"due_date":"2026-12-19"}', '{"due_date":"2026-12-05"}'))), 'guard_failed', 'an update whose guard no longer matches is guard_failed');
select is((select due_date::text from public.tasks where id = '20000000-0000-4000-8000-0000000000a1'), '2026-12-12',
          'guard_failed changes nothing');

-- delete -> tombstone, idempotent
select is(pg_temp.st(pg_temp.push(pg_temp.m('delete', 'tasks', '20000000-0000-4000-8000-0000000000a1'))), 'applied', 'a delete is applied');
select isnt((select deleted_at from public.tasks where id = '20000000-0000-4000-8000-0000000000a1'), null, 'a delete sets the tombstone, it does not remove the row');
insert into scratch select 'tomb', null, (select deleted_at from public.tasks where id = '20000000-0000-4000-8000-0000000000a1');
select is(pg_temp.st(pg_temp.push(pg_temp.m('delete', 'tasks', '20000000-0000-4000-8000-0000000000a1'))), 'applied', 'deleting again is applied');
select is((select deleted_at from public.tasks where id = '20000000-0000-4000-8000-0000000000a1'), (select ts from scratch where k = 'tomb'),
          'deleting again keeps the first tombstone time');
select is(pg_temp.st(pg_temp.push(pg_temp.m('delete', 'tasks', '20000000-0000-4000-8000-0000000000e1'))), 'missing', 'deleting an absent row is missing');

-- update of a tombstoned row
select is(pg_temp.st(pg_temp.push(pg_temp.m('update', 'tasks', '20000000-0000-4000-8000-0000000000a1', '{"title":"Edit after delete"}'))),
          'ignored_deleted', 'an update of a tombstoned row is ignored (delete wins)');
select is((select title from public.tasks where id = '20000000-0000-4000-8000-0000000000a1'), 'Replay', 'ignored_deleted changes nothing');
select is(pg_temp.st(pg_temp.push(pg_temp.m('update', 'tasks', '20000000-0000-4000-8000-0000000000a1', '{"deleted_at":null}'))),
          'applied', 'an update that sets deleted_at to null restores the row');
select is((select deleted_at from public.tasks where id = '20000000-0000-4000-8000-0000000000a1'), null, 'the restored row has no tombstone');

-- whitelist
select is(pg_temp.st(pg_temp.push(pg_temp.m('update', 'tasks', '20000000-0000-4000-8000-0000000000a1', '{"user_id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"}'))),
          'rejected', 'a client may not send user_id');
select is(pg_temp.cd(pg_temp.push(pg_temp.m('update', 'tasks', '20000000-0000-4000-8000-0000000000a1', '{"server_updated_at":"2000-01-01T00:00:00Z"}'))),
          'column_not_allowed', 'a client may not send server_updated_at');
select is(pg_temp.cd(pg_temp.push(pg_temp.m('update', 'tasks', '20000000-0000-4000-8000-0000000000a1', '{"not_a_column":1}'))),
          'column_not_allowed', 'an unknown column is rejected');
select is(pg_temp.cd(pg_temp.push(pg_temp.m('insert', 'tasks', '20000000-0000-4000-8000-0000000000a2', '{"title":"x","position":"a1","id":"20000000-0000-4000-8000-0000000000a9"}'))),
          'id_mismatch', 'data.id must equal rowId');
select is(pg_temp.cd(pg_temp.push(pg_temp.m('update', 'profiles', '20000000-0000-4000-8000-0000000000a1', '{"plan":"pro"}'))),
          'unknown_table', 'a table outside the registry is rejected');
select is(pg_temp.cd(pg_temp.push(pg_temp.m('update', 'tasks', '20000000-0000-4000-8000-0000000000a1', '{"title":"x"}', '{"nope":1}'))),
          'column_not_allowed', 'a guard on an unknown column is rejected');

-- reminders: safety_sent_at is server-only
select pg_temp.push(pg_temp.m('insert', 'reminders', '20000000-0000-4000-8000-0000000000a3',
  '{"task_id":"20000000-0000-4000-8000-0000000000a1","kind":"absolute","remind_at":"2026-12-05T09:00:00Z"}'));
select is(pg_temp.st(pg_temp.push(pg_temp.m('update', 'reminders', '20000000-0000-4000-8000-0000000000a3', '{"safety_sent_at":"2026-12-05T09:01:00Z"}'))),
          'rejected', 'safety_sent_at cannot be pushed');

-- constraint violation -> rejected with the SQLSTATE, nothing written, not recorded as processed
insert into scratch select 'bad', pg_temp.push(pg_temp.m('insert', 'tasks', '20000000-0000-4000-8000-0000000000a4',
  '{"title":"","position":"a2"}', null, '10000000-0000-4000-8000-0000000000aa')), null;
select is(pg_temp.st((select v from scratch where k = 'bad')) || ' ' || pg_temp.cd((select v from scratch where k = 'bad')),
          'rejected 23514', 'a check-constraint failure is rejected with its code');
select is((select count(*)::int from public.tasks where id = '20000000-0000-4000-8000-0000000000a4'), 0, 'a rejected insert leaves no row');
select is((select count(*)::int from public.processed_mutations where mutation_id = '10000000-0000-4000-8000-0000000000aa'), 0,
          'a rejected mutation is not recorded, so a retry is judged again');

-- composite foreign key: a child cannot point at someone else's parent
select is(pg_temp.cd(pg_temp.push(pg_temp.m('insert', 'projects', '20000000-0000-4000-8000-0000000000a5',
  '{"name":"P","position":"a0","workspace_id":"20000000-0000-4000-8000-0000000000b2"}'))),
          '23503', 'a row cannot reference another user''s row');

-- a batch: one bad mutation does not stop the others
insert into scratch select 'batch', pg_temp.push(
  pg_temp.m('insert', 'tasks', '20000000-0000-4000-8000-0000000000c1', '{"title":"ok 1","position":"b0"}'),
  pg_temp.m('insert', 'tasks', '20000000-0000-4000-8000-0000000000c2', '{"title":"","position":"b1"}'),
  pg_temp.m('insert', 'tasks', '20000000-0000-4000-8000-0000000000c3', '{"title":"ok 3","position":"b2"}')), null;
select is(pg_temp.st((select v from scratch where k = 'batch'), 0) || ',' || pg_temp.st((select v from scratch where k = 'batch'), 1) || ',' ||
          pg_temp.st((select v from scratch where k = 'batch'), 2), 'applied,rejected,applied', 'each mutation has its own result, in order');
select is((select count(*)::int from public.tasks where id in ('20000000-0000-4000-8000-0000000000c1', '20000000-0000-4000-8000-0000000000c3')),
          2, 'the mutations around a rejected one are kept');
select throws_ok(format('select public.sync_push(%L)', (select jsonb_agg(pg_temp.m('delete', 'tasks', gen_random_uuid())) from generate_series(1, 101))),
          '22023', null, 'more than 100 mutations is refused');

-- touch only when something applied
insert into scratch select 'sync3', null, (select last_change_at from public.user_sync_state where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
select pg_temp.push(pg_temp.m('update', 'tasks', '20000000-0000-4000-8000-0000000000e1', '{"title":"x"}'));
select is((select last_change_at from public.user_sync_state where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
          (select ts from scratch where k = 'sync3'), 'a push that changed nothing does not wake other devices');

-- ---- As user B: cannot touch A's rows ------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","role":"authenticated"}', true);
set local role authenticated;

select is(pg_temp.st(pg_temp.push(pg_temp.m('update', 'tasks', '20000000-0000-4000-8000-0000000000a1', '{"title":"hijacked"}'))),
          'missing', 'B updating A''s row id reads as an absent row');
select is(pg_temp.cd(pg_temp.push(pg_temp.m('insert', 'tasks', '20000000-0000-4000-8000-0000000000a1', '{"title":"hijacked","position":"a0"}'))),
          '23505', 'B inserting with A''s row id is rejected');
select is(pg_temp.st(pg_temp.push(pg_temp.m('delete', 'tasks', '20000000-0000-4000-8000-0000000000a1'))),
          'missing', 'B deleting A''s row id reads as an absent row');
select is(pg_temp.st(pg_temp.push(pg_temp.m('update', 'tasks', '20000000-0000-4000-8000-0000000000b1', '{"title":"mine"}'))),
          'applied', 'B can change B''s own row');
select is((select count(*)::int from public.tasks where id = '20000000-0000-4000-8000-0000000000a1'), 0, 'B cannot read A''s task');

-- ---- As user A again: sync_pull -------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;

insert into scratch select 'pull0', public.sync_pull('{}', 500), null;
select is((select jsonb_array_length(v -> 'changes' -> 'tasks') from scratch where k = 'pull0'), 3,
          'a pull from empty cursors returns the caller''s tasks (the other user''s are absent)');
select is((select v ->> 'hasMore' from scratch where k = 'pull0'), 'false', 'a small pull has no more pages');
select ok((select v -> 'changes' -> 'workspaces' is null from scratch where k = 'pull0'), 'B''s workspace is not returned to A');
select is((select count(*)::int from scratch s, jsonb_array_elements(s.v -> 'changes' -> 'tasks') r where s.k = 'pull0' and r ->> 'user_id' <> 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
          0, 'every returned row belongs to the caller');
select ok((select v -> 'changes' -> 'reminders' -> 0 ? 'safety_sent_at' from scratch where k = 'pull0') is false,
          'safety_sent_at never leaves the server');
select ok((select (v -> 'cursors' ->> 'tasks')::timestamptz < clock_timestamp() - interval '1 second' from scratch where k = 'pull0'),
          'the returned cursor lags by about two seconds (the overlap window)');
select is((select count(*)::int from scratch s, jsonb_array_elements(s.v -> 'changes' -> 'tasks') r where s.k = 'pull0' and r ->> 'deleted_at' is not null), 0,
          'the restored task has no tombstone in the pull');

-- a tombstone is returned
select pg_temp.push(pg_temp.m('delete', 'tasks', '20000000-0000-4000-8000-0000000000c3'));
insert into scratch select 'pull1', public.sync_pull('{}', 500), null;
select is((select count(*)::int from scratch s, jsonb_array_elements(s.v -> 'changes' -> 'tasks') r
           where s.k = 'pull1' and r ->> 'id' = '20000000-0000-4000-8000-0000000000c3' and r ->> 'deleted_at' is not null), 1,
          'tombstones are included so other devices delete too');

-- the overlap: a change made right before the last pull is read again by the next one
insert into scratch select 'pull2', public.sync_pull((select v -> 'cursors' from scratch where k = 'pull1'), 500), null;
select ok((select jsonb_array_length(v -> 'changes' -> 'tasks') >= 1 from scratch where k = 'pull2'),
          'rows inside the 2 s overlap are returned again, not missed');

-- a change after the last pull is found with the returned cursors
select pg_temp.push(pg_temp.m('insert', 'tasks', '20000000-0000-4000-8000-0000000000d1', '{"title":"late","position":"c0"}'));
insert into scratch select 'pull3', public.sync_pull((select v -> 'cursors' from scratch where k = 'pull2'), 500), null;
select is((select count(*)::int from scratch s, jsonb_array_elements(s.v -> 'changes' -> 'tasks') r
           where s.k = 'pull3' and r ->> 'id' = '20000000-0000-4000-8000-0000000000d1'), 1, 'a row written after the last pull arrives on the next one');

-- paging: limit 2 walks every task exactly once, with keyset cursors in the middle
create temp table walked (id text);
grant all on walked to authenticated;
do $$
declare
  cur jsonb := '{}';
  res jsonb;
  pages int := 0;
begin
  loop
    res := public.sync_pull(cur, 2);
    pages := pages + 1;
    insert into walked select r ->> 'id' from jsonb_array_elements(coalesce(res -> 'changes' -> 'tasks', '[]')) r;
    cur := res -> 'cursors';
    exit when not (res ->> 'hasMore')::boolean or pages > 50;
  end loop;
  insert into scratch values ('pages', to_jsonb(pages), null);
end $$;
select cmp_ok((select (v)::int from scratch where k = 'pages'), '>', 1, 'a small limit produces several pages');
select is((select count(*)::int from walked), (select count(distinct id)::int from walked), 'paging returns each row once');
select is((select count(distinct id)::int from walked), (select count(*)::int from public.tasks where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
          'paging reaches every one of the caller''s rows');
select alike((select public.sync_pull('{}', 2) -> 'cursors' ->> 'tasks'), '%|%', 'a cursor in the middle of paging carries the last row id');
select is((select public.sync_pull('{}', 2) ->> 'hasMore'), 'true', 'hasMore is true while pages remain');

-- refetch: server truth for chosen rows, and which ids the server does not have
insert into scratch select 'refetch', public.sync_pull('{"tasks":"2999-01-01T00:00:00.000000Z"}', 500, null,
  '{"tasks":["20000000-0000-4000-8000-0000000000c1","20000000-0000-4000-8000-0000000000e9","20000000-0000-4000-8000-0000000000b1"]}'), null;
select is((select count(*)::int from scratch s, jsonb_array_elements(s.v -> 'changes' -> 'tasks') r
           where s.k = 'refetch' and r ->> 'id' = '20000000-0000-4000-8000-0000000000c1'), 1, 'refetch returns the row whatever the cursor says');
select is((select jsonb_array_length(v -> 'missing' -> 'tasks') from scratch where k = 'refetch'), 2,
          'refetch lists ids the server does not have, including another user''s');

-- device stamping
select is((select last_synced_at from public.push_devices where id = '30000000-0000-4000-8000-00000000000a'), null, 'a device starts unstamped');
select public.sync_pull('{}', 2, '30000000-0000-4000-8000-00000000000a');
select is((select last_synced_at from public.push_devices where id = '30000000-0000-4000-8000-00000000000a'), null,
          'a pull that stopped at a page edge does not mark the device synced');
select public.sync_pull((select v -> 'cursors' from scratch where k = 'pull3'), 500, '30000000-0000-4000-8000-00000000000a');
select isnt((select last_synced_at from public.push_devices where id = '30000000-0000-4000-8000-00000000000a'), null,
            'a pull that reached the end marks the device synced');
select public.sync_pull((select v -> 'cursors' from scratch where k = 'pull3'), 500, '30000000-0000-4000-8000-00000000000b');
select is((select last_synced_at from public.push_devices where id = '30000000-0000-4000-8000-00000000000b'), null,
          'a user cannot stamp another user''s device');

-- ---- Both users' data stays apart when B pulls ----------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","role":"authenticated"}', true);
set local role authenticated;
select is((select jsonb_array_length(public.sync_pull('{}', 500) -> 'changes' -> 'tasks')), 1, 'B''s pull returns only B''s task');
select is((select count(*)::int from jsonb_object_keys(public.sync_pull('{}', 500) -> 'cursors')), 19, 'a cursor is returned for each of the 19 synced tables');
select is((select jsonb_array_length(public.sync_pull('{}', 500, null, '{"tasks":["20000000-0000-4000-8000-0000000000c1"]}') -> 'changes' -> 'tasks')), 1,
          'refetch cannot read another user''s row (B still sees only their own task)');

-- ---- Privileges --------------------------------------------------------------------------------------------
reset role;
select is((select count(*)::int from information_schema.routine_privileges
           where routine_schema = 'public' and grantee = 'anon' and routine_name in ('sync_push', 'sync_pull', 'touch_my_sync_state', 'touch_sync_state', 'stamp_device_synced')),
          0, 'anon has no execute on any sync function');
select is((select has_function_privilege('authenticated', 'public.touch_sync_state(uuid)', 'execute')), false,
          'signed-in users cannot touch an arbitrary user''s sync state');
select is((select has_function_privilege('service_role', 'public.touch_sync_state(uuid)', 'execute')), true,
          'the service role can touch sync state');
select is((select jsonb_object_keys(public.sync_whitelist()) limit 1) is not null, true, 'the whitelist is defined');
select is((select count(*)::int from jsonb_object_keys(public.sync_whitelist())), 19, 'the whitelist covers the 19 synced tables');

select * from finish();
rollback;
